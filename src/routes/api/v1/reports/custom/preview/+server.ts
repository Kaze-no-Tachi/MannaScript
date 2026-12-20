import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { previewCustomReport } from '#lib/server/reports/custom';

/** The builder's live preview: the first 50 rows, totals and the row count. Saves nothing. */
export const POST = api(async ({ locals, request }) => json(await previewCustomReport(locals.actor, await request.json())));
