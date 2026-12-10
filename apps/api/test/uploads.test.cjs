const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const { test } = require('node:test');
require('reflect-metadata');
const multipart = require('@fastify/multipart');
const { FastifyAdapter } = require('@nestjs/platform-fastify');
const { HttpException } = require('@nestjs/common');
const {
  detectUploadType,
  safeFileName,
  MAX_UPLOAD_BYTES,
  MAX_UPLOAD_FILES,
  SNIFF_BYTES,
} = require('../dist/uploads/file-types');
const { UploadsController } = require('../dist/uploads/uploads.controller');

const pdf = Buffer.from('%PDF-1.7\n...');
const zip = Buffer.from([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]);
const ole = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0]);
/** A PDF several times longer than the bytes read to judge its type. */
const bigPdf = Buffer.concat([pdf, Buffer.alloc(SNIFF_BYTES * 5, 'x')]);

test('uploads are recognised by their content and must match their extension', () => {
  assert.equal(detectUploadType('report.pdf', pdf).contentType, 'application/pdf');
  assert.equal(detectUploadType('Deck.PPTX', zip).extension, 'pptx');
  assert.equal(detectUploadType('old.doc', ole).contentType, 'application/msword');
  assert.equal(detectUploadType('notes.rtf', Buffer.from('{\\rtf1 hi}')).contentType, 'application/rtf');
  assert.deepEqual(detectUploadType('readme.md', Buffer.from('# Hello বাংলা')), {
    extension: 'md',
    contentType: 'text/markdown; charset=utf-8',
    text: true,
  });
  // Renamed or unsupported files are refused.
  assert.equal(detectUploadType('report.pdf', zip), undefined);
  assert.equal(detectUploadType('sheet.xlsx', pdf), undefined);
  assert.equal(detectUploadType('tool.exe', Buffer.from('MZ')), undefined);
  assert.equal(detectUploadType('data.csv', Buffer.from([0x61, 0, 0x62])), undefined);
  assert.equal(detectUploadType('data.txt', Buffer.from([0xff, 0xfe, 0x41])), undefined);
  assert.equal(detectUploadType('empty.pdf', Buffer.alloc(0)), undefined);
});

test('the start of a text file may end mid-character; the whole file may not', () => {
  const cut = Buffer.from('# বাংলা').subarray(0, -1);
  assert.equal(detectUploadType('readme.md', cut, false).text, true);
  assert.equal(detectUploadType('readme.md', cut), undefined);
});

test('file names lose paths and control characters', () => {
  assert.equal(safeFileName('../../etc/passwd'), 'passwd');
  assert.equal(safeFileName('C:\\Users\\me\\Q3 report.pdf'), 'Q3 report.pdf');
  assert.equal(safeFileName('a\u0000b\nc.pdf'), 'abc.pdf');
  assert.equal(safeFileName('   '), 'file');
});

/**
 * A multipart file stream that arrives in 1 KB pieces. `tooLarge` ends it the way busboy
 * ends a file over the size limit: cut short and marked truncated.
 */
function fileStream(body, { tooLarge = false } = {}) {
  let offset = 0;
  const stream = new Readable({
    read() {
      if (offset < body.length) {
        this.push(body.subarray(offset, offset + 1024));
        offset += 1024;
      } else {
        if (tooLarge) stream.truncated = true;
        this.push(null);
      }
    },
  });
  stream.truncated = false;
  return stream;
}

function request(files, extra = {}) {
  return {
    headers: {},
    user: { id: 'alice' },
    isMultipart: () => true,
    async *files() {
      for (const file of files) {
        if (file.error) throw file.error;
        const stream = fileStream(file.body, file);
        yield { type: 'file', filename: file.name, file: stream };
        // The parser hands out the next file only once this one was read to its end.
        assert.ok(stream.readableEnded, `${file.name} was read to its end`);
      }
    },
    ...extra,
  };
}

const readAll = async (body) => {
  const chunks = [];
  for await (const chunk of body) chunks.push(chunk);
  return Buffer.concat(chunks);
};

/** The controller with a storage stub that reads each body as RustFS would. */
function controller({ failPut, failQueue, waiting = 0 } = {}) {
  const stored = [];
  const queued = [];
  const deleted = [];
  const counted = [];
  const jobs = {
    // The user has `waiting` jobs queued or running before the upload.
    countActiveJobs: async (owner) => {
      counted.push(owner);
      if (waiting instanceof Error) throw waiting;
      return waiting;
    },
    enqueueScrape: async (url, kind, owner, file) => {
      if (failQueue?.(url)) throw failQueue(url);
      queued.push({ url, kind, owner, file });
      return { id: `job-${queued.length}`, status: 'queued' };
    },
  };
  const storage = {
    put: async (key, body, type) => {
      if (failPut?.(key)) throw new Error('RustFS is down');
      stored.push({ key, body: await readAll(body), type });
    },
    delete: async (key) => deleted.push(key),
  };
  const uploads = new UploadsController(jobs, { get: () => storage });
  return { uploads, stored, queued, deleted, counted };
}

