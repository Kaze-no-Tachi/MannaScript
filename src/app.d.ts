import type { Actor } from '$lib/server/actor';

declare global {
	namespace App {
		interface Locals {
			actor: Actor | null;
			idleExpired: boolean;
			/** The real client IP (src/lib/server/clientIp.ts). */
			ip: string | null;
		}
		interface Error {
			message: string;
		}
	}
}

export {};
