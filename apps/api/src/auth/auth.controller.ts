import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from "@nestjs/common";
import { IsEmail, IsString, MaxLength, MinLength } from "class-validator";
import { AuthService } from "./auth.service";
import { ApiKeyGuard, AuthRequest } from "./api-key.guard";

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
  constructor(private readonly auth: AuthService) {}

  @Post("register")
  @Header("Cache-Control", "no-store")
  async register(@Body() dto: CredentialsDto, @Req() request: { ip: string }) {
    await this.auth.rateLimit(request.ip);
    return this.auth.register(dto.email, dto.password);
  }

  @Post("login")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  async login(@Body() dto: CredentialsDto, @Req() request: { ip: string }) {
    await this.auth.rateLimit(request.ip);
    return this.auth.login(dto.email, dto.password);
  }

  @Get("me")
  @UseGuards(ApiKeyGuard)
  @Header("Cache-Control", "no-store")
  me(@Req() request: AuthRequest) {
    if (!request.user)
      throw new UnauthorizedException("Sign in with a user account");
    return request.user;
  }

  @Post("logout")
  @UseGuards(ApiKeyGuard)
  @HttpCode(204)
  async logout(@Req() request: AuthRequest) {
    await this.auth.logout(
      request.headers.authorization?.slice(7).trim() ?? "",
    );
  }
}