test('each supported file is stored and queued as its own upload job; others are reported', async () => {
  const { uploads, stored, queued } = controller();
  const res = await uploads.upload(
    request([
      { name: 'Q3 report.pdf', body: pdf },
      { name: 'virus.exe', body: Buffer.from('MZ') },
      { name: 'huge.pdf', body: bigPdf, tooLarge: true },
    ]),
  );
  assert.deepEqual(res.accepted, [
    { id: 'job-1', status: 'queued', fileName: 'Q3 report.pdf', statusUrl: '/api/scrape/job-1' },
  ]);
  assert.deepEqual(res.rejected, [
    { fileName: 'virus.exe', reason: res.rejected[0].reason },
    { fileName: 'huge.pdf', reason: 'larger than 25 MB.' },
  ]);
  assert.match(res.rejected[0].reason, /not a supported document/);
  assert.equal(stored.length, 1);
  assert.match(stored[0].key, /^uploads\/alice\/[0-9a-f-]{36}\/Q3 report\.pdf$/);
  assert.equal(stored[0].type, 'application/pdf');
  assert.deepEqual(queued[0], {
    url: 'Q3 report.pdf',
    kind: 'upload',
    owner: 'alice',
    file: { name: 'Q3 report.pdf', key: stored[0].key, size: pdf.length, type: 'application/pdf' },
  });
});

test('a file is streamed into storage whole, its first bytes included', async () => {
  const { uploads, stored, queued } = controller();
  const res = await uploads.upload(request([{ name: 'long.pdf', body: bigPdf }]));
  assert.equal(res.accepted.length, 1);
  assert.ok(stored[0].body.equals(bigPdf));
  assert.equal(queued[0].file.size, bigPdf.length);
});

test('a text file that stops being text after its first bytes is refused while it streams', async () => {
  const { uploads, stored } = controller();
  const notText = Buffer.concat([Buffer.alloc(SNIFF_BYTES * 2, 'a'), Buffer.from([0, 1, 2])]);
  const res = await uploads.upload(
    request([
      { name: 'data.csv', body: notText },
      { name: 'ok.md', body: Buffer.from('# fine') },
    ]),
  );
  assert.deepEqual(
    res.accepted.map((a) => a.fileName),
    ['ok.md'],
  );
  assert.match(res.rejected[0].reason, /not a supported document/);
  assert.deepEqual(
    stored.map((s) => s.body.toString()),
    ['# fine'],
  );
});

test('a file that fails to store is reported, and the files after it still go through', async () => {
  const { uploads, stored, queued } = controller({ failPut: (key) => key.endsWith('/b.pdf') });
  const res = await uploads.upload(
    request([
      { name: 'a.pdf', body: pdf },
      { name: 'b.pdf', body: bigPdf },
      { name: 'c.pdf', body: pdf },
    ]),
  );
  assert.deepEqual(
    res.accepted.map((a) => a.fileName),
    ['a.pdf', 'c.pdf'],
  );
  assert.deepEqual(res.rejected, [
    { fileName: 'b.pdf', reason: 'file storage is unavailable right now. Try again shortly.' },
  ]);
  assert.equal(stored.length, 2);
  assert.equal(queued.length, 2);
});

test('a stored file that fails to queue is deleted again', async () => {
  const { uploads, stored, deleted } = controller({
    failQueue: (name) =>
      name === 'b.pdf'
        ? new Error('database is down')
        : name === 'c.pdf'
          ? new HttpException('Too many scrapes', 429)
          : undefined,
  });
  const res = await uploads.upload(
    request([
      { name: 'a.pdf', body: pdf },
      { name: 'b.pdf', body: pdf },
      { name: 'c.pdf', body: pdf },
    ]),
  );
  assert.deepEqual(
    res.accepted.map((a) => a.fileName),
    ['a.pdf'],
  );
  assert.deepEqual(res.rejected, [
    { fileName: 'b.pdf', reason: 'it could not be queued. Try again shortly.' },
    { fileName: 'c.pdf', reason: 'Too many scrapes' },
  ]);
  assert.deepEqual(deleted, [stored[1].key, stored[2].key]);
});

