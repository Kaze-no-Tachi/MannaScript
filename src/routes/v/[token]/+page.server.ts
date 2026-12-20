/**
 * A worker's visit link: no sign-in, nothing else in MannaScript reachable from it. Headers (noindex,
 * no-store, no-referrer) and the rate limit for /v/ are set in hooks.server.ts.
 */
import { error, fail } from '@sveltejs/kit';
import { can } from '#lib/server/actor';
import { ZodError } from 'zod';
import { openVisitLink, submitLinkReport } from '#lib/server/services/visitLinks';
import { linkMiss } from '#lib/server/linkLimit';
import { OUTCOMES } from '#lib/visitation';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params, locals }) => {
	const { view, known } = await openVisitLink(params.token, locals.ip ?? null);
	if (!known) linkMiss(locals.ip ?? null);
	// Unknown, expired or revoked: a plain 404 with the same sentence (see +error.svelte).
	if (!view) error(404, 'This link has expired. Ask your visitation leader for a new one.');
	// Someone signed in who records visits can open the full stop, with notes, in My visits.
	const myVisits = can(locals.actor, 'visitation.log') && view.stops[0] ? `/visits/mine?stop=${view.stops[0].personId}` : null;
	return { view, myVisits };
};

export const actions: Actions = {
	report: async ({ params, request, locals }) => {
		const fd = await request.formData();
		const s = (k: string) => String(fd.get(k) ?? '').trim();
		const input = {
			personId: s('personId'),
			visitDate: s('visitDate') || undefined,
			outcomes: fd.getAll('outcomes').map(String).filter((o) => (OUTCOMES as readonly string[]).includes(o)),
			others: s('others'),
			note: s('note'),
			nextStep: s('nextStep'),
			nextStepDue: s('nextStepDue'),
			ledBy: s('ledBy'),
			reporterName: s('reporterName')
		};
		try {
			await submitLinkReport(params.token, input, locals.ip ?? null);
			return { sent: input.personId };
		} catch (e) {
			if (e instanceof ZodError) return fail(400, { personId: input.personId, error: e.issues[0]?.message ?? 'Check the report.' });
			const status = (e as { status?: number }).status;
			if (status) return fail(status, { personId: input.personId, error: (e as { body?: { message?: string } }).body?.message ?? 'That did not work.' });
			throw e;
		}
	}
};
