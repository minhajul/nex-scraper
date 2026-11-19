import { Controller, Get, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiKeyGuard } from './auth/api-key.guard';
import { readAnswerConfig } from './search/config';

export interface Capabilities {
  search: { enabled: boolean; model: string | null };
}

@Controller('api/capabilities')
@UseGuards(ApiKeyGuard)
export class CapabilitiesController {
  constructor(private readonly config: ConfigService) {}

  @Get()
  get(): Capabilities {
    // Keyword search runs in Postgres and is always on; answers need a Claude model and key.
    const { apiKey, model } = readAnswerConfig(this.config);
    return { search: { enabled: true, model: apiKey ? model : null } };
  }
}
