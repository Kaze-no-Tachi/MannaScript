/** Email (emails.md): every template renders in the layout, edits show, placeholders are checked, unsubscribe tokens are narrow. */
import { describe, it, expect } from 'vitest';
import { EMAILS, emailDef } from '../../src/lib/server/email/catalog';
import { fill, plainList, renderEmail, rolesInWords, unknownPlaceholders } from '../../src/lib/server/email/define';
import { esc, renderLayout, type Brand } from '../../src/lib/server/email/layout';
import { readUnsubscribeToken, unsubscribeToken } from '../../src/lib/server/email/unsubscribe';
import { deviceOf, ipRange } from '../../src/lib/server/email/device';

const brand: Brand = { name: 'Grace Example Baptist Church', address: '100 Sample Road, Springfield, IL 62701', phone: '(555) 010-0100', website: 'example.org', primary: '#1E4E86', accent: '#8A5E12', hasLogo: true };
const EM_DASH = String.fromCharCode(0x2014);

describe('templates', () => {
	it.each(EMAILS.map((e) => [e.key, e] as const))('%s renders HTML and text with sample data', (_key, def) => {
		const r = renderEmail(def, def.sample, brand, {}, { logoSrc: 'data:image/png;base64,AAAA', unsubscribeUrl: def.digest ? 'https://church.example.org/unsubscribe/x' : undefined });
		for (const out of [r.subject, r.html, r.text]) {
			expect(out).not.toMatch(/undefined|\bnull\b|NaN|\[object /);
			expect(out).not.toContain(EM_DASH);
			// Every placeholder was filled.
			expect(out).not.toMatch(/\{[a-zA-Z]+\}/);
		}
		expect(r.subject.length).toBeGreaterThan(5);
		expect(r.html).toContain('<!DOCTYPE html>');
		expect(r.html).toContain(esc(brand.name));
		expect(r.html).toContain('prefers-color-scheme: dark');
		expect(r.text).toContain('100 Sample Road');
		const c = def.content(def.sample);
		if (c.button) {
			// The link is written out under the button, in both versions.
			expect(r.html.split(esc(c.button.url)).length).toBeGreaterThan(2);
			expect(r.text).toContain(c.button.url);
		}
		if (def.digest) expect(r.text).toContain('Stop these emails: https://church.example.org/unsubscribe/x');
		// No tracking: the only image is the logo, and links are left as written.
		expect(r.html.match(/<img /g)?.length ?? 0).toBe(1);
	});

	it('shows an edited subject and opening, filled in', () => {
		const def = emailDef('invite');
		const r = renderEmail(def, def.sample, brand, { subject: 'Welcome to {church}, {name}', intro: '{inviter} wants you on board as {roles}.' });
		expect(r.subject).toBe('Welcome to Grace Example Baptist Church, Pat Example');
		expect(r.text).toContain('Pastor Smith wants you on board as a Clerk and Treasurer.');
		// The fixed parts stay.
		expect(r.text).toContain('The link works once and expires in 48 hours.');
		expect(r.text).toContain('Or sign in with Google using this email address.');
	});

	it('uses the default wording when nothing is edited', () => {
		const def = emailDef('invite');
		const r = renderEmail(def, { ...def.sample, google: false, roles: ['Administrator'] }, brand);
		expect(r.subject).toBe("Pastor Smith added you to Grace Example Baptist Church's MannaScript");
		expect(r.text).toContain('as an Administrator.');
		expect(r.text).not.toContain('Google');
	});

	it('finds placeholders a template does not have', () => {
		expect(unknownPlaceholders(emailDef('invite'), 'Hi {name} from {church}')).toEqual([]);
		expect(unknownPlaceholders(emailDef('invite'), 'Hi {nmae}')).toEqual(['nmae']);
		expect(fill('{a} and {b}', { a: 'one' })).toBe('one and {b}');
	});

	it('says roles and lists in plain words', () => {
		expect(rolesInWords(['Clerk', 'Treasurer'])).toBe('a Clerk and Treasurer');
		expect(rolesInWords(['Administrator'])).toBe('an Administrator');
		expect(rolesInWords([])).toBe('a user with no roles yet');
		expect(plainList(['A', 'B', 'C'])).toBe('A, B and C');
	});

	it('never puts amounts in the statement email', () => {
		const def = emailDef('statement');
		const r = renderEmail(def, def.sample, brand);
		expect(r.text).not.toMatch(/\$\s?\d/);
		expect(r.html).not.toMatch(/\$\s?\d/);
	});

	it('escapes what people typed', () => {
		const { html } = renderLayout({ ...brand, name: '<script>x</script>' }, { intro: 'Tom & "Jerry"', why: 'because' }, { subject: 's' });
		expect(html).not.toContain('<script>x');
		expect(html).toContain('Tom &amp; &quot;Jerry&quot;');
	});

	it('keeps the button readable when the church color is too light', () => {
		const { html } = renderLayout({ ...brand, primary: '#FFEE88' }, { intro: 'x', why: 'y', button: { label: 'Go', url: 'https://example.org/' } }, { subject: 's' });
		expect(html).toContain('bgcolor="#1E4E86"');
	});

	it('security notices carry no link or code', () => {
		for (const def of EMAILS.filter((e) => e.key.startsWith('security_'))) {
			const r = renderEmail(def, def.sample, brand);
			expect(r.text).toContain("If this wasn't you, contact the church office.");
			expect(r.text).not.toMatch(/https?:\/\//);
			expect(def.required).toBe(true);
		}
	});
});

describe('the unsubscribe token', () => {
	it('unsubscribes that recipient from that digest only', () => {
		const t = unsubscribeToken('user:abc123', 'follow_ups_due');
		expect(readUnsubscribeToken(t)).toEqual({ recipient: 'user:abc123', key: 'follow_ups_due' });
	});
	it('refuses a changed token, another email, or an email that is not a digest', () => {
		const t = unsubscribeToken('user:abc123', 'follow_ups_due');
		const [, sig] = t.split('.');
		const other = Buffer.from('user:someoneelse|follow_ups_due').toString('base64url');
		expect(readUnsubscribeToken(`${other}.${sig}`)).toBeNull();
		const swapped = Buffer.from('user:abc123|weekly_summary').toString('base64url');
		expect(readUnsubscribeToken(`${swapped}.${sig}`)).toBeNull();
		expect(readUnsubscribeToken(unsubscribeToken('user:abc123', 'invite'))).toBeNull();
		expect(readUnsubscribeToken('nonsense')).toBeNull();
		expect(readUnsubscribeToken(t.slice(0, -2) + 'xx')).toBeNull();
	});
});

describe('new-device detection', () => {
	it('names the device', () => {
		expect(deviceOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36')).toBe('Chrome on Windows');
		expect(deviceOf('Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1')).toBe('Safari on iPhone');
		expect(deviceOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36 Edg/131.0')).toBe('Edge on Windows');
		expect(deviceOf(null)).toBe('a browser on an unknown device');
	});
	it('groups addresses by network', () => {
		expect(ipRange('203.0.113.24')).toBe('203.0.113');
		expect(ipRange('::ffff:203.0.113.24')).toBe('203.0.113');
		expect(ipRange('2001:db8:1234:5678::1')).toBe('2001:db8:1234');
		expect(ipRange(null)).toBe('');
	});
});
