import { Body, Controller, Get, HttpCode, Ip, Param, ParseUUIDPipe, Patch, Post, Put, Query, Req, Res, UseGuards } from '@nestjs/common';
import type { AdminUser } from '@prisma/client';
import { adminLoginSchema, banSchema, kycReviewSchema, otpRequestSchema, planChangeSchema, priceUpdateSchema, staffCreateSchema, staffUpdateSchema, payoutDecisionSchema, photoReviewSchema, reportResolveSchema, verificationReviewSchema } from '@app/shared';
import type { AdminMe } from '@app/shared';
import type { Request, Response } from 'express';
import type { z } from 'zod';
import { Public } from '../auth/access.service';
import { Zod } from '../common';
import { config } from '../config';
import { Admin, AdminAuth, AdminGuard, COOKIE, readCookie, SESSION_HOURS } from './admin-auth';
import { AdminService } from './admin.service';
import { InsightsService } from './insights.service';
import { PricesService } from '../payments/prices.service';
import { StaffService } from './staff.service';
import { financialYear, isYear, quarterOf } from '../tds/tds';

const toMe = (a: AdminUser): AdminMe => ({ id: a.id, name: a.name, email: a.email, role: a.role });
/** SameSite=strict is the CSRF defence: other sites cannot make the browser send this cookie. */
const cookie = { httpOnly: true, sameSite: 'strict', secure: config.NODE_ENV === 'production', path: '/api/v1' } as const;

/** @Public() only skips the app-user guard; every route below except login has AdminGuard. */
@Public()
@Controller('admin')
export class AdminController {
  constructor(
    private readonly auth: AdminAuth, private readonly admin: AdminService, private readonly insights: InsightsService, private readonly staff: StaffService,
    private readonly prices: PricesService,
  ) {}

