import { ConfigService } from '@nestjs/config';
import { DEFAULT_ANSWER_MODEL } from './llm.client';

const clean = (value?: string) => value?.trim().replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim();

/** Claude settings for grounded Q&A answers. */
export function readAnswerConfig(config: ConfigService) {
  return {
    apiKey: clean(config.get<string>('ANTHROPIC_API_KEY')),
    model: clean(config.get<string>('ANTHROPIC_MODEL')) || DEFAULT_ANSWER_MODEL,
  };
}
