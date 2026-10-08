import { ConfigService } from '@nestjs/config';

export const DEFAULT_AI_MODEL = '@cf/meta/llama-3.1-8b-instruct';

const clean = (value?: string) => value?.trim().replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim();

export function readSearchConfig(config: ConfigService) {
  return {
    account: clean(config.get<string>('CLOUDFLARE_ACCOUNT_ID')),
    token: clean(config.get<string>('CLOUDFLARE_API_TOKEN')),
    instance: clean(config.get<string>('AI_SEARCH_INSTANCE')),
    namespace: clean(config.get<string>('AI_SEARCH_NAMESPACE')) || 'default',
    model: clean(config.get<string>('CLOUDFLARE_AI_MODEL')) || DEFAULT_AI_MODEL,
  };
}

export function isSearchConfigured(config: ConfigService): boolean {
  const { account, token, instance } = readSearchConfig(config);
  return Boolean(account && token && instance);
}
