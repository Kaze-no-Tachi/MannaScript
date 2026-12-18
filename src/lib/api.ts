/** Browser-side calls to the REST API. Every rule is enforced on the server; this only reports errors. */
export class ApiError extends Error {
	constructor(message: string, public status: number, public issues: { path: string; message: string }[] = []) {
		super(message);
	}
}

export async function call<T = any>(method: string, url: string, body?: unknown): Promise<T> {
	const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
	const res = await fetch(url, {
		method,
		headers: isForm ? { accept: 'application/json' } : { 'content-type': 'application/json', accept: 'application/json' },
		body: isForm ? (body as FormData) : body !== undefined ? JSON.stringify(body) : undefined
	});
	const data = await res.json().catch(() => ({}));
	if (!res.ok) {
		// Plain words only: field messages, never internal field names.
		const issues: { path: string; message: string }[] = data.issues ?? [];
		const message = issues.length ? [...new Set(issues.map((i) => i.message))].join(' ') : (data.error ?? 'Something went wrong.');
		throw new ApiError(message, res.status, issues);
	}
	return data as T;
}

/** Turns a form into a plain object; empty strings stay empty so the server can treat them as "clear". */
export function formObject(form: HTMLFormElement): Record<string, string> {
	return Object.fromEntries([...new FormData(form).entries()].map(([k, v]) => [k, String(v)]));
}

/** The first message for a field (or any of its sub-fields) from an ApiError, for showing next to that field. */
export function fieldError(e: unknown, ...paths: string[]): string {
	if (!(e instanceof ApiError)) return '';
	const hit = e.issues.find((i) => paths.some((p) => i.path === p || i.path.startsWith(p + '.')));
	return hit?.message ?? '';
}
