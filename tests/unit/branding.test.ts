import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { isMostlyLight } from '../../src/lib/server/logoLight';
import { svgProblem } from '../../src/lib/server/svgCheck';
import { contrast, tooLightOnWhite } from '../../src/lib/color';

describe('SVG logo check', () => {
	it('refuses the malicious fixture', () => {
		expect(svgProblem(readFileSync('fixtures/branding/evil.svg', 'utf8'))).not.toBeNull();
	});
	it.each([
		['<svg><script>alert(1)</script></svg>', 'script'],
		['<svg onload="x()"></svg>', 'event handler'],
		['<svg><a href="javascript:alert(1)"><rect/></a></svg>', 'script link'],
		['<svg><foreignObject><div/></foreignObject></svg>', 'HTML'],
		['<svg><image href="https://example.org/x.png"/></svg>', 'image'],
		['<svg><use href="https://example.org/s.svg#a"/></svg>', 'outside'],
		['<svg><style>@import url(https://example.org/a.css);</style></svg>', 'import'],
		['<svg><style>@font-face { src: url(data:font/woff2;base64,AAAA) }</style></svg>', 'font'],
		['<svg><rect fill="url(https://example.org/p)"/></svg>', 'outside reference'],
		['<!DOCTYPE svg [<!ENTITY x SYSTEM "file:///etc/passwd">]><svg>&x;</svg>', 'entity'],
		['<svg><animate attributeName="href" to="javascript:alert(1)"/></svg>', 'animation'],
		['<html><body/></html>', 'not an SVG']
	])('refuses %s', (svg, why) => {
		expect(svgProblem(svg)).toContain(why);
	});
	it('keeps a plain drawing that links only to its own parts', () => {
		expect(svgProblem(readFileSync('fixtures/branding/plain.svg', 'utf8'))).toBeNull();
	});
});

describe('color contrast warning', () => {
	it('flags light colors and passes MannaScript ink', () => {
		expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 0);
		expect(tooLightOnWhite('#14304D')).toBe(false);
		expect(tooLightOnWhite('#F2C94C')).toBe(true);
		expect(tooLightOnWhite('#777777')).toBe(true);
		expect(tooLightOnWhite('#595959')).toBe(false);
	});
});

describe('a logo that would vanish on white paper', () => {
	const svg = (body: string) => sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="200" height="200">${body}</svg>`)).png().toBuffer();
	it('is light when its solid parts are white or nearly white on a see-through background', async () => {
		expect(await isMostlyLight(await sharp(readFileSync('fixtures/branding/light.svg')).png().toBuffer())).toBe(true);
		expect(await isMostlyLight(await svg('<circle cx="100" cy="100" r="80" fill="#ffffff"/><circle cx="100" cy="100" r="15" fill="#C9A227"/>'))).toBe(true);
	});
	it('is not light when it is dark, mostly colored, or carries its own background', async () => {
		expect(await isMostlyLight(await sharp(readFileSync('fixtures/branding/plain.svg')).png().toBuffer())).toBe(false);
		expect(await isMostlyLight(await svg('<circle cx="100" cy="100" r="80" fill="#14304D"/>'))).toBe(false);
		expect(await isMostlyLight(await svg('<circle cx="100" cy="100" r="80" fill="#ffffff"/><rect x="20" y="20" width="160" height="100" fill="#7A1F1F"/>'))).toBe(false);
		// White on a solid navy square, no transparency: it shows on paper as a navy square.
		expect(await isMostlyLight(await svg('<rect width="200" height="200" fill="#14304D"/><circle cx="100" cy="100" r="80" fill="#ffffff"/>'))).toBe(false);
	});
});
