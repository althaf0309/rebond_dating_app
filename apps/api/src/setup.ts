import type { NestExpressApplication } from '@nestjs/platform-express';
import helmet from 'helmet';
import { config } from './config';

/** Shared by main.ts and the tests so both run the same app. Both create it with rawBody: true, for webhook signatures. */
export function setup(app: NestExpressApplication) {
  app.setGlobalPrefix('api/v1');
  app.set('trust proxy', config.TRUST_PROXY);
  app.use(helmet());
  app.enableCors({ origin: config.CORS_ORIGINS });
  app.enableShutdownHooks();
  return app;
}
