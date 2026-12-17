import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { z } from 'zod';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendDir = path.resolve(__dirname, '../..');
const rootDir = path.resolve(backendDir, '..');

// Load backend/.env if present, then fall back to repository root .env.
for (const envPath of [path.join(backendDir, '.env'), path.join(rootDir, '.env')]) {
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath, override: false });
  }
}

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().trim().min(1).default('127.0.0.1'),
  PORT: z.coerce.number().int().min(1).max(65535).default(5000),
  CLIENT_ORIGIN: z.string().trim().min(1).default('http://localhost:5173'),
  DATABASE_URL: z.string().trim().min(1).default('file:./dev.db'),
  GROQ_API_KEY: z.string().default(''),
  GROQ_LLM_MODEL: z.string().trim().min(1).default('openai/gpt-oss-20b'),
  GROQ_STT_MODEL: z.string().trim().min(1).default('whisper-large-v3-turbo'),
  GROQ_TIMEOUT_MS: z.coerce.number().int().min(1000).max(60000).default(15000),
  MAX_AUDIO_FILE_BYTES: z.coerce.number().int().min(1024).max(25 * 1024 * 1024).default(10 * 1024 * 1024),
  MAX_AUDIO_DURATION_SECONDS: z.coerce.number().int().min(1).max(300).default(60),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.issues);
  process.exit(1);
}

// Ensure Prisma sees the resolved DATABASE_URL even when omitted from .env.
if (!process.env.DATABASE_URL) {
  process.env.DATABASE_URL = parsed.data.DATABASE_URL;
}

export const env = Object.freeze({
  ...parsed.data,
  corsOrigins: parsed.data.CLIENT_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
});
