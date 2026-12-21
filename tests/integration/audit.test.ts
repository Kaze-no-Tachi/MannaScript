/**
 * Every mutating API route writes exactly one audit row, with the right entity and before/after.
 * The coverage test at the end fails if a mutating route is added without a scenario here.
 */
import { describe, it, expect } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { as, ROLES, userOf, type RoleKey } from '../helpers/session';
import { totp } from '../helpers/client';
import { maxAuditId, auditSince, q } from '../helpers/db';
import { fake } from '../helpers/fixtures';

/** Routes that write many rows by design, or none, and where that is tested. */
const EXEMPT: Record<string, string> = {
	'POST /api/v1/import': 'one audit row per record created or changed plus an import summary (import.test.ts)',
	'POST /api/v1/import/inspect': 'reads the file only; writes nothing',
	'POST /api/v1/visits#saved': 'a Saved visit also writes the salvation record (visits.test.ts checks both rows)',
	'POST /api/v1/people/[id]/events#reb': 'received by experience and baptism writes one row per record (record-event.test.ts checks all three)',
	'POST /api/v1/people/add': 'one audit row for each record it creates: household, person, membership event, baptism (add-person.test.ts)',
	'POST /api/v1/settings/email/test': 'sends a test message; changes nothing (settings.test.ts)',
	'POST /api/v1/settings/email/deliverability': 'DNS lookups only; changes nothing (email.test.ts)',
	'POST /api/v1/settings/storage': 'counts storage now; writes only the day\'s measurement row, no church data (storage.test.ts)',
	'POST /api/v1/me/passkeys': 'needs a real authenticator; the browser test (passkeys.spec.ts) adds one, and addPasskey writes one create row',
	'POST /api/v1/me/passkeys/options': 'a challenge only; writes nothing',
	'POST /api/v1/backups/[name]/restore': 'replaces the data; writes one restore row and keeps later rows (backup.test.ts)',
	'POST /api/v1/go-live/remove': 'needs a demo church; one delete demo row with the counts and the backup name, plus the backup row (go-live.test.ts)',
	'POST /api/v1/visit-links': 'one create row, without the token (visit-links.test.ts)',
	'POST /api/v1/apps': 'needs MCP turned on; one create app_token row, without the token (mcp-oauth.test.ts)',
	'DELETE /api/v1/apps/[id]': 'needs MCP turned on; one delete app_token row (mcp-oauth.test.ts)',
	'DELETE /api/v1/visit-links/[id]': 'one revoke row (visit-links.test.ts)',
	'DELETE /api/v1/passes/[id]': 'needs a phone set up with a pass; one delete pass_device row (passes.test.ts)',
	'POST /api/v1/visit-links/[id]/email': 'needs email set up; writes one email row naming the address',
	'POST /api/v1/visit-reports/[id]/approve': 'writes the visit, a Saved salvation and the report update (visit-links.test.ts checks every row)',
	'POST /api/v1/visit-reports/[id]/reject': 'one update row (visit-links.test.ts)',
	'POST /api/v1/visit-sheets': 'prints sheets for a visit link just made; one pdf row naming everyone (visit-sheets.test.ts)',
	'POST /api/v1/sunday-school/classes/[id]/assign': 'the follow-up row, plus one marking the teacher a visitation worker the first time (sunday-school.test.ts)',
	'POST /api/v1/reports/custom/preview': 'runs a report definition for the builder; saves nothing (custom-reports.test.ts)',
	'POST /api/v1/sunday-school/promotion': 'one row per class membership ended or started, plus one for the promotion (sunday-school.test.ts)',
	'POST /api/v1/letters/preview': 'renders a letter to pictures; saves nothing',
	'POST /api/v1/letters/draft': 'fills in a template for the Write a letter box; saves nothing',
	'POST /api/v1/letters/email': 'needs email set up; one email row for the letter and one create row for the letter log (letters.test.ts)'
};

const covered = new Set<string>();
const ids: Record<string, string> = {};

async function step(
	route: string,
	role: RoleKey,
	method: string,
	url: string,
	body: unknown,
	expectRow: { entity: string; action: string; entityId?: string; before?: Record<string, unknown> | null; after?: Record<string, unknown> | null },
	opts: { multipart?: Blob; field?: string; status?: number; filename?: string; extra?: Record<string, string> } = {}
) {
	covered.add(`${method} ${route}`);
	const c = await as(role);
	const mark = await maxAuditId();
	let res: { status: number; body: any };
	if (opts.multipart) res = await c.upload(url, opts.field ?? 'photo', opts.multipart, opts.filename ?? (opts.field === 'file' ? 'logo.jpg' : 'p.jpg'), opts.extra);
	else res = await c.api(method, url, body);
	expect(res.status, `${method} ${url}: ${JSON.stringify(res.body)}`).toBe(opts.status ?? (method === 'POST' ? 201 : 200));
	const rows = await auditSince(mark);
	expect(rows, `${method} ${route} wrote ${rows.length} audit rows: ${JSON.stringify(rows.map((r) => r.action + ' ' + r.entity))}`).toHaveLength(1);
	const row = rows[0];
	expect(row.entity).toBe(expectRow.entity);
	expect(row.action).toBe(expectRow.action);
	expect(row.user_id).toBeTruthy();
	if (expectRow.entityId) expect(row.entity_id).toBe(expectRow.entityId);
	if (expectRow.before === null) expect(row.before).toBeNull();
	else if (expectRow.before) expect(row.before).toMatchObject(expectRow.before);
	if (expectRow.after === null) expect(row.after).toBeNull();
	else if (expectRow.after) expect(row.after).toMatchObject(expectRow.after);
	return res.body;
}

const jpeg = async () => new Blob([new Uint8Array(await sharp({ create: { width: 50, height: 50, channels: 3, background: '#B07A1F' } }).jpeg().toBuffer())], { type: 'image/jpeg' });

