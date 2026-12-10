import Anthropic from '@anthropic-ai/sdk';
import { plainText, readableMarkdown } from './plain-text';

export const DEFAULT_ANSWER_MODEL = 'claude-opus-5-5';

/** Models that accept the server-side refusal fallback (`fallbacks: "default"`). */
const FALLBACK_MODELS = new Set([
  'claude-fable-5-2',
  'claude-fable-5-1',
  'claude-opus-5-5',
  'claude-opus-5',
  'claude-sonnet-5-5',
]);

/** Models that accept `output_config.effort`; older ones (e.g. Sonnet 4.5, Haiku 4.5) reject it. */
const EFFORT_MODELS = /^claude-(fable|mythos|opus-5|opus-4-[5-8]|sonnet-5|sonnet-4-6|haiku-5)/;

/**
 * Whole budget for one answer. It stays inside the web proxy's 200s wait for
 * Ask (apps/web/src/app/api/[...path]/route.ts), so the browser never gives up
 * on a request that is still running and billing.
 */
const ANSWER_BUDGET_MS = 180_000;

/** A quoted passage shorter than this is replaced by a longer one from the same source. */
const MIN_QUOTE_LENGTH = 40;

export interface SourcePage {
  title: string;
  url: string;
  markdown: string;
}

/** One question of a chat, with the pages attached for it and, for earlier turns, the answer. */
export interface ChatTurn {
  question: string;
  sources: SourcePage[];
  answer?: string;
}

export interface AnswerRequest {
  system: string;
  /** Earlier turns first; the last turn is the question to answer. */
  turns: ChatTurn[];
  /** Stops the answer early, e.g. when the asker has gone; the answer budget applies as well. */
  signal?: AbortSignal;
}

/** Tokens one answer used, as Claude reported them. */
export interface AnswerUsage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export interface Answer {
  /** Answer text with [n] markers; n counts the sources of all turns in order, from 1. */
  text: string;
  /** First passage Claude quoted from each source, keyed by the source's index across all turns. */
  quotes: Map<number, string>;
  usage?: AnswerUsage;
}

type MessagesClient = Pick<Anthropic, 'beta'>;

/** One Anthropic client for the process (its connections are reused), made on first use. */
let shared: { apiKey: string; client: Anthropic } | undefined;

/**
 * Answers questions about whole scraped pages with Claude. Each page is a
 * document with citations enabled, so answers point at exact passages.
 *
 * A chat is replayed append-only: earlier turns keep their pages and answers
 * in the same order, so citation numbers stay stable across the chat and the
 * cached prompt prefix is reused for follow-up questions.
 */
export class ClaudeAnswerClient {
  constructor(
    private readonly client: MessagesClient,
    private readonly model: string = DEFAULT_ANSWER_MODEL,
  ) {}

  static fromApiKey(apiKey: string, model?: string): ClaudeAnswerClient {
    if (shared?.apiKey !== apiKey) shared = { apiKey, client: new Anthropic({ apiKey, maxRetries: 1 }) };
    return new ClaudeAnswerClient(shared.client, model);
  }

  async generate({ system, turns, signal }: AnswerRequest): Promise<Answer> {
    const fallback = FALLBACK_MODELS.has(this.model);
    const messages: Anthropic.Beta.Messages.BetaMessageParam[] = turns.flatMap((turn) => [
      {
        role: 'user' as const,
        content: [
          ...turn.sources.map((source) => ({
            type: 'document' as const,
            // Without image links and link URLs, so quoted passages read as sentences.
            source: {
              type: 'text' as const,
              media_type: 'text/plain' as const,
              data: readableMarkdown(source.markdown) || source.markdown,
            },
            title: source.title,
            context: `URL: ${source.url}`,
            citations: { enabled: true },
          })),
          { type: 'text' as const, text: turn.question },
        ],
      },
      ...(turn.answer === undefined ? [] : [{ role: 'assistant' as const, content: turn.answer }]),
    ]);

    // Streamed: a long answer over ~100k tokens of pages keeps the connection
    // busy instead of hitting a request timeout. One overall budget, no retry.
    const stream = this.client.beta.messages.stream(
      {
        model: this.model,
        max_tokens: 16000,
        ...(EFFORT_MODELS.test(this.model) ? { output_config: { effort: 'medium' as const } } : {}),
        // If a safety classifier declines, the API retries on a suitable model in the same call.
        ...(fallback ? { betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default' as const } : {}),
        // Caches the whole prompt; the next question in the chat reads the pages from cache.
        cache_control: { type: 'ephemeral' },
        system,
        messages,
      },
      {
        signal: signal
          ? AbortSignal.any([signal, AbortSignal.timeout(ANSWER_BUDGET_MS)])
          : AbortSignal.timeout(ANSWER_BUDGET_MS),
      },
    );
    const response = await stream.finalMessage();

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
        // Keep the first quote that reads as a sentence, not a heading or fragment.
        const quote = plainText(citation.cited_text);
        const current = quotes.get(citation.document_index);
        if (quote && (!current || (current.length < MIN_QUOTE_LENGTH && quote.length > current.length))) {
          quotes.set(citation.document_index, quote);
        }
      }
      text += [...cited]
        .sort((a, b) => a - b)
        .map((index) => `[${index + 1}]`)
        .join('');
    }
    text = text.trim();
    if (!text) throw new Error('Claude returned no answer text.');
    if (response.stop_reason === 'max_tokens') {
      text += '\n\n(This answer was cut off because it reached the length limit. Try a narrower question.)';
    }
    const { usage } = response;
    return {
      text,
      quotes,
      usage: usage && {
        inputTokens: usage.input_tokens,
        outputTokens: usage.output_tokens,
        cacheReadTokens: usage.cache_read_input_tokens ?? 0,
        cacheWriteTokens: usage.cache_creation_input_tokens ?? 0,
      },
    };
  }
}