test('files past the waiting-jobs limit are refused without being stored; the others go through', async () => {
  const { uploads, stored, queued, counted } = controller({ waiting: 18 });
  const res = await uploads.upload(
    request([
      { name: 'first.pdf', body: pdf },
      { name: 'virus.exe', body: Buffer.from('MZ') },
      { name: 'second.pdf', body: pdf },
      { name: 'third.pdf', body: bigPdf },
      { name: 'fourth.md', body: Buffer.from('# hi') },
    ]),
  );
  // A refused file doesn't take a place.
  assert.deepEqual(
    res.accepted.map((file) => file.fileName),
    ['first.pdf', 'second.pdf'],
  );
  const full = 'You have 20 scrapes waiting. Let some finish first.';
  assert.deepEqual(res.rejected.slice(1), [
    { fileName: 'third.pdf', reason: full },
    { fileName: 'fourth.md', reason: full },
  ]);
  assert.equal(stored.length, 2);
  assert.equal(queued.length, 2);
  // Counted once for the whole request.
  assert.deepEqual(counted, ['alice']);

  // Already over the limit (two requests at once can overshoot it): nothing is stored.
  const over = controller({ waiting: 21 });
  const none = await over.uploads.upload(request([{ name: 'a.pdf', body: pdf }]));
  assert.deepEqual(none.rejected, [
    { fileName: 'a.pdf', reason: 'You have 21 scrapes waiting. Let some finish first.' },
  ]);
  assert.equal(over.stored.length, 0);
});

test('an upload fails as a whole when the waiting jobs cannot be counted', async () => {
  const { uploads, stored } = controller({ waiting: new HttpException('Failed to enqueue scrape job', 502) });
  await assert.rejects(uploads.upload(request([{ name: 'a.pdf', body: pdf }])), (e) => e.getStatus() === 502);
  assert.equal(stored.length, 0);
});

test('a request cut off while a file is read fails as a whole instead of being reported as a refused file', async () => {
  const { uploads, queued } = controller();
  const cut = {
    ...request([]),
    async *files() {
      const file = new Readable({
        read() {
          this.destroy(new Error('connection reset'));
        },
      });
      yield { type: 'file', filename: 'a.pdf', file };
    },
  };
  await assert.rejects(uploads.upload(cut), /connection reset/);
  assert.equal(queued.length, 0);
});

test('uploads need multipart files and stop at the file limit', async () => {
  const { uploads } = controller();
  await assert.rejects(uploads.upload(request([], { isMultipart: () => false })), (e) => e.getStatus() === 400);
  await assert.rejects(
    uploads.upload(request([])),
    (e) => e.getStatus() === 400 && /at least one file/.test(e.message),
  );
  const res = await uploads.upload(
    request([{ name: 'a.pdf', body: pdf }, { error: Object.assign(new Error('limit'), { code: 'FST_FILES_LIMIT' }) }]),
  );
  assert.equal(res.accepted.length, 1);
  assert.match(res.rejected[0].reason, new RegExp(`only ${MAX_UPLOAD_FILES} files`));
});

test('uploads report missing storage configuration', async () => {
  const uploads = new UploadsController({}, { get: () => undefined });
  await assert.rejects(uploads.upload(request([{ name: 'a.pdf', body: pdf }])), (e) => e.getStatus() === 503);
});

test('through the real multipart parser, a file over 25 MB is refused and the others are stored', async (t) => {
  const { uploads, stored, queued } = controller();
  const fastify = new FastifyAdapter().getInstance();
  t.after(() => fastify.close());
  await fastify.register(multipart);
  fastify.post('/api/uploads', async (req) => {
    req.user = { id: 'alice' };
    return uploads.upload(req);
  });

  const boundary = 'nexboundary';
  const huge = Buffer.concat([pdf, Buffer.alloc(MAX_UPLOAD_BYTES, 'x')]);
  const files = [
    ['first.pdf', bigPdf],
    ['huge.pdf', huge],
    ['notes.md', Buffer.from('# Notes\nবাংলা')],
  ];
  const payload = Buffer.concat([
    ...files.flatMap(([name, body]) => [
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="files"; filename="${name}"\r\nContent-Type: application/octet-stream\r\n\r\n`,
      ),
      body,
      Buffer.from('\r\n'),
    ]),
    Buffer.from(`--${boundary}--\r\n`),
  ]);
  const res = await fastify.inject({
    method: 'POST',
    url: '/api/uploads',
    headers: { 'content-type': `multipart/form-data; boundary=${boundary}` },
    payload,
  });
  assert.equal(res.statusCode, 200, res.body);
  const body = res.json();
  assert.deepEqual(
    body.accepted.map((a) => a.fileName),
    ['first.pdf', 'notes.md'],
  );
  assert.deepEqual(body.rejected, [{ fileName: 'huge.pdf', reason: 'larger than 25 MB.' }]);
  assert.deepEqual(
    stored.map((s) => s.body),
    [bigPdf, files[2][1]],
  );
  assert.deepEqual(
    queued.map((q) => q.file.size),
    [bigPdf.length, files[2][1].length],
  );
});
