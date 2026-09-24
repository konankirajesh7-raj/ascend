import { existsSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const srcRoot = path.join(projectRoot, 'src');

const CANDIDATE_SUFFIXES = ['', '.ts', '.tsx', '.mjs', '.js', '/index.ts', '/index.tsx'];

/**
 * Resolves the `@/*` path alias from tsconfig.json so tests can import the real
 * application modules. Without this the suite could only re-declare the logic
 * it claims to verify, which is exactly how the points formula drifted out of
 * spec while the tests stayed green.
 */
export function resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('@/')) {
    const base = path.join(srcRoot, specifier.slice(2));
    for (const suffix of CANDIDATE_SUFFIXES) {
      const candidate = base + suffix;
      if (existsSync(candidate)) {
        return { url: pathToFileURL(candidate).href, shortCircuit: true };
      }
    }
    throw new Error(`Could not resolve path alias "${specifier}" under ${srcRoot}`);
  }

  // TypeScript sources import siblings without an extension ('./registry');
  // Node's ESM resolver needs the file name spelled out.
  const fromSource = context.parentURL && /\.tsx?$/.test(context.parentURL);
  if (fromSource && /^\.\.?\//.test(specifier) && !path.extname(specifier)) {
    const base = path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier);
    for (const suffix of CANDIDATE_SUFFIXES.slice(1)) {
      if (existsSync(base + suffix)) {
        return { url: pathToFileURL(base + suffix).href, shortCircuit: true };
      }
    }
  }
  return nextResolve(specifier, context);
}
