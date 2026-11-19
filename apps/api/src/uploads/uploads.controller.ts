import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  Controller,
  HttpCode,
  HttpStatus,
  Logger,
  OnModuleDestroy,
  Post,
  Req,
  ServiceUnavailableException,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { FastifyRequest } from 'fastify';
import { ApiKeyGuard, AuthRequest } from '../auth/api-key.guard';
import { JobsService } from '../scrape/jobs.service';
import { readStorageConfig, StorageClient } from '../storage/storage.client';
import { detectUploadType, MAX_UPLOAD_BYTES, MAX_UPLOAD_FILES, safeFileName } from './file-types';

export interface UploadAccepted {
  id: string;
  status: string;
  fileName: string;
  statusUrl: string;
}

export interface UploadRejected {
  fileName: string;
  reason: string;
}

const UNSUPPORTED =
  'not a supported document. Upload PDF, Word, Excel, PowerPoint, OpenDocument, RTF, EPUB, text, Markdown or CSV files.';

/** Errors @fastify/multipart raises when a request goes over its limits. */
const hasCode = (error: unknown, code: string) =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === code;

/**
 * File uploads: each file is checked, stored in RustFS and queued as its own
 * job, which the worker converts to Markdown like a scraped page.
 */
@Controller('api/uploads')
@UseGuards(ApiKeyGuard)
export class UploadsController implements OnModuleDestroy {
  private readonly logger = new Logger(UploadsController.name);
  private storage?: StorageClient;

  constructor(
    private readonly jobs: JobsService,
    private readonly config: ConfigService,
  ) {}

  private getStorage(): StorageClient {
    if (this.storage) return this.storage;
    const config = readStorageConfig({
      STORAGE_ENDPOINT: this.config.get('STORAGE_ENDPOINT'),
      STORAGE_BUCKET: this.config.get('STORAGE_BUCKET'),
      STORAGE_ACCESS_KEY: this.config.get('STORAGE_ACCESS_KEY'),
      STORAGE_SECRET_KEY: this.config.get('STORAGE_SECRET_KEY'),
    });
    if (!config) throw new ServiceUnavailableException('File uploads are not set up. Configure STORAGE_* for the API.');
    this.storage = new StorageClient(config);
    return this.storage;
  }

  @Post()
  @HttpCode(HttpStatus.ACCEPTED)
  async upload(@Req() request: AuthRequest & FastifyRequest): Promise<{ accepted: UploadAccepted[]; rejected: UploadRejected[] }> {
    const ownerHeader = request.headers['x-owner-id'];
    const ownerId = request.user?.id ?? (request.isOperator && typeof ownerHeader === 'string' ? ownerHeader.trim() : undefined);
    if (!ownerId) throw new UnauthorizedException('Sign in to upload files.');
    if (!request.isMultipart()) throw new BadRequestException('Send files as multipart/form-data.');
    const storage = this.getStorage();

    const accepted: UploadAccepted[] = [];
    const rejected: UploadRejected[] = [];
    let files = 0;
    try {
      for await (const part of request.parts({ limits: { fileSize: MAX_UPLOAD_BYTES, files: MAX_UPLOAD_FILES, fields: 0 } })) {
        if (part.type !== 'file') continue;
        files++;
        const fileName = safeFileName(part.filename);
        let body: Buffer;
        try {
          body = await part.toBuffer();
        } catch (error) {
          if (!hasCode(error, 'FST_REQ_FILE_TOO_LARGE')) throw error;
          rejected.push({ fileName, reason: `larger than ${MAX_UPLOAD_BYTES / 1024 / 1024} MB.` });
          continue;
        }
        const type = detectUploadType(fileName, body);
        if (!type) {
          rejected.push({ fileName, reason: UNSUPPORTED });
          continue;
        }
        const key = `uploads/${ownerId}/${randomUUID()}/${fileName}`;
        try {
          await storage.put(key, body, type.contentType);
        } catch (error) {
          this.logger.error(`Storing ${key} failed: ${error instanceof Error ? error.message : String(error)}`);
          throw new ServiceUnavailableException('File storage is unavailable. Try again shortly.');
        }
        const job = await this.jobs.enqueueScrape(fileName, 'upload', ownerId, {
          name: fileName, key, size: body.length, type: type.contentType,
        });
        accepted.push({ id: job.id, status: job.status, fileName, statusUrl: `/api/scrape/${job.id}` });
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

  onModuleDestroy(): void {
    this.storage?.close();
  }
}
