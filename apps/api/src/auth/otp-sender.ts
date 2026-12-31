import { Injectable, Logger } from '@nestjs/common';

/** Add an MSG91 implementation once the DLT template is approved. */
export abstract class OtpSender {
  /** Returns the code only when it is safe to show it on screen (local development). */
  abstract send(phone: string, code: string): Promise<{ devCode?: string }>;
}

@Injectable()
export class DevOtpSender extends OtpSender {
  async send(phone: string, code: string) {
    new Logger('DevOtp').log(`${phone} -> ${code}`);
    return { devCode: code };
  }
}