  @Post('login') @HttpCode(200)
  async login(@Body(new Zod(adminLoginSchema)) b: z.output<typeof adminLoginSchema>, @Ip() ip: string, @Res({ passthrough: true }) res: Response) {
    const { token, admin } = await this.auth.login(b.email, b.password, b.code, ip);
    res.cookie(COOKIE, token, { ...cookie, maxAge: SESSION_HOURS * 3600_000 });
    return toMe(admin);
  }
  @UseGuards(AdminGuard) @Post('logout') @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(readCookie(req.headers.cookie));
    res.clearCookie(COOKIE, cookie);
  }
  @UseGuards(AdminGuard) @Get('me') me(@Admin() a: AdminUser) { return toMe(a); }
  @UseGuards(AdminGuard) @Get('counts') counts() { return this.admin.counts(); }
  @UseGuards(AdminGuard) @Get('overview') async overview(@Admin() a: AdminUser) { return this.insights.overview(a, await this.admin.counts()); }
  @UseGuards(AdminGuard) @Get('users') users(@Admin() a: AdminUser, @Query() q: Record<string, unknown>) { return this.insights.users(a, q); }
  @UseGuards(AdminGuard) @Get('subscriptions') subscriptions(@Admin() a: AdminUser, @Query() q: Record<string, unknown>) { return this.insights.subscriptions(a, q); }
  @UseGuards(AdminGuard) @Post('people/:id/plan') @HttpCode(204)
  plan(@Admin() a: AdminUser, @Param('id', ParseUUIDPipe) id: string, @Body(new Zod(planChangeSchema)) b: z.output<typeof planChangeSchema>) {
    return this.insights.changePlan(a, id, b);
  }
  @UseGuards(AdminGuard) @Get('orders') orders(@Admin() a: AdminUser, @Query() q: Record<string, unknown>) { return this.insights.orders(a, q); }
  @UseGuards(AdminGuard) @Get('calls') calls(@Admin() a: AdminUser, @Query('days') days: unknown) {
    const n = Number(days);
    return this.insights.calls(a, Number.isInteger(n) && n >= 1 && n <= 366 ? n : 7);
  }
  @UseGuards(AdminGuard) @Get('settings') settings(@Admin() a: AdminUser) { return this.insights.settings(a); }
  @UseGuards(AdminGuard) @Put('prices') setPrices(@Admin() a: AdminUser, @Body(new Zod(priceUpdateSchema)) b: z.output<typeof priceUpdateSchema>) { return this.prices.update(a, b); }

  @UseGuards(AdminGuard) @Get('team') team(@Admin() a: AdminUser) { return this.staff.list(a); }
  @UseGuards(AdminGuard) @Post('team') addStaff(@Admin() a: AdminUser, @Body(new Zod(staffCreateSchema)) b: z.output<typeof staffCreateSchema>) { return this.staff.create(a, b); }
  @UseGuards(AdminGuard) @Patch('team/:id')
  changeStaff(@Admin() a: AdminUser, @Param('id', ParseUUIDPipe) id: string, @Body(new Zod(staffUpdateSchema)) b: z.output<typeof staffUpdateSchema>) { return this.staff.update(a, id, b); }
  @UseGuards(AdminGuard) @Post('team/:id/reset') resetStaff(@Admin() a: AdminUser, @Param('id', ParseUUIDPipe) id: string) { return this.staff.reset(a, id); }

  @UseGuards(AdminGuard) @Get('photos') photos() { return this.admin.photos(); }
  @UseGuards(AdminGuard) @Post('photos/:id') @HttpCode(204)
  photo(@Admin() a: AdminUser, @Param('id', ParseUUIDPipe) id: string, @Body(new Zod(photoReviewSchema)) b: z.output<typeof photoReviewSchema>) {
    return this.admin.reviewPhoto(a, id, b);
  }

  @UseGuards(AdminGuard) @Get('verifications') verifications() { return this.admin.verifications(); }
  @UseGuards(AdminGuard) @Post('verifications/:id') @HttpCode(204)
  verification(@Admin() a: AdminUser, @Param('id', ParseUUIDPipe) id: string, @Body(new Zod(verificationReviewSchema)) b: z.output<typeof verificationReviewSchema>) {
    return this.admin.reviewVerification(a, id, b);
  }

  @UseGuards(AdminGuard) @Get('kyc') kyc(@Admin() a: AdminUser) { return this.admin.kycQueue(a); }
  @UseGuards(AdminGuard) @Post('kyc/:id/check') @HttpCode(204)
  recheckKyc(@Admin() a: AdminUser, @Param('id', ParseUUIDPipe) id: string) { return this.admin.recheckKyc(a, id); }
  @UseGuards(AdminGuard) @Post('kyc/:id') @HttpCode(204)
  reviewKyc(@Admin() a: AdminUser, @Param('id', ParseUUIDPipe) id: string, @Body(new Zod(kycReviewSchema)) b: z.output<typeof kycReviewSchema>) {
    return this.admin.reviewKyc(a, id, b);
  }

  @UseGuards(AdminGuard) @Get('reports') reports() { return this.admin.reports(); }
  @UseGuards(AdminGuard) @Get('reports/:id') report(@Admin() a: AdminUser, @Param('id', ParseUUIDPipe) id: string) { return this.admin.report(a, id); }
  @UseGuards(AdminGuard) @Post('reports/:id') @HttpCode(204)
  resolve(@Admin() a: AdminUser, @Param('id', ParseUUIDPipe) id: string, @Body(new Zod(reportResolveSchema)) b: z.output<typeof reportResolveSchema>) {
    return this.admin.resolveReport(a, id, b);
  }

  @UseGuards(AdminGuard) @Post('people/find') @HttpCode(200)
  find(@Admin() a: AdminUser, @Body(new Zod(otpRequestSchema)) b: z.output<typeof otpRequestSchema>) { return this.admin.findByPhone(a, b.phone); }
  @UseGuards(AdminGuard) @Get('people/:id') person(@Admin() a: AdminUser, @Param('id', ParseUUIDPipe) id: string) { return this.admin.person(a, id); }
  @UseGuards(AdminGuard) @Post('people/:id/ban') @HttpCode(204)
  ban(@Admin() a: AdminUser, @Param('id', ParseUUIDPipe) id: string, @Body(new Zod(banSchema)) b: z.output<typeof banSchema>) {
    return this.admin.setBanned(a, id, b.banned, b.note);
  }

  @UseGuards(AdminGuard) @Get('audit') audit(@Admin() a: AdminUser) { return this.admin.auditLog(a); }

  @UseGuards(AdminGuard) @Get('payouts') payouts(@Admin() a: AdminUser, @Query('status') status: unknown) {
    return this.admin.payouts(a, status === 'DONE' || status === 'SENDING' ? status : 'REQUESTED');
  }
  @UseGuards(AdminGuard) @Post('payouts/:id') @HttpCode(204)
  payout(@Admin() a: AdminUser, @Param('id', ParseUUIDPipe) id: string, @Body(new Zod(payoutDecisionSchema)) b: z.output<typeof payoutDecisionSchema>) {
    return this.admin.decidePayout(a, id, b);
  }
  @UseGuards(AdminGuard) @Get('tds') tds(@Admin() a: AdminUser, @Query('year') year: unknown, @Query('quarter') quarter: unknown) {
    const q = Number(quarter);
    return this.admin.tds(a, isYear(year) ? year : financialYear(), q === 1 || q === 2 || q === 3 || q === 4 ? q : quarterOf());
  }
  @UseGuards(AdminGuard) @Get('revenue') revenue(@Admin() a: AdminUser, @Query('days') days: unknown) {
    const n = Number(days);
    return this.admin.revenue(a, Number.isInteger(n) && n >= 1 && n <= 366 ? n : 30);
  }
}
