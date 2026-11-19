import Anthropic from '@anthropic-ai/sdk';

export const DEFAULT_ANSWER_MODEL = 'claude-opus-5-5';

/** Models that accept the server-side refusal fallback (`fallbacks: "default"`). */
const FALLBACK_MODELS = new Set(['claude-fable-5-2', 'claude-fable-5-1', 'claude-opus-5-5', 'claude-opus-5', 'claude-sonnet-5-5']);

export interface SourcePage {
  title: string;
  url: string;
  markdown: string;
}

export interface AnswerRequest {
  system: string;
  question: string;
  sources: SourcePage[];
}

export interface Answer {
  /** Answer text with [n] markers pointing at `sources[n - 1]`. */
  text: string;
  /** First passage Claude quoted from each source, keyed by source index. */
  quotes: Map<number, string>;
}

type MessagesClient = Pick<Anthropic, 'beta'>;

/**
 * Answers a question from whole scraped pages with Claude. Each page is a
 * document with citations enabled, so the answer points at exact passages.
 */
export class ClaudeAnswerClient {
  constructor(
    private readonly client: MessagesClient,
    private readonly model: string = DEFAULT_ANSWER_MODEL,
  ) {}

  static fromApiKey(apiKey: string, model?: string): ClaudeAnswerClient {
    // Worst case 2 x 90s, inside the web proxy's 200s wait for Ask (apps/web/src/app/api/[...path]/route.ts).
    return new ClaudeAnswerClient(new Anthropic({ apiKey, timeout: 90_000, maxRetries: 1 }), model);
  }

  async generate({ system, question, sources }: AnswerRequest): Promise<Answer> {
    const fallback = FALLBACK_MODELS.has(this.model);
    const response = await this.client.beta.messages.create({
      model: this.model,
      max_tokens: 16000,
      output_config: { effort: 'medium' },
      // If a safety classifier declines, the API retries on a suitable model in the same call.
      ...(fallback ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
      system,
      messages: [{
        role: 'user',
        content: [
          ...sources.map(source => ({
            type: 'document' as const,
            source: { type: 'text' as const, media_type: 'text/plain' as const, data: source.markdown },
            title: source.title,
            context: `URL: ${source.url}`,
            citations: { enabled: true },
          })),
          { type: 'text' as const, text: question },
        ],
      }],
    });

    if (response.stop_reason === 'refusal') {
      throw new Error('Claude declined to answer this question.');
    }

    const quotes = new Map<number, string>();
    let text = '';
    for (const block of response.content) {
      if (block.type !== 'text') continue;
      text += block.text;
      const cited = new Set<number>();
      for (const citation of block.citations ?? []) {
        if (!('document_index' in citation)) continue;
        cited.add(citation.document_index);
        if (!quotes.has(citation.document_index)) quotes.set(citation.document_index, citation.cited_text.trim());
      }
      text += [...cited].sort((a, b) => a - b).map(index => `[${index + 1}]`).join('');
    }
    text = text.trim();
    if (!text) throw new Error('Claude returned no answer text.');
    return { text, quotes };
  }
}
