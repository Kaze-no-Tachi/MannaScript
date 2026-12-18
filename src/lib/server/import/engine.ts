/**
 * CSV importer. The dry run and the real run are the same code: both run every row inside one
 * transaction, and the dry run rolls it back at the end. So a preview writes nothing, and an
 * import right after a preview produces exactly the counts the preview showed.
 *
 * Re-running a file creates no duplicates: people and households are matched by the old system's
 * IDs (or by name and birth date / address), and each gift gets an import key built from its
 * values and its position among identical gifts in the file.
 */
import { error } from '@sveltejs/kit';
import { and, eq, isNull, sql } from 'drizzle-orm';
import { createHash } from 'node:crypto';
import { parse as parseCsv } from 'csv-parse/sync';
import { db, schema, type Tx } from '../db';
import { audit } from '../audit';
import { can, requireAny, type Actor } from '../actor';
import { validateCustom } from '../services/customFields';
import { assignEnvelopeTx, envelopeOn, nextFundSortOrder, unitForEnvelope } from '../services/giving';
import { today } from '../services/common';
import { defaultAccepted } from '../services/churchbook';
import { isKnownField, type ImportTarget } from './fields';
import { clean, parseBool, parseDate, parseMoney, type DateOrder } from './parse';
import type { Preset } from './presets';

const MAX_ROWS = 100_000;

export interface ImportRequest {
	target: ImportTarget;
	csv: string;
	fileName?: string;
	/** CSV header -> field key. */
	mapping: Record<string, string>;
	preset?: Preset | null;
	dryRun: boolean;
}

type Counter = { create: number; update: number; unchanged: number };
const counter = (): Counter => ({ create: 0, update: 0, unchanged: 0 });

export interface ImportResult {
	target: ImportTarget;
	dryRun: boolean;
	rows: number;
	counts: Record<string, Counter>;
	errors: { row: number; message: string }[];
	warnings: string[];
	runId: string | null;
}

class DryRun extends Error {
	constructor(public result: ImportResult) {
		super('dry run');
	}
}

export function readCsv(text: string): { headers: string[]; rows: Record<string, string>[] } {
	const records = parseCsv(text.replace(/^\uFEFF/, ''), { columns: false, skip_empty_lines: true, relax_column_count: true, trim: false }) as string[][];
	if (!records.length) return { headers: [], rows: [] };
	const headers = records[0].map((h) => h.trim());
	const rows = records.slice(1).map((r) => Object.fromEntries(headers.map((h, i) => [h, r[i] ?? ''])));
	return { headers, rows };
}

/** Columns a preset maps that are present in this file. */
export function suggestMapping(headers: string[], preset: Preset | null) {
	const out: Record<string, string> = {};
	if (!preset) return out;
	const lower = new Map(Object.entries(preset.columns).map(([k, v]) => [k.toLowerCase(), v]));
	for (const h of headers) {
		const f = lower.get(h.toLowerCase());
		if (f) out[h] = f;
	}
	return out;
}

// ---------------------------------------------------------------------------
// Value normalizers with the clerk's words
// ---------------------------------------------------------------------------

function receivedType(v: string): string {
	const s = v.toLowerCase();
	if (/restor/.test(s)) return 'received_restored';
	if (/letter|transfer/.test(s)) return 'received_letter';
	if (/statement/.test(s)) return 'received_statement';
	if (/baptism|experience|profession/.test(s)) return 'received_experience_baptism';
	throw new Error(`"${v}" is not a way of being received (experience and baptism, letter, statement, restored)`);
}

function dismissedType(v: string): string {
	const s = v.toLowerCase();
	if (/letter|transfer/.test(s)) return 'dismissed_letter';
	if (/death|deceased|died/.test(s)) return 'dismissed_death';
	if (/exclu/.test(s)) return 'dismissed_exclusion';
	if (/request|resign|withdr/.test(s)) return 'dismissed_own_request';
	throw new Error(`"${v}" is not a way of being dismissed (letter, death, exclusion, own request)`);
}

