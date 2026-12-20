import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { backupNow, listBackups } from '#lib/server/services/backup';

export const GET = api(async ({ locals }) => json(await listBackups(locals.actor)));
export const POST = api(async ({ locals }) => json(await backupNow(locals.actor), { status: 201 }));
