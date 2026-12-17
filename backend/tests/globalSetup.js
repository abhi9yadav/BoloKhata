import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const backendDir = path.resolve(__dirname, '..');

export default function globalSetup() {
  const prismaEntry = path.join(backendDir, 'node_modules', 'prisma', 'build', 'index.js');
  const result = spawnSync(process.execPath, [prismaEntry, 'db', 'push', '--skip-generate'], {
    cwd: backendDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      DATABASE_URL: 'file:./test.db',
    },
  });

  if (result.status !== 0) {
    throw new Error(`Failed to sync test.db schema (exit code ${result.status})`);
  }
}
