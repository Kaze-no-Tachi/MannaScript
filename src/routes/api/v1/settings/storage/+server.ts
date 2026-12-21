import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { requireAny } from '#lib/server/actor';
import { recordStorageStats, storagePage } from '#lib/server/services/storageReport';

/** Settings, Storage as JSON. */
export const GET = api(async ({ locals }) => json(await storagePage(locals.actor)));

/** Counts everything again now, the off-site bucket too, as the nightly job does. */
export const POST = api(async ({ locals }) => {
	requireAny(locals.actor, 'admin.settings');
	const r = await recordStorageStats();
	return json({ day: r.day, warnings: r.warnings.length }, { status: 201 });
});