function gender(v: string) {
	const s = v.trim().toLowerCase();
	if (['m', 'male', 'man'].includes(s)) return 'male';
	if (['f', 'female', 'woman'].includes(s)) return 'female';
	throw new Error(`"${v}" is not a gender`);
}

function role(v: string) {
	const s = v.trim().toLowerCase();
	if (['head', 'husband', 'head of household'].includes(s)) return 'head';
	if (['spouse', 'wife'].includes(s)) return 'spouse';
	if (['child', 'son', 'daughter'].includes(s)) return 'child';
	if (s === 'other') return 'other';
	throw new Error(`"${v}" is not a household role (head, spouse, child, other)`);
}

function nonMember(v: string) {
	const s = v.trim().toLowerCase();
	if (!s || s === 'member') return null;
	if (s.includes('attend')) return 'attender';
	if (s.includes('visit')) return 'visitor';
	if (s.includes('prospect')) return 'prospect';
	throw new Error(`"${v}" is not a status (attender, visitor, prospect)`);
}

function method(v: string | null, checkNumber: string | null) {
	if (!v) return checkNumber ? 'check' : 'cash';
	const s = v.toLowerCase();
	if (s.includes('check') || s.includes('cheque')) return 'check';
	if (s.includes('cash') || s === 'currency') return 'cash';
	if (s.includes('noncash') || s.includes('non-cash') || s.includes('in kind') || s.includes('property')) return 'noncash';
	return 'other';
}

// ---------------------------------------------------------------------------
// Runner
// ---------------------------------------------------------------------------

export async function runImport(actor: Actor | null, req: ImportRequest): Promise<ImportResult> {
	const a = requireAny(actor, req.target === 'people' ? 'people.edit' : 'giving.edit');
	const { headers, rows } = readCsv(req.csv);
	if (!rows.length) error(400, 'The file has no rows under the header line.');
	if (rows.length > MAX_ROWS) error(413, `The file has more than ${MAX_ROWS} rows. Split it into smaller files.`);
	for (const [col, field] of Object.entries(req.mapping)) {
		if (!field) continue;
		if (!headers.includes(col)) error(400, `The file has no column named "${col}".`);
		if (!isKnownField(req.target, field)) error(400, `Unknown field: ${field}`);
	}
	const warnings: string[] = [];
	const mapping = { ...req.mapping };
	if (req.target === 'people' && Object.values(mapping).includes('givingUnit.envelopeNumber') && !can(a, 'giving.edit')) {
		for (const k of Object.keys(mapping)) if (mapping[k] === 'givingUnit.envelopeNumber') delete mapping[k];
		warnings.push('Envelope numbers were skipped: importing them needs a giving permission (Treasurer).');
	}
	const fieldsUsed = new Set(Object.values(mapping));
	if (req.target === 'people' && (!fieldsUsed.has('person.firstName') || !fieldsUsed.has('person.lastName'))) error(400, 'Map a column to First name and one to Last name.');
	if (req.target === 'giving' && !(fieldsUsed.has('gift.date') && fieldsUsed.has('gift.amount') && fieldsUsed.has('gift.fund'))) error(400, 'Map columns to Gift date, Amount and Fund.');
	if (req.target === 'giving' && !fieldsUsed.has('unit.externalRef') && !fieldsUsed.has('unit.envelopeNumber')) error(400, 'Map a column to the envelope number or the household ID.');

	const preset = req.preset ?? null;
	const order: DateOrder = preset?.dateOrder ?? 'MDY';
	const source = `import:${preset?.source ?? 'csv'}`;
	const fileHash = createHash('sha256').update(req.csv).digest('hex');

	/** Value of a field in a row, after the preset's value map. */
	const get = (row: Record<string, string>, field: string): string | null => {
		const col = Object.keys(mapping).find((c) => mapping[c] === field);
		if (!col) return null;
		const raw = clean(row[col]);
		if (raw === null) return null;
		const map = preset?.values?.[field];
		if (map) {
			const hit = Object.entries(map).find(([k]) => k.toLowerCase() === raw.toLowerCase());
			if (hit) return hit[1] === '' ? null : hit[1];
		}
		return raw;
	};

	const result: ImportResult = { target: req.target, dryRun: req.dryRun, rows: rows.length, counts: {}, errors: [], warnings, runId: null };
	const bump = (c: Record<string, Counter>, k: string, kind: keyof Counter) => {
		c[k] ??= counter();
		c[k][kind] += 1;
	};

	try {
		await db.transaction(async (tx) => {
			const [run] = await tx
				.insert(schema.importRun)
				.values({ target: req.target, preset: preset?.id ?? null, fileName: req.fileName ?? null, fileHash, status: 'applied', userId: a.userId })
				.returning();
			const ctx: RowCtx = { tx, actor: a, get, order, source, runId: run.id, preset, seen: new Map(), fields: [...fieldsUsed] };
			for (let i = 0; i < rows.length; i++) {
				const rowCounts: Record<string, Counter> = {};
				try {
					await tx.transaction(async (sp) => {
						const c = { ...ctx, tx: sp };
						if (req.target === 'people') await importPersonRow(c, rows[i], (k, kind) => bump(rowCounts, k, kind));
						else await importGiftRow(c, rows[i], (k, kind) => bump(rowCounts, k, kind));
					});
					for (const [k, v] of Object.entries(rowCounts)) {
						result.counts[k] ??= counter();
						result.counts[k].create += v.create;
						result.counts[k].update += v.update;
						result.counts[k].unchanged += v.unchanged;
					}
				} catch (e) {
					// Line numbers as a spreadsheet shows them: the header is line 1.
					result.errors.push({ row: i + 2, message: (e as { body?: { message?: string } }).body?.message ?? (e as Error).message });
				}
			}
			result.runId = run.id;
			await tx.update(schema.importRun).set({ counts: { counts: result.counts, errors: result.errors.length, rows: rows.length } }).where(eq(schema.importRun.id, run.id));
			await audit(tx, a, {
				action: 'import',
				entity: `import:${req.target}`,
				entityId: run.id,
				meta: { fileName: req.fileName, preset: preset?.id, rows: rows.length, counts: result.counts, errors: result.errors.length }
			});
			if (req.dryRun) throw new DryRun({ ...result, runId: null });
		});
	} catch (e) {
		if (e instanceof DryRun) return e.result;
		throw e;
	}
	return result;
}

