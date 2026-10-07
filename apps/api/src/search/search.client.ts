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
    if (!response.ok) throw new Error(`AI Search returned HTTP ${response.status}`);
    const body = await response.json() as { success?: boolean; result?: { chunks?: unknown } };
    if (body.success !== true || !Array.isArray(body.result?.chunks)) {
      throw new Error('AI Search returned an invalid response');
    }
    return body.result.chunks.filter((chunk): chunk is SearchChunk =>
      typeof chunk?.id === 'string' && typeof chunk?.text === 'string' &&
      typeof chunk?.score === 'number' && Number.isFinite(chunk.score) &&
      typeof chunk?.item?.key === 'string',
    ).slice(0, limit);
  }
}
