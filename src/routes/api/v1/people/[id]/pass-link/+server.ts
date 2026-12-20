import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { createInPersonLink } from '#lib/server/pass';

/** "Set up a phone in person": a one-time, 15-minute link as a QR code. Needs admin.users. */
export const POST = api(async ({ locals, params }) => json(await createInPersonLink(locals.actor, params.id!), { status: 201 }));
