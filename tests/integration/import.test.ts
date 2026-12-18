import { describe, it, expect } from 'vitest';
import { readFile } from 'node:fs/promises';
import { as } from '../helpers/session';
import { q, one, count } from '../helpers/db';
import type { Client } from '../helpers/client';

const peopleCsv = () => readFile('fixtures/servant-keeper-SAMPLE-not-real.csv', 'utf8');
const givingCsv = () => readFile('fixtures/servant-keeper-giving-SAMPLE-not-real.csv', 'utf8');

async function upload(c: Client, csv: string, fields: Record<string, string>) {
	const fd = new FormData();
	fd.set('file', new Blob([csv], { type: 'text/csv' }), 'sample.csv');
	for (const [k, v] of Object.entries(fields)) fd.set(k, v);
	const res = await c.fetch('/api/v1/import', { method: 'POST', body: fd, headers: { accept: 'application/json' } });
	return { status: res.status, body: await res.json() };
}

async function tableCounts() {
	const out: Record<string, number> = {};
	for (const t of ['person', 'household', 'membership_event', 'spiritual_record', 'giving_unit', 'envelope_assignment', 'fund', 'contribution', 'import_run', 'audit_log']) out[t] = await count(t);
	return out;
}

describe('Servant Keeper sample import (people)', () => {
	it('previews without writing, imports the same counts, and re-imports without duplicates', async () => {
		const clerk = await as('clerk');
		const csv = await peopleCsv();
		const before = await tableCounts();
		const dry = await upload(clerk, csv, { target: 'people', preset: 'servant-keeper-people', dryRun: 'true' });
		expect(dry.status).toBe(200);
		expect(dry.body.dryRun).toBe(true);
		expect(dry.body.errors).toEqual([]);
		expect(dry.body.counts.people.create).toBe(9);
		expect(dry.body.counts.households).toEqual({ create: 6, update: 0, unchanged: 3 });
		expect(dry.body.warnings.join(' ')).toMatch(/Envelope numbers were skipped/);
		expect(await tableCounts()).toEqual(before);

		const real = await upload(clerk, csv, { target: 'people', preset: 'servant-keeper-people', dryRun: 'false' });
		expect(real.status).toBe(200);
		expect(real.body.counts).toEqual(dry.body.counts);
		expect(await count('person', "external_ref like 'SAMPLE-%'")).toBe(9);

		const again = await upload(clerk, csv, { target: 'people', preset: 'servant-keeper-people', dryRun: 'false' });
		expect(again.body.counts.people).toEqual({ create: 0, update: 0, unchanged: 9 });
		expect(again.body.counts.households.create).toBe(0);
		expect(again.body.counts['membership events'].create).toBe(0);
		expect(await count('person', "external_ref like 'SAMPLE-%'")).toBe(9);
	});

	it('brings in the church book wording and statuses', async () => {
		const clerk = await as('clerk');
		const dorcas = await one(`select id from person where external_ref = 'SAMPLE-1004'`);
		expect((await clerk.get(`/api/v1/people/${dorcas.id}`)).body.status).toBe('deceased');
		const bertha = await one(`select id from person where external_ref = 'SAMPLE-1002'`);
		const p = await clerk.get(`/api/v1/people/${bertha.id}`);
		expect(p.body.events[0]).toMatchObject({ type: 'received_letter', church: 'Fictional Baptist Church', eventDate: '1986-09-14' });
		expect(p.body.spiritual.find((s: any) => s.type === 'baptism').elsewhere).toBe(true);
		const isaac = await one(`select id from person where external_ref = 'SAMPLE-1009'`);
		expect((await clerk.get(`/api/v1/people/${isaac.id}`)).body.status).toBe('former_member');
	});

	it('reports bad rows by line number and imports the rest', async () => {
		const clerk = await as('clerk');
		const csv = 'First Name,Last Name,Birth Date,Date Joined,How Joined\nGood,Rowperson,01/02/1990,,\nBad,Dateperson,13/45/1990,,\nOdd,Wayperson,,01/01/2000,By carrier pigeon\n';
		const r = await upload(clerk, csv, { target: 'people', preset: 'servant-keeper-people', dryRun: 'false' });
		expect(r.body.counts.people.create).toBe(1);
		expect(r.body.errors.map((e: any) => e.row)).toEqual([3, 4]);
		expect(r.body.errors[0].message).toMatch(/not a real date|not a date/);
	});

	it('needs people.edit for people and giving.edit for giving', async () => {
		const csv = await peopleCsv();
		expect((await upload(await as('treasurer'), csv, { target: 'people', preset: 'servant-keeper-people' })).status).toBe(403);
		expect((await upload(await as('clerk'), await givingCsv(), { target: 'giving', preset: 'servant-keeper-giving' })).status).toBe(403);
		expect((await upload(await as('deacon'), csv, { target: 'people', preset: 'servant-keeper-people' })).status).toBe(403);
	});
});

