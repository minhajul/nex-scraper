import { CanActivate, ExecutionContext, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, timingSafeEqual } from 'node:crypto';

/**
 * Shared-secret authentication for the scrape endpoints. The expected key
 * comes from the `api-auth` Secret (env API_KEY); callers send it as
 * `Authorization: Bearer <key>` or `X-API-Key`. Comparison is timing-safe
 * (both sides are hashed to a fixed length first).
 */
@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest();
    const provided = this.extractKey(request);
    const expected = this.config.getOrThrow<string>('API_KEY');

    if (!provided || !this.safeEqual(provided, expected)) {
      throw new UnauthorizedException('Missing or invalid API key');
    }
    return true;
  }

  private extractKey(request: {
    headers: Record<string, string | string[] | undefined>;
  }): string | undefined {
    const authorization = request.headers['authorization'];
    if (typeof authorization === 'string' && authorization.toLowerCase().startsWith('bearer ')) {
      return authorization.slice(7).trim();
    }
    const apiKey = request.headers['x-api-key'];
    if (typeof apiKey === 'string' && apiKey.length > 0) {
      return apiKey.trim();
    }
    return undefined;
  }

  private safeEqual(provided: string, expected: string): boolean {
    const hashedProvided = createHash('sha256').update(provided).digest();
    const hashedExpected = createHash('sha256').update(expected).digest();
    return timingSafeEqual(hashedProvided, hashedExpected);
  }
}
