#!/usr/bin/env node
/**
 * P2-01 .. P2-04 — generate the four ASCEND source clips with the PixVerse CLI.
 *
 * This step SPENDS PIXVERSE CREDITS. Nothing here runs as part of the app build;
 * it is a one-off asset step the project owner runs with their own account.
 *
 *   node scripts/pixverse/generate.mjs --dry-run        # print the exact commands, spend nothing
 *   node scripts/pixverse/generate.mjs                  # generate everything still missing
 *   node scripts/pixverse/generate.mjs --only hero      # generate one entry
 *
 * Raw downloads land in scripts/pixverse/raw/; run postprocess.mjs afterwards.
 */
import { mkdir, readdir, rename, stat } from 'node:fs/promises';
import path from 'node:path';
import {
  RAW_DIR,
  extractJson,
  findId,
  formatBytes,
  loadManifest,
  parseArgs,
  run,
} from './lib.mjs';

const VIDEO_EXT = /\.(mp4|mov|m4v|webm)$/i;
const DEFAULT_TIMEOUT_SECONDS = 900;

function quote(value) {
  return /[\s"']/.test(value) ? JSON.stringify(value) : value;
}

function buildCreateArgs(video, { offPeak, fresh }) {
  // The backend dedupes on the idempotency key, so a stable key makes a repeated
  // run return the original task instead of charging for a second generation.
  const key = fresh
    ? `ascend-${video.name}-${Date.now()}`
    : `ascend-${video.name}-${video.model}-${video.quality}-${video.duration}`;

  const args = [
    'create',
    'video',
    '--prompt',
    video.prompt,
    '--model',
    video.model,
    '--quality',
    video.quality,
    '--aspect-ratio',
    video.aspectRatio,
    '--duration',
    String(video.duration),
    video.audio ? '--audio' : '--no-audio',
    '--idempotency-key',
    key,
    '--no-wait',
    '--json',
  ];
  if (offPeak) args.push('--off-peak');
  return args;
}

async function listVideoFiles(dir) {
  try {
    const entries = await readdir(dir);
    return entries.filter((entry) => VIDEO_EXT.test(entry));
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

async function existingRawFile(name) {
  const files = await listVideoFiles(RAW_DIR);
  return files.find((file) => file.replace(VIDEO_EXT, '') === name) ?? null;
}

async function preflight() {
  try {
    await run('pixverse', ['--version'], { capture: true });
  } catch {
    throw new Error(
      'The `pixverse` CLI is not on PATH. Install it with `npm i -g pixverse`, then run `pixverse auth login`.'
    );
  }

  try {
    await run('pixverse', ['auth', 'status', '--json'], { capture: true });
  } catch {
    throw new Error(
      'PixVerse is not authenticated. Run `pixverse auth login` (OAuth device flow), or export PIXVERSE_API_KEY before running this script.'
    );
  }
}

async function createTask(video, options) {
  const args = buildCreateArgs(video, options);
  const { stdout, stderr } = await run('pixverse', args, { capture: true });
  const payload = extractJson(stdout) ?? extractJson(stderr);
  const id = payload ? findId(payload) : null;
  if (!id) {
    throw new Error(
      `Could not read a task id out of the PixVerse response for "${video.name}". Raw output:\n${stdout || stderr}`
    );
  }
  return id;
}

async function download(video, id) {
  const before = new Set(await listVideoFiles(RAW_DIR));
  await run('pixverse', ['asset', 'download', id, '--type', 'video', '--dest', RAW_DIR, '--json'], {
    capture: true,
  });

  const after = await listVideoFiles(RAW_DIR);
  const added = after.filter((file) => !before.has(file));
  if (added.length === 0) {
    throw new Error(`PixVerse reported a successful download for ${id} but no new file appeared in ${RAW_DIR}.`);
  }

  // Newest wins if the CLI wrote more than one file (e.g. --count > 1).
  const withTimes = await Promise.all(
    added.map(async (file) => ({ file, mtime: (await stat(path.join(RAW_DIR, file))).mtimeMs }))
  );
  withTimes.sort((a, b) => b.mtime - a.mtime);
  const downloaded = withTimes[0].file;

  const ext = path.extname(downloaded).toLowerCase();
  const target = path.join(RAW_DIR, `${video.name}${ext}`);
  if (path.join(RAW_DIR, downloaded) !== target) {
    await rename(path.join(RAW_DIR, downloaded), target);
  }
  return target;
}

async function main() {
  const { flags } = parseArgs();
  const dryRun = Boolean(flags['dry-run']);
  const force = Boolean(flags.force);
  const options = { offPeak: Boolean(flags['off-peak']), fresh: Boolean(flags.fresh) };
  const timeout = String(flags.timeout ?? DEFAULT_TIMEOUT_SECONDS);

  const manifest = await loadManifest();
  const only = typeof flags.only === 'string' ? flags.only.split(',').map((entry) => entry.trim()) : null;
  const selected = only ? manifest.filter((video) => only.includes(video.name)) : manifest;

  if (selected.length === 0) {
    throw new Error(
      `No manifest entry matched --only. Available: ${manifest.map((video) => video.name).join(', ')}`
    );
  }

  await mkdir(RAW_DIR, { recursive: true });

  if (dryRun) {
    console.log('Dry run — nothing is submitted and no credits are spent.\n');
    for (const video of selected) {
      const args = buildCreateArgs(video, options);
      console.log(`# ${video.planItem} ${video.name} — ${video.usage}`);
      console.log(`pixverse ${args.map(quote).join(' ')}`);
      console.log(`pixverse task wait <id> --type video --timeout ${timeout} --json`);
      console.log(`pixverse asset download <id> --type video --dest ${quote(RAW_DIR)} --json\n`);
    }
    return;
  }

  await preflight();

  for (const video of selected) {
    const existing = force ? null : await existingRawFile(video.name);
    if (existing) {
      console.log(`- ${video.name}: already downloaded (${existing}); pass --force to regenerate.`);
      continue;
    }

    console.log(`- ${video.name} (${video.planItem}): submitting ${video.model} ${video.quality} ${video.aspectRatio} ${video.duration}s ...`);
    const id = await createTask(video, options);
    console.log(`  task ${id} accepted; waiting (timeout ${timeout}s) ...`);
    await run('pixverse', ['task', 'wait', id, '--type', 'video', '--timeout', timeout, '--json'], {
      capture: true,
    });

    const file = await download(video, id);
    const { size } = await stat(file);
    console.log(`  saved ${path.relative(process.cwd(), file)} (${formatBytes(size)})`);
  }

  console.log('\nDone. Next: node scripts/pixverse/postprocess.mjs');
}

main().catch((error) => {
  console.error(`\npixverse generate failed: ${error.message}`);
  process.exitCode = 1;
});
