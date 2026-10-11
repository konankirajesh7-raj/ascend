import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

import { goalPalette, levels, palette, resolveGoalColor, withAlpha } from '@/styles/theme';

const css = fs.readFileSync(new URL('../src/app/globals.css', import.meta.url), 'utf8');

/** `--name: value;` pairs inside the first block that starts with `selector {`. */
function variables(selector) {
  const start = css.indexOf(`${selector} {`);
  assert.notEqual(start, -1, `${selector} block exists in globals.css`);
  const block = css.slice(start, css.indexOf('\n}', start));
  return Object.fromEntries([...block.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)].map((match) => [match[1], match[2].trim()]));
}

const kebab = (name) => name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

// Three.js and canvas code reads src/styles/theme.ts; everything else reads the
// CSS variables. If the two drift, a chart is one colour and its legend another.
for (const [theme, selector] of [['light', ':root'], ['dark', '.dark']]) {
  test(`theme.ts ${theme} palette matches the CSS variables`, () => {
    const vars = variables(selector);
    for (const [name, hex] of Object.entries(palette[theme])) {
      assert.equal(vars[kebab(name)]?.toUpperCase(), hex.toUpperCase(), `--${kebab(name)} (${theme})`);
    }
  });
}

test('every token used by a Tailwind utility is defined in both themes', () => {
  const light = variables(':root');
  const dark = variables('.dark');
  const used = [...css.matchAll(/--color-[a-z0-9-]+:\s*var\(--([a-z0-9-]+)\)/g)].map((match) => match[1]);
  assert.ok(used.length > 20, 'the @theme block maps the tokens');
  for (const name of used) {
    assert.ok(light[name], `--${name} is defined for light`);
    assert.ok(dark[name], `--${name} is defined for dark`);
  }
});

function contrast(a, b) {
  const luminance = (hex) => {
    const value = Number.parseInt(hex.slice(1), 16);
    const channel = (shift) => {
      const v = ((value >> shift) & 255) / 255;
      return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * channel(16) + 0.7152 * channel(8) + 0.0722 * channel(0);
  };
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test('text colours pass WCAG AA on the card surface in both themes', () => {
  for (const theme of ['light', 'dark']) {
    const colors = palette[theme];
    for (const name of ['fg', 'muted', 'primaryInk', 'accentInk', 'successInk', 'warningInk', 'dangerInk', 'infoInk', 'goldInk']) {
      const ratio = contrast(colors[name], colors.surface);
      assert.ok(ratio >= 4.5, `${theme} ${name} on surface is ${ratio.toFixed(2)}:1`);
    }
  }
});

test('white text is readable on the filled buttons', () => {
  for (const theme of ['light', 'dark']) {
    for (const name of ['primary', 'danger']) {
      const ratio = contrast('#FFFFFF', palette[theme][name]);
      assert.ok(ratio >= 4.4, `white on ${theme} ${name} is ${ratio.toFixed(2)}:1`);
    }
  }
});

test('level and goal colours are plain #RRGGBB, so an alpha can be appended', () => {
  for (const { color, name } of levels) assert.match(color, /^#[0-9A-F]{6}$/, name);
  for (const color of goalPalette) assert.match(color, /^#[0-9A-F]{6}$/);
});

test('goals saved in the old neon palette are drawn in today\'s colours', () => {
  assert.equal(resolveGoalColor('#64FFDA'), '#0D9488');
  assert.equal(resolveGoalColor('#64ffda'), '#0D9488', 'case does not matter');
  assert.equal(resolveGoalColor('#F59E0B'), '#D97706', 'notice goals made by commit_circular');
  assert.equal(resolveGoalColor('#123456'), '#123456', 'a custom colour is kept');
  assert.equal(resolveGoalColor(null), goalPalette[0]);
  for (const color of goalPalette) assert.equal(resolveGoalColor(color), color, 'today\'s palette is left alone');
});

test('withAlpha turns a hex colour into rgba()', () => {
  assert.equal(withAlpha('#4F46E5', 0.5), 'rgba(79, 70, 229, 0.5)');
});
