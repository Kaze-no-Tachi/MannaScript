import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { listPassDevices } from '#lib/server/pass';

/** Every active pass device, with flags for unusual use. Needs admin.users. */
export const GET = api(async ({ locals }) => json(await listPassDevices(locals.actor)));
