import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { goLivePage } from '#lib/server/services/readiness';

/** Settings, Go live: the readiness checklist and the dry run of removing the demo data. */
export const GET = api(async ({ locals }) => json(await goLivePage(locals.actor)));
