export interface SearchChunk {
  id: string;
  score: number;
  text: string;
  item: { key: string };
}

export class SearchClient {
  constructor(
    private readonly account: string,
    private readonly instance: string,
    private readonly token: string,
    private readonly namespace = 'default',
    private readonly request: typeof fetch = fetch,
  ) {}

  async search(query: string, ownerId: string, limit = 20): Promise<SearchChunk[]> {
    const path = [this.account, this.namespace, this.instance].map(encodeURIComponent);
    const response = await this.request(
      `https://api.cloudflare.com/client/v4/accounts/${path[0]}/ai-search/namespaces/${path[1]}/instances/${path[2]}/search`,
      {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.token}`, 'Content-Type': 'application/json' },
        signal: AbortSignal.timeout(20_000),
        body: JSON.stringify({
          query,
          ai_search_options: { retrieval: { filters: {
            folder: { $gte: `documents/${ownerId}/`, $lt: `documents/${ownerId}0` },
          } } },
        }),
      },
    );
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      let detail = errText;
      try {
        const parsed = JSON.parse(errText) as { errors?: Array<{ message: string; code?: number }> };
        if (Array.isArray(parsed.errors) && parsed.errors.length > 0) {
          detail = parsed.errors.map(e => e.message).join('; ');
        }
      } catch {}
      throw new Error(`AI Search returned HTTP ${response.status}${detail ? `: ${detail.slice(0, 300)}` : ''}`);
    }
    const body = (await response.json().catch(() => ({}))) as {
      success?: boolean;
      errors?: Array<{ message: string }>;
      result?: { chunks?: unknown };
    };
    if (body.success !== true) {
      const detail = Array.isArray(body.errors) && body.errors.length > 0
        ? body.errors.map(e => e.message).join('; ')
        : 'invalid response';
      throw new Error(`AI Search failed: ${detail}`);
    }
    if (!Array.isArray(body.result?.chunks)) {
      throw new Error('AI Search response missing chunks');
    }
    return body.result.chunks.filter((chunk): chunk is SearchChunk =>
      typeof chunk?.id === 'string' && typeof chunk?.text === 'string' &&
      typeof chunk?.score === 'number' && Number.isFinite(chunk.score) &&
      typeof chunk?.item?.key === 'string',
    ).slice(0, limit);
  }
}
