import 'reflect-metadata';
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import express from 'express';
import helmet from 'helmet';
import { AppModule } from './app.module.js';
import type { Env } from './config/env.js';

/** Paths owned by the API; everything else may be served by the PWA. */
const API_PREFIXES = ['/api/', '/health', '/socket.io'];

export async function createApp(env: Env, options: { logger?: boolean } = {}): Promise<INestApplication> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule.register(env), {
    logger: options.logger === false ? false : ['log', 'warn', 'error'],
    bodyParser: true,
    // Stripe webhook signatures are computed over the exact raw bytes.
    rawBody: true,
  });
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          // react-native-web emits inline style attributes/elements.
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", 'data:', 'blob:', 'https://images.openfoodfacts.org'],
          connectSrc: ["'self'", 'wss:', 'ws:'],
          fontSrc: ["'self'", 'data:'],
          frameAncestors: ["'none'"],
          formAction: ["'self'", 'https://checkout.stripe.com', 'https://billing.stripe.com'],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
        },
      },
      crossOriginEmbedderPolicy: false,
    }),
  );
  app.useBodyParser('json', { limit: '256kb' });
  // Price files uploaded by the administrator (admin → Τιμές). Only parsed for text/csv requests.
  app.useBodyParser('text', { type: 'text/csv', limit: '30mb' });
  const origins = env.CORS_ORIGINS.split(',').map((s) => s.trim()).filter(Boolean);
  // The PWA is same-origin in production; CORS only matters for the local Expo dev server.
  app.enableCors({ origin: origins.length ? origins : env.NODE_ENV !== 'production', credentials: true });
  app.setGlobalPrefix('api/v1', { exclude: ['health', 'health/ready'] });

  // Serve the built PWA from the same origin (single Railway service).
  if (env.WEB_DIST_DIR && existsSync(env.WEB_DIST_DIR)) {
    const dist = path.resolve(env.WEB_DIST_DIR);
    app.use(
      express.static(dist, {
        index: false,
        setHeaders: (res, file) => {
          // Hashed assets are immutable; the shell, manifest and service worker must revalidate.
          if (/[\\/]_expo[\\/]static[\\/]/.test(file) || /\.[0-9a-f]{8,}\./.test(file)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else {
            res.setHeader('Cache-Control', 'no-cache');
          }
          if (file.endsWith('sw.js')) res.setHeader('Service-Worker-Allowed', '/');
        },
      }),
    );
    app.use((req: express.Request, res: express.Response, next: express.NextFunction) => {
      if (req.method !== 'GET' || API_PREFIXES.some((p) => req.path.startsWith(p))) return next();
      if (!req.accepts('html')) return next();
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(dist, 'index.html'));
    });
  }

  app.enableShutdownHooks();
  return app;
}
