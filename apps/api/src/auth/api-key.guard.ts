import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createHash, timingSafeEqual } from "node:crypto";
import { AuthService } from "./auth.service";

export interface AuthRequest {
  headers: {
    authorization?: string;
    "x-api-key"?: string;
    "x-owner-id"?: string;
  };
  user?: { id: string; email: string };
  isOperator?: boolean;
}

@Injectable()
export class ApiKeyGuard implements CanActivate {
  constructor(
    private readonly config: ConfigService,
    private readonly auth: AuthService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthRequest>();
    const authorization = request.headers.authorization;
    const token = authorization?.toLowerCase().startsWith("bearer ")
      ? authorization.slice(7).trim()
      : request.headers["x-api-key"]?.trim();
    if (!token)
      throw new UnauthorizedException("Sign in or provide an API key");
    const expected = this.config.getOrThrow<string>("API_KEY");
    if (
      timingSafeEqual(
        createHash("sha256").update(token).digest(),
        createHash("sha256").update(expected).digest(),
      )
    ) {
      request.isOperator = true;
      return true;
    }
    const user = await this.auth.userForToken(token);
    if (!user)
      throw new UnauthorizedException(
        "Your session has expired. Sign in again.",
      );
    request.user = user;
    return true;
  }
}
