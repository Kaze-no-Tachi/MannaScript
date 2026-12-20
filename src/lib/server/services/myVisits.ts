/**
 * "My visits": the stops assigned to me or to my visitation teams, for a phone on visitation night.
 * Built from the same stop data as the printed visit sheet, so the privacy rules are the same: never
 * pastoral notes or giving (not even read), salvation and baptism only with spiritual.view.
 */
import { sql } from 'drizzle-orm';
import { db } from '../db';
import { canAny, requireAny, type Actor } from '../actor';
import { today } from './common';
import { mineSql } from './visits';
import { stopData, type StopData } from './visitSheets';

export type Bucket = 'scanned' | 'overdue' | 'tonight' | 'week' | 'later';
export const BUCKET_LABEL: Record<Bucket, string> = { scanned: 'From your visit sheet', overdue: 'Overdue', tonight: 'Tonight', week: 'This week', later: 'Later, or no date' };

export interface Stop {
	key: string;
	bucket: Bucket;
	due: string | null;
	assignedToTeam: string | null;
	people: StopData[];
	/** First names of everyone at the household, for "Ada and Ben Example". */
	names: string;
}

function addDays(iso: string, n: number) {
	const d = new Date(iso + 'T12:00:00Z');
	d.setUTCDate(d.getUTCDate() + n);
	return d.toISOString().slice(0, 10);
}

/**
 * My stops. `stop` is a person id from a visit sheet's QR code: when it is not one of mine, it is shown
 * first anyway, if I may see that person (the same rule as printing a sheet).
 */
export async function myVisits(actor: Actor | null, opts: { stop?: string | null } = {}) {
	const a = requireAny(actor, 'visitation.log');
	const scanned = opts.stop && /^[0-9a-f-]{36}$/i.test(opts.stop) ? opts.stop : null;
	const rows = await db.execute<{ id: string; household_id: string | null; follow_up_due: string | null; team: string | null }>(sql`
		select p.id, p.household_id, p.follow_up_due, g.name as team
		from person p left join "group" g on g.id = p.follow_up_team_id
		where p.deleted_at is null and p.deceased_date is null and ${await mineSql(a)}
		order by p.follow_up_due nulls last, p.household_id, case p.household_role when 'head' then 0 when 'spouse' then 1 else 2 end, p.last_name, p.first_name`);
	const extra = scanned && !rows.rows.some((r) => r.id === scanned) && canAny(a, 'people.view') ? scanned : null;
	if (!rows.rows.length && !extra) return { today: today(), stops: [] as Stop[], scanned };
	const cards = await stopData(a, [...(extra ? [extra] : []), ...rows.rows.map((r) => r.id)]);
	const byId = new Map(cards.map((c) => [c.personId, c]));
	const now = today();
	const weekEnd = addDays(now, 7);
	const stops = new Map<string, Stop>();
	if (extra) stops.set(`scanned:${extra}`, { key: `scanned:${extra}`, bucket: 'scanned', due: null, assignedToTeam: null, people: [byId.get(extra)!], names: '' });
	for (const r of rows.rows) {
		const key = r.household_id ?? r.id;
		const due = r.follow_up_due;
		const bucket: Bucket = !due ? 'later' : due < now ? 'overdue' : due === now ? 'tonight' : due <= weekEnd ? 'week' : 'later';
		const s = stops.get(key);
		if (s) {
			s.people.push(byId.get(r.id)!);
			continue;
		}
		stops.set(key, { key, bucket, due, assignedToTeam: r.team, people: [byId.get(r.id)!], names: '' });
	}
	for (const s of stops.values()) {
		const lasts = [...new Set(s.people.map((p) => p.name.split(' ').slice(1).join(' ')))];
		s.names = lasts.length === 1 && s.people.length > 1 ? `${s.people.map((p) => p.name.split(' ')[0]).join(' and ')} ${lasts[0]}` : s.people.map((p) => p.name).join(', ');
	}
	return { today: now, stops: [...stops.values()], scanned };
}
