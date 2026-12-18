/**
 * WCAG AA contrast for every text and background pair the UI uses, in both themes. Tokens are read from
 * src/app.css, so a token change that breaks contrast fails here. Body text needs 4.5:1; UI parts
 * (field borders, focus rings) need 3:1. Translucent fills are blended over the surface they sit on.
 */
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const css = readFileSync('src/app.css', 'utf8');
function tokens(block: string) {
	const out: Record<string, string> = {};
	for (const m of block.matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)) out[m[1]] = m[2].trim();
	return out;
}
const light = tokens(css.slice(css.indexOf(':root {'), css.indexOf('html.large-type')));
const dark = { ...light, ...tokens(css.slice(css.indexOf("html[data-theme='dark'] {"), css.indexOf('color-scheme: dark;'))) };

type RGBA = [number, number, number, number];
function parse(c: string): RGBA {
	if (c.startsWith('#')) {
		const h = c.slice(1);
		return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16), 1];
	}
	const m = c.match(/rgba?\(([^)]+)\)/);
	if (!m) throw new Error('not a color: ' + c);
	const [r, g, b, a = '1'] = m[1].split(',').map((x) => x.trim());
	return [Number(r), Number(g), Number(b), Number(a)];
}
const over = (top: RGBA, under: RGBA): RGBA => [0, 1, 2].map((i) => top[i] * top[3] + under[i] * (1 - top[3])).concat(1) as RGBA;
function lum([r, g, b]: RGBA) {
	const f = (v: number) => {
		const s = v / 255;
		return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
	};
	return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}
function ratio(t: Record<string, string>, fg: string, bg: string, base = 'sf') {
	const surface = parse(t[base]);
	const b = over(parse(t[bg] ?? bg), surface);
	const f = over(parse(t[fg] ?? fg), b);
	const [hi, lo] = [lum(f), lum(b)].sort((x, y) => y - x);
	return (hi + 0.05) / (lo + 0.05);
}

/** [text, background, surface under a translucent background] */
const TEXT: [string, string, string?][] = [
	['tx', 'bg', 'bg'], ['tx', 'sf'], ['tx', 'sf2'], ['tx', 'fbg'],
	['mu', 'sf'], ['mu', 'sf2'], ['mu', 'bg', 'bg'], ['mu', 'fbg'],
	['t2', 'sf'], ['t2', 'sf2'],
	['lk', 'sf'], ['lk', 'sf2'], ['lk', 'bg', 'bg'],
	['onp', 'pr'], ['ptx', 'pt'],
	['stx', 'sd', 'sd'], ['sat', 'sab'], ['sbrand', 'sd', 'sd'], ['sbrand', 'scard', 'sd'], ['stx', 'scard', 'sd'], ['sbrand', 'sfill', 'sd'],
	['nv', 'nvb'], ['gn', 'gnb'], ['gd', 'gdb'], ['rk', 'rkb'], ['gy', 'gyb'], ['ok', 'okb'], ['wn', 'wnb'],
	['nv', 'nvb', 'sf2'], ['ok', 'okb', 'sf2'], ['wn', 'wnb', 'sf2'], ['rk', 'rkb', 'sf2'],
	['rk', 'sf'], ['ok', 'sf'], ['tx', 'nvb'], ['tx', 'wnb'],
	// menu badges: gold on its tint, drawn on the navy sidebar
	['gd', 'gdb', 'sd']
];
/** UI parts: field borders against the field and the card, focus ring against every surface. */
const UI: [string, string, string?][] = [['fb', 'fbg'], ['fb', 'sf'], ['pr', 'sf'], ['pr', 'sf2'], ['pr', 'bg', 'bg'], ['pr', 'fbg'], ['pr', 'pt'], ['sbrand', 'sd', 'sd']];

for (const [name, t] of [['light', light], ['dark', dark]] as const) {
	describe(`contrast, ${name} theme`, () => {
		for (const [fg, bg, base] of TEXT) {
			it(`text --${fg} on --${bg}${base && base !== 'sf' ? ` (over --${base})` : ''} is at least 4.5:1`, () => {
				expect(ratio(t, fg, bg, base ?? 'sf')).toBeGreaterThanOrEqual(4.5);
			});
		}
		for (const [fg, bg, base] of UI) {
			it(`UI part --${fg} on --${bg} is at least 3:1`, () => {
				expect(ratio(t, fg, bg, base ?? 'sf')).toBeGreaterThanOrEqual(3);
			});
		}
	});
}
