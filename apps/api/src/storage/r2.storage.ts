import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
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

export class R2Storage {
  private readonly s3: S3Client;
  private readonly bucket: string;

  constructor(options: R2StorageOptions) {
    this.bucket = options.bucket;
    this.s3 = new S3Client({
      region: 'auto',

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
    metadata?: Record<string, string>,
  ): Promise<StoredObject> {
    try {
      await this.s3.send(
        new PutObjectCommand({
          Bucket: this.bucket,
          Key: key,
          Body: content,
          ContentType: contentType,
          Metadata: metadata,
        }),
        { abortSignal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS) },
      );
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new Error(`Object storage upload failed: ${reason}`);
    }
    return { bucket: this.bucket, key, sizeBytes: Buffer.byteLength(content, 'utf8') };
  }

  async getText(bucket: string, key: string): Promise<string> {
    const response = await this.s3.send(
      new GetObjectCommand({ Bucket: bucket, Key: key }),
      { abortSignal: AbortSignal.timeout(UPLOAD_TIMEOUT_MS) },
    );
    if (!response.Body) throw new Error('Stored object has no content');
    return response.Body.transformToString('utf8');
  }

  close(): void {
    this.s3.destroy();
  }
}
