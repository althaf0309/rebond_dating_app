import { Body, Controller, Delete, Get, Post, Put } from '@nestjs/common';
import { payoutRequestSchema, talkAvailabilitySchema, talkChatSchema } from '@app/shared';
import type { z } from 'zod';
import { Who } from '../auth/access.service';
import type { Identity } from '../auth/access.service';
import { Zod } from '../common';
import { AvatarService } from './avatar.service';
import { TalkService } from './talk.service';

@Controller('talk')
export class TalkController {
  constructor(private readonly talk: TalkService, private readonly avatars: AvatarService) {}
  /** Agrees to the Calling-area avatar and draws it (again) from the main photo. */
  @Post('avatar') avatar(@Who() w: Identity) { return this.avatars.request(w.userId); }
  @Delete('avatar') removeAvatar(@Who() w: Identity) { return this.avatars.remove(w.userId); }
  @Get() list(@Who() w: Identity) { return this.talk.list(w.userId); }
  @Put('availability') available(@Who() w: Identity, @Body(new Zod(talkAvailabilitySchema)) b: z.output<typeof talkAvailabilitySchema>) {
    return this.talk.setAvailable(w.userId, b.available);
  }
  @Get('earnings') earnings(@Who() w: Identity) { return this.talk.earnings(w.userId); }
  @Post('payouts') payout(@Who() w: Identity, @Body(new Zod(payoutRequestSchema)) b: z.output<typeof payoutRequestSchema>) { return this.talk.requestPayout(w.userId, b.upiId); }
  @Post('chats') chat(@Who() w: Identity, @Body(new Zod(talkChatSchema)) b: z.output<typeof talkChatSchema>) { return this.talk.openChat(w.userId, b.userId); }
}
