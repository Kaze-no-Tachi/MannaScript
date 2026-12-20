/**
 * Rate limit for pages reached without a sign-in: visit links (/v/...) and passes (/pass...). Two counters
 * per client address and kind: every request, and tokens that match nothing (20 in 10 minutes). Past
 * either, the pages answer 429 until the window passes, so guessing tokens is slow. Expired and revoked
 * links are not guesses and don't count as misses.
 *
 * Visit links allow 120 requests a minute. Passes allow 600: on a Sunday morning every usher and teacher
 * may be on the church's wifi, behind one address. The two kinds count separately, so guessing visit
 * links does not lock the ushers out.
 */
const MINUTE = 60_000;
export type LinkKind = 'v' | 'pass';
const ALL: Record<LinkKind, { limit: number; window: number }> = { v: { limit: 120, window: MINUTE }, pass: { limit: 600, window: MINUTE } };
const MISS = { limit: 20, window: 10 * MINUTE };
const all = new Map<string, { n: number; start: number }>();
const misses = new Map<string, { n: number; start: number }>();

function bump(map: Map<string, { n: number; start: number }>, key: string, window: number, now: number) {
	const h = map.get(key);
	if (!h || now - h.start > window) {
		map.set(key, { n: 1, start: now });
		if (map.size > 10_000) for (const [k, v] of map) if (now - v.start > window) map.delete(k);
		return 1;
	}
	return ++h.n;
}

function over(map: Map<string, { n: number; start: number }>, key: string, rule: { limit: number; window: number }, now: number) {
	const h = map.get(key);
	return Boolean(h && now - h.start <= rule.window && h.n >= rule.limit);
}

const keyOf = (ip: string | null, kind: LinkKind) => `${kind}:${ip ?? 'unknown'}`;

/** Counts this request; true when the client should get 429. */
export function linkRequestLimited(ip: string | null, now = Date.now(), kind: LinkKind = 'v') {
	const key = keyOf(ip, kind);
	if (over(misses, key, MISS, now)) return true;
	return bump(all, key, ALL[kind].window, now) > ALL[kind].limit;
}

/** A token that matched no link. */
export function linkMiss(ip: string | null, now = Date.now(), kind: LinkKind = 'v') {
	bump(misses, keyOf(ip, kind), MISS.window, now);
}
