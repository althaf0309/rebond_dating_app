import { Body, Controller, HttpCode, Post, UploadedFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { kycSubmitSchema, LIMITS } from '@app/shared';
import type { z } from 'zod';
import { Who } from '../auth/access.service';
import type { Identity } from '../auth/access.service';
import { Zod } from '../common';
import { KycService } from './kyc.service';

@Controller('me')
export class KycController {
  constructor(private readonly kyc: KycService) {}
  /** Multipart: the card as `photo`, and the fields of kycSubmitSchema. */
  @Post('kyc') @UseInterceptors(FileInterceptor('photo', { limits: { fileSize: LIMITS.maxPhotoBytes, files: 1, fields: 8 } }))
  submit(@Who() w: Identity, @Body(new Zod(kycSubmitSchema)) b: z.output<typeof kycSubmitSchema>, @UploadedFile() f?: Express.Multer.File) {
    return this.kyc.submit(w.userId, b, f?.buffer);
  }
  /** Checks the approved PAN with Income Tax records again, for example after linking it to Aadhaar. */
  @Post('kyc/check') @HttpCode(200) recheck(@Who() w: Identity) { return this.kyc.recheck(w.userId); }
}
