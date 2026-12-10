import {
  Body,
  Controller,
  Get,
  Header,
  HttpCode,
  Post,
  Req,
  UseGuards,
} from "@nestjs/common";
import { IsEmail, IsString, MaxLength, MinLength } from "class-validator";
import { AuthService } from "./auth.service";
import { SessionGuard, AuthRequest } from "./session.guard";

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
  @UseGuards(SessionGuard)
  @Header("Cache-Control", "no-store")
  me(@Req() request: AuthRequest) {
    return request.user;
  }

  @Post("logout")
  @UseGuards(SessionGuard)
  @HttpCode(204)
  async logout(@Req() request: AuthRequest) {
    await this.auth.logout(
      request.headers.authorization?.slice(7).trim() ?? "",
    );
  }
}
