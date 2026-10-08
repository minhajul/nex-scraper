import { Controller, Get, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiKeyGuard } from './auth/api-key.guard';
import { isSearchConfigured, readSearchConfig } from './search/config';

export interface Capabilities {
  search: { enabled: boolean; model: string | null };
}

@Controller('api/capabilities')
@UseGuards(ApiKeyGuard)
export class CapabilitiesController {
  constructor(private readonly config: ConfigService) {}

  @Get()
  get(): Capabilities {
    const enabled = isSearchConfigured(this.config);
    return { search: { enabled, model: enabled ? readSearchConfig(this.config).model : null } };
  }
}
