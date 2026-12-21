/**
 * New-device sign-ins compare a rough device and network: enough to tell a new phone from the usual
 * laptop. Swap for src/lib/userAgent.ts when that lands.
 */

/** "Chrome on Windows". Enough to tell devices apart; Settings › Users shows the full detail. */
export function deviceOf(ua: string | null | undefined) {
	const s = ua ?? '';
	const browser = /Edg\//.test(s) ? 'Edge' : /Firefox\//.test(s) ? 'Firefox' : /Chrome\//.test(s) ? 'Chrome' : /Safari\//.test(s) ? 'Safari' : 'a browser';
	const os = /iPhone/.test(s) ? 'iPhone' : /iPad/.test(s) ? 'iPad' : /Android/.test(s) ? 'Android' : /Windows/.test(s) ? 'Windows' : /Mac OS X|Macintosh/.test(s) ? 'Mac' : /CrOS/.test(s) ? 'Chromebook' : /Linux/.test(s) ? 'Linux' : 'an unknown device';
	return `${browser} on ${os}`;
}

/** The network an address is on: the first three parts of an IPv4 address, or the first three groups of IPv6. */
export function ipRange(ip: string | null | undefined) {
	if (!ip) return '';
	const v4 = /^(?:::ffff:)?(\d+\.\d+\.\d+)\.\d+$/.exec(ip);
	if (v4) return v4[1];
	return ip.split(':').slice(0, 3).join(':');
}
