import { describe, it, expect, beforeEach } from 'vitest';
import { realClientIp, resetProxyCache, trustedProxy } from '../../src/lib/server/clientIp';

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

	it('takes the last X-Forwarded-For entry (the one Traefik adds) only from the Traefik container', async () => {
		const seen: string[] = [];
		const resolve = async (h: string) => {
			seen.push(h);
			return ['10.0.1.2'];
		};
		// A client-sent X-Forwarded-For entry in front of Traefik's is ignored: only the last one counts.
		expect(await realClientIp(src('10.0.1.2', { 'x-forwarded-for': '6.6.6.6, 198.51.100.9' }), { mode: 'traefik', resolve })).toBe('198.51.100.9');
		expect(seen).toEqual(['dokploy-traefik']);
		// Someone reaching the app directly, or another container on the network, cannot fake an address.
		expect(await realClientIp(src('203.0.113.9', { 'x-forwarded-for': '198.51.100.9' }), { mode: 'traefik', resolve })).toBe('203.0.113.9');
		expect(await realClientIp(src('10.0.1.3', { 'x-forwarded-for': '198.51.100.9' }), { mode: 'traefik', resolve })).toBe('10.0.1.3');
		// CF-Connecting-IP is not used in traefik mode, and a malformed entry falls back to the connection.
		expect(await realClientIp(src('10.0.1.2', { 'cf-connecting-ip': '198.51.100.7' }), { mode: 'traefik', resolve })).toBe('10.0.1.2');
		expect(await realClientIp(src('10.0.1.2', { 'x-forwarded-for': '198.51.100.9, junk' }), { mode: 'traefik', resolve })).toBe('10.0.1.2');
	});

	it('reads TRUSTED_PROXY and TRUSTED_PROXY_HOST from the environment', async () => {
		const before = { mode: process.env.TRUSTED_PROXY, host: process.env.TRUSTED_PROXY_HOST };
		try {
			process.env.TRUSTED_PROXY = 'Traefik';
			expect(trustedProxy()).toBe('traefik');
			process.env.TRUSTED_PROXY = 'nginx';
			expect(trustedProxy()).toBe('none');
			process.env.TRUSTED_PROXY_HOST = 'my-traefik';
			const seen: string[] = [];
			await realClientIp(src('10.0.1.2'), { mode: 'traefik', resolve: async (h) => (seen.push(h), ['10.0.1.2']) });
			expect(seen).toEqual(['my-traefik']);
		} finally {
			for (const [k, v] of [['TRUSTED_PROXY', before.mode], ['TRUSTED_PROXY_HOST', before.host]] as const) {
				if (v === undefined) delete process.env[k];
				else process.env[k] = v;
			}
		}
	});

	it('accepts several trusted hosts, plain IPs and CIDR networks in TRUSTED_PROXY_HOST', async () => {
		const resolve = async (h: string) => (h === 'dokploy-traefik' ? ['10.0.1.2'] : Promise.reject(new Error('no such host')));
		const host = 'dokploy-traefik, unknown-name, 192.0.2.10, 172.30.0.0/16, fd00::/8';
		const xff = { 'x-forwarded-for': '198.51.100.9' };
		expect(await realClientIp(src('10.0.1.2', xff), { mode: 'traefik', host, resolve })).toBe('198.51.100.9');
		expect(await realClientIp(src('192.0.2.10', xff), { mode: 'traefik', host, resolve })).toBe('198.51.100.9');
		expect(await realClientIp(src('172.30.4.5', xff), { mode: 'traefik', host, resolve })).toBe('198.51.100.9');
		expect(await realClientIp(src('::ffff:172.30.4.5', xff), { mode: 'traefik', host, resolve })).toBe('198.51.100.9');
		expect(await realClientIp(src('fd00::1', xff), { mode: 'traefik', host, resolve })).toBe('198.51.100.9');
		expect(await realClientIp(src('172.31.0.1', xff), { mode: 'traefik', host, resolve })).toBe('172.31.0.1');
		expect(await realClientIp(src('192.0.2.11', xff), { mode: 'traefik', host, resolve })).toBe('192.0.2.11');
	});

	it('trusts nobody when the proxy name does not resolve', async () => {
		const resolve = async () => {
			throw new Error('no such host');
		};
		expect(await realClientIp(src('172.18.0.5', { 'cf-connecting-ip': '198.51.100.7' }), { mode: 'cloudflare', resolve })).toBe('172.18.0.5');
		resetProxyCache();
		expect(await realClientIp(src('10.0.1.2', { 'x-forwarded-for': '198.51.100.9' }), { mode: 'traefik', resolve })).toBe('10.0.1.2');
	});
});
