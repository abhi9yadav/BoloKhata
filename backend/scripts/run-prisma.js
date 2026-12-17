import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendDir = path.resolve(__dirname, '..');
const rootDir = path.resolve(backendDir, '..');

// Load backend/.env first if present, then root .env without overriding already-set vars.
for (const envPath of [path.join(backendDir, '.env'), path.join(rootDir, '.env')]) {
  if (fs.existsSync(envPath)) {
    dotenv.config({ path: envPath, override: false });
  }
}

if (!process.env.DATABASE_URL) {
  process.env.DATABASE_URL = 'file:./dev.db';
}

const args = process.argv.slice(2);
const prismaEntry = path.join(backendDir, 'node_modules', 'prisma', 'build', 'index.js');

const result = spawnSync(process.execPath, [prismaEntry, ...args], {
  cwd: backendDir,
  stdio: 'inherit',
  env: process.env,
});

process.exit(result.status ?? 1);
