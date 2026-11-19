import Anthropic from '@anthropic-ai/sdk';
import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SearchService } from './search.service';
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

    const searchRes = await this.searchService.search(question, ownerId, topK);
    const citations: AskCitation[] = searchRes.results.slice(0, topK).map((r) => ({
      id: r.id,
      jobId: r.jobId,
      title: r.title,
      url: r.url,
      text: r.text,
    }));

    if (!citations.length) {
      return {
        question,
        answer: "I couldn't find any relevant passages in your saved documents to answer this question. Make sure your scrapes have completed and indexed.",
        citations: [],
      };
    }

    const systemPrompt = `You are an AI research assistant answering questions using ONLY the provided references from web documents.
Instructions:
- Base your answers strictly on the provided references.
- Always include citations in brackets like [1], [2] when referencing information from a source.
- If the sources do not provide sufficient information, state that clearly.
- Be concise, direct, and well-structured.`;

    const context = citations
      .map((c, i) => `[Source ${i + 1}] Title: ${c.title}\nURL: ${c.url}\nContent:\n${c.text}`)
      .join('\n\n---\n\n');

    const prompt = `Sources:\n${context}\n\nQuestion: ${question}`;

    try {
      const answer = await ClaudeAnswerClient.fromApiKey(apiKey, model).generate({ system: systemPrompt, prompt });
      return { question, answer, citations };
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
