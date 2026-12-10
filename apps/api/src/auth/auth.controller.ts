import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Post,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { FastifyReply } from "fastify";
import { IsEmail, IsString, MaxLength, MinLength } from "class-validator";
import { AuthService } from "./auth.service";
import { SessionGuard, AuthRequest } from "./session.guard";
import { sessionCookie, sessionToken } from "./session-cookie";

class CredentialsDto {
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @IsString()
  @MinLength(10)
  @MaxLength(128)
  password!: string;
}

@Controller("api/auth")
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: ConfigService,
  ) {}

  private get secure(): boolean {
    return this.config.get<boolean>("COOKIE_SECURE") === true;
  }

  /** Signs the browser in: the session token goes only into an HttpOnly cookie. */
  private signIn(reply: FastifyReply, session: { token: string; user: AuthRequest["user"]; expiresIn: number }) {
    reply.header("set-cookie", sessionCookie(session.token, session.expiresIn, this.secure));
    return { user: session.user };
  }

  @Post("register")
  @Header("Cache-Control", "no-store")
  async register(
    @Body() dto: CredentialsDto,
    @Req() request: { ip: string },
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    await this.auth.rateLimit(request.ip);
    return this.signIn(reply, await this.auth.register(dto.email, dto.password));
  }

  @Post("login")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  async login(
    @Body() dto: CredentialsDto,
    @Req() request: { ip: string },
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    await this.auth.rateLimit(request.ip);
    return this.signIn(reply, await this.auth.login(dto.email, dto.password));
  }

  @Get("me")
  @UseGuards(SessionGuard)
  @Header("Cache-Control", "no-store")
  me(@Req() request: AuthRequest) {
    return request.user;
  }

  /** Ends the session if there is one and always clears the cookie. */
  @Post("logout")
  @HttpCode(204)
  async logout(
    @Req() request: { headers: { cookie?: string } },
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const token = sessionToken(request.headers.cookie);
    if (token) await this.auth.logout(token);
    reply.header("set-cookie", sessionCookie("", 0, this.secure));
  }
}
