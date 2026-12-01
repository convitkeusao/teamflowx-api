import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { ConfigService } from '@nestjs/config';
import cookieParser from 'cookie-parser';
import compression from 'compression';
import { rewriteApiProxyPath } from './config/api-proxy.js';
import { monitorProcessPerformance, requestPerformance } from './common/http/request-performance.js';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const config = app.get(ConfigService);
  const trustedProxies = config.get<string>('TRUSTED_PROXY_ADDRESSES', '')
    .split(',')
    .map((address) => address.trim())
    .filter(Boolean);
  app.getHttpAdapter().getInstance().set('trust proxy', trustedProxies);

  const sampleRate = Number(config.get<string>('PERFORMANCE_SAMPLE_RATE', '0'));
  app.use(requestPerformance(sampleRate));
  app.use(rewriteApiProxyPath);
  app.use(compression({
    filter: (request, response) =>
      request.method === 'GET' &&
      /^\/(?:boards|tasks)(?:\/|\?|$)/.test(request.url) &&
      response.statusCode === 200 &&
      compression.filter(request, response),
  }));
  app.use(cookieParser());

  const rawOrigins = config.get<string>('FRONTEND_URL', '');
  const corsOrigins = rawOrigins
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  const isProduction = config.get<string>('NODE_ENV') === 'production';

  app.enableCors({
    origin: corsOrigins.length > 0 ? corsOrigins : isProduction ? false : true,
    credentials: true,
    exposedHeaders: ['Server-Timing', 'X-Request-Id'],
    maxAge: 600,
  });

  app.enableShutdownHooks();

  await app.listen(Number(config.get<string>('PORT', '3000')));
  app.getHttpServer().once('close', monitorProcessPerformance(sampleRate));
}

await bootstrap();
