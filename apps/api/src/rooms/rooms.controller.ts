import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  checkinSchema, dateReplySchema, dateSuggestSchema, hideSchema, inviteReplySchema, inviteSchema, LIMITS, messageSchema, photoMessageSchema,
  roomCreateSchema, voiceMessageSchema,
} from '@app/shared';
import type { z } from 'zod';
import { Who } from '../auth/access.service';
import type { Identity } from '../auth/access.service';
import { Zod } from '../common';
import { GroupsService } from './groups.service';
import { RoomsService } from './rooms.service';

type In<S extends z.ZodType> = z.output<S>;
const Id = () => Param('id', ParseUUIDPipe);

@Controller('rooms')
export class RoomsController {
  constructor(private readonly rooms: RoomsService, private readonly groups: GroupsService) {}
  @Get() list(@Who() w: Identity) { return this.rooms.list(w.userId); }
  /** Duo chats, private rooms and room invites. */
  @Get('groups') groupList(@Who() w: Identity) { return this.groups.list(w.userId); }
  @Post('groups') create(@Who() w: Identity, @Body(new Zod(roomCreateSchema)) b: In<typeof roomCreateSchema>) { return this.groups.create(w.userId, b.name, b.invite); }
  @Post('invites/:id') @HttpCode(204) reply(@Who() w: Identity, @Id() id: string, @Body(new Zod(inviteReplySchema)) b: In<typeof inviteReplySchema>) {
    return this.groups.reply(id, w.userId, b.accept);
  }
  @Post(':id/invites') @HttpCode(204) invite(@Who() w: Identity, @Id() id: string, @Body(new Zod(inviteSchema)) b: In<typeof inviteSchema>) {
    return this.groups.invite(id, w.userId, b.userIds);
  }
  @Post(':id/close') @HttpCode(204) close(@Who() w: Identity, @Id() id: string) { return this.groups.close(id, w.userId); }
  @Delete(':id/membership') @HttpCode(204) leave(@Who() w: Identity, @Id() id: string) { return this.groups.leave(id, w.userId); }

  @Get(':id/messages') messages(@Who() w: Identity, @Id() id: string, @Query('before', new ParseUUIDPipe({ optional: true })) before?: string) {
    return this.rooms.messages(id, w.userId, before);
  }
  @Post(':id/messages') send(@Who() w: Identity, @Id() id: string, @Body(new Zod(messageSchema)) b: In<typeof messageSchema>) {
    return this.rooms.send(id, w.userId, b.clientId, b.body);
  }
  @Post(':id/photos') @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: LIMITS.maxPhotoBytes, files: 1 } }))
  photo(@Who() w: Identity, @Id() id: string, @Body(new Zod(photoMessageSchema)) b: In<typeof photoMessageSchema>, @UploadedFile() f?: Express.Multer.File) {
    return this.rooms.sendMedia(id, w.userId, b.clientId, 'PHOTO', f?.buffer);
  }
  @Post(':id/voice') @UseInterceptors(FileInterceptor('voice', { limits: { fileSize: LIMITS.maxVoiceBytes, files: 1 } }))
  voice(@Who() w: Identity, @Id() id: string, @Body(new Zod(voiceMessageSchema)) b: In<typeof voiceMessageSchema>, @UploadedFile() f?: Express.Multer.File) {
    return this.rooms.sendMedia(id, w.userId, b.clientId, 'VOICE', f?.buffer, b.durationMs);
  }
  @Post(':id/dates') suggest(@Who() w: Identity, @Id() id: string, @Body(new Zod(dateSuggestSchema)) b: In<typeof dateSuggestSchema>) {
    return this.rooms.suggestDate(id, w.userId, b.clientId, b.place, b.at);
  }
  @Post(':id/dates/:messageId') @HttpCode(200) replyDate(
    @Who() w: Identity, @Id() id: string, @Param('messageId', ParseUUIDPipe) mid: string, @Body(new Zod(dateReplySchema)) b: In<typeof dateReplySchema>,
  ) { return this.rooms.replyDate(id, mid, w.userId, b.accept); }
  @Get(':id/checkins') checkins(@Who() w: Identity, @Id() id: string) { return this.rooms.checkins(id, w.userId); }
  @Post(':id/checkins/:messageId') @HttpCode(204) checkin(
    @Who() w: Identity, @Id() id: string, @Param('messageId', ParseUUIDPipe) mid: string, @Body(new Zod(checkinSchema)) b: In<typeof checkinSchema>,
  ) { return this.rooms.checkin(id, mid, w.userId, b.met); }
  @Patch(':id') @HttpCode(204) hide(@Who() w: Identity, @Id() id: string, @Body(new Zod(hideSchema)) b: In<typeof hideSchema>) {
    return this.rooms.hide(id, w.userId, b.hidden);
  }
  @Post(':id/screenshot') @HttpCode(204) screenshot(@Who() w: Identity, @Id() id: string) { return this.rooms.screenshot(id, w.userId); }
  @Post(':id/read') @HttpCode(204) read(@Who() w: Identity, @Id() id: string) { return this.rooms.markRead(id, w.userId); }
}
