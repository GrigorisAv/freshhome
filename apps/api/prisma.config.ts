import { defineConfig } from 'prisma/config';

// Load apps/api/.env for local CLI use; in production the platform injects env vars.
try {
  process.loadEnvFile('.env');
} catch {
  /* no .env file — rely on the environment */
}

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: process.env['DATABASE_URL'] ?? 'postgresql://localhost:5432/freshhome',
  },
});
