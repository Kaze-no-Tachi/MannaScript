import type { Actor } from '$lib/server/actor';

declare global {
	namespace App {
		interface Locals {
			actor: Actor | null;
			idleExpired: boolean;
		}
		interface Error {
			message: string;
		}
	}
}

export {};