describe('audit log: one row per change', () => {
	it('records passkeys renamed and removed, and Google disconnected, by the user or an administrator', async () => {
		const d = userOf('deacon');
		const [{ id: pk }] = await q(`insert into passkey (user_id, name, credential_id, public_key) values ($1, 'Phone', $2, 'AAAA') returning id`, [d.id, fake('cred')]);
		await step('/api/v1/me/passkeys/[id]', 'deacon', 'PATCH', `/api/v1/me/passkeys/${pk}`, { name: 'Work phone' }, { entity: 'passkey', action: 'update', before: { name: 'Phone' }, after: { name: 'Work phone' } });
		await step('/api/v1/me/passkeys/[id]', 'deacon', 'DELETE', `/api/v1/me/passkeys/${pk}`, undefined, { entity: 'passkey', action: 'delete' });
		await q(`insert into passkey (user_id, name, credential_id, public_key) values ($1, 'Lost phone', $2, 'AAAA')`, [d.id, fake('cred')]);
		await step('/api/v1/users/[id]/passkeys', 'administrator', 'DELETE', `/api/v1/users/${d.id}/passkeys`, undefined, { entity: 'passkey', action: 'delete' });
		await q(`insert into account (id, user_id, provider_id, account_id) values ($1, $2, 'google', $3)`, [fake('acct'), d.id, fake('sub')]);
		await step('/api/v1/me/google', 'deacon', 'DELETE', '/api/v1/me/google', undefined, { entity: 'user', action: 'update', entityId: d.id, after: { google: 'disconnected' } });
		await q(`insert into account (id, user_id, provider_id, account_id) values ($1, $2, 'google', $3)`, [fake('acct'), d.id, fake('sub')]);
		await step('/api/v1/users/[id]/google', 'administrator', 'DELETE', `/api/v1/users/${d.id}/google`, undefined, { entity: 'user', action: 'update', entityId: d.id, after: { google: 'disconnected' } });
		await q(`update "user" set google_allowed = true where id = $1`, [d.id]);
	});

	it('records sessions signed out, two-factor reset and one passkey removed (Settings › Users › a user)', async () => {
		const u = (await (await as('administrator')).post('/api/v1/users', { name: 'Audit Sessionsample', email: `${fake('aud').toLowerCase()}@example.org`, password: 'audit-sessions-pw-1', roleKeys: ['deacon'] })).body.user;
		const session = (id: string) => q(`insert into session (id, expires_at, token, user_id) values ($1, now() + interval '1 day', $2, $3)`, [id, fake('tok'), u.id]);
		const one = fake('sess');
		await session(one);
		await step('/api/v1/users/[id]/sessions/[sid]', 'administrator', 'DELETE', `/api/v1/users/${u.id}/sessions/${one}`, undefined, { entity: 'session', action: 'sign_out', entityId: u.id });
		await session(fake('sess'));
		await session(fake('sess'));
		await step('/api/v1/users/[id]/sessions', 'administrator', 'DELETE', `/api/v1/users/${u.id}/sessions`, undefined, { entity: 'session', action: 'sign_out', entityId: u.id });
		await q(`insert into two_factor (id, secret, backup_codes, user_id) values ($1, 's', 'c', $2)`, [fake('tf'), u.id]);
		await q(`update "user" set two_factor_enabled = true where id = $1`, [u.id]);
		await step('/api/v1/users/[id]/two-factor', 'administrator', 'DELETE', `/api/v1/users/${u.id}/two-factor`, undefined, { entity: 'user', action: 'two_factor_disabled', entityId: u.id, before: { twoFactorEnabled: true }, after: { twoFactorEnabled: false } });
		const [{ id: pk }] = await q(`insert into passkey (user_id, name, credential_id, public_key) values ($1, 'Old phone', $2, 'AAAA') returning id`, [u.id, fake('cred')]);
		await step('/api/v1/users/[id]/passkeys/[pid]', 'administrator', 'DELETE', `/api/v1/users/${u.id}/passkeys/${pk}`, undefined, { entity: 'passkey', action: 'delete' });
	});

	it('records preferences and church settings', async () => {
		await step('/api/v1/me/preferences', 'deacon', 'PATCH', '/api/v1/me/preferences', { largeType: true }, { entity: 'user', action: 'update', before: { largeType: false }, after: { largeType: true } });
		await step('/api/v1/settings/church', 'administrator', 'PATCH', '/api/v1/settings/church', { phone: '(812) 555-0199' }, { entity: 'setting', action: 'update', entityId: 'church', after: { phone: '(812) 555-0199' } });
		await step('/api/v1/settings/branding/logo', 'administrator', 'POST', '/api/v1/settings/branding/logo', null, { entity: 'setting', action: 'update', entityId: 'church' }, { multipart: await jpeg(), field: 'file', status: 200 });
		await step('/api/v1/settings/branding/logo', 'administrator', 'DELETE', '/api/v1/settings/branding/logo', undefined, { entity: 'setting', action: 'update', entityId: 'church', after: { logoKey: null } });
		await step('/api/v1/settings/security', 'administrator', 'PATCH', '/api/v1/settings/security', { twoFactorPolicy: 'per_account' }, { entity: 'setting', action: 'update', entityId: 'security', after: { twoFactorPolicy: 'per_account' } });
		await step('/api/v1/settings/email', 'administrator', 'PATCH', '/api/v1/settings/email', { host: '', from: '', password: 'audit-secret-pw' }, { entity: 'setting', action: 'update', entityId: 'email', after: { passwordSet: true } });
		const row = (await q("select after from audit_log where entity_id = 'email' order by id desc limit 1"))[0];
		expect(JSON.stringify(row)).not.toContain('audit-secret-pw');
		await (await as('administrator')).patch('/api/v1/settings/email', { host: '', from: '', clearPassword: true });
		await step('/api/v1/settings/email/templates/[key]', 'administrator', 'PATCH', '/api/v1/settings/email/templates/missing_lately', { enabled: true }, { entity: 'setting', action: 'update', entityId: 'emails', after: { templates: { missing_lately: { enabled: true } } } });
		await step('/api/v1/settings/email/templates/[key]', 'administrator', 'PATCH', '/api/v1/settings/email/templates/missing_lately', { enabled: false }, { entity: 'setting', action: 'update', entityId: 'emails' });
		await step('/api/v1/settings/email/weekly-summary', 'administrator', 'PUT', '/api/v1/settings/email/weekly-summary', { roles: ['pastor', 'clerk'] }, { entity: 'setting', action: 'update', entityId: 'emails', after: { weeklySummaryRoles: ['pastor', 'clerk'] } });
		await step('/api/v1/settings/email/weekly-summary', 'administrator', 'PUT', '/api/v1/settings/email/weekly-summary', { roles: ['pastor'] }, { entity: 'setting', action: 'update', entityId: 'emails' });
		await step('/api/v1/me/digests', 'deacon', 'PUT', '/api/v1/me/digests', { key: 'follow_ups_due', on: false }, { entity: 'email_opt_out', action: 'update', after: { email: 'follow_ups_due', on: false } });
		await step('/api/v1/me/digests', 'deacon', 'PUT', '/api/v1/me/digests', { key: 'follow_ups_due', on: true }, { entity: 'email_opt_out', action: 'update', after: { on: true } });
	});

	it('records households', async () => {
		const name = fake('Audit') + ' household';
		const h = await step('/api/v1/households', 'clerk', 'POST', '/api/v1/households', { name }, { entity: 'household', action: 'create', before: null, after: { name } });
		ids.household = h.id;
		await step('/api/v1/households/[id]', 'clerk', 'PATCH', `/api/v1/households/${h.id}`, { city: 'Sampletown' }, { entity: 'household', action: 'update', entityId: h.id, before: { city: null }, after: { city: 'Sampletown' } });
		const p = await step('/api/v1/households/[id]/photo', 'clerk', 'POST', `/api/v1/households/${h.id}/photo`, null, { entity: 'household', action: 'update', before: { photoKey: null } }, { multipart: await jpeg() });
		expect(p.photoKey).toBeTruthy();
		await step('/api/v1/households/[id]/photo', 'clerk', 'DELETE', `/api/v1/households/${h.id}/photo`, undefined, { entity: 'household', action: 'update', before: { photoKey: p.photoKey }, after: { photoKey: null } });
		ids.household2 = (await (await as('clerk')).post('/api/v1/households', { name: fake('Audit') + ' household' })).body.id;
	});

	it('records people, moves, photos and family links', async () => {
		const last = fake('Audit');
		const p = await step('/api/v1/people', 'clerk', 'POST', '/api/v1/people', { firstName: 'Audit', lastName: last, householdId: ids.household, householdRole: 'head' }, { entity: 'person', action: 'create', before: null, after: { firstName: 'Audit', lastName: last } });
		ids.person = p.id;
		await step('/api/v1/people/[id]', 'clerk', 'PATCH', `/api/v1/people/${p.id}`, { firstName: 'Audited' }, { entity: 'person', action: 'update', entityId: p.id, before: { firstName: 'Audit' }, after: { firstName: 'Audited' } });
		const joiner = (await (await as('clerk')).post('/api/v1/people', { firstName: 'Joining', lastName: last })).body;
		await step('/api/v1/people/[id]/join', 'clerk', 'POST', `/api/v1/people/${joiner.id}/join`, { joining: 'received_letter', receivedDate: '2026-12-13', church: 'Fictional Baptist Church' }, { entity: 'membership_event', action: 'create', after: { type: 'received_letter' } });
		await step('/api/v1/people/[id]/move', 'clerk', 'POST', `/api/v1/people/${p.id}/move`, { householdId: ids.household2, householdRole: 'head' }, { entity: 'person', action: 'move', before: { householdId: ids.household }, after: { householdId: ids.household2 } }, { status: 200 });
		const ph = await step('/api/v1/people/[id]/photo', 'clerk', 'POST', `/api/v1/people/${p.id}/photo`, null, { entity: 'person', action: 'update', before: { photoKey: null } }, { multipart: await jpeg() });
		await step('/api/v1/people/[id]/photo', 'clerk', 'DELETE', `/api/v1/people/${p.id}/photo`, undefined, { entity: 'person', action: 'update', before: { photoKey: ph.photoKey }, after: { photoKey: null } });
		const other = (await (await as('clerk')).post('/api/v1/people', { firstName: 'Kin', lastName: last })).body;
		const rel = await step('/api/v1/relationships', 'clerk', 'POST', '/api/v1/relationships', { personId: p.id, relatedPersonId: other.id, kind: 'sibling' }, { entity: 'relationship', action: 'create', after: { kind: 'sibling' } });
		await step('/api/v1/relationships/[id]', 'clerk', 'DELETE', `/api/v1/relationships/${rel.id}`, undefined, { entity: 'relationship', action: 'delete', before: { kind: 'sibling' }, after: null });
		await step('/api/v1/households/[id]', 'clerk', 'DELETE', `/api/v1/households/${ids.household}`, undefined, { entity: 'household', action: 'delete', before: { deletedAt: null } });
		ids.other = other.id;
	});

	it('records visits and follow-ups', async () => {
		const p = (await (await as('clerk')).post('/api/v1/people', { firstName: 'Visited', lastName: fake('Visit') })).body;
		const v = await step('/api/v1/visits', 'visitation', 'POST', '/api/v1/visits', { personId: p.id, outcomes: ['visited'], nextStep: 'Call' }, { entity: 'visit', action: 'create', after: { outcomes: ['visited'], nextStep: 'Call' } });
		await step('/api/v1/visits/[id]', 'visitation', 'PATCH', `/api/v1/visits/${v.visit.id}`, { note: 'Friendly' }, { entity: 'visit', action: 'update', before: { note: null }, after: { note: 'Friendly' } });
		await step('/api/v1/people/[id]/follow-up', 'visitation', 'PATCH', `/api/v1/people/${p.id}/follow-up`, { nextStep: 'Visit Tuesday' }, { entity: 'follow_up', action: 'update', before: { followUpStep: 'Call' }, after: { followUpStep: 'Visit Tuesday' } });
		await step('/api/v1/settings/visitation', 'administrator', 'PATCH', '/api/v1/settings/visitation', { staleDays: 7 }, { entity: 'setting', action: 'update', entityId: 'visitation', after: { staleDays: 7 } });
		await step('/api/v1/visits/[id]', 'visitation', 'DELETE', `/api/v1/visits/${v.visit.id}`, undefined, { entity: 'visit', action: 'delete' });
	});

	it('records the church book, spiritual records and pastoral notes', async () => {
		const ev = await step('/api/v1/people/[id]/membership-events', 'clerk', 'POST', `/api/v1/people/${ids.person}/membership-events`, { type: 'received_letter', eventDate: '2011-04-03', church: 'Fictional Baptist Church' }, { entity: 'membership_event', action: 'create', after: { type: 'received_letter', eventDate: '2011-04-03' } });
		await step('/api/v1/membership-events/[id]', 'clerk', 'PATCH', `/api/v1/membership-events/${ev.id}`, { church: 'Example Baptist Church' }, { entity: 'membership_event', action: 'update', before: { church: 'Fictional Baptist Church' }, after: { church: 'Example Baptist Church' } });
		await step('/api/v1/membership-events/[id]', 'clerk', 'DELETE', `/api/v1/membership-events/${ev.id}`, undefined, { entity: 'membership_event', action: 'delete', before: { deletedAt: null } });
		await step('/api/v1/people/[id]/events', 'clerk', 'POST', `/api/v1/people/${ids.person}/events`, { kind: 'saved', eventDate: '2010-06-06', place: 'Revival' }, { entity: 'spiritual_record', action: 'create', after: { type: 'salvation', place: 'Revival' } });
		const sp = await step('/api/v1/people/[id]/spiritual-records', 'clerk', 'POST', `/api/v1/people/${ids.person}/spiritual-records`, { type: 'baptism', eventDate: '2011-05-01', elsewhere: true }, { entity: 'spiritual_record', action: 'create', after: { type: 'baptism', elsewhere: true } });
		await step('/api/v1/spiritual-records/[id]', 'clerk', 'PATCH', `/api/v1/spiritual-records/${sp.id}`, { byWhom: 'Bro. Sample' }, { entity: 'spiritual_record', action: 'update', before: { byWhom: null }, after: { byWhom: 'Bro. Sample' } });
		await step('/api/v1/spiritual-records/[id]', 'clerk', 'DELETE', `/api/v1/spiritual-records/${sp.id}`, undefined, { entity: 'spiritual_record', action: 'delete' });
		const n = await step('/api/v1/people/[id]/pastoral-notes', 'pastor', 'POST', `/api/v1/people/${ids.person}/pastoral-notes`, { body: 'Prayed together.' }, { entity: 'pastoral_note', action: 'create', after: { body: 'Prayed together.' } });
		await step('/api/v1/pastoral-notes/[id]', 'pastor', 'DELETE', `/api/v1/pastoral-notes/${n.id}`, undefined, { entity: 'pastoral_note', action: 'delete', before: { body: 'Prayed together.' } });
		await step('/api/v1/people/[id]', 'clerk', 'DELETE', `/api/v1/people/${ids.other}`, undefined, { entity: 'person', action: 'delete', before: { deletedAt: null } });
	});

	it('records custom fields and saved lists', async () => {
		const f = await step('/api/v1/custom-fields', 'administrator', 'POST', '/api/v1/custom-fields', { label: 'Audit field ' + fake('f'), type: 'text' }, { entity: 'custom_field', action: 'create', after: { type: 'text' } });
		await step('/api/v1/custom-fields/[id]', 'administrator', 'PATCH', `/api/v1/custom-fields/${f.id}`, { sortOrder: 5 }, { entity: 'custom_field', action: 'update', before: { sortOrder: 0 }, after: { sortOrder: 5 } });
		await step('/api/v1/custom-fields/[id]', 'administrator', 'DELETE', `/api/v1/custom-fields/${f.id}`, undefined, { entity: 'custom_field', action: 'delete', before: { active: true }, after: { active: false } });
		const l = await step('/api/v1/lists', 'clerk', 'POST', '/api/v1/lists', { name: 'Audit list', filters: { status: 'members' } }, { entity: 'saved_list', action: 'create', after: { name: 'Audit list' } });
		await step('/api/v1/lists/[id]', 'clerk', 'DELETE', `/api/v1/lists/${l.id}`, undefined, { entity: 'saved_list', action: 'delete', before: { name: 'Audit list' } });
	});

	it('records giving units, envelopes, funds and contributions', async () => {
		const u = await step('/api/v1/giving-units', 'treasurer', 'POST', '/api/v1/giving-units', { kind: 'household', householdId: ids.household2, name: 'Audit family' }, { entity: 'giving_unit', action: 'create', after: { name: 'Audit family' } });
		await step('/api/v1/giving-units/[id]', 'treasurer', 'PATCH', `/api/v1/giving-units/${u.id}`, { name: 'Audit family (renamed)' }, { entity: 'giving_unit', action: 'update', before: { name: 'Audit family' }, after: { name: 'Audit family (renamed)' } });
		await step('/api/v1/giving-units/[id]/envelopes', 'treasurer', 'POST', `/api/v1/giving-units/${u.id}/envelopes`, { envelopeNumber: 'AU' + Date.now().toString().slice(-6), startDate: '2026-01-01' }, { entity: 'envelope_assignment', action: 'create', before: null, after: { startDate: '2026-01-01' } });
		const f = await step('/api/v1/funds', 'treasurer', 'POST', '/api/v1/funds', { name: 'Audit fund ' + fake('x') }, { entity: 'fund', action: 'create', after: { deductible: true } });
		await step('/api/v1/funds/[id]', 'treasurer', 'PATCH', `/api/v1/funds/${f.id}`, { faithPromise: true }, { entity: 'fund', action: 'update', before: { faithPromise: false }, after: { faithPromise: true } });
		const fp = await step('/api/v1/giving-units/[id]/faith-promise', 'treasurer', 'PUT', `/api/v1/giving-units/${u.id}/faith-promise`, { year: 2026, amountCents: 120000 }, { entity: 'faith_promise', action: 'create', before: null, after: { year: 2026, amountCents: 120000 } });
		await step('/api/v1/giving-units/[id]/faith-promise', 'treasurer', 'PUT', `/api/v1/giving-units/${u.id}/faith-promise`, { year: 2026, amountCents: 150000 }, { entity: 'faith_promise', action: 'update', entityId: fp.id, before: { amountCents: 120000 }, after: { amountCents: 150000 } });
		await step('/api/v1/giving-units/[id]/faith-promise', 'treasurer', 'PUT', `/api/v1/giving-units/${u.id}/faith-promise`, { year: 2026, amountCents: 0 }, { entity: 'faith_promise', action: 'delete', entityId: fp.id, before: { amountCents: 150000 } });
		await step('/api/v1/funds/[id]', 'treasurer', 'PATCH', `/api/v1/funds/${f.id}`, { faithPromise: false }, { entity: 'fund', action: 'update', before: { faithPromise: true }, after: { faithPromise: false } });
		await step('/api/v1/funds/[id]', 'treasurer', 'PATCH', `/api/v1/funds/${f.id}`, { deductible: false }, { entity: 'fund', action: 'update', before: { deductible: true }, after: { deductible: false } });
		await step('/api/v1/giving-units/[id]/noncash', 'treasurer', 'POST', `/api/v1/giving-units/${u.id}/noncash`, { giftDate: '2026-03-01', fundId: f.id, description: 'Folding tables', estimate: 'under_500' }, { entity: 'contribution', action: 'create', before: null, after: { method: 'noncash', amountCents: 0, noncashDescription: 'Folding tables' } });
		const [c] = await q(`insert into contribution (giving_unit_id, fund_id, gift_date, amount_cents, method, source) values ($1, $2, '2026-03-01', 2500, 'cash', 'test') returning id`, [u.id, f.id]);
		await step('/api/v1/contributions/[id]/void', 'treasurer', 'POST', `/api/v1/contributions/${c.id}/void`, { reason: 'Keyed twice in Servant Keeper' }, { entity: 'contribution', action: 'void', before: { amountCents: 2500, deletedAt: null } }, { status: 200 });
		const f2 = (await (await as('treasurer')).post('/api/v1/funds', { name: 'Audit empty fund ' + fake('x') })).body;
		await step('/api/v1/funds/[id]', 'treasurer', 'DELETE', `/api/v1/funds/${f2.id}`, undefined, { entity: 'fund', action: 'delete', before: { active: true }, after: { active: false } });
		await step('/api/v1/giving-units/[id]', 'treasurer', 'DELETE', `/api/v1/giving-units/${u.id}`, undefined, { entity: 'giving_unit', action: 'delete', before: { active: true } });
	});

	it('records statement wording, statement runs and emailing them', async () => {
		await step('/api/v1/settings/statements', 'treasurer', 'PATCH', '/api/v1/settings/statements', { signerName: 'Sample Treasurer' }, { entity: 'setting', action: 'update', entityId: 'statements', after: { signerName: 'Sample Treasurer' } });
		const t = await as('treasurer');
		const u = (await t.post('/api/v1/giving-units', { kind: 'household', householdId: ids.household2, name: 'Audit statement family' })).body;
		const f = (await t.post('/api/v1/funds', { name: 'Audit statement fund ' + fake('x') })).body;
		await q(`insert into contribution (giving_unit_id, fund_id, gift_date, amount_cents, method, source) values ($1, $2, '2025-03-01', 2500, 'cash', 'test')`, [u.id, f.id]);
		const run = await step('/api/v1/statement-runs', 'treasurer', 'POST', '/api/v1/statement-runs', { year: 2025, period: 'q1' }, { entity: 'statement_run', action: 'create', before: null, after: { year: 2025, periodEnd: '2025-03-31' } });
		await (await as('administrator')).patch('/api/v1/settings/email', { host: 'smtp.audit.test', from: 'office@example.org' });
		await q(`update person set email = 'audit-statement@example.org' where household_id = $1 and household_role = 'head'`, [ids.household2]);
		const fresh = (await t.post('/api/v1/statement-runs', { year: 2025, period: 'q1' })).body;
		await step('/api/v1/statement-runs/[id]/email', 'treasurer', 'POST', `/api/v1/statement-runs/${fresh.id}/email`, undefined, { entity: 'statement_run', action: 'email', entityId: fresh.id }, { status: 202 });
		for (let i = 0; i < 50 && !(await t.get(`/api/v1/statement-runs/${fresh.id}`)).body.run.emailFinishedAt; i++) await new Promise((r) => setTimeout(r, 200));
		const one = await step('/api/v1/giving-units/[id]/statements', 'treasurer', 'POST', `/api/v1/giving-units/${u.id}/statements`, { from: '2025-01-01', to: '2025-06-30' }, { entity: 'statement_run', action: 'create', after: { givingUnitId: u.id, periodStart: '2025-01-01', periodEnd: '2025-06-30', statements: 1 } });
		await step('/api/v1/statements/[id]/email', 'treasurer', 'POST', `/api/v1/statements/${one.statementId}/email`, undefined, { entity: 'statement', action: 'email', entityId: one.statementId }, { status: 200 });
		const gift = await step('/api/v1/gifts', 'treasurer', 'POST', '/api/v1/gifts', { givingUnitId: u.id, giftDate: '2025-07-06', checkNumber: '880', gifts: [{ fundId: f.id, amountCents: 4000 }] }, { entity: 'direct_gift', action: 'create', before: null, after: { method: 'check', checkNumber: '880' } });
		expect(gift.entryId).toBeTruthy();
		await (await as('administrator')).patch('/api/v1/settings/email', { host: '', from: '' });
		expect(run.id).toBeTruthy();
	});

	it('records groups, their members, attendance and role names', async () => {
		const g = await step('/api/v1/groups', 'clerk', 'POST', '/api/v1/groups', { name: 'Audit choir', kind: 'ministry' }, { entity: 'group', action: 'create', before: null, after: { name: 'Audit choir' } });
		await step('/api/v1/groups/[id]', 'clerk', 'PATCH', `/api/v1/groups/${g.id}`, { takesAttendance: true }, { entity: 'group', action: 'update', before: { takesAttendance: false }, after: { takesAttendance: true } });
		const m = await step('/api/v1/groups/[id]/members', 'clerk', 'POST', `/api/v1/groups/${g.id}/members`, { personId: ids.person, role: 'member', joinedOn: '2026-01-04' }, { entity: 'group_member', action: 'create', after: { role: 'member' } });
		await step('/api/v1/groups/[id]/attendance', 'clerk', 'PUT', `/api/v1/groups/${g.id}/attendance`, { date: '2026-12-13', present: [ids.person] }, { entity: 'group_attendance', action: 'update', after: { present: [ids.person] } });
		await step('/api/v1/group-members/[id]', 'clerk', 'PATCH', `/api/v1/group-members/${m.id}`, { leftOn: '2026-12-14' }, { entity: 'group_member', action: 'delete', before: { leftOn: null }, after: { leftOn: '2026-12-14' } });
		await step('/api/v1/settings/groups', 'clerk', 'PATCH', '/api/v1/settings/groups', { leader: 'Teacher', assistant: 'Helper', member: 'Member' }, { entity: 'setting', action: 'update', entityId: 'groups', after: { roleLabels: { leader: 'Teacher' } } });
		await (await as('clerk')).patch('/api/v1/settings/groups', { leader: 'Leader', assistant: 'Assistant', member: 'Member' });
		await step('/api/v1/groups/[id]', 'clerk', 'DELETE', `/api/v1/groups/${g.id}`, undefined, { entity: 'group', action: 'delete', before: { active: true } });
	});

	it('records services and head counts, keeping the old number when a count is changed', async () => {
		const s = await step('/api/v1/services', 'administrator', 'POST', '/api/v1/services', { name: 'Audit vespers', weekday: 6, time: '17:00' }, { entity: 'service', action: 'create', before: null, after: { name: 'Audit vespers', weekday: 6, time: '17:00' } });
		await step('/api/v1/services/[id]', 'administrator', 'PATCH', `/api/v1/services/${s.id}`, { active: false }, { entity: 'service', action: 'update', before: { active: true }, after: { active: false } });
		const body = { date: '2026-11-14', serviceId: s.id, total: 40 };
		await step('/api/v1/attendance/counts', 'usher', 'POST', '/api/v1/attendance/counts', body, { entity: 'service_count', action: 'create', before: null, after: { total: 40, countDate: '2026-11-14' } });
		await step('/api/v1/attendance/counts', 'usher', 'POST', '/api/v1/attendance/counts', { ...body, total: 42 }, { entity: 'service_count', action: 'update', before: { total: 40 }, after: { total: 42 } }, { status: 200 });
	});

	it('records Sunday school: departments, visitors, class reports, grades and settings', async () => {
		const sup = await as('superintendent');
		const now = new Date();
		const day = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
		const dep = await step('/api/v1/sunday-school/departments', 'superintendent', 'POST', '/api/v1/sunday-school/departments', { name: 'Audit department', audience: 'children', gradeMin: 1, gradeMax: 2 }, { entity: 'ss_department', action: 'create', before: null, after: { name: 'Audit department' } });
		await step('/api/v1/sunday-school/departments/[id]', 'superintendent', 'PATCH', `/api/v1/sunday-school/departments/${dep.id}`, { active: false }, { entity: 'ss_department', action: 'update', before: { active: true }, after: { active: false } });
		const cls = (await sup.post('/api/v1/groups', { name: 'Audit class', kind: 'class' })).body;
		await sup.post(`/api/v1/groups/${cls.id}/members`, { personId: ids.person, role: 'member', joinedOn: '2026-01-04' });
		const v = await step('/api/v1/sunday-school/classes/[id]/visitors', 'superintendent', 'POST', `/api/v1/sunday-school/classes/${cls.id}/visitors`, { date: day, firstName: 'Audit', lastName: fake('Visitor') }, { entity: 'person', action: 'create', after: { nonMemberStatus: 'visitor', firstVisitDate: day } });
		await step('/api/v1/sunday-school/classes/[id]/report', 'superintendent', 'PUT', `/api/v1/sunday-school/classes/${cls.id}/report`, { date: day, present: [ids.person, v.personId], bibles: 1, offeringCents: 250 }, { entity: 'ss_report', action: 'create', before: null, after: { present: 2, visitors: 1, offeringCents: 250 } });
		await step('/api/v1/sunday-school/grades', 'superintendent', 'PUT', '/api/v1/sunday-school/grades', { personId: ids.person, grade: 3 }, { entity: 'person', action: 'update', after: { schoolGrade: 3 } });
		await step('/api/v1/settings/sunday-school', 'superintendent', 'PATCH', '/api/v1/settings/sunday-school', { absentWeeks: 4 }, { entity: 'setting', action: 'update', entityId: 'sundaySchool', after: { absentWeeks: 4 } });
		await sup.patch('/api/v1/settings/sunday-school', { absentWeeks: 3 });
	});

	it('records custom reports saved, changed and deleted', async () => {
		const body = { name: 'Audit report', subject: 'people', filters: { status: 'members' }, columns: ['name', 'email'], sharedRoles: ['deacon'] };
		const r = await step('/api/v1/reports/custom', 'clerk', 'POST', '/api/v1/reports/custom', body, { entity: 'report', action: 'create', before: null, after: { name: 'Audit report', subject: 'people', sharedRoles: ['deacon'] } });
		await step('/api/v1/reports/custom/[id]', 'clerk', 'PATCH', `/api/v1/reports/custom/${r.id}`, { ...body, name: 'Audit report (renamed)', sharedRoles: [] }, { entity: 'report', action: 'update', entityId: r.id, before: { name: 'Audit report' }, after: { name: 'Audit report (renamed)', sharedRoles: [] } }, { status: 200 });
		await step('/api/v1/reports/custom/[id]', 'clerk', 'DELETE', `/api/v1/reports/custom/${r.id}`, undefined, { entity: 'report', action: 'delete', entityId: r.id });
	});

	it('records tags added, removed, renamed and merged', async () => {
		const t1 = (await step('/api/v1/people/[id]/tags', 'clerk', 'POST', `/api/v1/people/${ids.person}/tags`, { name: 'Audit piano ' + fake('t') }, { entity: 'person_tag', action: 'create', entityId: ids.person })).tag;
		await step('/api/v1/people/[id]/tags/[tagId]', 'clerk', 'DELETE', `/api/v1/people/${ids.person}/tags/${t1.id}`, undefined, { entity: 'person_tag', action: 'delete', before: { tagId: t1.id } });
		const t2 = (await step('/api/v1/households/[id]/tags', 'clerk', 'POST', `/api/v1/households/${ids.household2}/tags`, { name: 'Audit ride ' + fake('t') }, { entity: 'household_tag', action: 'create', entityId: ids.household2 })).tag;
		await step('/api/v1/households/[id]/tags/[tagId]', 'clerk', 'DELETE', `/api/v1/households/${ids.household2}/tags/${t2.id}`, undefined, { entity: 'household_tag', action: 'delete' });
		await step('/api/v1/tags/bulk', 'clerk', 'POST', '/api/v1/tags/bulk', { action: 'add', name: t1.name, personIds: [ids.person] }, { entity: 'person_tag', action: 'create' }, { status: 200 });
		await step('/api/v1/tags/[id]', 'administrator', 'PATCH', `/api/v1/tags/${t2.id}`, { name: t2.name + ' (renamed)' }, { entity: 'tag', action: 'update', after: { name: t2.name + ' (renamed)' } }, { status: 200 });
		await step('/api/v1/tags/[id]/merge', 'administrator', 'POST', `/api/v1/tags/${t2.id}/merge`, { into: t1.id }, { entity: 'tag', action: 'update', entityId: t1.id }, { status: 200 });
		await step('/api/v1/settings/tags', 'administrator', 'PATCH', '/api/v1/settings/tags', { inPrintedDirectory: false }, { entity: 'setting', action: 'update', entityId: 'tags' });
	});

	it('records deposits: started, items moved, deposited, noted, removed, and the account list', async () => {
		const t = await as('treasurer');
		const fund = (await t.post('/api/v1/funds', { name: 'Audit deposit fund ' + fake('x') })).body.id;
		const u = (await t.post('/api/v1/giving-units', { kind: 'household', householdId: ids.household2, name: 'Audit deposit family' })).body.id;
		const g = (await t.post('/api/v1/gifts', { givingUnitId: u, giftDate: '2026-12-01', gifts: [{ fundId: fund, amountCents: 1000 }] })).body;
		await step('/api/v1/settings/deposits', 'treasurer', 'PATCH', '/api/v1/settings/deposits', { accounts: ['General checking'] }, { entity: 'setting', action: 'update', entityId: 'deposits' });
		const d = await step('/api/v1/deposits', 'treasurer', 'POST', '/api/v1/deposits', { depositDate: '2026-12-02', accountName: 'General checking' }, { entity: 'deposit', action: 'create', before: null });
		await step('/api/v1/deposits/[id]/items', 'treasurer', 'PUT', `/api/v1/deposits/${d.id}/items`, { add: { gifts: [g.entryId] } }, { entity: 'deposit', action: 'update', entityId: d.id });
		await step('/api/v1/deposits/[id]/deposited', 'treasurer', 'POST', `/api/v1/deposits/${d.id}/deposited`, { depositDate: '2026-12-02' }, { entity: 'deposit', action: 'close', after: { status: 'deposited' } }, { status: 200 });
		await step('/api/v1/deposits/[id]/note', 'treasurer', 'PATCH', `/api/v1/deposits/${d.id}/note`, { note: 'Matched to the statement.' }, { entity: 'deposit', action: 'update', after: { differenceNote: 'Matched to the statement.' } });
		const e = (await t.post('/api/v1/deposits', { depositDate: '2026-12-03' })).body;
		await step('/api/v1/deposits/[id]', 'treasurer', 'DELETE', `/api/v1/deposits/${e.id}`, undefined, { entity: 'deposit', action: 'delete' });
	});

	it('records batches, entries, sign-offs, closing and reopening', async () => {
		const fund = (await (await as('treasurer')).post('/api/v1/funds', { name: 'Audit batch fund ' + fake('x') })).body.id;
		await step('/api/v1/settings/giving', 'treasurer', 'PATCH', '/api/v1/settings/giving', { secondCounterRequired: false }, { entity: 'setting', action: 'update', entityId: 'giving', after: { secondCounterRequired: false } });
		const b = await step('/api/v1/batches', 'treasurer', 'POST', '/api/v1/batches', { batchDate: '2026-12-20', label: 'Audit count', expectedCashCents: 0, expectedCheckCents: 2500 }, { entity: 'giving_batch', action: 'create', after: { label: 'Audit count', status: 'open' } });
		await step('/api/v1/batches/[id]', 'treasurer', 'PATCH', `/api/v1/batches/${b.id}`, { label: 'Audit count (am)' }, { entity: 'giving_batch', action: 'update', before: { label: 'Audit count' }, after: { label: 'Audit count (am)' } });
		const e = await step('/api/v1/batches/[id]/entries', 'treasurer', 'POST', `/api/v1/batches/${b.id}/entries`, { anonymous: true, method: 'check', checkNumber: '9', gifts: [{ fundId: fund, amountCents: 100 }] }, { entity: 'batch_entry', action: 'create', after: { method: 'check' } });
		await step('/api/v1/batches/[id]/entries/[entryId]', 'treasurer', 'DELETE', `/api/v1/batches/${b.id}/entries/${e.entryId}`, undefined, { entity: 'batch_entry', action: 'delete', entityId: e.entryId });
		await (await as('treasurer')).post(`/api/v1/batches/${b.id}/entries`, { anonymous: true, method: 'check', checkNumber: '10', gifts: [{ fundId: fund, amountCents: 2500 }] });
		const c = userOf('counter');
		await step('/api/v1/batches/[id]/sign-off', 'treasurer', 'POST', `/api/v1/batches/${b.id}/sign-off`, { email: c.email, password: c.password, code: totp(c.totp!) }, { entity: 'giving_batch', action: 'sign_off', entityId: b.id }, { status: 200 });
		await step('/api/v1/batches/[id]/close', 'treasurer', 'POST', `/api/v1/batches/${b.id}/close`, undefined, { entity: 'giving_batch', action: 'close', before: { status: 'open' }, after: { status: 'closed', checkCents: 2500 } }, { status: 200 });
		await step('/api/v1/batches/[id]/reopen', 'treasurer', 'POST', `/api/v1/batches/${b.id}/reopen`, { reason: 'Audit test reopening' }, { entity: 'giving_batch', action: 'reopen', after: { status: 'open' } }, { status: 200 });
		const empty = (await (await as('treasurer')).post('/api/v1/batches', { batchDate: '2026-12-20', label: 'Mistake', expectedCashCents: 0, expectedCheckCents: 0 })).body;
		await step('/api/v1/batches/[id]', 'treasurer', 'DELETE', `/api/v1/batches/${empty.id}`, undefined, { entity: 'giving_batch', action: 'delete', before: { label: 'Mistake' } });
	});

	it('records users, roles, reset links and backups', async () => {
		const email = fake('audit').toLowerCase() + '@test.example';
		const u = await step('/api/v1/users', 'administrator', 'POST', '/api/v1/users', { name: 'Audit User', email, password: 'audit-password-1', roleKeys: ['deacon'] }, { entity: 'user', action: 'create', after: { email, roles: ['deacon'] } });
		await step('/api/v1/users/[id]', 'administrator', 'PATCH', `/api/v1/users/${u.user.id}`, { roleKeys: ['deacon', 'clerk'] }, { entity: 'user', action: 'update', before: { roles: ['deacon'] }, after: { roles: ['clerk', 'deacon'] } });
		await step('/api/v1/users/[id]/reset-link', 'administrator', 'POST', `/api/v1/users/${u.user.id}/reset-link`, undefined, { entity: 'user', action: 'password_reset_link', entityId: u.user.id });
		await step('/api/v1/users/[id]/invite', 'administrator', 'POST', `/api/v1/users/${u.user.id}/invite`, undefined, { entity: 'user', action: 'password_reset_link', entityId: u.user.id });
		const ph = (await q(`insert into person (first_name, last_name, account_placeholder) values ('Audit', $1, true) returning id`, [fake('Stand')]))[0].id;
		await q(`update "user" set person_id = $1 where id = $2`, [ph, u.user.id]);
		const real = (await (await as('clerk')).post('/api/v1/people', { firstName: 'Audit', lastName: fake('Realperson') })).body.id;
		await step('/api/v1/users/[id]/link-person', 'administrator', 'POST', `/api/v1/users/${u.user.id}/link-person`, { personId: real }, { entity: 'person', action: 'merge', entityId: ph, after: { mergedInto: real } }, { status: 200 });
		await step('/api/v1/users/[id]/disable', 'administrator', 'POST', `/api/v1/users/${u.user.id}/disable`, undefined, { entity: 'user', action: 'disable', entityId: u.user.id, after: { active: false } }, { status: 200 });
		await step('/api/v1/users/[id]/enable', 'administrator', 'POST', `/api/v1/users/${u.user.id}/enable`, undefined, { entity: 'user', action: 'enable', entityId: u.user.id, after: { active: true } }, { status: 200 });
		await step('/api/v1/users/[id]', 'administrator', 'DELETE', `/api/v1/users/${u.user.id}`, undefined, { entity: 'user', action: 'delete', entityId: u.user.id });
		const r = await step('/api/v1/roles', 'administrator', 'POST', '/api/v1/roles', { name: 'Audit role ' + fake('r'), cloneFrom: 'deacon' }, { entity: 'role', action: 'create', after: { clonedFrom: 'deacon' } });
		await step('/api/v1/roles/[id]', 'administrator', 'PATCH', `/api/v1/roles/${r.id}`, { idleTimeoutMinutes: 60 }, { entity: 'role', action: 'update', before: { idleTimeoutMinutes: 120 }, after: { idleTimeoutMinutes: 60 } });
		await step('/api/v1/roles/[id]', 'administrator', 'DELETE', `/api/v1/roles/${r.id}`, undefined, { entity: 'role', action: 'delete', after: null });
		await step('/api/v1/backups', 'administrator', 'POST', '/api/v1/backups', undefined, { entity: 'backup', action: 'backup' });
		await step('/api/v1/go-live/checks/[key]', 'administrator', 'PUT', '/api/v1/go-live/checks/import', { dismissed: true }, { entity: 'readiness', action: 'update', entityId: 'import', before: { dismissed: null } }, { status: 200 });
		await step('/api/v1/go-live/checks/[key]', 'administrator', 'PUT', '/api/v1/go-live/checks/import', { dismissed: false }, { entity: 'readiness', action: 'update', entityId: 'import', after: { dismissed: null } }, { status: 200 });
		await step('/api/v1/go-live/by-hand', 'administrator', 'PUT', '/api/v1/go-live/by-hand', { byHand: false }, { entity: 'readiness', action: 'update', entityId: 'import', after: { byHand: null } }, { status: 200 });
		await step('/api/v1/go-live/choices', 'administrator', 'PUT', '/api/v1/go-live/choices', { reset: true }, { entity: 'setting', action: 'update', entityId: 'go_live' }, { status: 200 });
	});

	it('records ushers, in-person pass links and the pass hours', async () => {
		const usher = (await (await as('clerk')).post('/api/v1/people', { firstName: 'Usher', lastName: fake('Audit') })).body;
		await step('/api/v1/people/[id]/usher', 'administrator', 'PUT', `/api/v1/people/${usher.id}/usher`, { usher: true }, { entity: 'person', action: 'update', entityId: usher.id, before: { usher: false }, after: { usher: true } });
		await step('/api/v1/people/[id]/pass-link', 'administrator', 'POST', `/api/v1/people/${usher.id}/pass-link`, undefined, { entity: 'pass_login', action: 'create' });
		await step('/api/v1/settings/passes', 'administrator', 'PATCH', '/api/v1/settings/passes', { minutesBefore: 60, minutesAfter: 120 }, { entity: 'setting', action: 'update', entityId: 'passes', after: { minutesBefore: 60, minutesAfter: 120 } });
		await (await as('administrator')).patch('/api/v1/settings/passes', { minutesBefore: 90, minutesAfter: 180 });
	});

	it('records letter templates, the letter settings and letters', async () => {
		const t = await step('/api/v1/letters/templates', 'clerk', 'POST', '/api/v1/letters/templates', { name: fake('Audit letter'), body: 'Hello {first_name}.' }, { entity: 'letter_template', action: 'create', after: { body: 'Hello {first_name}.', version: 1 } });
		await step('/api/v1/letters/templates/[id]', 'clerk', 'PATCH', `/api/v1/letters/templates/${t.id}`, { name: t.name, body: 'Hello again {first_name}.' }, { entity: 'letter_template', action: 'update', entityId: t.id, before: { version: 1 }, after: { body: 'Hello again {first_name}.', version: 2 } });
		const png = new Blob([new Uint8Array(await sharp({ create: { width: 120, height: 40, channels: 3, background: '#ffffff' } }).png().toBuffer())], { type: 'image/png' });
		await step('/api/v1/letters/templates/[id]/signature', 'clerk', 'POST', `/api/v1/letters/templates/${t.id}/signature`, undefined, { entity: 'letter_template', action: 'update', entityId: t.id, after: { version: 3 } }, { multipart: png, field: 'file', status: 200 });
		await step('/api/v1/letters/templates/[id]/signature', 'clerk', 'DELETE', `/api/v1/letters/templates/${t.id}/signature`, undefined, { entity: 'letter_template', action: 'update', entityId: t.id, after: { signatureKey: null, version: 4 } });
		await step('/api/v1/letters/settings', 'pastor', 'PUT', '/api/v1/letters/settings', { windowEnvelope: true }, { entity: 'setting', action: 'update', entityId: 'letters', after: { windowEnvelope: true } });
		const person = (await (await as('clerk')).post('/api/v1/people', { firstName: 'Lettie', lastName: fake('Audit') })).body;
		await (await as('clerk')).patch(`/api/v1/people/${person.id}`, { address1: '5 Audit Way', city: 'Sampletown', state: 'IN', postalCode: '47700' });
		await step('/api/v1/letters/batches', 'clerk', 'POST', '/api/v1/letters/batches', { templateId: t.id, personIds: [person.id], per: 'person' }, { entity: 'letter_batch', action: 'create' });
		await step('/api/v1/letters/templates/[id]', 'clerk', 'DELETE', `/api/v1/letters/templates/${t.id}`, undefined, { entity: 'letter_template', action: 'delete', entityId: t.id });
	});

	it('records documents added, changed and deleted, and the document categories', async () => {
		const clerk = await as('clerk');
		const person = (await clerk.post('/api/v1/people', { firstName: 'Dora', lastName: fake('Audit') })).body;
		const household = (await clerk.post('/api/v1/households', { name: fake('Audit household') })).body;
		const pdf = new Blob([new Uint8Array(Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n', 'latin1'))], { type: 'application/pdf' });
		const d = await step('/api/v1/people/[id]/documents', 'clerk', 'POST', `/api/v1/people/${person.id}/documents`, undefined, { entity: 'document', action: 'create', after: null }, { multipart: pdf, field: 'file', filename: 'Certificate.pdf', extra: { category: 'Certificate', title: 'Baptism certificate' } });
		await step('/api/v1/households/[id]/documents', 'clerk', 'POST', `/api/v1/households/${household.id}/documents`, undefined, { entity: 'document', action: 'create' }, { multipart: pdf, field: 'file', filename: 'Form.pdf', extra: { category: 'Form' } });
		await step('/api/v1/documents/[id]', 'clerk', 'PATCH', `/api/v1/documents/${d.id}`, { title: 'Baptism certificate (copy)' }, { entity: 'document', action: 'update', entityId: d.id, before: { title: 'Baptism certificate' }, after: { title: 'Baptism certificate (copy)' } });
		const del = await (await as('clerk')).fetch(`/api/v1/documents/${d.id}`, { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ reason: 'Filed twice' }) });
		expect(del.status).toBe(200);
		covered.add('DELETE /api/v1/documents/[id]');
		expect((await q(`select action, meta from audit_log where entity = 'document' and entity_id = $1 order by id desc limit 1`, [d.id]))[0]).toMatchObject({ action: 'delete', meta: { reason: 'Filed twice' } });
		await step('/api/v1/settings/documents', 'administrator', 'PUT', '/api/v1/settings/documents', { categories: ['Letter', 'Certificate', 'Form', 'Correspondence', 'Other'] }, { entity: 'setting', action: 'update', entityId: 'documents' });
	});

	it('cannot be changed or removed through the API by any role', async () => {
		for (const role of ROLES) {
			const c = await as(role);
			for (const m of ['PATCH', 'DELETE', 'PUT', 'POST'] as const) {
				const r = await c.api(m, '/api/v1/audit', {});
				expect([403, 405], `${role} ${m} /api/v1/audit`).toContain(r.status);
			}
		}
	});

	it('has a scenario for every mutating route', () => {
		const files: string[] = [];
		const walk = (d: string) => {
			for (const n of readdirSync(d)) {
				const p = path.join(d, n);
				if (statSync(p).isDirectory()) walk(p);
				else if (n === '+server.ts') files.push(p);
			}
		};
		walk(path.join('src', 'routes', 'api', 'v1'));
		const mutating: string[] = [];
		for (const f of files) {
			const route = '/' + path.dirname(path.relative('src/routes', f)).split(path.sep).join('/');
			for (const m of readFileSync(f, 'utf8').matchAll(/export const (POST|PATCH|DELETE|PUT)\b/g)) mutating.push(`${m[1]} ${route}`);
		}
		const missing = mutating.filter((r) => !covered.has(r) && !EXEMPT[r]);
		expect(missing, 'mutating routes without an audit scenario').toEqual([]);
	});
});
