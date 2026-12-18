import { describe, it, expect, beforeEach } from 'vitest';
import { realClientIp, resetProxyCache } from '../../src/lib/server/clientIp';

const src = (socket: string, headers: Record<string, string> = {}) => ({ socket, header: (n: string) => headers[n.toLowerCase()] ?? null });
const proxyAt = (ip: string) => async () => [ip];

describe('the real client IP', () => {
	beforeEach(() => resetProxyCache());

	it('uses the connection when no proxy is trusted, whatever the headers say', async () => {
		expect(await realClientIp(src('203.0.113.9', { 'cf-connecting-ip': '1.2.3.4', 'x-forwarded-for': '5.6.7.8' }), { mode: 'none' })).toBe('203.0.113.9');
		expect(await realClientIp(src('::ffff:203.0.113.9'), { mode: 'none' })).toBe('203.0.113.9');
	});

	it('takes CF-Connecting-IP only from the cloudflared container', async () => {
		const resolve = proxyAt('172.18.0.5');
		expect(await realClientIp(src('172.18.0.5', { 'cf-connecting-ip': '198.51.100.7' }), { mode: 'cloudflare', resolve })).toBe('198.51.100.7');
		// Someone reaching the app directly cannot fake an address.
		expect(await realClientIp(src('203.0.113.9', { 'cf-connecting-ip': '198.51.100.7' }), { mode: 'cloudflare', resolve })).toBe('203.0.113.9');
		// A missing or malformed header falls back to the connection.
		expect(await realClientIp(src('172.18.0.5', { 'cf-connecting-ip': 'not-an-ip' }), { mode: 'cloudflare', resolve })).toBe('172.18.0.5');
		// X-Forwarded-For is not used in cloudflare mode.
		expect(await realClientIp(src('172.18.0.5', { 'x-forwarded-for': '198.51.100.7' }), { mode: 'cloudflare', resolve })).toBe('172.18.0.5');
	});

	it('takes the last X-Forwarded-For entry (the one Caddy adds) only from the Caddy container', async () => {
		const resolve = proxyAt('172.18.0.6');
		expect(await realClientIp(src('172.18.0.6', { 'x-forwarded-for': '1.1.1.1, 198.51.100.8' }), { mode: 'caddy', resolve })).toBe('198.51.100.8');
		expect(await realClientIp(src('203.0.113.9', { 'x-forwarded-for': '198.51.100.8' }), { mode: 'caddy', resolve })).toBe('203.0.113.9');
	});

	it('trusts nobody when the proxy name does not resolve', async () => {
		const resolve = async () => {
			throw new Error('no such host');
		};
		expect(await realClientIp(src('172.18.0.5', { 'cf-connecting-ip': '198.51.100.7' }), { mode: 'cloudflare', resolve })).toBe('172.18.0.5');
	});
});
