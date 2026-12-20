/** Search is typed fast (every keystroke after a pause), so it allows a lot: 300 a minute per user. */
const LIMIT = 300;
const hits = new Map<string, { n: number; start: number }>();

export function searchLimited(userId: string, now = Date.now()) {
	const h = hits.get(userId);
	if (!h || now - h.start > 60_000) {
		hits.set(userId, { n: 1, start: now });
		if (hits.size > 10_000) for (const [k, v] of hits) if (now - v.start > 60_000) hits.delete(k);
		return false;
	}
	return ++h.n > LIMIT;
}
