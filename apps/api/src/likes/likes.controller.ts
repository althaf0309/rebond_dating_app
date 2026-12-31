import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { likeSchema, userRefSchema } from '@app/shared';
import type { LikeInput } from '@app/shared';
import type { z } from 'zod';
import { Who } from '../auth/access.service';
import type { Identity } from '../auth/access.service';
import { RateLimiter, Zod } from '../common';
import { DiscoveryService } from '../discovery/discovery.service';
import { LikesService } from './likes.service';

@Controller()
export class LikesController {
  constructor(private readonly likes: LikesService, private readonly discovery: DiscoveryService, private readonly limiter: RateLimiter) {}

  @Get('discover') async discover(@Who() w: Identity) {
    await this.limiter.hit(`discover:${w.userId}`, 60, 60);
    return this.discovery.discover(w.userId);
  }
  @Get('standouts') async standouts(@Who() w: Identity) {
    await this.limiter.hit(`discover:${w.userId}`, 60, 60);
    return this.discovery.standouts(w.userId);
  }
  @Post('likes') @HttpCode(200) like(@Who() w: Identity, @Body(new Zod(likeSchema)) b: LikeInput) { return this.likes.like(w.userId, b); }
  @Get('likes/incoming') incoming(@Who() w: Identity) { return this.likes.incoming(w.userId); }
  @Get('likes/sent') sent(@Who() w: Identity) { return this.likes.sent(w.userId); }
  /** Bouquets whose animation hasn't played yet, and marking them all seen. */
  @Get('likes/bouquets') bouquets(@Who() w: Identity) { return this.likes.bouquets(w.userId); }
  @Post('likes/bouquets/seen') @HttpCode(204) bouquetsSeen(@Who() w: Identity) { return this.likes.bouquetsSeen(w.userId); }
  @Get('passes') passed(@Who() w: Identity) { return this.likes.passed(w.userId); }
  @Post('passes') @HttpCode(204) pass(@Who() w: Identity, @Body(new Zod(userRefSchema)) b: z.output<typeof userRefSchema>) {
    return this.likes.pass(w.userId, b.userId);
  }
  @Post('passes/undo') @HttpCode(200) undo(@Who() w: Identity) { return this.likes.undo(w.userId); }
  @Delete('passes/:userId') @HttpCode(204) unpass(@Who() w: Identity, @Param('userId', ParseUUIDPipe) id: string) { return this.likes.unpass(w.userId, id); }
  @Delete('matches/:userId') @HttpCode(204) unmatch(@Who() w: Identity, @Param('userId', ParseUUIDPipe) id: string) {
    return this.likes.unmatch(w.userId, id);
  }
}
