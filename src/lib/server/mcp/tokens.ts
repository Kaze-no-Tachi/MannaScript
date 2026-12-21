/**
 * MCP sign-in: a minimal OAuth 2.1 authorization server (authorization code with PKCE S256, dynamic client
 * registration for public clients, rotating refresh tokens) and personal access tokens.
 *
 * Every token is random (32 bytes) and stored only as its SHA-256. An access token lasts an hour; a
 * refresh token 30 days and is replaced at each use (presenting an old one again revokes the grant). A
 * personal access token lasts at most 90 days. Nothing opens unless the church setting is on and the user
 * is still active; a token carries the user's own permissions, loaded fresh on every request.
 */
import { error } from '@sveltejs/kit';
import { and, desc, eq, isNull, or, sql } from 'drizzle-orm';
import { createHash, randomBytes } from 'node:crypto';
import { z } from 'zod';
import { db, schema, type Q } from '../db';
import { audit } from '../audit';
import { can, loadActor, requireSignedIn, type Actor } from '../actor';
import { config } from '../config';
import { getChurch } from '../services/settings';
import { later, sendSecurityNotice } from '../email/notices';

export const SCOPES = {
	'mannascript:read': 'Read what your account can see: people, households, visits, groups, and giving if your role includes giving. Never pastoral notes.',
	'mannascript:write': 'Make everyday changes as you: record visits, assign follow-up, add tags, add a visitor, and record a salvation or baptism. Never deletes anything and never records money.'
} as const;
export type Scope = keyof typeof SCOPES;
export const ALL_SCOPES = Object.keys(SCOPES) as Scope[];

const ACCESS_SECONDS = 3600;
const REFRESH_DAYS = 30;
const CODE_SECONDS = 600;
export const PAT_MAX_DAYS = 90;

export const hashToken = (t: string) => createHash('sha256').update(t).digest('base64url');
const newToken = (prefix: string) => prefix + randomBytes(32).toString('base64url');

/** The site's own address, from BASE_URL. Used for the issuer and the resource. */
export function origin() {
	return new URL(config.baseUrl).origin;
}
export const resourceUrl = () => `${origin()}/mcp`;

export async function mcpEnabled() {
	return (await getChurch()).mcpEnabled;
}

/** MCP needs HTTPS, except on this computer (localhost) for development and tests. */
export function secureRequest(url: URL) {
	return url.protocol === 'https:' || ['localhost', '127.0.0.1', '[::1]', '::1'].includes(url.hostname);
}

export function parseScopes(raw: string | null | undefined): Scope[] {
	const asked = (raw ?? '').split(/\s+/).filter(Boolean);
	if (!asked.length) return ['mannascript:read'];
	const bad = asked.filter((s) => !(s in SCOPES));
	if (bad.length) error(400, `Unknown scope: ${bad.join(' ')}`);
	return [...new Set(asked)] as Scope[];
}

// ---------------------------------------------------------------------------
// Clients (RFC 7591 dynamic registration, public clients only)
// ---------------------------------------------------------------------------

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]']);
function okRedirect(u: string) {
	try {
		const url = new URL(u);
		if (url.hash) return false;
		return url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK.has(url.hostname));
	} catch {
		return false;
	}
}

export const registerSchema = z.object({
	client_name: z.string().trim().max(100).optional(),
	redirect_uris: z.array(z.string().max(500).refine(okRedirect, 'Redirect addresses must be https, or http on localhost.')).min(1).max(10),
	grant_types: z.array(z.enum(['authorization_code', 'refresh_token'])).optional(),
	response_types: z.array(z.literal('code')).optional(),
	token_endpoint_auth_method: z.literal('none').optional()
});

