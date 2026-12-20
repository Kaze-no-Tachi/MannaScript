/**
 * Demo head counts (part of the demo church in seed.ts): 26 weeks of each regular service up to last
 * Sunday, and the same 26 weeks a year earlier so "same week last year" has something to show. Numbers
 * wander a little week to week, dip on holiday weekends, and grow slowly through the year.
 */
import { asc } from 'drizzle-orm';
import { schema, type Tx } from './db';
import { addDays, lastSunday } from '#lib/attendance';
import { today } from './services/common';

const BASE: Record<string, number> = { 'Sunday school': 104, 'Sunday morning': 141, 'Sunday evening': 84, 'Wednesday evening': 61 };

export async function seedAttendance(tx: Tx, rand: () => number, enteredBy: string | null) {
	const services = await tx.select().from(schema.service).orderBy(asc(schema.service.sortOrder));
	const t = today();
	const end = lastSunday(t);
	const rows: (typeof schema.serviceCount.$inferInsert)[] = [];
	for (const yearBack of [1, 0]) {
		for (let w = 25; w >= 0; w--) {
			const sunday = addDays(end, -7 * w - 364 * yearBack);
			const holiday = /-(07-0[1-7]|11-2[5-9]|12-2[4-9]|12-3[01])$/.test(sunday);
			for (const s of services) {
				const base = BASE[s.name];
				if (!base || !s.active) continue;
				const date = addDays(sunday, s.weekday);
				if (date > t) continue;
				const growth = 1 - yearBack * 0.05 - (w / 26) * 0.03;
				const wobble = 1 + (rand() - 0.5) * 0.12;
				const total = Math.round(base * growth * wobble * (holiday ? 0.82 : 1));
				const children = Math.round(total * (0.24 + rand() * 0.06));
				const visitors = Math.round(rand() * (s.weekday === 0 ? 7 : 2));
				rows.push({ serviceId: s.id, countDate: date, total, children, visitors, note: holiday ? 'Holiday weekend' : null, enteredBy });
			}
		}
	}
	// A revival meeting, counted under Other.
	const revival = addDays(end, -7 * 9 + 2);
	rows.push({ serviceId: null, specialName: 'Fall revival (sample)', countDate: revival, total: 118, children: 22, visitors: 9, note: null, enteredBy });
	if (rows.length) await tx.insert(schema.serviceCount).values(rows);
	return rows.length;
}
