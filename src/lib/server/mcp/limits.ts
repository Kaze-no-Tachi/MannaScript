/** Simple in-memory rate limits for MCP (per process): a count per key in a fixed window. */
const hits = new Map<string, { n: number; start: number }>();

export function mcpLimited(key: string, max: number, windowMs: number, now = Date.now()) {
	const h = hits.get(key);
	if (!h || now - h.start > windowMs) {
		hits.set(key, { n: 1, start: now });
		if (hits.size > 20_000) for (const [k, v] of hits) if (now - v.start > 3_600_000) hits.delete(k);
		return false;
	}
	return ++h.n > max;
}

/** Tool calls: 120 a minute per token and 240 a minute per user. */
export const TOOL_LIMITS = { perToken: 120, perUser: 240, windowMs: 60_000 };
