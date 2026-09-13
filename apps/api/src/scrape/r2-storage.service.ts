import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { HttpException, HttpStatus } from '@nestjs/common';
import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

export interface StoredObject {
  bucket: string;
  key: string;
  sizeBytes: number;
}

/**
 * S3-compatible storage client pointed at Cloudflare R2.
 *
 * region must be "auto" and forcePathStyle must be true for R2 (the same
 * settings also make local MinIO testing work).
 */
@Injectable()
export class R2StorageService implements OnModuleInit {
  private readonly logger = new Logger(R2StorageService.name);
  private s3!: S3Client;
  private bucket!: string;

  constructor(private readonly config: ConfigService) {}

  onModuleInit(): void {
    this.bucket = this.config.getOrThrow<string>('S3_BUCKET_NAME');
    this.s3 = new S3Client({
      region: 'auto',
      endpoint: this.config.getOrThrow<string>('S3_ENDPOINT'),
      forcePathStyle: true,
      credentials: {
        accessKeyId: this.config.getOrThrow<string>('S3_ACCESS_KEY_ID'),
        secretAccessKey: this.config.getOrThrow<string>('S3_SECRET_ACCESS_KEY'),
      },
    });
    this.logger.log(`R2 storage ready — bucket "${this.bucket}" @ ${this.config.get<string>('S3_ENDPOINT')}`);
  }

  async putText(key: string, content: string, contentType = 'text/markdown; charset=utf-8'): Promise<StoredObject> {
    try {
      await this.s3.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: key,
          Body: content,
          ContentType: contentType,
        }),
      );
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      this.logger.error(`Failed to upload ${key} to R2: ${reason}`);
      throw new HttpException(
        `Object storage upload failed: ${reason}`,
        HttpStatus.BAD_GATEWAY,
      );
    }
    return { bucket: this.bucket, key, sizeBytes: Buffer.byteLength(content, 'utf8') };
  }
}
