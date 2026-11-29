import { Logger } from '@nestjs/common';
import { createApp } from './app.factory.js';
import { loadEnv } from './config/env.js';

try {
  process.loadEnvFile('.env');
} catch {
  /* production: variables come from the platform */
}

const env = loadEnv();
const app = await createApp(env);
await app.listen(env.PORT, '0.0.0.0');
new Logger('Bootstrap').log(`FreshHome API listening on :${env.PORT} (${env.NODE_ENV})`);
