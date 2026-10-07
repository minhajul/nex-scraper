import { PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { UPLOAD_TIMEOUT_MS } from '../jobs/policy';

export interface R2StorageOptions {
  endpoint: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
}

export interface StoredObject {
  bucket: string;
  key: string;
  sizeBytes: number;
}

/**
 * S3-compatible storage client pointed at Cloudflare R2.
 *
 * region must be "auto" and forcePathStyle must be true for R2 (the same
 * settings also make local MinIO/s3rver testing work). Used by the worker
 * entrypoint only.
 */
export class R2Storage {
  private readonly s3: S3Client;
  private readonly bucket: string;

  constructor(options: R2StorageOptions) {
    this.bucket = options.bucket;
    this.s3 = new S3Client({
      region: 'auto',
      // One bounded attempt; clients resubmit failed jobs in this POC.
      maxAttempts: 1,
      endpoint: options.endpoint,
      forcePathStyle: true,
      credentials: {
        accessKeyId: options.accessKeyId,
        secretAccessKey: options.secretAccessKey,
      },
    });
  }

  async putText(
    key: string,
    content: string,
    contentType = 'text/markdown; charset=utf-8',
  ): Promise<StoredObject> {
    try {
      await this.s3.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: key,
          Body: content,
          ContentType: contentType,
        }),
        { abortSignal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS) },
      );
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`Object storage upload failed: ${reason}`);
    }
    return { bucket: this.bucket, key, sizeBytes: Buffer.byteLength(content, 'utf8') };
  }
}