export async function registerClient(input: unknown, ip: string | null) {
	if (!(await mcpEnabled())) error(404, 'Not found');
	const d = registerSchema.parse(input);
	const clientId = 'msc_' + randomBytes(18).toString('base64url');
	const name = d.client_name || 'MCP client';
	const [row] = await db.insert(schema.oauthClient).values({ clientId, name, redirectUris: d.redirect_uris, ip }).returning();
	await audit(db, { userId: '', name: name + ' (app)', ip }, { action: 'create', entity: 'oauth_client', entityId: row.id, meta: { clientId, redirectUris: d.redirect_uris } });
	return {
		client_id: clientId,
		client_name: name,
		redirect_uris: d.redirect_uris,
		grant_types: ['authorization_code', 'refresh_token'],
		response_types: ['code'],
		token_endpoint_auth_method: 'none',
		client_id_issued_at: Math.floor(row.createdAt.getTime() / 1000)
	};
}

export async function getClient(clientId: string) {
	const [c] = await db.select().from(schema.oauthClient).where(eq(schema.oauthClient.clientId, clientId));
	return c ?? null;
}

/** An exact match, except that a loopback address may use any port (RFC 8252 section 7.3). */
export function redirectAllowed(registered: string[], given: string) {
	if (registered.includes(given)) return true;
	try {
		const g = new URL(given);
		if (g.protocol !== 'http:' || !LOOPBACK.has(g.hostname)) return false;
		return registered.some((r) => {
			const u = new URL(r);
			return u.protocol === 'http:' && u.hostname === g.hostname && u.pathname === g.pathname && u.search === g.search;
		});
	} catch {
		return false;
	}
}

// ---------------------------------------------------------------------------
// Authorization request and code
// ---------------------------------------------------------------------------

export interface AuthorizeRequest {
	client: { clientId: string; name: string };
	redirectUri: string;
	state: string | null;
	scopes: Scope[];
	codeChallenge: string;
	resource: string | null;
}

/**
 * Checks an authorization request. Problems with the client or redirect address are shown on the page
 * (never redirected); anything else goes back to the client as an OAuth error.
 */
export async function checkAuthorize(p: URLSearchParams): Promise<{ ok: AuthorizeRequest } | { page: string } | { redirect: string }> {
	const client = await getClient(p.get('client_id') ?? '');
	if (!client) return { page: 'This app is not registered with MannaScript. Connect it again from the app.' };
	const redirectUri = p.get('redirect_uri') ?? '';
	if (!redirectAllowed(client.redirectUris, redirectUri)) return { page: 'This app gave a return address it did not register.' };
	const state = p.get('state');
	const back = (err: string, description: string) => {
		const u = new URL(redirectUri);
		u.searchParams.set('error', err);
		u.searchParams.set('error_description', description);
		if (state) u.searchParams.set('state', state);
		return { redirect: u.toString() };
	};
	if (p.get('response_type') !== 'code') return back('unsupported_response_type', 'Only the code flow is supported.');
	const codeChallenge = p.get('code_challenge') ?? '';
	if (!/^[A-Za-z0-9_-]{43,128}$/.test(codeChallenge) || p.get('code_challenge_method') !== 'S256') return back('invalid_request', 'PKCE with S256 is required.');
	let scopes: Scope[];
	try {
		scopes = parseScopes(p.get('scope'));
	} catch {
		return back('invalid_scope', 'Unknown scope.');
	}
	const resource = p.get('resource');
	if (resource && resource.replace(/\/$/, '') !== resourceUrl()) return back('invalid_target', 'Unknown resource.');
	return { ok: { client: { clientId: client.clientId, name: client.name }, redirectUri, state, scopes, codeChallenge, resource } };
}

/** The user allowed it: a one-time code back to the client. */
export async function issueCode(actor: Actor, req: AuthorizeRequest) {
	const code = newToken('msac_');
	await db.insert(schema.oauthCode).values({
		codeHash: hashToken(code),
		clientId: req.client.clientId,
		userId: actor.userId,
		scopes: req.scopes,
		codeChallenge: req.codeChallenge,
		redirectUri: req.redirectUri,
		resource: req.resource,
		expiresAt: new Date(Date.now() + CODE_SECONDS * 1000)
	});
	const u = new URL(req.redirectUri);
	u.searchParams.set('code', code);
	if (req.state) u.searchParams.set('state', req.state);
	u.searchParams.set('iss', origin());
	return u.toString();
}