interface RowCtx {
	tx: Tx;
	actor: Actor;
	get: (row: Record<string, string>, field: string) => string | null;
	order: DateOrder;
	source: string;
	runId: string;
	preset: Preset | null;
	/** Occurrences of identical gifts so far in this file, for import keys. */
	seen: Map<string, number>;
	/** Field keys mapped in this import. */
	fields: string[];
}
type Bump = (entity: string, kind: keyof Counter) => void;

/** Applies only the fields that differ. Returns the changed keys. */
function diff<T extends Record<string, unknown>>(before: T, wanted: Partial<T>) {
	const changes: Partial<T> = {};
	for (const [k, v] of Object.entries(wanted)) {
		if (v === null || v === undefined) continue;
		if (before[k] !== v) (changes as Record<string, unknown>)[k] = v;
	}
	return changes;
}

async function importPersonRow(c: RowCtx, row: Record<string, string>, bump: Bump) {
	const { tx, get, order } = c;
	const d = (f: string) => parseDate(get(row, f) ?? undefined, order);
	const firstName = get(row, 'person.firstName');
	const lastName = get(row, 'person.lastName');
	if (!firstName || !lastName) throw new Error('First and last name are required');

	// Household
	let householdId: string | null = null;
	const hRef = get(row, 'household.externalRef');
	const hName = get(row, 'household.name') ?? (hRef || get(row, 'household.address1') ? `${lastName} household` : null);
	if (hName) {
		const wanted = {
			name: hName,
			address1: get(row, 'household.address1'),
			address2: get(row, 'household.address2'),
			city: get(row, 'household.city'),
			state: get(row, 'household.state'),
			postalCode: get(row, 'household.postalCode'),
			homePhone: get(row, 'household.homePhone')
		};
		const [existing] = hRef
			? await tx.select().from(schema.household).where(and(eq(schema.household.externalRef, hRef), isNull(schema.household.deletedAt)))
			: await tx
					.select()
					.from(schema.household)
					.where(and(isNull(schema.household.deletedAt), sql`lower(${schema.household.name}) = lower(${hName})`, sql`coalesce(lower(${schema.household.address1}), '') = coalesce(lower(${wanted.address1}), '')`));
		if (existing) {
			householdId = existing.id;
			const changes = diff(existing, wanted);
			if (Object.keys(changes).length) {
				const [after] = await tx.update(schema.household).set({ ...changes, updatedAt: new Date() }).where(eq(schema.household.id, existing.id)).returning();
				await audit(tx, c.actor, { action: 'update', entity: 'household', entityId: existing.id, before: existing, after, meta: { importRunId: c.runId } });
				bump('households', 'update');
			} else bump('households', 'unchanged');
		} else {
			const [h] = await tx.insert(schema.household).values({ ...wanted, externalRef: hRef }).returning();
			householdId = h.id;
			await audit(tx, c.actor, { action: 'create', entity: 'household', entityId: h.id, after: h, meta: { importRunId: c.runId } });
			bump('households', 'create');
		}
	}

	// Person
	const ref = get(row, 'person.externalRef');
	const nonResident = parseBool(get(row, 'person.nonResident') ?? undefined);
	const genderRaw = get(row, 'person.gender');
	const roleRaw = get(row, 'person.householdRole');
	const nmRaw = get(row, 'person.nonMemberStatus');
	const wanted = {
		firstName,
		lastName,
		middleName: get(row, 'person.middleName'),
		suffix: get(row, 'person.suffix'),
		preferredName: get(row, 'person.preferredName'),
		birthDate: d('person.birthDate'),
		gender: genderRaw ? gender(genderRaw) : null,
		mobilePhone: get(row, 'person.mobilePhone'),
		email: get(row, 'person.email'),
		weddingDate: d('person.weddingDate'),
		firstVisitDate: d('person.firstVisitDate'),
		deceasedDate: d('person.deceasedDate'),
		nonMemberStatus: nmRaw ? nonMember(nmRaw) : null,
		nonResident,
		householdRole: roleRaw ? role(roleRaw) : null
	};
	if (wanted.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(wanted.email)) throw new Error(`"${wanted.email}" is not an email address`);
	const customRaw: Record<string, unknown> = {};
	for (const field of c.fields) {
		if (!field.startsWith('custom.')) continue;
		const v = get(row, field);
		if (v !== null) customRaw[field.slice('custom.'.length)] = v;
	}
	const custom = Object.keys(customRaw).length ? await validateCustom(tx, customRaw) : null;

	let [person] = ref
		? await tx.select().from(schema.person).where(and(eq(schema.person.externalRef, ref), isNull(schema.person.deletedAt)))
		: wanted.birthDate
			? await tx.select().from(schema.person).where(and(isNull(schema.person.deletedAt), sql`lower(${schema.person.firstName}) = lower(${firstName}) and lower(${schema.person.lastName}) = lower(${lastName})`, eq(schema.person.birthDate, wanted.birthDate)))
			: await tx.select().from(schema.person).where(and(isNull(schema.person.deletedAt), sql`lower(${schema.person.firstName}) = lower(${firstName}) and lower(${schema.person.lastName}) = lower(${lastName})`, householdId ? eq(schema.person.householdId, householdId) : isNull(schema.person.householdId)));
	if (person) {
		const changes: Record<string, unknown> = diff(person as Record<string, unknown>, wanted as Record<string, unknown>);
		if (custom) {
			const merged = { ...(person.custom as object), ...custom };
			if (JSON.stringify(merged) !== JSON.stringify(person.custom)) changes.custom = merged;
		}
		if (householdId && person.householdId !== householdId) {
			changes.householdId = householdId;
			await tx.update(schema.householdHistory).set({ endDate: today() }).where(and(eq(schema.householdHistory.personId, person.id), isNull(schema.householdHistory.endDate)));
			await tx.insert(schema.householdHistory).values({ personId: person.id, householdId, role: (wanted.householdRole ?? person.householdRole) as string, startDate: today() });
		}
		if (Object.keys(changes).length) {
			const [after] = await tx.update(schema.person).set({ ...changes, updatedAt: new Date() }).where(eq(schema.person.id, person.id)).returning();
			await audit(tx, c.actor, { action: 'update', entity: 'person', entityId: person.id, before: person, after, meta: { importRunId: c.runId } });
			person = after;
			bump('people', 'update');
		} else bump('people', 'unchanged');
	} else {
		const values = Object.fromEntries(Object.entries(wanted).filter(([, v]) => v !== null)) as typeof wanted;
		[person] = await tx
			.insert(schema.person)
			.values({ ...values, firstName, lastName, householdId, householdRole: wanted.householdRole ?? 'other', nonMemberStatus: wanted.nonMemberStatus ?? 'attender', nonResident: nonResident ?? false, custom: custom ?? {}, externalRef: ref })
			.returning();
		if (householdId) await tx.insert(schema.householdHistory).values({ personId: person.id, householdId, role: person.householdRole, startDate: today() });
		await audit(tx, c.actor, { action: 'create', entity: 'person', entityId: person.id, after: person, meta: { importRunId: c.runId } });
		bump('people', 'create');
	}

	// Church book events
	const events: { type: string; date: string; church: string | null }[] = [];
	const rd = d('received.date');
	const rm = get(row, 'received.method');
	if (rd) events.push({ type: rm ? receivedType(rm) : 'received_statement', date: rd, church: get(row, 'received.church') });
	else if (rm) throw new Error('How received is filled in but the date received is blank');
	const dd = d('dismissed.date');
	const dm = get(row, 'dismissed.method');
	if (dd) events.push({ type: dm ? dismissedType(dm) : 'dismissed_own_request', date: dd, church: get(row, 'dismissed.church') });
	for (const e of events) {
		const [have] = await tx
			.select({ id: schema.membershipEvent.id })
			.from(schema.membershipEvent)
			.where(and(eq(schema.membershipEvent.personId, person.id), eq(schema.membershipEvent.type, e.type), eq(schema.membershipEvent.eventDate, e.date), isNull(schema.membershipEvent.deletedAt)));
		if (have) {
			bump('membership events', 'unchanged');
			continue;
		}
		const [ev] = await tx.insert(schema.membershipEvent).values({ personId: person.id, type: e.type, eventDate: e.date, church: e.church }).returning();
		await audit(tx, c.actor, { action: 'create', entity: 'membership_event', entityId: ev.id, after: ev, meta: { personId: person.id, importRunId: c.runId } });
		bump('membership events', 'create');
	}
	if (events.length) await checkTimeline(tx, person.id);

	// Spiritual records
	const spiritual = [
		{ type: 'salvation', date: d('salvation.date'), place: null as string | null, elsewhere: false },
		{ type: 'baptism', date: d('baptism.date'), place: get(row, 'baptism.church'), elsewhere: parseBool(get(row, 'baptism.elsewhere') ?? undefined) ?? Boolean(get(row, 'baptism.church')) }
	];
	for (const s of spiritual) {
		if (!s.date) continue;
		const [have] = await tx
			.select({ id: schema.spiritualRecord.id })
			.from(schema.spiritualRecord)
			.where(and(eq(schema.spiritualRecord.personId, person.id), eq(schema.spiritualRecord.type, s.type), eq(schema.spiritualRecord.eventDate, s.date), isNull(schema.spiritualRecord.deletedAt)));
		if (have) {
			bump('spiritual records', 'unchanged');
			continue;
		}
		const elsewhere = s.type === 'baptism' && s.elsewhere;
		const accepted = elsewhere ? events.some((e) => e.type === 'received_letter') || (await defaultAccepted(tx, person.id)) : null;
		const [rec] = await tx.insert(schema.spiritualRecord).values({ personId: person.id, type: s.type, eventDate: s.date, place: s.place, elsewhere, accepted }).returning();
		await audit(tx, c.actor, { action: 'create', entity: 'spiritual_record', entityId: rec.id, after: rec, meta: { personId: person.id, importRunId: c.runId } });
		bump('spiritual records', 'create');
	}

	// Envelope number for the household's giving unit (needs giving.edit; skipped earlier otherwise)
	const env = get(row, 'givingUnit.envelopeNumber');
	if (env && householdId) {
		const unitId = await ensureHouseholdUnit(c, householdId, bump);
		const current = await envelopeOn(tx, unitId, today());
		if (current === env) bump('envelope numbers', 'unchanged');
		else {
			const r = await assignEnvelopeTx(tx, unitId, { envelopeNumber: env, startDate: current ? today() : `${new Date().getFullYear()}-01-01` });
			await audit(tx, c.actor, { action: 'create', entity: 'envelope_assignment', entityId: r.assignment.id, before: r.previous, after: r.assignment, meta: { importRunId: c.runId } });
			bump('envelope numbers', current ? 'update' : 'create');
		}
	}
}

