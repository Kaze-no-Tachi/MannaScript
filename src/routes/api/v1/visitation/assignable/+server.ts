import { json } from '@sveltejs/kit';
import { api } from '#lib/server/http';
import { listTeams, searchAssignable } from '#lib/server/services/workers';

/**
 * GET ?q=: who can be assigned a visit. Teams, then visitation workers (and team members), then everyone
 * else who is a living member or attender. Never visitors or prospects.
 */
export const GET = api(async ({ locals, url }) => {
	const q = url.searchParams.get('q') ?? '';
	const found = await searchAssignable(locals.actor, q);
	const teams = (await listTeams(locals.actor)).filter((t) => !q.trim() || t.name.toLowerCase().includes(q.trim().toLowerCase()));
	return json({ teams: teams.map((t) => ({ id: t.id, name: t.name, members: t.members.map((m) => m.name.split(' ')[0]) })), ...found });
});
