import { ConfigService } from '@nestjs/config';
import { DEFAULT_ANSWER_MODEL } from './llm.client';

const clean = (value?: string) =>
  value
    ?.trim()
    .replace(/^["'“”‘’]+|["'“”‘’]+$/g, '')
    .trim();

/** Claude settings for grounded Q&A answers. */
export function readAnswerConfig(config: ConfigService) {
  return {
    // The secrets template's placeholder counts as no key.
    apiKey: clean(config.get<string>('ANTHROPIC_API_KEY'))?.replace(/^YOUR_.*/, '') || undefined,
    model: clean(config.get<string>('ANTHROPIC_MODEL')) || DEFAULT_ANSWER_MODEL,
  };
}
