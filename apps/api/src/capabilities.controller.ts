import { Controller, Get, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiKeyGuard } from './auth/api-key.guard';
import { isSearchConfigured, readSearchConfig } from './search/config';

export interface Capabilities {
  storage: 'r2' | 's3';
  search: { enabled: boolean; model: string | null };
}

export function storageKind(endpoint?: string): Capabilities['storage'] {
  try {
    return new URL(endpoint ?? '').hostname.endsWith('.r2.cloudflarestorage.com') ? 'r2' : 's3';
  } catch {
    return 's3';
  }
}

@Controller('api/capabilities')
@UseGuards(ApiKeyGuard)
export class CapabilitiesController {
  constructor(private readonly config: ConfigService) {}

  @Get()
  get(): Capabilities {
    const enabled = isSearchConfigured(this.config);
    return {
      storage: storageKind(this.config.get<string>('S3_ENDPOINT')),
      search: { enabled, model: enabled ? readSearchConfig(this.config).model : null },
    };
  }
}
