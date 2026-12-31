// Each Jest worker gets its own database and Redis index, so suites run in parallel and never touch development data.
const path = require('node:path'), os = require('node:os');
const worker = process.env.JEST_WORKER_ID ?? '1';
Object.assign(process.env, {
  NODE_ENV: 'test', OTP_PROVIDER: 'dev', UPLOAD_DIR: path.join(os.tmpdir(), `dating-app-test-uploads-${worker}`),
  DATABASE_URL: `postgresql://app:app@127.0.0.1:5433/dating_test_${worker}`, REDIS_URL: `redis://127.0.0.1:6380/${worker}`,
  JWT_SECRET: 'j'.repeat(32), OTP_SECRET: 'o'.repeat(32), MEDIA_SECRET: 'm'.repeat(32),
});
