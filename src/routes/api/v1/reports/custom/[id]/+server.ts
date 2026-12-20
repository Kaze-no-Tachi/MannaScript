import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { deleteCustomReport, getCustomReport, updateCustomReport } from '#lib/server/reports/custom';

/** A saved report's definition (mine, or shared with one of my roles). */
export const GET = api(async ({ locals, params }) => json(await getCustomReport(locals.actor, params.id!)));
/** Changes my report. */
export const PATCH = api(async ({ locals, params, request }) => json(await updateCustomReport(locals.actor, params.id!, await request.json())));
/** Deletes my report. */
export const DELETE = api(async ({ locals, params }) => json(await deleteCustomReport(locals.actor, params.id!)));
