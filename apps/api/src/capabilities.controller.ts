import { Controller, Get, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SessionGuard } from './auth/session.guard';
import { readAnswerConfig } from './search/config';
import { readStorageConfig } from './storage/storage.client';

export interface Capabilities {
  search: { enabled: boolean; model: string | null };
  /** File uploads need RustFS storage configured for the API. */
  uploads: { enabled: boolean };
}

@Controller('api/capabilities')
@UseGuards(SessionGuard)
export class CapabilitiesController {
  constructor(private readonly config: ConfigService) {}

  @Get()
  get(): Capabilities {
    // Keyword search runs in Postgres and is always on; answers need a Claude model and key.
    const { apiKey, model } = readAnswerConfig(this.config);
    const uploads = Boolean(readStorageConfig({
      STORAGE_ENDPOINT: this.config.get('STORAGE_ENDPOINT'),
      STORAGE_ACCESS_KEY: this.config.get('STORAGE_ACCESS_KEY'),
      STORAGE_SECRET_KEY: this.config.get('STORAGE_SECRET_KEY'),
    }));
    return { search: { enabled: true, model: apiKey ? model : null }, uploads: { enabled: uploads } };
  }
}
