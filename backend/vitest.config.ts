import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    environment: 'node',
    include: ['test/**/*.test.ts'],
    fileParallelism: false, // tests share one PostgreSQL test database
    testTimeout: 60_000,
    hookTimeout: 60_000,
    globalSetup: ['test/global-setup.ts'],
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: process.env.TEST_DATABASE_URL ?? 'postgres://jam3iyati:devpass@localhost:5432/jam3iyati_test',
      APP_SECRET: 'test-secret-0123456789abcdef0123456789abcdef',
      STORAGE_DIR: '/tmp/jam3iyati-test-storage',
      CORS_ORIGINS: 'http://localhost:3000',
    },
  },
});
