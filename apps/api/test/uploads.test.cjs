const assert = require('node:assert/strict');
const { test } = require('node:test');
require('reflect-metadata');
const { detectUploadType, safeFileName, MAX_UPLOAD_FILES } = require('../dist/uploads/file-types');
const { UploadsController } = require('../dist/uploads/uploads.controller');

const pdf = Buffer.from('%PDF-1.7\n...');
const zip = Buffer.from([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]);
const ole = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0]);

test('uploads are recognised by their content and must match their extension', () => {
  assert.equal(detectUploadType('report.pdf', pdf).contentType, 'application/pdf');
  assert.equal(detectUploadType('Deck.PPTX', zip).extension, 'pptx');
  assert.equal(detectUploadType('old.doc', ole).contentType, 'application/msword');
  assert.equal(detectUploadType('notes.rtf', Buffer.from('{\\rtf1 hi}')).contentType, 'application/rtf');
  assert.deepEqual(detectUploadType('readme.md', Buffer.from('# Hello বাংলা')), { extension: 'md', contentType: 'text/markdown; charset=utf-8', text: true });
  // Renamed or unsupported files are refused.
  assert.equal(detectUploadType('report.pdf', zip), undefined);
  assert.equal(detectUploadType('sheet.xlsx', pdf), undefined);
  assert.equal(detectUploadType('tool.exe', Buffer.from('MZ')), undefined);
  assert.equal(detectUploadType('data.csv', Buffer.from([0x61, 0, 0x62])), undefined);
  assert.equal(detectUploadType('data.txt', Buffer.from([0xff, 0xfe, 0x41])), undefined);
  assert.equal(detectUploadType('empty.pdf', Buffer.alloc(0)), undefined);
});

test('file names lose paths and control characters', () => {
  assert.equal(safeFileName('../../etc/passwd'), 'passwd');
  assert.equal(safeFileName('C:\\Users\\me\\Q3 report.pdf'), 'Q3 report.pdf');
  assert.equal(safeFileName('a\u0000b\nc.pdf'), 'abc.pdf');
  assert.equal(safeFileName('   '), 'file');
});

function request(files, extra = {}) {
  return {
    headers: {},
    user: { id: 'alice' },
    isMultipart: () => true,
    async *parts() {
      for (const file of files) {
        if (file.error) throw file.error;
        yield { type: 'file', filename: file.name, toBuffer: async () => { if (file.tooLarge) throw Object.assign(new Error('too large'), { code: 'FST_REQ_FILE_TOO_LARGE' }); return file.body; } };
      }
    },
    ...extra,
  };
}

function controller() {
  const stored = [];
  const queued = [];
  const jobs = { enqueueScrape: async (url, kind, owner, file) => { queued.push({ url, kind, owner, file }); return { id: `job-${queued.length}`, status: 'queued' }; } };
  const config = { get: key => ({ STORAGE_ENDPOINT: 'http://rustfs:9000', STORAGE_ACCESS_KEY: 'ak', STORAGE_SECRET_KEY: 'sk' })[key] };
  const uploads = new UploadsController(jobs, config);
  uploads.storage = { put: async (key, body, type) => stored.push({ key, size: body.length, type }), close() {} };
  return { uploads, stored, queued };
}

test('each supported file is stored and queued as its own upload job; others are reported', async () => {
  const { uploads, stored, queued } = controller();
  const res = await uploads.upload(request([
    { name: 'Q3 report.pdf', body: pdf },
    { name: 'virus.exe', body: Buffer.from('MZ') },
    { name: 'huge.pdf', tooLarge: true },
  ]));
  assert.deepEqual(res.accepted, [{ id: 'job-1', status: 'queued', fileName: 'Q3 report.pdf', statusUrl: '/api/scrape/job-1' }]);
  assert.deepEqual(res.rejected.map(r => r.fileName), ['virus.exe', 'huge.pdf']);
  assert.match(stored[0].key, /^uploads\/alice\/[0-9a-f-]{36}\/Q3 report\.pdf$/);
  assert.equal(stored[0].type, 'application/pdf');
  assert.deepEqual(queued[0], { url: 'Q3 report.pdf', kind: 'upload', owner: 'alice', file: { name: 'Q3 report.pdf', key: stored[0].key, size: pdf.length, type: 'application/pdf' } });
});

test('uploads need a user, multipart files, and stop at the file limit', async () => {
  const { uploads } = controller();
  await assert.rejects(uploads.upload(request([], { user: undefined })), e => e.getStatus() === 401);
  await assert.rejects(uploads.upload(request([], { isMultipart: () => false })), e => e.getStatus() === 400);
  await assert.rejects(uploads.upload(request([])), e => e.getStatus() === 400 && /at least one file/.test(e.message));
  const res = await uploads.upload(request([{ name: 'a.pdf', body: pdf }, { error: Object.assign(new Error('limit'), { code: 'FST_FILES_LIMIT' }) }]));
  assert.equal(res.accepted.length, 1);
  assert.match(res.rejected[0].reason, new RegExp(`only ${MAX_UPLOAD_FILES} files`));
});

test('uploads report missing storage configuration', async () => {
  const uploads = new UploadsController({}, { get: () => undefined });
  await assert.rejects(uploads.upload(request([{ name: 'a.pdf', body: pdf }])), e => e.getStatus() === 503);
});
