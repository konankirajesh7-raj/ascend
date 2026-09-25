// Starts `next dev` without AI keys inherited from the OS environment.
// Next.js never lets .env.local override a variable that is already set, so a
// stale GEMINI_API_KEY / GROQ_API_KEY in the Windows user environment would
// silently win over the working keys in .env.local.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Runs from the app folder wherever it is launched from (the preview config
// lives one level up).
const appRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// Windows variable names are case-insensitive, a plain object's keys are not.
const DROP = new Set(['GEMINI_API_KEY', 'GROQ_API_KEY', 'GEMINI_MODEL', 'GROQ_MODEL', 'GROQ_VISION_MODEL']);
const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !DROP.has(name.toUpperCase())));

// `--tz=UTC` runs the server on another clock — production's is UTC, so this
// reproduces server/browser date mismatches (hydration errors) locally.
const args = process.argv.slice(2).filter((arg) => {
  if (!arg.startsWith('--tz=')) return true;
  env.TZ = arg.slice('--tz='.length);
  return false;
});

const child = spawn(`pnpm exec next dev ${args.join(' ')}`.trim(), {
  cwd: appRoot,
  env,
  stdio: 'inherit',
  shell: true,
});
child.on('exit', (code) => process.exit(code ?? 0));
