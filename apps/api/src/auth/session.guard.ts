import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
} from "@nestjs/common";
import { AuthService } from "./auth.service";
import { sessionToken } from "./session-cookie";

export interface User {
  id: string;
  email: string;
}

/** A request that passed SessionGuard: `user` is the signed-in account. */
export interface AuthRequest {
  headers: { cookie?: string };
  user: User;
}

/** Requires the session cookie set at sign-in; every route it guards acts for that user. */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(private readonly auth: AuthService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthRequest>();
    const token = sessionToken(request.headers.cookie);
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
