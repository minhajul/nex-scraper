import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { SearchService } from './search.service';
import { WorkersAiClient, AiSearchChatClient } from './llm.client';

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
    const clean = (val?: string) => val?.trim().replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim();
    const account = clean(this.config.get<string>('CLOUDFLARE_ACCOUNT_ID'));
    const token = clean(this.config.get<string>('CLOUDFLARE_API_TOKEN'));
    const model = clean(this.config.get<string>('CLOUDFLARE_AI_MODEL')) || '@cf/meta/llama-3.1-8b-instruct';
    const instance = clean(this.config.get<string>('AI_SEARCH_INSTANCE'));
    const namespace = clean(this.config.get<string>('AI_SEARCH_NAMESPACE')) || 'default';

    if (!account || !token) {
      throw new ServiceUnavailableException(
        'AI Q&A is not configured yet. Set CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN to enable it.',
      );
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

    const userPrompt = `Sources:\n${context}\n\nQuestion: ${question}\n\nAnswer:`;

    const messages = [
      { role: 'system' as const, content: systemPrompt },
      { role: 'user' as const, content: userPrompt },
    ];

    try {
      let answer: string;

      // 1. Try AI Search native chat completions first if instance is available (shares AI Search token)
      if (instance) {
        try {
          const chatClient = new AiSearchChatClient(account, instance, token, namespace);
          answer = await chatClient.generate(messages);
        } catch (chatErr) {
          this.logger.warn(`AI Search native chat failed, falling back to Workers AI: ${(chatErr as Error).message}`);
          const client = new WorkersAiClient(account, token, model);
          answer = await client.generate(messages);
        }
      } else {
        const client = new WorkersAiClient(account, token, model);
        answer = await client.generate(messages);
      }

      return {
        question,
        answer,
        citations,
      };
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'AI generation failed';
      this.logger.error(`AI Q&A generation failed: ${detail}`);
      throw new ServiceUnavailableException(detail);
    }
  }
}
