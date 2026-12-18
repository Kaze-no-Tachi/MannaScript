import { describe, it, expect } from 'vitest';
import { as, anon } from '../helpers/session';
import { maxAuditId, auditSince } from '../helpers/db';
import { makePerson } from '../helpers/fixtures';

/** File names inside a zip (from the local file headers). */
function zipNames(buf: Buffer) {
	const names: string[] = [];
	let i = 0;
	while ((i = buf.indexOf(Buffer.from([0x50, 0x4b, 0x03, 0x04]), i)) !== -1) {
		const len = buf.readUInt16LE(i + 26);
		const extra = buf.readUInt16LE(i + 28);
		names.push(buf.subarray(i + 30, i + 30 + len).toString());
		i += 30 + len + extra;
	}
	return [...new Set(names)];
}

async function exportAs(role: Parameters<typeof as>[0]) {
	const res = await (await as(role)).fetch('/api/v1/export');
	return { status: res.status, names: res.status === 200 ? zipNames(Buffer.from(await res.arrayBuffer())) : [] };
}

describe('full export', () => {
	it('gives the clerk people and the church book, with no giving and no pastoral notes', async () => {
		const p = await makePerson();
		await (await as('pastor')).post(`/api/v1/people/${p.id}/pastoral-notes`, { body: 'Private counsel' });
		const mark = await maxAuditId();
		const r = await exportAs('clerk');
		expect(r.status).toBe(200);
		expect(r.names).toEqual(expect.arrayContaining(['people.csv', 'households.csv', 'membership_events.csv', 'spiritual_records.csv', 'README.txt']));
		for (const n of r.names) expect(n).not.toMatch(/contribution|giving|envelope|fund|pastoral|audit|users/);
		const rows = await auditSince(mark);
		expect(rows.filter((x) => x.action === 'export')).toHaveLength(1);
	});

	it('includes giving tables for the treasurer, but not spiritual records', async () => {
		const r = await exportAs('treasurer');
		expect(r.names).toEqual(expect.arrayContaining(['contributions.csv', 'giving_units.csv', 'envelope_assignments.csv', 'funds.csv', 'people.csv']));
		expect(r.names).not.toContain('spiritual_records.csv');
	});

	it('never includes pastoral notes, even for the pastor, and gives the administrator users but no giving', async () => {
		const pastor = await exportAs('pastor');
		expect(pastor.names.some((n) => /pastoral/.test(n))).toBe(false);
		const admin = await exportAs('administrator');
		expect(admin.names).toEqual(expect.arrayContaining(['users.csv', 'roles.csv', 'audit_log.csv']));
		expect(admin.names.some((n) => /contribution|giving/.test(n))).toBe(false);
	});

	it('is refused to counters and to anyone signed out', async () => {
		expect((await exportAs('counter')).status).toBe(403);
		expect((await anon().fetch('/api/v1/export')).status).toBe(401);
	});
});
