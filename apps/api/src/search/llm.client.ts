export interface LlmMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export class WorkersAiClient {
  constructor(
    private readonly account: string,
    private readonly token: string,
    private readonly model: string = '@cf/meta/llama-3.1-8b-instruct',
    private readonly request: typeof fetch = fetch,
  ) {}

  async generate(messages: LlmMessage[]): Promise<string> {
    const response = await this.request(
      `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(this.account)}/ai/run/${this.model}`,
      {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${this.token}`,
          'Content-Type': 'application/json',
        },
        signal: AbortSignal.timeout(30_000),
        body: JSON.stringify({
          messages,
          max_tokens: 1024,
          temperature: 0.2,
        }),
      },
    );

    if (!response.ok) {
      throw new Error(`Workers AI returned HTTP ${response.status}`);
    }

    const body = (await response.json()) as {
      success?: boolean;
      result?: { response?: string; text?: string; description?: string };
    };

    if (body.success !== true && !body.result) {
      throw new Error('Workers AI returned an invalid response');
    }

    const answer = body.result?.response ?? body.result?.text ?? body.result?.description;
    if (typeof answer !== 'string') {
      throw new Error('Workers AI response missing text content');
    }

    return answer.trim();
  }
}
