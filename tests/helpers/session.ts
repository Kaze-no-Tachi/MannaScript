import { inject } from 'vitest';
import { Client } from './client';

export type RoleKey = 'administrator' | 'pastor' | 'clerk' | 'treasurer' | 'counter' | 'superintendent' | 'teacher' | 'deacon' | 'visitation' | 'usher';
export const ROLES: RoleKey[] = ['administrator', 'pastor', 'clerk', 'treasurer', 'counter', 'superintendent', 'teacher', 'deacon', 'visitation', 'usher'];

const cache = new Map<string, Client>();

/** This test file's server: its worker's own (tests/setup/worker.ts). */
export function base() {
	return process.env.MS_TEST_BASE_URL ?? inject('baseUrl');
}

export function anon() {
	return new Client(base());
}

/** A signed-in client for one of the test users (one per built-in role, created in global setup). */
export async function as(role: RoleKey, fresh = false): Promise<Client> {
	if (!fresh && cache.has(role)) return cache.get(role)!;
	const u = inject('users')[role];
	const c = new Client(base());
	const r = await c.signIn(u.email, u.password, u.totp);
	if (!r.ok) throw new Error(`could not sign in as ${role}: ${JSON.stringify(r)}`);
	if (!fresh) cache.set(role, c);
	return c;
}

export function userOf(role: RoleKey) {
	return inject('users')[role];
}
