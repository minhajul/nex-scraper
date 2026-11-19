import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { JobsService } from '../scrape/jobs.service';
import { plainText } from './plain-text';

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

export interface MatchedPage extends SearchResultItem {
  markdown: string;
}

/**
 * Words of the query, stemmed and without stop words, joined with OR so a page
 * matching some of them still ranks. Pages store an English tsvector; words in
 * other scripts pass through unchanged.
 */
// Snippets (ts_headline) read only the first 150k characters, the part that is
// indexed, so a query stays fast on multi-megabyte pages.
const QUERY_SQL = `(SELECT to_tsquery('simple', string_agg(quote_literal(lexeme), ' | '))
  FROM unnest(to_tsvector('english', $2)))`;

/**
 * Best-matching pages of the owner's completed jobs, most relevant first,
 * leaving out the page ids in $4. The score is scaled to 0-1 (rank / (rank + 1))
 * after dividing by the page length's logarithm.
 */
const MATCH_SQL = `
  SELECT p.id::text, p.job_id, p.title, p.url, p.markdown,
         ts_rank_cd(p.search, q.query, 1 | 32) AS score, q.query
  FROM pages p
  JOIN jobs j ON j.id = p.job_id AND j.status = 'completed'
  CROSS JOIN ${QUERY_SQL} AS q(query)
  WHERE p.owner_id = $1 AND p.search @@ q.query AND NOT (p.id::text = ANY($4::text[]))
  ORDER BY score DESC, p.id DESC
  LIMIT $3`;

@Injectable()
export class SearchService {
  private readonly logger = new Logger(SearchService.name);
  constructor(private readonly jobs: JobsService) {}

  async search(query: string, ownerId: string, limit = 20): Promise<SearchResponse> {
    const rows = await this.run(
      `SELECT m.id, m.job_id, m.title, m.url, m.score,
              ts_headline('english', left(m.markdown, 150000), m.query, 'MaxFragments=2, MinWords=15, MaxWords=40, StartSel="", StopSel=""') AS text
       FROM (${MATCH_SQL}) m ORDER BY m.score DESC, m.id::bigint DESC`,
      [ownerId, query, limit, []],
    );
    return { query, results: rows.map(row => toItem(row, row.text)) };
  }

  /** Full Markdown of the best-matching pages, for answering questions. */
  async matchPages(query: string, ownerId: string, limit: number, excludeIds: string[] = []): Promise<MatchedPage[]> {
    const rows = await this.run(
      `SELECT m.*, ts_headline('english', left(m.markdown, 150000), m.query, 'MaxFragments=1, MinWords=15, MaxWords=35, StartSel="", StopSel=""') AS text
       FROM (${MATCH_SQL}) m ORDER BY m.score DESC, m.id::bigint DESC`,
      [ownerId, query, limit, excludeIds],
    );
    return rows.map(row => ({ ...toItem(row, row.text), markdown: row.markdown as string }));
  }

  /**
   * Every page of one of the owner's completed jobs (up to `limit`), leaving
   * out `excludeIds`. Pages matching the query come first, the rest follow in
   * crawl order, so a chat about one scrape sees all of it when it fits.
   */
  async jobPages(query: string, ownerId: string, jobId: string, limit: number, excludeIds: string[] = []): Promise<MatchedPage[]> {
    const rows = await this.run(
      `SELECT p.id::text, p.job_id, p.title, p.url, p.markdown,
              COALESCE(ts_rank_cd(p.search, q.query, 1 | 32), 0) AS score,
              CASE WHEN p.search @@ q.query
                THEN ts_headline('english', left(p.markdown, 150000), q.query, 'MaxFragments=1, MinWords=15, MaxWords=35, StartSel="", StopSel=""')
                ELSE left(p.markdown, 300) END AS text
       FROM pages p
       JOIN jobs j ON j.id = p.job_id AND j.status = 'completed'
       CROSS JOIN ${QUERY_SQL} AS q(query)
       WHERE p.owner_id = $1 AND p.job_id = $3 AND NOT (p.id::text = ANY($5::text[]))
       ORDER BY score DESC, p.position
       LIMIT $4`,
      [ownerId, query, jobId, limit, excludeIds],
    );
    return rows.map(row => ({ ...toItem(row, row.text), markdown: row.markdown as string }));
  }

  /** The owner's pages with these ids, in the order given; unknown ids are skipped. */
  async pagesById(ownerId: string, ids: string[]): Promise<MatchedPage[]> {
    if (!ids.length) return [];
    const rows = await this.run(
      `SELECT p.id::text, p.job_id, p.title, p.url, p.markdown, 0 AS score, left(p.markdown, 300) AS text
       FROM pages p WHERE p.owner_id = $1 AND p.id::text = ANY($2::text[])`,
      [ownerId, ids],
    );
    const byId = new Map(rows.map(row => [row.id as string, { ...toItem(row, row.text), markdown: row.markdown as string }]));
    return ids.flatMap(id => byId.get(id) ?? []);
  }

  private async run(sql: string, params: unknown[]): Promise<Record<string, unknown>[]> {
    try {
      return (await this.jobs.pool.query(sql, params)).rows;
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Search failed';
      this.logger.error(`Search failed: ${detail}`);
      throw new ServiceUnavailableException('Search is unavailable right now. Try again shortly.');
    }
  }
}

function toItem(row: Record<string, unknown>, text: unknown): SearchResultItem {
  return {
    id: row.id as string,
    score: Number(row.score),
    // Snippets are cut from Markdown; show them as readable text.
    text: typeof text === 'string' ? plainText(text) : '',
    jobId: row.job_id as string,
    title: row.title as string,
    url: row.url as string,
  };
}
