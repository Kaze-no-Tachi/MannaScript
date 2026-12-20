import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { api, readJson } from '#lib/server/http';
import { requireAny } from '#lib/server/actor';
import { restoreBackup } from '#lib/server/services/backup';

/** Body: { confirm: "<backup name>" } so a restore is never one stray click. */
export const POST = api(async (event) => {
	requireAny(event.locals.actor, 'admin.settings');
	const body = await readJson(event, z.object({ confirm: z.string() }));
	if (body.confirm !== event.params.name) return json({ error: 'Type the backup name to confirm the restore.' }, { status: 400 });
	return json(await restoreBackup(event.locals.actor, event.params.name!));
});
