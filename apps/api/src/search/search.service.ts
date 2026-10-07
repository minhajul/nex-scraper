import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JobsService } from '../scrape/jobs.service';
import { SearchDocument } from '../jobs/repository';
import { SearchClient } from './search.client';

export interface SearchResultItem {
  id: string;
  score: number;
  text: string;
  jobId: string;
  title: string;
  url: string;
}

export interface SearchResponse {
  query: string;
  results: SearchResultItem[];
}

@Injectable()
export class SearchService {
  private readonly logger = new Logger(SearchService.name);
  constructor(private readonly config: ConfigService, private readonly jobs: JobsService) {}

  async search(query: string, ownerId: string, limit = 20): Promise<SearchResponse> {
    const clean = (val?: string) => val?.trim().replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim();
    const account = clean(this.config.get<string>('CLOUDFLARE_ACCOUNT_ID'));
    const instance = clean(this.config.get<string>('AI_SEARCH_INSTANCE'));
    const token = clean(this.config.get<string>('CLOUDFLARE_API_TOKEN'));
    if (!account || !instance || !token) {
      throw new ServiceUnavailableException('Search is not configured yet. Connect Cloudflare AI Search to your R2 bucket to enable it.');
    }
    try {
      const chunks = await new SearchClient(account, instance, token,
        this.config.get<string>('AI_SEARCH_NAMESPACE') ?? 'default').search(query, ownerId, limit);
      const keys = chunks.map(chunk => chunk.item.key);
      const rows = await this.jobs.pool.query<{ id: string; document: SearchDocument }>(
        `SELECT j.id, d AS document FROM jobs j CROSS JOIN LATERAL jsonb_array_elements(j.documents) d
         WHERE j.owner_id = $1 AND j.status = 'completed' AND d->>'key' = ANY($2::text[])`,
        [ownerId, keys],
      );
      const documents = new Map(rows.rows.map(row => [row.document.key, row]));
      return {
        query,
        results: chunks.flatMap(chunk => {
          const row = documents.get(chunk.item.key);
          return row ? [{ id: chunk.id, score: chunk.score, text: chunk.text,
            jobId: row.id, title: row.document.title, url: row.document.url }] : [];
        }).slice(0, limit),
      };
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Search failed';
      this.logger.error(`Search failed: ${detail}`);
      throw new ServiceUnavailableException(detail);
    }
  }
}
