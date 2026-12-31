import { Body, Controller, HttpCode, Ip, Post } from '@nestjs/common';
import { otpRequestSchema, otpVerifySchema, refreshSchema } from '@app/shared';
import type { z } from 'zod';
import { Zod } from '../common';
import { Public, Who } from './access.service';
import type { Identity } from './access.service';
import { AuthService } from './auth.service';

@Controller('auth')
export class AuthController {
  constructor(private readonly auth: AuthService) {}

  @Public() @Post('otp/request') @HttpCode(200)
  request(@Body(new Zod(otpRequestSchema)) b: z.output<typeof otpRequestSchema>, @Ip() ip: string) {
    return this.auth.requestOtp(b.phone, ip);
  }
  @Public() @Post('otp/verify') @HttpCode(200)
  verify(@Body(new Zod(otpVerifySchema)) b: z.output<typeof otpVerifySchema>, @Ip() ip: string) {
    return this.auth.verifyOtp(b.phone, b.code, ip);
  }
  @Public() @Post('refresh') @HttpCode(200)
  refresh(@Body(new Zod(refreshSchema)) b: z.output<typeof refreshSchema>) { return this.auth.refresh(b.refreshToken); }

  @Post('logout') @HttpCode(204)
  logout(@Who() who: Identity) { return this.auth.logout(who); }
}
