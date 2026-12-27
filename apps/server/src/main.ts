import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { RedisService } from './cluster/redis.service';
import { setUpApiDocs } from './common/api-docs';
import { TRUSTED_PROXIES } from './common/client-address';
import { ConfiguredIoAdapter } from './common/socket-io.adapter';
import { EnvironmentVariables } from './config/env.validation';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  const config = app.get<ConfigService<EnvironmentVariables, true>>(ConfigService);
  const redis = app.get(RedisService);

  // Makes req.ip the address of the visitor and not of a proxy in front of the server.
  app.set('trust proxy', TRUSTED_PROXIES);
  app.setGlobalPrefix('api');
  // Says which copy of the server answered, so the work of the load balancer can be seen in the browser.
  app.use((_req: Request, res: Response, next: NextFunction) => {
    res.setHeader('X-Served-By', redis.nodeId);
    next();
  });
  // The page of the API documentation runs its own scripts and styles; every other route keeps the strict policy.
  const strict = helmet();
  const docs = helmet({ contentSecurityPolicy: { directives: { 'script-src': ["'self'", "'unsafe-inline'"], 'style-src': ["'self'", "'unsafe-inline'"], 'img-src': ["'self'", 'data:'] } } });
  app.use((req: Request, res: Response, next: NextFunction) => (req.path.startsWith('/api/docs') ? docs : strict)(req, res, next));
  app.enableCors({ origin: config.get('PUBLIC_WEB_URL', { infer: true }), credentials: true, exposedHeaders: ['X-Served-By'] });
  app.useWebSocketAdapter(new ConfiguredIoAdapter(app, config.get('PUBLIC_WEB_URL', { infer: true }), redis));
  setUpApiDocs(app);
  app.enableShutdownHooks();

  const port = config.get('PORT', { infer: true });
  await app.listen(port, '0.0.0.0');
  Logger.log(`Ownstream server listening on port ${port} as ${redis.nodeId}`, 'Bootstrap');
}

void bootstrap();