// ---------------------------------------------------------------------------
// Token endpoint
// ---------------------------------------------------------------------------

/** An OAuth error from the token endpoint (RFC 6749 section 5.2). */
export class OAuthError extends Error {
	constructor(
		public code: 'invalid_request' | 'invalid_grant' | 'invalid_client' | 'unsupported_grant_type' | 'invalid_scope',
		message: string,
		public status = 400
	) {
		super(message);
	}
}

const pkce = (verifier: string) => createHash('sha256').update(verifier).digest('base64url');

function tokenResponse(access: string, refresh: string | null, scopes: string[]) {
	return { access_token: access, token_type: 'Bearer', expires_in: ACCESS_SECONDS, ...(refresh ? { refresh_token: refresh } : {}), scope: scopes.join(' ') };
}

async function liveUser(userId: string) {
	const actor = await loadActor(userId);
	if (!actor) throw new OAuthError('invalid_grant', 'This account can no longer sign in.');
	return actor;
}

export async function tokenRequest(form: URLSearchParams, ip: string | null) {
	if (!(await mcpEnabled())) throw new OAuthError('invalid_request', 'MCP is turned off for this church.', 400);
	const grant = form.get('grant_type');
	const clientId = form.get('client_id') ?? '';
	const client = await getClient(clientId);
	if (!client) throw new OAuthError('invalid_client', 'Unknown client.', 401);

	if (grant === 'authorization_code') {
		const code = form.get('code') ?? '';
		const verifier = form.get('code_verifier') ?? '';
		if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) throw new OAuthError('invalid_request', 'A PKCE code_verifier is required.');
		const out = await db.transaction(async (tx) => {
			const [c] = await tx.select().from(schema.oauthCode).where(eq(schema.oauthCode.codeHash, hashToken(code))).for('update');
			if (!c || c.usedAt || c.expiresAt < new Date()) throw new OAuthError('invalid_grant', 'The code is not valid.');
			if (c.clientId !== clientId) throw new OAuthError('invalid_grant', 'The code was issued to another client.');
			if ((form.get('redirect_uri') ?? '') !== c.redirectUri) throw new OAuthError('invalid_grant', 'The redirect address does not match.');
			if (pkce(verifier) !== c.codeChallenge) throw new OAuthError('invalid_grant', 'The PKCE check failed.');
			await tx.update(schema.oauthCode).set({ usedAt: new Date() }).where(eq(schema.oauthCode.id, c.id));
			const actor = await liveUser(c.userId);
			const access = newToken('msat_');
			const refresh = newToken('msrt_');
			const now = Date.now();
			const [row] = await tx
				.insert(schema.appToken)
				.values({
					userId: c.userId,
					kind: 'oauth',
					clientId,
					name: client.name,
					scopes: c.scopes,
					accessHash: hashToken(access),
					accessExpiresAt: new Date(now + ACCESS_SECONDS * 1000),
					refreshHash: hashToken(refresh),
					refreshExpiresAt: new Date(now + REFRESH_DAYS * 86_400_000)
				})
				.returning();
			await audit(tx, { ...actor, ip }, { action: 'create', entity: 'app_token', entityId: row.id, meta: { kind: 'oauth', client: client.name, scopes: c.scopes, source: 'mcp' } });
			return { res: tokenResponse(access, refresh, c.scopes), userId: c.userId };
		});
		later(sendSecurityNotice(out.userId, 'app_connected', { detail: client.name, ip }), 'app connected notice');
		return out.res;
	}

	if (grant === 'refresh_token') {
		const h = hashToken(form.get('refresh_token') ?? '');
		// An old refresh token came back: someone else may hold a copy. End the whole grant (committed even
		// though the request fails).
		const [reused] = await db.select().from(schema.appToken).where(and(eq(schema.appToken.prevRefreshHash, h), isNull(schema.appToken.revokedAt)));
		if (reused && reused.refreshHash !== h) {
			await db.transaction(async (tx) => {
				await tx.update(schema.appToken).set({ revokedAt: new Date() }).where(eq(schema.appToken.id, reused.id));
				await audit(tx, { userId: reused.userId, name: reused.name + ' (app)', ip }, { action: 'delete', entity: 'app_token', entityId: reused.id, meta: { revoked: true, reason: 'refresh token reused', source: 'mcp' } });
			});
			console.warn('[mcp] a used refresh token came back; the grant was revoked');
			throw new OAuthError('invalid_grant', 'The refresh token is not valid.');
		}
		return db.transaction(async (tx) => {
			const [t] = await tx.select().from(schema.appToken).where(eq(schema.appToken.refreshHash, h)).for('update');
			if (!t || t.revokedAt || t.kind !== 'oauth' || t.clientId !== clientId) throw new OAuthError('invalid_grant', 'The refresh token is not valid.');
			if (!t.refreshExpiresAt || t.refreshExpiresAt < new Date()) throw new OAuthError('invalid_grant', 'The refresh token has expired. Connect again.');
			await liveUser(t.userId);
			const access = newToken('msat_');
			const refresh = newToken('msrt_');
			await tx
				.update(schema.appToken)
				.set({ accessHash: hashToken(access), accessExpiresAt: new Date(Date.now() + ACCESS_SECONDS * 1000), refreshHash: hashToken(refresh), prevRefreshHash: h, refreshExpiresAt: new Date(Date.now() + REFRESH_DAYS * 86_400_000) })
				.where(eq(schema.appToken.id, t.id));
			return tokenResponse(access, refresh, t.scopes);
		});
	}
	throw new OAuthError('unsupported_grant_type', 'Use authorization_code or refresh_token.');
}

