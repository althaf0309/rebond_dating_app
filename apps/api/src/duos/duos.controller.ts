import { Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { duoJoinSchema, duoLikeSchema, duoLineSchema } from '@app/shared';
import type { z } from 'zod';
import { Who } from '../auth/access.service';
import type { Identity } from '../auth/access.service';
import { Zod } from '../common';
import { DuosService } from './duos.service';

@Controller('duos')
export class DuosController {
  constructor(private readonly duos: DuosService) {}
  @Get() list(@Who() w: Identity) { return this.duos.list(w.userId); }
  @Post('code') @HttpCode(200) code(@Who() w: Identity) { return this.duos.code(w.userId); }
  @Post('join') @HttpCode(204) join(@Who() w: Identity, @Body(new Zod(duoJoinSchema)) b: z.output<typeof duoJoinSchema>) { return this.duos.join(w.userId, b.code); }
  @Post('likes') @HttpCode(200) like(@Who() w: Identity, @Body(new Zod(duoLikeSchema)) b: z.output<typeof duoLikeSchema>) { return this.duos.like(w.userId, b.fromDuoId, b.toDuoId); }
  @Patch(':id') @HttpCode(204) line(@Who() w: Identity, @Param('id', ParseUUIDPipe) id: string, @Body(new Zod(duoLineSchema)) b: z.output<typeof duoLineSchema>) {
    return this.duos.line(w.userId, id, b.line);
  }
  @Delete(':id') @HttpCode(204) leave(@Who() w: Identity, @Param('id', ParseUUIDPipe) id: string) { return this.duos.leave(w.userId, id); }
}
