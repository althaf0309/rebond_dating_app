import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { config } from './config';
import { setup } from './setup';

void (async () => {
  const app = setup(await NestFactory.create<NestExpressApplication>(AppModule, { rawBody: true }));
  // Outlast any proxy's idle connections: Node's 5 s default makes them fail with ECONNRESET.
  app.getHttpServer().keepAliveTimeout = 75_000;
  await app.listen(config.PORT, '0.0.0.0');
})();