/** RFC 7009: revoking an unknown token is not an error. */
export async function revokeByToken(token: string, ip: string | null) {
	const h = hashToken(token);
	const [t] = await db.select().from(schema.appToken).where(or(eq(schema.appToken.accessHash, h), eq(schema.appToken.refreshHash, h)));
	if (!t || t.revokedAt) return;
	await db.transaction(async (tx) => {
		await tx.update(schema.appToken).set({ revokedAt: new Date() }).where(eq(schema.appToken.id, t.id));
		await audit(tx, { userId: t.userId, name: t.name + ' (app)', ip }, { action: 'delete', entity: 'app_token', entityId: t.id, meta: { revoked: true, reason: 'revoked by the app', source: 'mcp' } });
	});
}

// ---------------------------------------------------------------------------
// Using a token
// ---------------------------------------------------------------------------

export interface TokenContext {
	actor: Actor;
	tokenId: string;
	kind: 'oauth' | 'personal';
	scopes: Scope[];
	appName: string;
}

/** The signed-in user behind a bearer token, or null (unknown, expired, revoked, user disabled or deleted). */
export async function resolveBearer(token: string, ip: string | null): Promise<TokenContext | null> {
	if (!/^ms(at|pat)_[A-Za-z0-9_-]{43}$/.test(token)) return null;
	const [t] = await db.select().from(schema.appToken).where(eq(schema.appToken.accessHash, hashToken(token)));
	if (!t || t.revokedAt || t.accessExpiresAt <= new Date()) return null;
	const actor = await loadActor(t.userId, { ip });
	if (!actor || actor.needsTwoFactorSetup) return null;
	if (!t.lastUsedAt || Date.now() - t.lastUsedAt.getTime() > 60_000) await db.update(schema.appToken).set({ lastUsedAt: new Date() }).where(eq(schema.appToken.id, t.id));
	return { actor, tokenId: t.id, kind: t.kind as 'oauth' | 'personal', scopes: t.scopes as Scope[], appName: t.name };
}

