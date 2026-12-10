import { finished, Readable, Transform, type TransformCallback } from 'node:stream';
import { TextCheck } from './file-types';

/** A multipart file stream; busboy marks it `truncated` when it went over the size limit. */
export type FileStream = Readable & { truncated?: boolean };

export class FileTooLargeError extends Error {}

/** A text file turned out not to be UTF-8 text past its first bytes. */
export class NotTextError extends Error {}

const interrupted = () => new Error('The upload was interrupted.');

/** At least `size` bytes, or all of a shorter file; the file is left paused, the rest unread. */
export function readHead(file: FileStream, size: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let length = 0;
    const settle = (error?: Error) => {
      file.pause();
      file.off('data', onData).off('end', onEnd).off('error', onError).off('close', onClose);
      if (error) reject(error);
      else resolve(Buffer.concat(chunks));
    };
    const onData = (chunk: Buffer) => {
      chunks.push(chunk);
      length += chunk.length;
      if (length >= size) settle();
    };
    const onEnd = () => settle();
    const onError = (error: Error) => settle(error);
    const onClose = () => settle(file.readableEnded ? undefined : interrupted());
    file.on('data', onData).on('end', onEnd).on('error', onError).on('close', onClose);
  });
}

/** The body fails, so the store keeps nothing, when the file is too large or (with `text`) stops being text. */
export function uploadBody(head: Buffer, file: FileStream, text: boolean): { body: Transform; size: () => number } {
  const check = text ? new TextCheck() : undefined;
  let size = 0;
  const body = new Transform({
    transform(chunk: Buffer, _encoding: BufferEncoding, done: TransformCallback) {
      size += chunk.length;
      if (check && !check.push(chunk)) return done(new NotTextError());
      done(null, chunk);
    },
    flush(done: TransformCallback) {
      if (file.truncated) return done(new FileTooLargeError());
      if (check && !check.end()) return done(new NotTextError());
      done();
    },
  });
  // pipe() doesn't pass the source's failure on, and the store would wait forever.
  file.once('error', (error) => body.destroy(error));
  file.once('close', () => {
    if (!file.readableEnded) body.destroy(interrupted());
  });
  body.write(head);
  if (file.readableEnded) body.end();
  else file.pipe(body);
  return { body, size: () => size };
}

/** Drains `file` so the request's next file can be read: destroying it would end the whole multipart request. */
export function discard(file: FileStream, body?: Transform): Promise<void> {
  if (body) {
    file.unpipe(body);
    body.destroy();
  }
  if (file.readableEnded || file.destroyed) return Promise.resolve();
  return new Promise((resolve) => {
    finished(file, () => resolve());
    file.resume();
  });
}
