import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { reportSchema, userRefSchema } from '@app/shared';
import type { z } from 'zod';
import { Who } from '../auth/access.service';
import type { Identity } from '../auth/access.service';
import { Zod } from '../common';
import { SafetyService } from './safety.service';

@Controller()
export class SafetyController {
  constructor(private readonly safety: SafetyService) {}
  @Get('blocks') blocked(@Who() w: Identity) { return this.safety.blocked(w.userId); }
  @Post('blocks') @HttpCode(204) block(@Who() w: Identity, @Body(new Zod(userRefSchema)) b: z.output<typeof userRefSchema>) { return this.safety.block(w.userId, b.userId); }
  @Delete('blocks/:userId') @HttpCode(204) unblock(@Who() w: Identity, @Param('userId', ParseUUIDPipe) id: string) { return this.safety.unblock(w.userId, id); }
  @Post('reports') @HttpCode(204) report(@Who() w: Identity, @Body(new Zod(reportSchema)) b: z.output<typeof reportSchema>) { return this.safety.report(w.userId, b); }
  @Delete('account') @HttpCode(204) remove(@Who() w: Identity) { return this.safety.deleteAccount(w.userId); }
}