// ---------------------------------------------------------------------------
// Connected apps (Settings › My account, and Users for administrators)
// ---------------------------------------------------------------------------

export async function listConnections(actor: Actor | null, userId?: string) {
	const a = requireSignedIn(actor);
	const who = userId ?? a.userId;
	if (who !== a.userId && !can(a, 'admin.users')) error(403, 'You do not have access to this.');
	const rows = await db
		.select()
		.from(schema.appToken)
		.where(and(eq(schema.appToken.userId, who), isNull(schema.appToken.revokedAt), sql`coalesce(${schema.appToken.refreshExpiresAt}, ${schema.appToken.accessExpiresAt}) > now()`))
		.orderBy(desc(schema.appToken.createdAt));
	return rows.map((t) => ({ id: t.id, name: t.name, kind: t.kind, scopes: t.scopes, createdAt: t.createdAt, lastUsedAt: t.lastUsedAt, expiresAt: t.kind === 'personal' ? t.accessExpiresAt : t.refreshExpiresAt }));
}

export async function disconnect(actor: Actor | null, id: string) {
	const a = requireSignedIn(actor);
	if (!z.string().uuid().safeParse(id).success) error(404, 'Not found.');
	return db.transaction(async (tx) => {
		const [t] = await tx.select().from(schema.appToken).where(eq(schema.appToken.id, id));
		if (!t || (t.userId !== a.userId && !can(a, 'admin.users'))) error(404, 'Not found.');
		if (!t.revokedAt) {
			await tx.update(schema.appToken).set({ revokedAt: new Date() }).where(eq(schema.appToken.id, id));
			await audit(tx, a, { action: 'delete', entity: 'app_token', entityId: id, meta: { revoked: true, name: t.name, userId: t.userId, source: 'mcp' } });
		}
		return { ok: true };
	});
}

export const personalTokenSchema = z.object({
	name: z.string().trim().min(1, 'Give it a name.').max(80),
	scopes: z.array(z.enum(ALL_SCOPES as [Scope, ...Scope[]])).min(1, 'Choose at least one.'),
	days: z.coerce.number().int().min(1).max(PAT_MAX_DAYS, `At most ${PAT_MAX_DAYS} days.`)
});

/** A personal access token for a local client (Claude Code, a script). Shown once. */
export async function createPersonalToken(actor: Actor | null, input: unknown) {
	const a = requireSignedIn(actor);
	if (!(await mcpEnabled())) error(400, 'MCP is turned off for this church.');
	const d = personalTokenSchema.parse(input);
	const token = newToken('mspat_');
	const expiresAt = new Date(Date.now() + d.days * 86_400_000);
	const out = await db.transaction(async (tx) => {
		const [row] = await tx.insert(schema.appToken).values({ userId: a.userId, kind: 'personal', name: d.name, scopes: d.scopes, accessHash: hashToken(token), accessExpiresAt: expiresAt }).returning();
		await audit(tx, a, { action: 'create', entity: 'app_token', entityId: row.id, meta: { kind: 'personal', name: d.name, scopes: d.scopes, expiresAt, source: 'mcp' } });
		return { id: row.id, token, expiresAt };
	});
	later(sendSecurityNotice(a.userId, 'app_connected', { detail: `${d.name} (app token)`, ip: a.ip }), 'app token notice');
	return out;
}

/** Disabling or deleting a user ends every app they connected. */
export async function revokeAllForUser(q: Q, userId: string) {
	const ended = await q
		.update(schema.appToken)
		.set({ revokedAt: new Date() })
		.where(and(eq(schema.appToken.userId, userId), isNull(schema.appToken.revokedAt)))
		.returning({ id: schema.appToken.id });
	await q.delete(schema.oauthCode).where(eq(schema.oauthCode.userId, userId));
	return ended.length;
}
