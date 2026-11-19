import { Injectable, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { readStorageConfig, StorageClient } from './storage.client';

/** The API's connection to RustFS, shared by uploads and deletes; undefined when not configured. */
@Injectable()
export class StorageService implements OnModuleDestroy {
  private client?: StorageClient | null;

  constructor(private readonly config: ConfigService) {}

  get(): StorageClient | undefined {
    if (this.client === undefined) {
      const config = readStorageConfig({
        STORAGE_ENDPOINT: this.config.get('STORAGE_ENDPOINT'),
        STORAGE_BUCKET: this.config.get('STORAGE_BUCKET'),
        STORAGE_ACCESS_KEY: this.config.get('STORAGE_ACCESS_KEY'),
        STORAGE_SECRET_KEY: this.config.get('STORAGE_SECRET_KEY'),
      });
      this.client = config ? new StorageClient(config) : null;
    }
    return this.client ?? undefined;
  }

  onModuleDestroy(): void {
    this.client?.close();
  }
}
