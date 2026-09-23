#!/usr/bin/env node
/**
 * P2-05 / P2-06 — turn every raw clip in scripts/pixverse/raw/ into the four
 * web deliverables the app actually loads, and refuse to ship anything over 5 MB.
 *
 *   <name>.webm          VP9, the primary source
 *   <name>.mp4           H.264 fallback for browsers without VP9
 *   <name>-mobile.webm   640px-wide variant for phones
 *   <name>-poster.jpg    poster frame shown before playback / on failure
 *
 *   node scripts/pixverse/postprocess.mjs
 *   node scripts/pixverse/postprocess.mjs --in some/dir --out some/other/dir
 *   node scripts/pixverse/postprocess.mjs --check      # verify ffmpeg only
 *
 * Needs ffmpeg on PATH. Spends no credits and hits no network.
 */
import { mkdir, readdir, stat, unlink } from 'node:fs/promises';
import path from 'node:path';
import { PUBLIC_VIDEO_DIR, RAW_DIR, formatBytes, parseArgs, run } from './lib.mjs';

const VIDEO_EXT = /\.(mp4|mov|m4v|webm)$/i;
const MAX_BYTES = 5 * 1024 * 1024;
const FFMPEG_BASE = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y'];

/** Each variant re-encodes at a higher CRF if it lands over the 5 MB budget. */
const VARIANTS = [
  {
    suffix: '.webm',
    label: 'VP9',
    startCrf: 34,
    maxCrf: 63,
    args: (input, output, crf) => [
      ...FFMPEG_BASE,
      '-i', input,
      '-c:v', 'libvpx-vp9',
      '-b:v', '0',
      '-crf', String(crf),
      '-row-mt', '1',
      '-pix_fmt', 'yuv420p',
      '-an',
      output,
    ],
  },
  {
    suffix: '.mp4',
    label: 'H.264 fallback',
    startCrf: 28,
    maxCrf: 51,
    args: (input, output, crf) => [
      ...FFMPEG_BASE,
      '-i', input,
      '-c:v', 'libx264',
      '-crf', String(crf),
      '-preset', 'slow',
      '-pix_fmt', 'yuv420p',
      '-movflags', '+faststart',
      '-an',
      output,
    ],
  },
  {
    suffix: '-mobile.webm',
    label: 'mobile VP9',
    startCrf: 40,
    maxCrf: 63,
    args: (input, output, crf) => [
      ...FFMPEG_BASE,
      '-i', input,
      '-vf', 'scale=640:-2',
      '-c:v', 'libvpx-vp9',
      '-b:v', '0',
      '-crf', String(crf),
      '-row-mt', '1',
      '-pix_fmt', 'yuv420p',
      '-an',
      output,
    ],
  },
  {
    suffix: '-poster.jpg',
    label: 'poster frame',
    startCrf: 4, // -q:v for mjpeg, 2 (best) .. 31 (worst)
    maxCrf: 20,
    args: (input, output, quality) => [
      ...FFMPEG_BASE,
      '-ss', '0.5',
      '-i', input,
      '-frames:v', '1',
      '-q:v', String(quality),
      output,
    ],
  },
];

async function ensureFfmpeg() {
  try {
    const { stdout } = await run('ffmpeg', ['-version'], { capture: true });
    return stdout.split('\n')[0].trim();
  } catch {
    throw new Error('ffmpeg is not on PATH. Install it (https://ffmpeg.org/download.html) and re-run.');
  }
}

async function sizeOf(file) {
  const { size } = await stat(file);
  return size;
}

async function encodeVariant(variant, input, output) {
  let quality = variant.startCrf;
  const attempts = [];

  for (;;) {
    await run('ffmpeg', variant.args(input, output, quality), { capture: true });
    const size = await sizeOf(output);
    attempts.push({ quality, size });

    if (size <= MAX_BYTES) return { size, quality, attempts };

    const next = Math.min(quality + 6, variant.maxCrf);
    if (next === quality) {
      await unlink(output).catch(() => {});
      const tried = attempts.map((a) => `q=${a.quality} -> ${formatBytes(a.size)}`).join(', ');
      throw new Error(
        `${path.basename(output)} stays over the 5 MB budget even at the worst quality setting (${tried}). ` +
          'Shorten the clip or lower its resolution before re-running.'
      );
    }
    quality = next;
  }
}

async function main() {
  const { flags } = parseArgs();
  const version = await ensureFfmpeg();

  if (flags.check) {
    console.log(`ffmpeg available: ${version}`);
    return;
  }

  const inDir = typeof flags.in === 'string' ? path.resolve(flags.in) : RAW_DIR;
  const outDir = typeof flags.out === 'string' ? path.resolve(flags.out) : PUBLIC_VIDEO_DIR;

  let entries;
  try {
    entries = (await readdir(inDir)).filter((entry) => VIDEO_EXT.test(entry)).sort();
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    entries = [];
  }

  if (entries.length === 0) {
    throw new Error(
      `No source clips in ${inDir}. Run \`node scripts/pixverse/generate.mjs\` first (that step spends PixVerse credits), or drop clips in there by hand.`
    );
  }

  await mkdir(outDir, { recursive: true });
  console.log(`${version}\n${entries.length} source clip(s) in ${inDir} -> ${outDir}\n`);

  const only = typeof flags.only === 'string' ? flags.only.split(',').map((entry) => entry.trim()) : null;

  for (const entry of entries) {
    const name = entry.replace(VIDEO_EXT, '');
    if (only && !only.includes(name)) continue;

    const input = path.join(inDir, entry);
    console.log(`${name} (source ${formatBytes(await sizeOf(input))})`);

    for (const variant of VARIANTS) {
      const output = path.join(outDir, `${name}${variant.suffix}`);
      const { size, quality, attempts } = await encodeVariant(variant, input, output);
      const retried = attempts.length > 1 ? ` after ${attempts.length} passes` : '';
      console.log(`  ${path.basename(output).padEnd(30)} ${formatBytes(size).padStart(9)}  ${variant.label} q=${quality}${retried}`);
    }
    console.log('');
  }

  console.log(`All outputs are under the ${formatBytes(MAX_BYTES)} budget.`);
}

main().catch((error) => {
  console.error(`\npixverse postprocess failed: ${error.message}`);
  process.exitCode = 1;
});
