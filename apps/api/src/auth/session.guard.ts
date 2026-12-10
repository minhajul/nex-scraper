import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { AuthService } from "./auth.service";

export interface User {
  id: string;
  email: string;
}

/** A request that passed SessionGuard: `user` is the signed-in account. */
export interface AuthRequest {
  headers: { authorization?: string };
  user: User;
}

/** Requires a bearer session token from sign-in; every route it guards acts for that user. */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthRequest>();
    const authorization = request.headers.authorization;
    const token = authorization?.toLowerCase().startsWith("bearer ")
      ? authorization.slice(7).trim()
      : undefined;
    if (!token) throw new UnauthorizedException("Sign in to continue.");
    const user = await this.auth.userForToken(token);
    if (!user)
      throw new UnauthorizedException(
        "Your session has expired. Sign in again.",
      );
    request.user = user;
    return true;
  }
}
