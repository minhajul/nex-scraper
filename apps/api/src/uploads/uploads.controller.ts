import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Controller,
  HttpCode,
  HttpException,
  HttpStatus,
  Logger,
  Post,
  Req,
  ServiceUnavailableException,
  UseGuards,
} from '@nestjs/common';
import type { UploadAccepted, UploadRejected, UploadResponse } from '@nex/shared';
import type { FastifyRequest } from 'fastify';
import { AuthRequest, SessionGuard } from '../auth/session.guard';
import { MAX_ACTIVE_JOBS_PER_USER } from '../jobs/policy';
import { errorMessage } from '../logger';
import { JobsService, tooManyWaiting } from '../scrape/jobs.service';
import type { StorageClient } from '../storage/storage.client';
import { StorageService } from '../storage/storage.service';
import { detectUploadType, MAX_UPLOAD_BYTES, MAX_UPLOAD_FILES, SNIFF_BYTES, safeFileName } from './file-types';
import { discard, FileStream, FileTooLargeError, NotTextError, readHead, uploadBody } from './upload-stream';

const TOO_LARGE = `larger than ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.`;
const UNSUPPORTED =
  'not a supported document. Upload PDF, Word, Excel, PowerPoint, OpenDocument, RTF, EPUB, text, Markdown or CSV files.';
const STORAGE_FAILED = 'file storage is unavailable right now. Try again shortly.';
const QUEUE_FAILED = 'it could not be queued. Try again shortly.';

/** A file of the upload that was refused; its message is the reason shown to the user. */
class Rejected extends Error {}

/** Errors @fastify/multipart raises when a request goes over its limits. */
const hasCode = (error: unknown, code: string) =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === code;

/**
 * File uploads: each file is checked, stored in RustFS and queued as its own
 * job, which the worker converts to Markdown like a scraped page. A file that
 * fails is reported in `rejected`; the others still go through.
 */
@Controller('api/uploads')
@UseGuards(SessionGuard)
export class UploadsController {
  private readonly logger = new Logger(UploadsController.name);

  constructor(
    private readonly jobs: JobsService,
    private readonly storageService: StorageService,
  ) {}

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  async upload(@Req() request: AuthRequest & FastifyRequest): Promise<UploadResponse> {
    const ownerId = request.user.id;
    if (!request.isMultipart()) throw new BadRequestException('Send files as multipart/form-data.');
    const storage = this.storageService.get();
    if (!storage)
      throw new ServiceUnavailableException('File uploads are not set up. Configure STORAGE_* for the API.');

    const accepted: UploadAccepted[] = [];
    const rejected: UploadRejected[] = [];
    // Each file is a job, so it counts toward the user's waiting jobs: counted once here,
    // and each accepted file takes one of the places left.
    let waiting = await this.jobs.countActiveJobs(ownerId);
    let files = 0;
    try {
      for await (const part of request.files({
        limits: { fileSize: MAX_UPLOAD_BYTES, files: MAX_UPLOAD_FILES, fields: 0 },
        // A file over the limit is cut short and marked truncated, which store() checks;
        // throwing instead would fail every file after it.
        throwFileSizeLimit: false,
      })) {
        files++;
        const fileName = safeFileName(part.filename);
        try {
          accepted.push(await this.accept(storage, ownerId, fileName, part.file, waiting));
          waiting++;
        } catch (error) {
          if (!(error instanceof Rejected)) throw error;
          rejected.push({ fileName, reason: error.message });
        }
      }
    } catch (error) {
      if (hasCode(error, 'FST_FILES_LIMIT')) {
        rejected.push({ fileName: '(more files)', reason: `only ${MAX_UPLOAD_FILES} files can be uploaded at once.` });
      } else if (hasCode(error, 'FST_INVALID_MULTIPART_CONTENT_TYPE') || hasCode(error, 'FST_PARTS_LIMIT')) {
        throw new BadRequestException('The upload could not be read. Send files as multipart/form-data.');
      } else {
        throw error;
      }
    }
    if (!files) throw new BadRequestException('Choose at least one file to upload.');
    return { accepted, rejected };
  }

  /**
   * Takes one file of the request: checks there is room for another waiting job,
   * stores the file and queues its job. Throws Rejected, with the reason for the
   * user, at whichever step it fails; the file has then been read to its end, so
   * the request's next file can still be read.
   */
  private async accept(
    storage: StorageClient,
    ownerId: string,
    fileName: string,
    file: FileStream,
    waiting: number,
  ): Promise<UploadAccepted> {
    if (waiting >= MAX_ACTIVE_JOBS_PER_USER) {
      await discard(file);
      throw new Rejected(tooManyWaiting(waiting));
    }
    const key = `uploads/${ownerId}/${randomUUID()}/${fileName}`;
    const stored = await this.store(storage, key, fileName, file);
    try {
      const job = await this.jobs.enqueueScrape(fileName, 'upload', ownerId, { name: fileName, key, ...stored });
      return { id: job.id, status: job.status, fileName, statusUrl: `/api/scrape/${job.id}` };
    } catch (error) {
      this.logger.error(`Queuing ${key} failed: ${errorMessage(error)}`);
      // Nothing will ever convert or delete the file now.
      await storage
        .delete(key)
        .catch((deleteError: unknown) => this.logger.warn(`Deleting ${key} failed: ${errorMessage(deleteError)}`));
      throw new Rejected(error instanceof HttpException ? error.message : QUEUE_FAILED);
    }
  }

  /**
   * Judges a file's type from its first bytes, then streams it into storage,
   * so a file is never held whole in memory. A file that can't be stored is
   * read to its end and dropped (Rejected), so the request's next file still can be.
   */
  private async store(
    storage: StorageClient,
    key: string,
    fileName: string,
    file: FileStream,
  ): Promise<{ size: number; type: string }> {
    const head = await readHead(file, SNIFF_BYTES);
    const type = detectUploadType(fileName, head, file.readableEnded);
    if (!type) {
      await discard(file);
      throw new Rejected(file.truncated ? TOO_LARGE : UNSUPPORTED);
    }
    const { body, size } = uploadBody(head, file, type.text);
    try {
      await storage.put(key, body, type.contentType);
      return { size: size(), type: type.contentType };
    } catch (error) {
      await discard(file, body);
      if (error instanceof FileTooLargeError) throw new Rejected(TOO_LARGE);
      if (error instanceof NotTextError) throw new Rejected(UNSUPPORTED);
      this.logger.error(`Storing ${key} failed: ${errorMessage(error)}`);
      throw new Rejected(STORAGE_FAILED);
    }
  }
}
