/**
 * New-device sign-ins compare a rough device and network: enough to tell a new phone from the usual
 * laptop. The device is described the same way as on the Users page and in the sessions list.
 */
import { describeUserAgent } from '#lib/userAgent';

/** "Chrome on Windows". */
export const deviceOf = (ua: string | null | undefined) => describeUserAgent(ua);

/** The network an address is on: the first three parts of an IPv4 address, or the first three groups of IPv6. */
export function ipRange(ip: string | null | undefined) {
	if (!ip) return '';
	const v4 = /^(?:::ffff:)?(\d+\.\d+\.\d+)\.\d+$/.exec(ip);
	if (v4) return v4[1];
	return ip.split(':').slice(0, 3).join(':');
}
