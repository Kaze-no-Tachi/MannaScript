/**
 * Passkeys (WebAuthn). Users add them under Settings > My account and can then sign in with no
 * password. User verification (fingerprint, face or device PIN) is required, so a passkey sign-in
 * satisfies the church's two-factor policy. Administrators can remove a user's passkeys (a lost
 * phone). Nobody can remove the last way a user has to sign in.
 */
import { error, type RequestEvent } from '@sveltejs/kit';
import { randomUUID } from 'node:crypto';
import { and, eq, lt, sql } from 'drizzle-orm';
import {
	generateAuthenticationOptions,
	generateRegistrationOptions,
	verifyAuthenticationResponse,
	verifyRegistrationResponse,
	type AuthenticationResponseJSON,
	type AuthenticatorTransportFuture,
	type RegistrationResponseJSON
} from '@simplewebauthn/server';
import { z } from 'zod';
import { db, schema } from './db';
import { later, sendSecurityNotice } from './email/notices';
import { audit } from './audit';
import { config } from './config';
import { requireAny, requireSignedIn, type Actor } from './actor';
import { logSignIn, safeNext, signInBlocked } from './signin';
import { startSession } from './sessions';
import { requireAnotherWay } from './google';
import { getChurch } from './services/settings';

const CHALLENGE_COOKIE = 'ms_passkey';

function rp() {
	const u = new URL(config.baseUrl);
	return { rpID: u.hostname, origin: u.origin };
}

async function saveChallenge(identifier: string, challenge: string) {
	await db.delete(schema.verification).where(and(sql`${schema.verification.identifier} like 'webauthn:%'`, lt(schema.verification.expiresAt, new Date())));
	await db.delete(schema.verification).where(eq(schema.verification.identifier, identifier));
	await db.insert(schema.verification).values({ id: randomUUID(), identifier, value: challenge, expiresAt: new Date(Date.now() + 5 * 60_000) });
}

async function takeChallenge(identifier: string) {
	const [row] = await db.select().from(schema.verification).where(eq(schema.verification.identifier, identifier));
	if (!row) return null;
	await db.delete(schema.verification).where(eq(schema.verification.id, row.id));
	return row.expiresAt > new Date() ? row.value : null;
}

export async function listPasskeys(actor: Actor | null, userId?: string) {
	const a = requireSignedIn(actor);
	const id = userId ?? a.userId;
	if (id !== a.userId) requireAny(a, 'admin.users');
	return db.select({ id: schema.passkey.id, name: schema.passkey.name, createdAt: schema.passkey.createdAt, lastUsedAt: schema.passkey.lastUsedAt, backedUp: schema.passkey.backedUp }).from(schema.passkey).where(eq(schema.passkey.userId, id)).orderBy(schema.passkey.createdAt);
}

export async function registrationOptions(actor: Actor | null) {
	const a = requireSignedIn(actor);
	const existing = await db.select().from(schema.passkey).where(eq(schema.passkey.userId, a.userId));
	const options = await generateRegistrationOptions({
		rpName: (await getChurch()).name,
		rpID: rp().rpID,
		userName: a.email,
		userDisplayName: a.name,
		userID: new TextEncoder().encode(a.userId),
		attestationType: 'none',
		excludeCredentials: existing.map((p) => ({ id: p.credentialId, transports: p.transports as AuthenticatorTransportFuture[] })),
		authenticatorSelection: { residentKey: 'required', userVerification: 'required' }
	});
	await saveChallenge(`webauthn:reg:${a.userId}`, options.challenge);
	return options;
}

const addSchema = z.object({ name: z.string().trim().min(1, 'Name this passkey.').max(60), response: z.record(z.string(), z.unknown()) });

export async function addPasskey(actor: Actor | null, input: unknown) {
	const a = requireSignedIn(actor);
	const d = addSchema.parse(input);
	const expectedChallenge = await takeChallenge(`webauthn:reg:${a.userId}`);
	if (!expectedChallenge) error(400, 'That took too long. Try adding the passkey again.');
	let v;
	try {
		v = await verifyRegistrationResponse({ response: d.response as unknown as RegistrationResponseJSON, expectedChallenge, expectedOrigin: rp().origin, expectedRPID: rp().rpID, requireUserVerification: true });
	} catch {
		error(400, 'The passkey could not be checked. Try again.');
	}
	if (!v.verified || !v.registrationInfo) error(400, 'The passkey could not be checked. Try again.');
	const c = v.registrationInfo.credential;
	const added = await db.transaction(async (tx) => {
		const [row] = await tx
			.insert(schema.passkey)
			.values({ userId: a.userId, name: d.name, credentialId: c.id, publicKey: Buffer.from(c.publicKey).toString('base64url'), counter: c.counter, transports: c.transports ?? [], backedUp: v.registrationInfo!.credentialBackedUp })
			.returning({ id: schema.passkey.id, name: schema.passkey.name, createdAt: schema.passkey.createdAt });
		await audit(tx, a, { action: 'create', entity: 'passkey', entityId: row.id, after: { userId: a.userId, name: row.name } });
		return row;
	});
	later(sendSecurityNotice(a.userId, 'passkey_added', { detail: added.name, ip: a.ip }), 'passkey notice');
	return added;
}

