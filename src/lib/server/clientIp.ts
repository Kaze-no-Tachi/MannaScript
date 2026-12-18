/**
 * The real client IP, for sign-in throttling and the audit log.
 *
 * TRUSTED_PROXY = none (default): the socket address.
 * TRUSTED_PROXY = cloudflare: CF-Connecting-IP, but only when the request came from the cloudflared
 *   container on the internal Docker network (TRUSTED_PROXY_HOST, default "cloudflared").
 * TRUSTED_PROXY = caddy: the last X-Forwarded-For entry (the one Caddy adds), only when the request
 *   came from the Caddy container (TRUSTED_PROXY_HOST, default "caddy").
 *
 * A header from anyone else is ignored, so a client cannot fake its address by sending these headers
 * straight to the app. adapter-node's ADDRESS_HEADER must stay unset: getClientAddress() is the socket.
 */
import { lookup } from 'node:dns/promises';
import { isIP } from 'node:net';

export type TrustedProxy = 'none' | 'cloudflare' | 'caddy';

export function trustedProxy(): TrustedProxy {
	const v = (process.env.TRUSTED_PROXY ?? 'none').trim().toLowerCase();
	return v === 'cloudflare' || v === 'caddy' ? v : 'none';
}

const norm = (ip: string) => ip.replace(/^::ffff:/i, '').trim();

let resolved: { host: string; ips: Set<string>; at: number } | null = null;

/** The proxy container's addresses on the Docker network, looked up by name and cached for a minute. */
async function proxyAddresses(host: string, resolve: (h: string) => Promise<string[]>) {
	if (resolved && resolved.host === host && Date.now() - resolved.at < 60_000) return resolved.ips;
	let ips = new Set<string>();
	try {
		ips = new Set((await resolve(host)).map(norm));
	} catch {
		ips = new Set();
	}
	resolved = { host, ips, at: Date.now() };
	return ips;
}

const dnsResolve = async (h: string) => (await lookup(h, { all: true })).map((a) => a.address);

export interface IpSource {
	socket: string | null;
	header(name: string): string | null;
}

export async function realClientIp(src: IpSource, opts: { mode?: TrustedProxy; host?: string; resolve?: (h: string) => Promise<string[]> } = {}): Promise<string | null> {
	const socket = src.socket ? norm(src.socket) : null;
	const mode = opts.mode ?? trustedProxy();
	if (mode === 'none' || !socket) return socket;
	const host = opts.host ?? process.env.TRUSTED_PROXY_HOST ?? (mode === 'cloudflare' ? 'cloudflared' : 'caddy');
	const trusted = await proxyAddresses(host, opts.resolve ?? dnsResolve);
	if (!trusted.has(socket)) return socket;
	const raw = mode === 'cloudflare' ? src.header('cf-connecting-ip') : (src.header('x-forwarded-for') ?? '').split(',').pop() ?? null;
	const ip = raw ? norm(raw) : '';
	return isIP(ip) ? ip : socket;
}

/** For tests: forget the cached proxy addresses. */
export function resetProxyCache() {
	resolved = null;
}
