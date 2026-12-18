/**
 * The real client IP, for sign-in throttling and the audit log.
 *
 * TRUSTED_PROXY = none (default): the socket address.
 * TRUSTED_PROXY = cloudflare: CF-Connecting-IP, but only when the request came from the cloudflared
 *   container on the internal Docker network (TRUSTED_PROXY_HOST, default "cloudflared").
 * TRUSTED_PROXY = caddy: the last X-Forwarded-For entry (the one Caddy adds), only when the request
 *   came from the Caddy container (TRUSTED_PROXY_HOST, default "caddy").
 * TRUSTED_PROXY = traefik: the last X-Forwarded-For entry (the one Traefik adds), only when the request
 *   came from the Traefik container (TRUSTED_PROXY_HOST, default "dokploy-traefik", the name Dokploy
 *   gives its Traefik container on dokploy-network).
 *
 * TRUSTED_PROXY_HOST may list several entries, separated by commas. Each is a container or host name
 * (looked up in DNS), an IP address, or a network in CIDR form such as 10.0.1.0/24.
 *
 * A header from anyone else is ignored, so a client cannot fake its address by sending these headers
 * straight to the app. adapter-node's ADDRESS_HEADER must stay unset: getClientAddress() is the socket.
 */
import { lookup } from 'node:dns/promises';
import { BlockList, isIP } from 'node:net';

export type TrustedProxy = 'none' | 'cloudflare' | 'caddy' | 'traefik';

const MODES: TrustedProxy[] = ['cloudflare', 'caddy', 'traefik'];

export function trustedProxy(): TrustedProxy {
	const v = (process.env.TRUSTED_PROXY ?? 'none').trim().toLowerCase() as TrustedProxy;
	return MODES.includes(v) ? v : 'none';
}

/** The proxy each mode trusts when TRUSTED_PROXY_HOST is not set. */
export const DEFAULT_PROXY_HOST: Record<Exclude<TrustedProxy, 'none'>, string> = {
	cloudflare: 'cloudflared',
	caddy: 'caddy',
	traefik: 'dokploy-traefik'
};

const norm = (ip: string) => ip.replace(/^::ffff:/i, '').trim();
const family = (ip: string) => (isIP(ip) === 6 ? 'ipv6' : 'ipv4');

interface Trusted {
	ips: Set<string>;
	nets: BlockList;
	empty: boolean;
}

let resolved: { host: string; trusted: Trusted; at: number } | null = null;
let warned = false;

/**
 * The trusted proxy addresses: names looked up on the Docker network, IPs and CIDR networks taken as
 * written. Cached for a minute.
 */
async function proxyAddresses(host: string, resolve: (h: string) => Promise<string[]>): Promise<Trusted> {
	if (resolved && resolved.host === host && Date.now() - resolved.at < 60_000) return resolved.trusted;
	const ips = new Set<string>();
	const nets = new BlockList();
	let netCount = 0;
	for (const entry of host.split(',').map((s) => s.trim()).filter(Boolean)) {
		const cidr = /^(.+)\/(\d{1,3})$/.exec(entry);
		if (cidr && isIP(norm(cidr[1]))) {
			const net = norm(cidr[1]);
			const bits = Number(cidr[2]);
			if (bits <= (isIP(net) === 6 ? 128 : 32)) {
				nets.addSubnet(net, bits, family(net));
				netCount++;
			}
			continue;
		}
		if (isIP(norm(entry))) {
			ips.add(norm(entry));
			continue;
		}
		try {
			for (const ip of await resolve(entry)) ips.add(norm(ip));
		} catch {
			// An unknown name trusts nobody.
		}
	}
	const trusted = { ips, nets, empty: ips.size === 0 && netCount === 0 };
	if (trusted.empty && !warned) {
		warned = true;
		console.warn(`TRUSTED_PROXY is set but "${host}" matched no address, so every request uses its connection address.`);
	}
	resolved = { host, trusted, at: Date.now() };
	return trusted;
}

const dnsResolve = async (h: string) => (await lookup(h, { all: true })).map((a) => a.address);

const isTrusted = (t: Trusted, ip: string) => !t.empty && (t.ips.has(ip) || (isIP(ip) > 0 && t.nets.check(ip, family(ip))));

export interface IpSource {
	socket: string | null;
	header(name: string): string | null;
}

export async function realClientIp(src: IpSource, opts: { mode?: TrustedProxy; host?: string; resolve?: (h: string) => Promise<string[]> } = {}): Promise<string | null> {
	const socket = src.socket ? norm(src.socket) : null;
	const mode = opts.mode ?? trustedProxy();
	if (mode === 'none' || !socket) return socket;
	const host = opts.host ?? (process.env.TRUSTED_PROXY_HOST?.trim() || DEFAULT_PROXY_HOST[mode]);
	const trusted = await proxyAddresses(host, opts.resolve ?? dnsResolve);
	if (!isTrusted(trusted, socket)) return socket;
	const raw = mode === 'cloudflare' ? src.header('cf-connecting-ip') : (src.header('x-forwarded-for') ?? '').split(',').pop() ?? null;
	const ip = raw ? norm(raw) : '';
	return isIP(ip) ? ip : socket;
}

/** For tests: forget the cached proxy addresses. */
export function resetProxyCache() {
	resolved = null;
	warned = false;
}
