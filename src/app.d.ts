import type { Actor } from '#lib/server/actor';

declare global {
	namespace App {
		interface Locals {
			actor: Actor | null;
			idleExpired: boolean;
			/** The real client IP (src/lib/server/clientIp.ts). */
			ip: string | null;
			/** Signed in with Google, authenticator code not yet entered. */
			pendingSecondFactor?: { sessionId: string; userId: string; name: string };
			/** The OAuth consent page: the app's registered return address, allowed as a form-action target. */
			formActionOrigin?: string;
		}
		interface Error {
			message: string;
		}
	}
}

export {};