export async function renamePasskey(actor: Actor | null, id: string, input: unknown) {
	const a = requireSignedIn(actor);
	const { name } = z.object({ name: z.string().trim().min(1).max(60) }).parse(input);
	return db.transaction(async (tx) => {
		const [before] = await tx.select().from(schema.passkey).where(and(eq(schema.passkey.id, id), eq(schema.passkey.userId, a.userId)));
		if (!before) error(404, 'Passkey not found.');
		await tx.update(schema.passkey).set({ name }).where(eq(schema.passkey.id, id));
		await audit(tx, a, { action: 'update', entity: 'passkey', entityId: id, before: { name: before.name }, after: { name } });
		return { id, name };
	});
}

/** Removes one passkey (its owner) or every passkey of a user (an administrator, for a lost phone). */
export async function removePasskeys(actor: Actor | null, opts: { id?: string; userId?: string }) {
	const a = requireSignedIn(actor);
	const userId = opts.userId ?? a.userId;
	if (userId !== a.userId) requireAny(a, 'admin.users');
	const all = await db.select().from(schema.passkey).where(eq(schema.passkey.userId, userId));
	const going = opts.id ? all.filter((p) => p.id === opts.id) : all;
	if (opts.id && !going.length) error(404, 'Passkey not found.');
	if (!going.length) return { removed: 0 };
	await requireAnotherWay(userId, 'passkey', all.length - going.length);
	await db.transaction(async (tx) => {
		for (const p of going) {
			await tx.delete(schema.passkey).where(eq(schema.passkey.id, p.id));
			await audit(tx, a, { action: 'delete', entity: 'passkey', entityId: p.id, before: { userId, name: p.name }, meta: { byAdmin: userId !== a.userId } });
		}
	});
	return { removed: going.length };
}

/** Sign-in step 1: a challenge for any passkey on this site (the browser offers the user's). */
export async function authenticationOptions(event: RequestEvent) {
	const options = await generateAuthenticationOptions({ rpID: rp().rpID, userVerification: 'required', allowCredentials: [] });
	const id = randomUUID();
	await saveChallenge(`webauthn:auth:${id}`, options.challenge);
	event.cookies.set(CHALLENGE_COOKIE, id, { path: '/', httpOnly: true, sameSite: 'strict', secure: config.secureCookies, maxAge: 300 });
	return options;
}

/** Sign-in step 2: checks the passkey's answer and starts the session. Returns where to go. */
export async function signInWithPasskey(event: RequestEvent, input: unknown) {
	const d = z.object({ response: z.record(z.string(), z.unknown()), next: z.string().optional() }).parse(input);
	const fail = async (reason: string, user: { id: string; name: string } | null = null) => {
		await logSignIn(event, false, user, { method: 'passkey', reason });
		error(400, 'That passkey did not work. Try again, or sign in with your password.');
	};
	if (await signInBlocked(event, null)) error(429, 'Too many sign-in attempts. Wait 15 minutes and try again.');
	const id = event.cookies.get(CHALLENGE_COOKIE);
	event.cookies.delete(CHALLENGE_COOKIE, { path: '/' });
	const expectedChallenge = id ? await takeChallenge(`webauthn:auth:${id}`) : null;
	if (!expectedChallenge) return fail('passkey_challenge_expired');
	const response = d.response as unknown as AuthenticationResponseJSON;
	const [pk] = await db.select().from(schema.passkey).where(eq(schema.passkey.credentialId, String(response.id ?? '')));
	if (!pk) return fail('passkey_unknown');
	const [u] = await db.select().from(schema.user).where(eq(schema.user.id, pk.userId));
	if (!u || !u.active) return fail('disabled', u ? { id: u.id, name: u.name } : null);
	let v;
	try {
		v = await verifyAuthenticationResponse({
			response,
			expectedChallenge: expectedChallenge!,
			expectedOrigin: rp().origin,
			expectedRPID: rp().rpID,
			requireUserVerification: true,
			credential: { id: pk.credentialId, publicKey: Buffer.from(pk.publicKey, 'base64url'), counter: pk.counter, transports: pk.transports as AuthenticatorTransportFuture[] }
		});
	} catch {
		return fail('passkey_invalid', { id: u.id, name: u.name });
	}
	if (!v?.verified) return fail('passkey_invalid', { id: u.id, name: u.name });
	await db.update(schema.passkey).set({ counter: v.authenticationInfo.newCounter, lastUsedAt: new Date() }).where(eq(schema.passkey.id, pk.id));
	await startSession(event, u.id, 'passkey');
	await logSignIn(event, true, { id: u.id, name: u.name }, { email: u.email, method: 'passkey', twoFactor: 'passkey', passkeyId: pk.id });
	return { next: safeNext(d.next) };
}
