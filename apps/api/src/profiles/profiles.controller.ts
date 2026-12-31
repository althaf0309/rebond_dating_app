import {
  Body, Controller, Delete, Get, Param, ParseUUIDPipe, Patch, Post, Put, UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { dobBodySchema, LIMITS, photoOrderSchema, preferencesSchema, profileUpdateSchema, promptsSchema, settingsSchema, callTimesSchema } from '@app/shared';
import type { PreferencesInput, ProfileUpdate, Settings } from '@app/shared';
import type { z } from 'zod';
import { Who } from '../auth/access.service';
import type { Identity } from '../auth/access.service';
import { RateLimiter, Zod } from '../common';
import { ProfilesService } from './profiles.service';
import { VerificationService } from './verification.service';

@Controller('me')
export class ProfilesController {
  constructor(
    private readonly profiles: ProfilesService, private readonly verification: VerificationService, private readonly limiter: RateLimiter,
  ) {}

  @Get() me(@Who() w: Identity) { return this.profiles.me(w.userId); }
  @Put('date-of-birth') dob(@Who() w: Identity, @Body(new Zod(dobBodySchema)) b: z.output<typeof dobBodySchema>) {
    return this.profiles.setDateOfBirth(w.userId, b.dateOfBirth);
  }
  @Patch('profile') update(@Who() w: Identity, @Body(new Zod(profileUpdateSchema)) b: ProfileUpdate) {
    return this.profiles.update(w.userId, b);
  }
  @Put('preferences') prefs(@Who() w: Identity, @Body(new Zod(preferencesSchema)) b: PreferencesInput) {
    return this.profiles.setPreferences(w.userId, b);
  }
  @Patch('settings') settings(@Who() w: Identity, @Body(new Zod(settingsSchema)) b: Partial<Settings>) {
    return this.profiles.setSettings(w.userId, b);
  }
  @Put('call-times') callTimes(@Who() w: Identity, @Body(new Zod(callTimesSchema)) b: z.output<typeof callTimesSchema>) {
    return this.profiles.setCallTimes(w.userId, b.from, b.until);
  }
  @Post('boost') boost(@Who() w: Identity) { return this.profiles.boost(w.userId); }
  @Delete('sensitive') withdraw(@Who() w: Identity) { return this.profiles.withdrawSensitive(w.userId); }
  @Get('preview') preview(@Who() w: Identity) { return this.profiles.preview(w.userId); }
  @Get('export') async export(@Who() w: Identity) {
    await this.limiter.hit(`export:${w.userId}`, 5, 3600);
    return this.profiles.export(w.userId);
  }
  @Put('prompts') prompts(@Who() w: Identity, @Body(new Zod(promptsSchema)) b: z.output<typeof promptsSchema>) {
    return this.profiles.setPrompts(w.userId, b.prompts);
  }
  @Post('photos') @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: LIMITS.maxPhotoBytes, files: 1 } }))
  addPhoto(@Who() w: Identity, @UploadedFile() f?: Express.Multer.File) { return this.profiles.addPhoto(w.userId, f?.buffer); }
  @Put('photos/order') order(@Who() w: Identity, @Body(new Zod(photoOrderSchema)) b: z.output<typeof photoOrderSchema>) {
    return this.profiles.orderPhotos(w.userId, b.photoIds);
  }
  @Post('verification') startVerification(@Who() w: Identity) { return this.verification.start(w.userId); }
  @Post('verification/:id/selfie') @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: LIMITS.maxPhotoBytes, files: 1 } }))
  selfie(@Who() w: Identity, @Param('id', ParseUUIDPipe) id: string, @UploadedFile() f?: Express.Multer.File) {
    return this.verification.submit(w.userId, id, f?.buffer);
  }
  @Delete('photos/:id') removePhoto(@Who() w: Identity, @Param('id', ParseUUIDPipe) id: string) {
    return this.profiles.removePhoto(w.userId, id);
  }
}