describe('Servant Keeper sample import (giving history)', () => {
	it('previews, imports the same counts, keeps identical gifts, and re-imports without duplicates', async () => {
		const t = await as('treasurer');
		const csv = await givingCsv();
		const before = await tableCounts();
		const dry = await upload(t, csv, { target: 'giving', preset: 'servant-keeper-giving', dryRun: 'true' });
		expect(dry.status).toBe(200);
		expect(dry.body.errors).toEqual([]);
		expect(dry.body.counts.contributions.create).toBe(63);
		expect(dry.body.counts['giving units'].create).toBe(4);
		expect(await tableCounts()).toEqual(before);

		const real = await upload(t, csv, { target: 'giving', preset: 'servant-keeper-giving', dryRun: 'false' });
		expect(real.body.counts).toEqual(dry.body.counts);
		const again = await upload(t, csv, { target: 'giving', preset: 'servant-keeper-giving', dryRun: 'false' });
		expect(again.body.counts.contributions).toEqual({ create: 0, update: 0, unchanged: 63 });
		expect(await count('contribution', "source = 'import:servant-keeper'")).toBe(63);
	});

	it('shows fund totals on the giving unit page, including the correction', async () => {
		const t = await as('treasurer');
		const unit = await one(`select gu.id from giving_unit gu join household h on h.id = gu.household_id where h.external_ref = 'SAMPLE-F400'`);
		const u = await t.get(`/api/v1/giving-units/${unit.id}?year=2026`);
		expect(u.body.currentEnvelope).toBe('104');
		// 13 Sundays x $50 minus a $20 correction
		expect(u.body.totalCents).toBe(13 * 5000 - 2000);
		const testwell = await one(`select gu.id from giving_unit gu join household h on h.id = gu.household_id where h.external_ref = 'SAMPLE-F300'`);
		const tw = await t.get(`/api/v1/giving-units/${testwell.id}?year=2026`);
		expect(tw.body.contributions.filter((c: any) => c.giftDate === '2026-03-29' && c.amountCents === 2000)).toHaveLength(2);
	});

	it('keeps the envelope number on earlier gifts when the unit gets a new one', async () => {
		const t = await as('treasurer');
		const unit = await one(`select gu.id from giving_unit gu join household h on h.id = gu.household_id where h.external_ref = 'SAMPLE-F100'`);
		expect((await t.post(`/api/v1/giving-units/${unit.id}/envelopes`, { envelopeNumber: '214', startDate: '2027-01-01' })).status).toBe(201);
		const u = await t.get(`/api/v1/giving-units/${unit.id}?year=2026`);
		expect(new Set(u.body.contributions.map((c: any) => c.envelopeNumber))).toEqual(new Set(['101']));
		const rows = await q(`select distinct envelope_number from contribution where giving_unit_id = $1`, [unit.id]);
		expect(rows.map((r) => r.envelope_number)).toEqual(['101']);
		expect((await t.get('/api/v1/envelopes/101?date=2026-02-01')).status).toBe(200);
		expect((await t.get('/api/v1/envelopes/214?date=2027-02-01')).status).toBe(200);
	});
});
