import type { Readable } from 'node:stream';
import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

/** Generous: a file streams in at the uploader's speed, and 25 MB can be slow to arrive. */
const PUT_TIMEOUT_MS = 10 * 60_000;

export interface StorageConfig {
  endpoint: string;
  bucket: string;
  accessKey: string;
  secretKey: string;
}

const clean = (value?: string) =>
  value
    ?.trim()
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
    .trim() || undefined;

export function readStorageConfig(env: Record<string, unknown>): StorageConfig | undefined {
  const get = (key: string) => clean(typeof env[key] === 'string' ? (env[key] as string) : undefined);
  const endpoint = get('STORAGE_ENDPOINT');
  const accessKey = get('STORAGE_ACCESS_KEY');
  const secretKey = get('STORAGE_SECRET_KEY');
  if (!endpoint || !accessKey || !secretKey) return undefined;
  return {
    endpoint: endpoint.replace(/\/+$/, ''),
    bucket: get('STORAGE_BUCKET') ?? 'nex-uploads',
    accessKey,
    secretKey,
  };
}

export class StorageClient {
  private readonly s3: S3Client;
  private bucketReady?: Promise<void>;

  constructor(private readonly config: StorageConfig) {
    this.s3 = new S3Client({
      endpoint: config.endpoint,
      region: 'us-east-1',
      forcePathStyle: true,
      credentials: { accessKeyId: config.accessKey, secretAccessKey: config.secretKey },
      maxAttempts: 2,
    });
  }

  private ensureBucket(): Promise<void> {
    this.bucketReady ??= this.s3
      .send(new HeadBucketCommand({ Bucket: this.config.bucket }))
      .then(() => undefined)
      .catch(() => this.s3.send(new CreateBucketCommand({ Bucket: this.config.bucket })).then(() => undefined))
      .catch((error: unknown) => {
        this.bucketReady = undefined;
        throw error;
      });
    return this.bucketReady;
  }

  /** Buffers at most one 5 MB part at a time; if the body fails, nothing is left stored. */
  async put(key: string, body: Readable | Buffer, contentType: string): Promise<void> {
    await this.ensureBucket();
    const upload = new Upload({
      client: this.s3,
      params: { Bucket: this.config.bucket, Key: key, Body: body, ContentType: contentType },
      queueSize: 1,
      leavePartsOnError: false,
    });
    const timer = setTimeout(() => void upload.abort(), PUT_TIMEOUT_MS);
    try {
      await upload.done();
    } finally {
      clearTimeout(timer);
    }
  }

  async getText(key: string): Promise<string> {
    const response = await this.s3.send(new GetObjectCommand({ Bucket: this.config.bucket, Key: key }), {
      abortSignal: AbortSignal.timeout(60_000),
    });
    return (await response.Body?.transformToString('utf-8')) ?? '';
  }

  async delete(key: string): Promise<void> {
    await this.s3.send(new DeleteObjectCommand({ Bucket: this.config.bucket, Key: key }), {
      abortSignal: AbortSignal.timeout(30_000),
    });
  }

  signedGetUrl(key: string, expiresInSeconds = 600): Promise<string> {
    return getSignedUrl(this.s3, new GetObjectCommand({ Bucket: this.config.bucket, Key: key }), {
      expiresIn: expiresInSeconds,
    });
  }

  close(): void {
    this.s3.destroy();
  }
}
