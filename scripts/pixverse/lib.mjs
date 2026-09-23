import { spawn } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(SCRIPT_DIR, '..', '..');
export const RAW_DIR = path.join(SCRIPT_DIR, 'raw');
export const PUBLIC_VIDEO_DIR = path.join(PROJECT_ROOT, 'public', 'videos');

/** Windows resolves `pixverse`/`ffmpeg` through .cmd shims, which need a shell. */
export const NEEDS_SHELL = process.platform === 'win32';

export function parseArgs(argv = process.argv.slice(2)) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (!token.startsWith('--')) {
      positional.push(token);
      continue;
    }
    const [name, inlineValue] = token.slice(2).split(/=(.*)/s);
    const next = argv[i + 1];
    if (inlineValue !== undefined) {
      flags[name] = inlineValue;
    } else if (next && !next.startsWith('--')) {
      flags[name] = next;
      i++;
    } else {
      flags[name] = true;
    }
  }
  return { flags, positional };
}

export function run(command, args, { capture = false, cwd = PROJECT_ROOT, env, shell = false } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd,
      shell,
      env: env ? { ...process.env, ...env } : process.env,
      stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    });

    let stdout = '';
    let stderr = '';
    if (capture) {
      child.stdout.on('data', (chunk) => { stdout += chunk; });
      child.stderr.on('data', (chunk) => { stderr += chunk; });
    }

    let settled = false;
    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      // On Windows a bare `pixverse` is a .cmd shim, which spawn can only launch
      // through a shell. Real .exe binaries (ffmpeg) launch directly, so only
      // fall back when the direct launch could not find the command at all.
      if (error.code === 'ENOENT' && NEEDS_SHELL && !shell) {
        run(command, args, { capture, cwd, env, shell: true }).then(resolve, reject);
        return;
      }
      reject(new Error(`Failed to start \`${command}\`: ${error.message}`));
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      if (code === 0) {
        resolve({ stdout, stderr, code });
        return;
      }
      const detail = capture ? `\n${stderr.trim() || stdout.trim()}` : '';
      reject(new Error(`\`${command} ${args.join(' ')}\` exited with code ${code}${detail}`));
    });
  });
}

/**
 * CLI output is not guaranteed to be pure JSON even with --json (update notices,
 * progress lines). Take the last balanced JSON value in the stream.
 */
export function extractJson(text) {
  const openers = { '{': '}', '[': ']' };
  for (let start = text.length - 1; start >= 0; start--) {
    const char = text[start];
    if (!(char in openers)) continue;
    let depth = 0;
    let inString = false;
    let escaped = false;
    for (let i = start; i < text.length; i++) {
      const current = text[i];
      if (inString) {
        if (escaped) escaped = false;
        else if (current.charCodeAt(0) === 92) escaped = true; // backslash
        else if (current === '"') inString = false;
        continue;
      }
      if (current === '"') inString = true;
      else if (current === char) depth++;
      else if (current === openers[char]) {
        depth--;
        if (depth === 0) {
          try {
            return JSON.parse(text.slice(start, i + 1));
          } catch {
            break;
          }
        }
      }
    }
  }
  return null;
}

const ID_KEY = /^(video_?id|task_?id|asset_?id|id)$/i;

/** The CLI nests the created id differently per command/version; find it anywhere. */
export function findId(value, seen = new Set()) {
  if (value == null || typeof value !== 'object' || seen.has(value)) return null;
  seen.add(value);
  if (Array.isArray(value)) {
    for (const entry of value) {
      const found = findId(entry, seen);
      if (found != null) return found;
    }
    return null;
  }
  for (const [key, entry] of Object.entries(value)) {
    if (ID_KEY.test(key) && (typeof entry === 'number' || (typeof entry === 'string' && entry.trim()))) {
      return String(entry).trim();
    }
  }
  for (const entry of Object.values(value)) {
    const found = findId(entry, seen);
    if (found != null) return found;
  }
  return null;
}

export async function loadManifest() {
  const raw = await readFile(path.join(SCRIPT_DIR, 'prompts.json'), 'utf8');
  const manifest = JSON.parse(raw);
  const defaults = manifest.defaults ?? {};
  return manifest.videos.map((video) => ({ ...defaults, ...video }));
}

export function formatBytes(bytes) {
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}
