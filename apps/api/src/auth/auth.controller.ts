import { Body, Controller, Get, Header, HttpCode, Post, Req, Res, UseGuards } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AuthResponse, User } from '@nex/shared';
import { IsEmail, IsString, MaxLength, MinLength } from 'class-validator';
import type { FastifyReply } from 'fastify';
import { AuthService, Session } from './auth.service';
import { AuthRequest, SessionGuard } from './session.guard';
import { readCookieSecure, sessionCookie, sessionToken } from './session-cookie';

class CredentialsDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsString()
  @MinLength(10)
  @MaxLength(128)
  password!: string;
}

@Controller('api/auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: ConfigService,
  ) {}

  /** Signs the browser in: the session token goes only into an HttpOnly cookie. */
  private signIn(reply: FastifyReply, session: Session): AuthResponse {
    reply.header('set-cookie', sessionCookie(session.token, session.expiresIn, readCookieSecure(this.config)));
    return { user: session.user };
  }

  @Post('register')
  @Header('Cache-Control', 'no-store')
  async register(
    @Body() dto: CredentialsDto,
    @Req() request: { ip: string },
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const session = await this.auth.limitFailures(request.ip, dto.email, () =>
      this.auth.register(dto.email, dto.password),
    );
    return this.signIn(reply, session);
  }

  @Post('login')
  @HttpCode(200)
  @Header('Cache-Control', 'no-store')
  async login(
    @Body() dto: CredentialsDto,
    @Req() request: { ip: string },
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const session = await this.auth.limitFailures(request.ip, dto.email, () =>
      this.auth.login(dto.email, dto.password),
    );
    return this.signIn(reply, session);
  }

  @Get('me')
  @UseGuards(SessionGuard)
  @Header('Cache-Control', 'no-store')
  me(@Req() request: AuthRequest): User {
    return request.user;
  }

  /** Ends the session if there is one and always clears the cookie. */
  @Post('logout')
  @HttpCode(204)
  async logout(@Req() request: { headers: { cookie?: string } }, @Res({ passthrough: true }) reply: FastifyReply) {
    const token = sessionToken(request.headers.cookie);
    if (token) await this.auth.logout(token);
    reply.header('set-cookie', sessionCookie('', 0, readCookieSecure(this.config)));
  }
}
