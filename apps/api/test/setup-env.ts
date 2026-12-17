// Runs in every Jest worker before the test file. Tests read env from the process or the repository .env.
import { loadDotEnv } from '../src/config/load-env';

process.env.NODE_ENV = 'test';
loadDotEnv();
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = process.env.LOG_LEVEL ?? 'error';
// Unit tests need a syntactically valid environment even when no .env exists (CI without a database).
process.env.DATABASE_URL ??= 'postgresql://ims_app:ims_app_dev@localhost:5432/ims?schema=public';
process.env.AUDIT_HMAC_KEY ??= 'test-audit-hmac-key';
process.env.JWT_SECRET ??= 'test-jwt-secret';
