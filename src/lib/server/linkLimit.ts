/**
 * Rate limit for visit links (/v/...). Two counters per client address: every request (120 a minute), and
 * tokens that match no link at all (20 in 10 minutes). Past either, /v/ answers 429 until the window
 * passes, so guessing tokens is slow. Expired and revoked links are not guesses and don't count as misses.
 */
const MINUTE = 60_000;
const ALL = { limit: 120, window: MINUTE };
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

/** Counts this request; true when the client should get 429. */
export function linkRequestLimited(ip: string | null, now = Date.now()) {
	const key = ip ?? 'unknown';
	if (over(misses, key, MISS, now)) return true;
	return bump(all, key, ALL.window, now) > ALL.limit;
}

/** A token that matched no link. */
export function linkMiss(ip: string | null, now = Date.now()) {
	bump(misses, ip ?? 'unknown', MISS.window, now);
}
