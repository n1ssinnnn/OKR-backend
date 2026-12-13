// Import this first in tests that load the database or auth config.
// DATABASE_URL is always overwritten (bun test loads .env by itself), so a unit test can
// never reach a real database: nothing listens on port 1.
process.env.DATABASE_URL = 'postgresql://test:test@127.0.0.1:1/test';
process.env.API_BASE_URL = 'http://localhost:3001/';
process.env.BETTER_AUTH_URL = 'http://localhost:3001/';
process.env.BETTER_AUTH_SECRET = 'unit-test-secret-that-is-long-enough';
