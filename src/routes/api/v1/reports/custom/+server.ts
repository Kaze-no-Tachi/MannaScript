import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { createCustomReport, listCustomReports } from '#lib/server/reports/custom';

/** My reports and Church reports (shared with one of my roles). */
export const GET = api(async ({ locals }) => json(await listCustomReports(locals.actor)));
/** Saves a new report definition. */
export const POST = api(async ({ locals, request }) => json(await createCustomReport(locals.actor, await request.json()), { status: 201 }));