async function checkTimeline(tx: Tx, personId: string) {
	const events = await tx
		.select()
		.from(schema.membershipEvent)
		.where(and(eq(schema.membershipEvent.personId, personId), isNull(schema.membershipEvent.deletedAt)))
		.orderBy(schema.membershipEvent.eventDate, schema.membershipEvent.createdAt);
	let on = false;
	for (const e of events) {
		if (e.type === 'letter_requested') continue;
		if (e.type.startsWith('received_')) {
			if (on) throw new Error(`Received again on ${e.eventDate} while already on the roll`);
			on = true;
		} else {
			if (!on) throw new Error(`Dismissed on ${e.eventDate} but not on the roll then`);
			on = false;
		}
	}
}

async function ensureHouseholdUnit(c: RowCtx, householdId: string, bump: Bump) {
	const [u] = await c.tx.select().from(schema.givingUnit).where(and(eq(schema.givingUnit.householdId, householdId), eq(schema.givingUnit.kind, 'household'), isNull(schema.givingUnit.deletedAt)));
	if (u) return u.id;
	const [h] = await c.tx.select().from(schema.household).where(eq(schema.household.id, householdId));
	const [unit] = await c.tx.insert(schema.givingUnit).values({ kind: 'household', householdId, name: h.name.replace(/ household$/i, ' family') }).returning();
	await audit(c.tx, c.actor, { action: 'create', entity: 'giving_unit', entityId: unit.id, after: unit, meta: { importRunId: c.runId } });
	bump('giving units', 'create');
	return unit.id;
}

