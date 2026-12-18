/**
 * Better Auth: email and password (Argon2id) with TOTP two-factor.
 *
 * MannaScript does not mount Better Auth's HTTP handler. Every sign-in step runs through the
 * app's own form actions (src/routes/(auth)), which call `auth.api.*` on the server. That keeps
 * one code path for sign-in logging and the giving-role two-factor rule.
 */
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { twoFactor } from 'better-auth/plugins';
import { sveltekitCookies } from 'better-auth/svelte-kit';
import { getRequestEvent } from '$app/server';
import { getDb, schema } from './db';
import { config } from './config';
import { hashPassword, verifyPassword } from './password';

function createAuth() {
	return betterAuth({
		appName: 'MannaScript',
		baseURL: config.baseUrl,
		secret: config.authSecret,
		database: drizzleAdapter(getDb(), {
			provider: 'pg',
			schema: {
				user: schema.user,
				session: schema.session,
				account: schema.account,
				verification: schema.verification,
				twoFactor: schema.twoFactor
			}
		}),
		emailAndPassword: {
			enabled: true,
			disableSignUp: true,
			minPasswordLength: 10,
			maxPasswordLength: 200,
			password: { hash: hashPassword, verify: ({ hash, password }) => verifyPassword(hash, password) }
		},
		session: {
			// Absolute lifetime; the per-role idle timeout is enforced in hooks.server.ts.
			expiresIn: 60 * 60 * 12,
			updateAge: 60 * 30
		},
		// Better Auth limits requests only at its HTTP endpoints, which MannaScript does not mount.
		// Sign-in throttling lives in src/lib/server/signin.ts instead.
		rateLimit: { enabled: false },
		advanced: {
			useSecureCookies: config.secureCookies,
			cookiePrefix: 'ms'
		},
		trustedOrigins: [config.baseUrl],
		telemetry: { enabled: false },
		plugins: [
			twoFactor({ issuer: 'MannaScript', skipVerificationOnEnable: false }),
			sveltekitCookies(getRequestEvent)
		]
	});
}

type Auth = ReturnType<typeof createAuth>;
const g = globalThis as unknown as { __msAuth?: Auth };

export function getAuth(): Auth {
	if (!g.__msAuth) g.__msAuth = createAuth();
	return g.__msAuth;
}
