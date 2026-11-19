import Anthropic from '@anthropic-ai/sdk';
import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MatchedPage, SearchService } from './search.service';
import { ClaudeAnswerClient } from './llm.client';
import { readAnswerConfig } from './config';

export interface AskCitation {
  id: string;
  jobId: string;
  title: string;
  url: string;
  text: string;
}

export interface AskResponse {
  question: string;
  answer: string;
  citations: AskCitation[];
}

const SYSTEM_PROMPT = `You answer questions about web pages the user has scraped. The pages are attached as documents.
Answer only from those documents. If they do not contain the answer, say so plainly instead of guessing.
Keep answers concise and well organized, and cite the passages you rely on.`;

/**
 * Most page text sent with one question, in UTF-8 bytes: about 75-100k tokens
 * for English, and about 100k for CJK text, where a character is 3 bytes and
 * roughly one token.
 */
const MAX_SOURCE_BYTES = 300_000;

/**
 * Pages in relevance order until the byte budget is used. A first page larger
 * than the budget is shortened, and the cut is marked in its text.
 */
function withinBudget(pages: MatchedPage[]): MatchedPage[] {
  const chosen: MatchedPage[] = [];
  let used = 0;
  for (const page of pages) {
    const size = Buffer.byteLength(page.markdown, 'utf8');
    if (used + size <= MAX_SOURCE_BYTES) {
      chosen.push(page);
      used += size;
    } else if (!chosen.length) {
      const kept = Buffer.from(page.markdown, 'utf8').subarray(0, MAX_SOURCE_BYTES).toString('utf8').replace(/\uFFFD$/, '');
      const omitted = page.markdown.length - kept.length;
      chosen.push({ ...page, markdown: `${kept}\n\n[The rest of this page, ${omitted} characters, was left out because it is too long.]` });
      break;
    }
  }
  return chosen;
}

@Injectable()
export class AskService {
  private readonly logger = new Logger(AskService.name);

  constructor(
    private readonly config: ConfigService,
    private readonly searchService: SearchService,
  ) {}

  async ask(question: string, ownerId: string, topK = 5): Promise<AskResponse> {
    const { apiKey, model } = readAnswerConfig(this.config);

    if (!apiKey) {
      throw new ServiceUnavailableException('AI Q&A is not configured yet. Set ANTHROPIC_API_KEY to enable it.');
    }

    const pages = withinBudget(await this.searchService.matchPages(question, ownerId, topK));
    if (!pages.length) {
      return {
        question,
        answer: "I couldn't find anything in your scraped pages that matches this question. Try different words, or scrape a page that covers it.",
        citations: [],
      };
    }

    try {
      const answer = await ClaudeAnswerClient.fromApiKey(apiKey, model).generate({ system: SYSTEM_PROMPT, question, sources: pages });
      const citations: AskCitation[] = pages.map((page, index) => ({
        id: page.id, jobId: page.jobId, title: page.title, url: page.url,
        text: answer.quotes.get(index) ?? page.text,
      }));
      return { question, answer: answer.text, citations };
    } catch (error) {
      const detail = describeError(error);
      this.logger.error(`AI Q&A generation failed: ${detail}`);
      throw new ServiceUnavailableException(detail);
    }
  }
}

function describeError(error: unknown): string {
  if (error instanceof Anthropic.AuthenticationError) return 'The Anthropic API key was rejected. Check ANTHROPIC_API_KEY.';
  if (error instanceof Anthropic.RateLimitError) return 'Claude is rate limited right now. Try again shortly.';
  if (error instanceof Anthropic.APIError) return `Claude API error${error.status ? ` ${error.status}` : ''}: ${error.message}`;
  return error instanceof Error ? error.message : 'AI generation failed';
}
