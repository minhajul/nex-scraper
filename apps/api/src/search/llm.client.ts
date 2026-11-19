import Anthropic from '@anthropic-ai/sdk';

export const DEFAULT_ANSWER_MODEL = 'claude-opus-5-5';

/** Models that accept the server-side refusal fallback (`fallbacks: "default"`). */
const FALLBACK_MODELS = new Set(['claude-fable-5-2', 'claude-fable-5-1', 'claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5']);

export interface AnswerRequest {
  system: string;
  prompt: string;
}

type MessagesClient = Pick<Anthropic, 'beta'>;

/** Writes grounded answers with Claude through the Anthropic Messages API. */
export class ClaudeAnswerClient {
  constructor(
    private readonly client: MessagesClient,
    private readonly model: string = DEFAULT_ANSWER_MODEL,
  ) {}

  static fromApiKey(apiKey: string, model?: string): ClaudeAnswerClient {
    return new ClaudeAnswerClient(new Anthropic({ apiKey, timeout: 120_000, maxRetries: 2 }), model);
  }

  async generate({ system, prompt }: AnswerRequest): Promise<string> {
    const fallback = FALLBACK_MODELS.has(this.model);
    const response = await this.client.beta.messages.create({
      model: this.model,
      max_tokens: 16000,
      output_config: { effort: 'medium' },
      // If a safety classifier declines, the API retries on a suitable model in the same call.
      ...(fallback ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
      system,
      messages: [{ role: 'user', content: prompt }],
    });

    if (response.stop_reason === 'refusal') {
      throw new Error('Claude declined to answer this question.');
    }
    const answer = response.content
      .map(block => (block.type === 'text' ? block.text : ''))
      .join('')
      .trim();
    if (!answer) throw new Error('Claude returned no answer text.');
    return answer;
  }
}
