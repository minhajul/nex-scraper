/** Largest file accepted, in bytes. */
export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

/** Most files in one upload request. */
export const MAX_UPLOAD_FILES = 10;

/**
 * Bytes read from the start of a file before it is stored, to judge its type.
 * Document signatures fit in the first 8 bytes; text is checked here and then
 * through to its end while it is stored (see TextCheck).
 */
export const SNIFF_BYTES = 4096;

export interface UploadType {
  /** Lowercase extension, without the dot. */
  extension: string;
  contentType: string;
  /** Plain text is stored as Markdown as-is; documents are converted. */
  text: boolean;
}

const OFFICE_ZIP: Record<string, string> = {
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
  epub: 'application/epub+zip',
};

const OFFICE_OLE: Record<string, string> = {
  doc: 'application/msword',
  xls: 'application/vnd.ms-excel',
  ppt: 'application/vnd.ms-powerpoint',
};

const TEXT: Record<string, string> = {
  txt: 'text/plain; charset=utf-8',
  md: 'text/markdown; charset=utf-8',
  markdown: 'text/markdown; charset=utf-8',
  csv: 'text/csv; charset=utf-8',
};

/** Extensions accepted, for the file picker. */
export const UPLOAD_EXTENSIONS = [
  'pdf',
  'rtf',
  ...Object.keys(OFFICE_ZIP),
  ...Object.keys(OFFICE_OLE),
  ...Object.keys(TEXT),
];

const startsWith = (body: Buffer, bytes: number[]) => bytes.every((byte, i) => body[i] === byte);

export function extensionOf(fileName: string): string {
  const match = /\.([a-z0-9]{1,10})$/i.exec(fileName);
  return match ? match[1].toLowerCase() : '';
}

/**
 * The file's type, judged from its content and checked against its extension,
 * or undefined when it isn't a supported document. A renamed file (say, an
 * executable called report.pdf) is refused.
 *
 * `body` may be only the start of the file (`complete` false): text is then
 * judged on that part, and the rest must pass a TextCheck as it streams.
 */
export function detectUploadType(fileName: string, body: Buffer, complete = true): UploadType | undefined {
  const extension = extensionOf(fileName);
  if (!body.length) return undefined;
  if (extension === 'pdf') {
    return startsWith(body, [0x25, 0x50, 0x44, 0x46, 0x2d])
      ? { extension, contentType: 'application/pdf', text: false }
      : undefined;
  }
  if (extension === 'rtf') {
    return body.subarray(0, 5).toString('latin1') === '{\\rtf'
      ? { extension, contentType: 'application/rtf', text: false }
      : undefined;
  }
  if (OFFICE_ZIP[extension]) {
    return startsWith(body, [0x50, 0x4b, 0x03, 0x04])
      ? { extension, contentType: OFFICE_ZIP[extension], text: false }
      : undefined;
  }
  if (OFFICE_OLE[extension]) {
    return startsWith(body, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])
      ? { extension, contentType: OFFICE_OLE[extension], text: false }
      : undefined;
  }
  if (TEXT[extension]) {
    const check = new TextCheck();
    if (!check.push(body) || (complete && !check.end())) return undefined;
    return { extension, contentType: TEXT[extension], text: true };
  }
  return undefined;
}

/**
 * Checks text piece by piece: it must be UTF-8 without NUL bytes, which binary
 * files almost always contain. A character split between pieces is fine.
 */
export class TextCheck {
  private readonly decoder = new TextDecoder('utf-8', { fatal: true });

  /** False once the text so far isn't valid. */
  push(chunk: Buffer): boolean {
    if (chunk.includes(0)) return false;
    try {
      this.decoder.decode(chunk, { stream: true });
      return true;
    } catch {
      return false;
    }
  }

  /** False if the text ends in the middle of a character. */
  end(): boolean {
    try {
      this.decoder.decode();
      return true;
    } catch {
      return false;
    }
  }
}

/** A file name safe for an object key and display: no path, no control characters. */
export function safeFileName(fileName: string): string {
  const base = fileName.split(/[\\/]/).pop() ?? '';
  const cleaned = base
    // biome-ignore lint/suspicious/noControlCharactersInRegex: file names must not carry control characters.
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
  return cleaned || 'file';
}
