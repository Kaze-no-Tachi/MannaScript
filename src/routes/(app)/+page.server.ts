import { redirect } from '@sveltejs/kit';
import { twoFactorRisk } from '#lib/server/services/settings';
import { can } from '#lib/server/actor';
import { birthdaysAndAnniversaries, churchRoll, recentChanges } from '#lib/server/services/reports';
import { listUnits } from '#lib/server/services/giving';
import { followUpSummary } from '#lib/server/services/visits';
import { lastSundaySummary } from '#lib/server/services/attendance';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const a = locals.actor;
	// Someone whose only role is the Visitation team starts on My visits.
	if (a && a.roleKeys.length === 1 && a.roleKeys[0] === 'visitation') redirect(303, '/visits/mine');
	// An usher alone starts on the count form.
	if (a && a.roleKeys.length === 1 && a.roleKeys[0] === 'usher') redirect(303, '/attendance');
	const people = can(a, 'people.view');
	const month = new Date().getMonth() + 1;
	let giving: { units: number; totalCents: number } | null = null;
	if (can(a, 'giving.view')) {
		const units = await listUnits(a);
		giving = { units: units.length, totalCents: units.reduce((n, u) => n + u.yearTotalCents, 0) };
	}
	return {
		twoFactorRisk: await twoFactorRisk(a),
		roll: people ? (await churchRoll(a)).count : null,
		bulletin: people ? await birthdaysAndAnniversaries(a, month) : null,
		recent: people ? await recentChanges(a) : [],
		followUp: people ? await followUpSummary(a) : null,
		giving,
		attendance: await lastSundaySummary(a),
		month
	};
};
