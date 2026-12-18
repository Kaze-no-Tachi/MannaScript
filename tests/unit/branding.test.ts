import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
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
