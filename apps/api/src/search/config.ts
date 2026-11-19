import { ConfigService } from '@nestjs/config';
import { DEFAULT_ANSWER_MODEL } from './llm.client';

const clean = (value?: string) => value?.trim().replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim();

export function readSearchConfig(config: ConfigService) {
  return {
    account: clean(config.get<string>('CLOUDFLARE_ACCOUNT_ID')),
    token: clean(config.get<string>('CLOUDFLARE_API_TOKEN')),
    instance: clean(config.get<string>('AI_SEARCH_INSTANCE')),
    namespace: clean(config.get<string>('AI_SEARCH_NAMESPACE')) || 'default',
  };
}

/** Claude settings for grounded Q&A answers. */
export function readAnswerConfig(config: ConfigService) {
  return {
    apiKey: clean(config.get<string>('ANTHROPIC_API_KEY')),
    model: clean(config.get<string>('ANTHROPIC_MODEL')) || DEFAULT_ANSWER_MODEL,
  };
}

export function isSearchConfigured(config: ConfigService): boolean {
  const { account, token, instance } = readSearchConfig(config);
  return Boolean(account && token && instance);
}
