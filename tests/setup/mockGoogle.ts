/**
 * A stand-in for Google's OAuth endpoints, for integration tests. A test queues the identity Google
 * should return (POST /next { email, verified, sub }); /authorize sends the browser straight back
 * with a code, /token trades it for an access token and /userinfo returns the queued identity.
 */
import http from 'node:http';
import { randomUUID } from 'node:crypto';

/** Each integration worker has its own stand-in; tests reach theirs through this (set by tests/setup/worker.ts). */
export function mockGoogle() {
	return process.env.MOCK_GOOGLE_URL ?? 'http://127.0.0.1:5198';
}

export function startMockGoogle(port = 5198) {
	const MOCK_GOOGLE = `http://127.0.0.1:${port}`;
	const queue: { email: string; verified: boolean; sub: string }[] = [];
	const issued = new Map<string, { email: string; verified: boolean; sub: string }>();
	const server = http.createServer(async (req, res) => {
		const url = new URL(req.url ?? '/', MOCK_GOOGLE);
		const body = await new Promise<string>((r) => {
			let b = '';
			req.on('data', (c) => (b += c));
			req.on('end', () => r(b));
		});
		const send = (status: number, obj: unknown, headers: Record<string, string> = {}) => {
			res.writeHead(status, { 'content-type': 'application/json', ...headers });
			res.end(JSON.stringify(obj));
		};
		if (url.pathname === '/next' && req.method === 'POST') {
			const d = JSON.parse(body);
			queue.push({ email: d.email, verified: d.verified ?? true, sub: d.sub ?? `sub-${d.email}` });
			return send(200, { ok: true });
		}
		if (url.pathname === '/authorize') {
			const who = queue.shift();
			if (!who) return send(400, { error: 'nothing queued' });
			const code = randomUUID();
			issued.set(code, who);
			const back = new URL(url.searchParams.get('redirect_uri')!);
			back.searchParams.set('code', code);
			back.searchParams.set('state', url.searchParams.get('state') ?? '');
			res.writeHead(302, { location: back.toString() });
			return res.end();
		}
		if (url.pathname === '/token' && req.method === 'POST') {
			const p = new URLSearchParams(body);
			if (!p.get('code_verifier') || !issued.has(p.get('code') ?? '')) return send(400, { error: 'invalid_grant' });
			return send(200, { access_token: p.get('code'), token_type: 'Bearer', expires_in: 3600 });
		}
		if (url.pathname === '/userinfo') {
			const who = issued.get((req.headers.authorization ?? '').replace(/^Bearer /, ''));
			if (!who) return send(401, { error: 'invalid_token' });
			return send(200, { sub: who.sub, email: who.email, email_verified: who.verified, name: 'Google User' });
		}
		send(404, { error: 'not found' });
	});
	return new Promise<http.Server>((resolve) => server.listen(port, '127.0.0.1', () => resolve(server)));
}
