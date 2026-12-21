/**
 * Users page wording (users-page.md): "Last active" at its boundaries, device names from user agents, and
 * the "Needs two-factor" chip only where the policy requires two-factor.
 */
import { describe, it, expect } from 'vitest';
import { lastActiveText, accessSentence } from '../../src/lib/userAccess';
import { describeUserAgent } from '../../src/lib/userAgent';
import { twoFactorState } from '../../src/lib/twoFactorPolicy';

const TZ = 'America/Chicago';
// 3:00 pm on Sunday, December 20, 2026, in Chicago.
const now = new Date('2026-12-20T21:00:00Z');
const ago = (ms: number) => new Date(now.getTime() - ms);
const MIN = 60_000;

describe('last active', () => {
	it('says Active now under five minutes, and Today with the time from five minutes on', () => {
		expect(lastActiveText(now, now, { timeZone: TZ })).toBe('Active now');
		expect(lastActiveText(ago(4 * MIN + 59_000), now, { timeZone: TZ })).toBe('Active now');
		expect(lastActiveText(ago(5 * MIN), now, { timeZone: TZ })).toBe('Today, 2:55 pm');
		expect(lastActiveText(new Date('2026-12-20T06:00:00Z'), now, { timeZone: TZ })).toBe('Today, 12:00 am');
	});
	it('says Yesterday across midnight in the church time zone, then the date', () => {
		expect(lastActiveText(new Date('2026-12-20T05:59:00Z'), now, { timeZone: TZ })).toBe('Yesterday');
		expect(lastActiveText(new Date('2026-12-19T06:00:00Z'), now, { timeZone: TZ })).toBe('Yesterday');
		expect(lastActiveText(new Date('2026-12-19T05:59:00Z'), now, { timeZone: TZ })).toBe('Dec 18');
		expect(lastActiveText(new Date('2026-01-01T18:00:00Z'), now, { timeZone: TZ })).toBe('Jan 1');
		expect(lastActiveText(new Date('2025-12-12T18:00:00Z'), now, { timeZone: TZ })).toBe('Dec 12, 2025');
	});
	it('takes an ISO string too', () => {
		expect(lastActiveText(ago(2 * MIN).toISOString(), now, { timeZone: TZ })).toBe('Active now');
	});
	it('says Never signed in, or Invite not used while an invite is waiting', () => {
		expect(lastActiveText(null, now)).toBe('Never signed in');
		expect(lastActiveText(null, now, { invite: 'pending' })).toBe('Invite not used');
		expect(lastActiveText(null, now, { invite: 'expired' })).toBe('Invite expired');
		expect(lastActiveText(null, now, { invite: true })).toBe('Invite not used');
	});
});

describe('device names', () => {
	const cases: [string, string][] = [
		['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', 'Chrome on Windows'],
		['Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0', 'Edge on Windows'],
		['Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0', 'Firefox on Windows'],
		['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15', 'Safari on Mac'],
		['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', 'Chrome on Mac'],
		['Mozilla/5.0 (Macintosh; Intel Mac OS X 14.7; rv:133.0) Gecko/20100101 Firefox/133.0', 'Firefox on Mac'],
		['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0', 'Edge on Mac'],
		['Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1', 'Safari on iPhone'],
		['Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1', 'Chrome on iPhone'],
		['Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15', 'Firefox on iPhone'],
		['Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) EdgiOS/131.0.2903.68 Version/18.0 Mobile/15E148 Safari/604.1', 'Edge on iPhone'],
		['Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.81 Mobile Safari/537.36', 'Chrome on Android'],
		['Mozilla/5.0 (Android 14; Mobile; rv:133.0) Gecko/133.0 Firefox/133.0', 'Firefox on Android'],
		['Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.6778.81 Mobile Safari/537.36 EdgA/131.0.2903.70', 'Edge on Android'],
		['Mozilla/5.0 (Linux; Android 14; SM-S921U) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/26.0 Chrome/122.0.0.0 Mobile Safari/537.36', 'Samsung Internet on Android']
	];
	for (const [ua, want] of cases) it(want, () => expect(describeUserAgent(ua)).toBe(want));
	it('falls back plainly', () => {
		expect(describeUserAgent(null)).toBe('Unknown device');
		expect(describeUserAgent('')).toBe('Unknown device');
		expect(describeUserAgent('curl/8.5.0')).toBe('Unknown device');
		expect(describeUserAgent('SomeApp/1.0 (Windows NT 10.0)')).toBe('Windows computer');
	});
});

describe('the two-factor chip', () => {
	const base = { accountFlag: false, seesGiving: false, enabled: false };
	it('says on whenever it is on', () => {
		expect(twoFactorState({ ...base, policy: 'per_account', enabled: true })).toBe('on');
	});
	it('says Needs two-factor only where the policy or the account requires it', () => {
		expect(twoFactorState({ ...base, policy: 'per_account', seesGiving: true })).toBe('off');
		expect(twoFactorState({ ...base, policy: 'giving_roles', seesGiving: false })).toBe('off');
		expect(twoFactorState({ ...base, policy: 'giving_roles', seesGiving: true })).toBe('needs');
		expect(twoFactorState({ ...base, policy: 'everyone' })).toBe('needs');
		expect(twoFactorState({ ...base, policy: 'per_account', accountFlag: true })).toBe('needs');
	});
});

describe('access summary', () => {
	it('reads from the permissions', () => {
		const s = accessSentence(['giving.view', 'people.view']);
		expect(s).toContain('Can see giving: yes.');
		expect(s).toContain('Pastoral notes: no.');
		expect(s).toContain('Can manage users: no.');
		expect(s).not.toMatch(/\u2014/);
	});
});
