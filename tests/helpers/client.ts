/**
 * A tiny cookie-keeping HTTP client for integration tests. It signs in through the real
 * sign-in pages, so every test exercises the same path a browser does.
 */
import * as OTPAuth from 'otpauth';

export function totp(secret: string, offsetSteps = 0) {
	const t = new OTPAuth.TOTP({ secret: OTPAuth.Secret.fromBase32(secret), digits: 6, period: 30, algorithm: 'SHA1' });
	return t.generate({ timestamp: Date.now() + offsetSteps * 30_000 });
}

export class Client {
	jar = new Map<string, string>();
	constructor(public base: string) {}

	private store(res: Response) {
		for (const c of res.headers.getSetCookie()) {
			const [pair, ...attrs] = c.split(';');
			const i = pair.indexOf('=');
			const name = pair.slice(0, i).trim();
			const value = pair.slice(i + 1).trim();
			const expired = attrs.some((a) => /max-age=0\b/i.test(a.trim())) || value === '';
			if (expired) this.jar.delete(name);
			else this.jar.set(name, value);
		}
	}

	async fetch(path: string, init: RequestInit = {}) {
		const headers = new Headers(init.headers);
		if (this.jar.size) headers.set('cookie', [...this.jar].map(([k, v]) => `${k}=${v}`).join('; '));
		headers.set('origin', this.base);
		const res = await fetch(this.base + path, { ...init, headers, redirect: 'manual' });
		this.store(res);
		return res;
	}

	form(path: string, fields: Record<string, string>) {
		return this.fetch(path, {
			method: 'POST',
			// Browsers send Accept: text/html; without it SvelteKit answers form posts with JSON.
			headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'text/html' },
			body: new URLSearchParams(fields).toString()
		});
	}

	async api<T = any>(method: string, path: string, body?: unknown): Promise<{ status: number; body: T; res: Response }> {
		const res = await this.fetch(path, {
			method,
			headers: body !== undefined ? { 'content-type': 'application/json', accept: 'application/json' } : { accept: 'application/json' },
			body: body !== undefined ? JSON.stringify(body) : undefined
		});
		const text = await res.text();
		let parsed: unknown = text;
		try {
			parsed = JSON.parse(text);
		} catch {
			/* not JSON */
		}
		return { status: res.status, body: parsed as T, res };
	}

	get = <T = any>(p: string) => this.api<T>('GET', p);
	post = <T = any>(p: string, b: unknown = {}) => this.api<T>('POST', p, b);
	patch = <T = any>(p: string, b: unknown = {}) => this.api<T>('PATCH', p, b);
	put = <T = any>(p: string, b: unknown = {}) => this.api<T>('PUT', p, b);
	del = <T = any>(p: string) => this.api<T>('DELETE', p);

	async upload(path: string, field: string, file: Blob, filename: string, extra: Record<string, string> = {}) {
		const fd = new FormData();
		fd.set(field, file, filename);
		for (const [k, v] of Object.entries(extra)) fd.set(k, v);
		const res = await this.fetch(path, { method: 'POST', body: fd, headers: { accept: 'application/json' } });
		const text = await res.text();
		let parsed: any = text;
		try {
			parsed = JSON.parse(text);
		} catch {}
		return { status: res.status, body: parsed, res };
	}

	/** Signs in through /sign-in (and /two-factor when a secret is given). Returns the final redirect target. */
	async signIn(email: string, password: string, totpSecret?: string) {
		const r1 = await this.form('/sign-in', { email, password, next: '/' });
		if (r1.status !== 303) return { ok: false, status: r1.status, location: null as string | null, body: (await r1.text()).slice(0, 1500) };
		let location = r1.headers.get('location');
		if (location?.startsWith('/two-factor')) {
			if (!totpSecret) return { ok: false, status: 303, location };
			const r2 = await this.form('/two-factor', { code: totp(totpSecret), next: '/' });
			location = r2.headers.get('location');
			if (r2.status !== 303) return { ok: false, status: r2.status, location };
		}
		return { ok: true, status: 303, location };
	}
}
