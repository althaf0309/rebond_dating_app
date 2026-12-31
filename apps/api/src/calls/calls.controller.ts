import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { callStartSchema } from '@app/shared';
import type { z } from 'zod';
import { Who } from '../auth/access.service';
import type { Identity } from '../auth/access.service';
import { Zod } from '../common';
import { CallsService } from './calls.service';

@Controller('calls')
export class CallsController {
  constructor(private readonly calls: CallsService) {}
  /** `?talk=1`: Calling-area calls; otherwise calls with matches. */
  @Get() history(@Who() w: Identity, @Query('talk') talk?: string) { return this.calls.history(w.userId, talk === '1'); }
  @Get('ice') ice() { return this.calls.iceServers(); }
  @Post() start(@Who() w: Identity, @Body(new Zod(callStartSchema)) b: z.output<typeof callStartSchema>) { return this.calls.start(w.userId, b.userId, b.video, b.talk); }
  @Post(':id/answer') @HttpCode(204) answer(@Who() w: Identity, @Param('id', ParseUUIDPipe) id: string) { return this.calls.answer(w.userId, id); }
  @Post(':id/decline') @HttpCode(204) decline(@Who() w: Identity, @Param('id', ParseUUIDPipe) id: string) { return this.calls.decline(w.userId, id); }
  @Post(':id/alive') @HttpCode(204) alive(@Who() w: Identity, @Param('id', ParseUUIDPipe) id: string) { return this.calls.alive(w.userId, id); }
  @Post(':id/voice') @HttpCode(204) voice(@Who() w: Identity, @Param('id', ParseUUIDPipe) id: string) { return this.calls.toVoice(w.userId, id); }
  @Post(':id/screenshot') @HttpCode(204) screenshot(@Who() w: Identity, @Param('id', ParseUUIDPipe) id: string) { return this.calls.screenshot(w.userId, id); }
  @Post(':id/end') @HttpCode(204) end(@Who() w: Identity, @Param('id', ParseUUIDPipe) id: string) { return this.calls.end(w.userId, id); }
}