async function importGiftRow(c: RowCtx, row: Record<string, string>, bump: Bump) {
	const { tx, get, order } = c;
	const date = parseDate(get(row, 'gift.date') ?? undefined, order);
	if (!date) throw new Error('Gift date is blank');
	const amount = parseMoney(get(row, 'gift.amount') ?? undefined);
	if (amount === null) throw new Error('Amount is blank');
	const fundName = get(row, 'gift.fund');
	if (!fundName) throw new Error('Fund is blank');
	const checkNumber = get(row, 'gift.checkNumber');
	const m = method(get(row, 'gift.method'), checkNumber);
	const env = get(row, 'unit.envelopeNumber');
	const ref = get(row, 'unit.externalRef');
	const batchRef = get(row, 'gift.batchRef') ?? c.preset?.defaultBatchRef ?? 'CSV import';

	// Fund, by name or code
	let [fund] = await tx.select().from(schema.fund).where(and(isNull(schema.fund.deletedAt), sql`(lower(${schema.fund.name}) = lower(${fundName}) or lower(${schema.fund.code}) = lower(${fundName}))`));
	if (!fund) {
		[fund] = await tx.insert(schema.fund).values({ name: fundName, deductible: true, sortOrder: await nextFundSortOrder(tx) }).returning();
		await audit(tx, c.actor, { action: 'create', entity: 'fund', entityId: fund.id, after: fund, meta: { importRunId: c.runId } });
		bump('funds', 'create');
	}

	// Giving unit: by the old system's household/person ID, otherwise by envelope number on the gift date.
	let unitId: string | null = null;
	if (ref) {
		const [h] = await tx.select({ id: schema.household.id }).from(schema.household).where(and(eq(schema.household.externalRef, ref), isNull(schema.household.deletedAt)));
		if (h) unitId = await ensureHouseholdUnit(c, h.id, bump);
		else {
			const [p] = await tx.select({ id: schema.person.id, firstName: schema.person.firstName, lastName: schema.person.lastName }).from(schema.person).where(and(eq(schema.person.externalRef, ref), isNull(schema.person.deletedAt)));
			if (!p) throw new Error(`No household or person with ID "${ref}". Import people first.`);
			const [u] = await tx.select().from(schema.givingUnit).where(and(eq(schema.givingUnit.personId, p.id), eq(schema.givingUnit.kind, 'individual'), isNull(schema.givingUnit.deletedAt)));
			if (u) unitId = u.id;
			else {
				const [unit] = await tx.insert(schema.givingUnit).values({ kind: 'individual', personId: p.id, name: get(row, 'unit.name') ?? `${p.firstName} ${p.lastName}` }).returning();
				await audit(tx, c.actor, { action: 'create', entity: 'giving_unit', entityId: unit.id, after: unit, meta: { importRunId: c.runId } });
				bump('giving units', 'create');
				unitId = unit.id;
			}
		}
		// Give the unit the file's envelope number when it has none yet.
		if (env) {
			const [any] = await tx.select({ id: schema.envelopeAssignment.id }).from(schema.envelopeAssignment).where(eq(schema.envelopeAssignment.givingUnitId, unitId));
			if (!any) {
				const r = await assignEnvelopeTx(tx, unitId, { envelopeNumber: env, startDate: `${date.slice(0, 4)}-01-01` });
				await audit(tx, c.actor, { action: 'create', entity: 'envelope_assignment', entityId: r.assignment.id, after: r.assignment, meta: { importRunId: c.runId } });
				bump('envelope numbers', 'create');
			}
		}
	} else if (env) {
		unitId = await unitForEnvelope(tx, env, date);
		if (!unitId) throw new Error(`No giving unit had envelope ${env} on ${date}`);
	}

	const unitKey = ref ? `ref:${ref}` : `env:${env}`;
	const base = [unitKey, date, fundName.toLowerCase(), amount, m, checkNumber ?? '', batchRef].join('|');
	const n = (c.seen.get(base) ?? 0) + 1;
	c.seen.set(base, n);
	const importKey = createHash('sha256').update(`${c.source}|${base}`).digest('hex').slice(0, 40) + '#' + n;
	const [dupe] = await tx.select({ id: schema.contribution.id }).from(schema.contribution).where(eq(schema.contribution.importKey, importKey));
	if (dupe) {
		bump('contributions', 'unchanged');
		return;
	}
	const envelopeNumber = env ?? (unitId ? await envelopeOn(tx, unitId, date) : null);
	const [gift] = await tx
		.insert(schema.contribution)
		.values({
			givingUnitId: unitId,
			fundId: fund.id,
			giftDate: date,
			amountCents: amount,
			method: m,
			checkNumber: m === 'check' ? checkNumber : null,
			batchRef,
			source: c.source,
			envelopeNumber,
			noncashDescription: get(row, 'gift.noncashDescription'),
			notes: get(row, 'gift.memo'),
			importKey,
			importRunId: c.runId
		})
		.returning();
	await audit(tx, c.actor, { action: 'create', entity: 'contribution', entityId: gift.id, after: gift, meta: { importRunId: c.runId } });
	bump('contributions', 'create');
}
