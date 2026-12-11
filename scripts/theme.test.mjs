import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync(new URL('../src/style.css', import.meta.url), 'utf8');
const tokens = Object.fromEntries([...css.matchAll(/--([a-z-]+):light-dark\((#[0-9a-f]+),(#[0-9a-f]+)\)/g)].map(([, name, ...pair]) => [name, pair]));
const luminance = hex => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16) / 255).map(v => v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4)
  .reduce((sum, v, i) => sum + v * [.2126, .7152, .0722][i], 0);
const contrast = (a, b) => { const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x); return (hi + .05) / (lo + .05); };

test('text keeps a contrast of 4.5:1 on its backgrounds in both themes', () => {
  const pairs = { ink: ['page', 'panel', 'sheet', 'raised', 'well', 'hover', 'label'], muted: ['page', 'panel', 'sheet', 'well'], accent: ['panel', 'sheet', 'hover'], 'on-accent': ['accent', 'bad-ink'],
    'bad-ink': ['panel'], 'warn-ink': ['panel', 'warn-fill', 'tag'], 'good-ink': ['panel', 'good-fill'], 'select-ink': ['select-fill'] };
  const low = Object.entries(pairs).flatMap(([text, grounds]) => grounds.flatMap(ground => ['light', 'dark'].map((theme, i) => [`${text} on ${ground}, ${theme}`, contrast(tokens[text][i], tokens[ground][i])])))
    .filter(([, ratio]) => ratio < 4.5);
  assert.deepEqual(low, []);
});

test('every token used is defined', () => {
  const used = new Set([...css.matchAll(/var\(--([a-z-]+)\)/g)].map(m => m[1]));
  assert.deepEqual([...used].filter(name => !(name in tokens) && name !== 'glass-ink'), []);
});
