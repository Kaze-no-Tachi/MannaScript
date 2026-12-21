/**
 * The demo church: entirely fictional people with obviously made-up surnames, 555-01xx phone
 * numbers and example.org email addresses. Loaded on first start when SEED_DEMO=true.
 */
import { eq, inArray, sql } from 'drizzle-orm';
import { db, schema, type Tx } from './db';
import { audit } from './audit';
import { config } from './config';
import { insertUser } from './services/users';
import { churchSettingsSchema } from './services/settings';
import { seedAttendance } from './seedAttendance';
import { lastSundays, schoolYearOf } from '#lib/sundaySchool';
import { isAssignableSql } from './services/workers';

/** Small deterministic random generator so every demo install looks the same. */
function rng(seed: number) {
	let s = seed >>> 0;
	return () => {
		s = (s * 1664525 + 1013904223) >>> 0;
		return s / 2 ** 32;
	};
}

const SURNAMES = [
	'Sampleton', 'Demoford', 'Testwell', 'Mockley', 'Fauxberg', 'Fictionson', 'Pretendworth', 'Dummyfield', 'Placeholder', 'Notreal',
	'Inventon', 'Madeupson', 'Seedwell', 'Fixturely', 'Exampleton', 'Mockingdale', 'Loremson', 'Ipsumford', 'Figmentine', 'Phantomly',
	'Simulacre', 'Imaginary', 'Fablesworth', 'Storybook', 'Lookalike'
];
const MEN = ['Aaron', 'Caleb', 'Daniel', 'Elijah', 'Gideon', 'Hosea', 'Isaac', 'Jonah', 'Levi', 'Micah', 'Nathan', 'Silas', 'Timothy', 'Amos', 'Boaz', 'Ezra', 'Jesse', 'Joel', 'Luke', 'Philip', 'Reuben', 'Seth', 'Titus', 'Asa', 'Barnabas'];
const WOMEN = ['Abigail', 'Bethany', 'Deborah', 'Esther', 'Hannah', 'Joanna', 'Leah', 'Lydia', 'Martha', 'Naomi', 'Priscilla', 'Rachel', 'Rebekah', 'Ruth', 'Sarah', 'Tabitha', 'Anna', 'Dorcas', 'Eunice', 'Lois', 'Miriam', 'Phoebe', 'Rhoda', 'Susanna', 'Zipporah'];
const KIDS_M = ['Andrew', 'Benjamin', 'Gabriel', 'James', 'John', 'Josiah', 'Matthew', 'Noah', 'Peter', 'Samuel', 'Stephen', 'Thomas'];
const KIDS_F = ['Anna', 'Elisabeth', 'Grace', 'Hope', 'Joy', 'Julia', 'Mary', 'Faith', 'Charity', 'Claire', 'Lily', 'Rose'];
const STREETS = ['Sample St', 'Example Ave', 'Demo Dr', 'Placeholder Ln', 'Mockingbird Ct', 'Pretend Pl', 'Fiction Rd', 'Fable Way'];
const OTHER_CHURCHES = ['Calvary Fictional Baptist Church, Sampleville, KY', 'First Example Baptist Church, Demotown, IN', 'Grace Placeholder Baptist Church, Mockton, IL', 'Bible Baptist Tabernacle (sample), Exampleburg, OH'];

const pad = (n: number) => String(n).padStart(2, '0');
const day = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(Math.min(d, 28))}`;

export async function seedDemoIfEmpty(): Promise<boolean> {
	const [{ n }] = (await db.execute<{ n: number }>(sql`select count(*)::int as n from person`)).rows;
	if (n > 0) return false;
	await db.transaction((tx) => seedDemo(demoTx(tx)));
	// The demo church is for trying MannaScript: its sample accounts have no authenticator, so it lets
	// each account decide on two-factor. A real install starts with "everyone who can see giving".
	await db.update(schema.setting).set({ value: { twoFactorPolicy: 'per_account' } }).where(eq(schema.setting.key, 'security'));
	(await import('./services/securityPolicy')).clearTwoFactorPolicyCache();
	return true;
}

/**
 * The seed's transaction, with demo = true added to every row it inserts into a table that has the flag
 * (schema.ts), so Settings, Go live can remove exactly what the seed made. Exported for the tests.
 */
export function demoTx(tx: Tx): Tx {
	const mark = (v: Record<string, unknown>) => ({ ...v, demo: true });
	return new Proxy(tx, {
		get(t, prop) {
			if (prop === 'insert') {
				return (table: Parameters<Tx['insert']>[0]) => {
					const builder = t.insert(table);
					if (!('demo' in table)) return builder;
					const values = builder.values.bind(builder) as (v: unknown) => unknown;
					return Object.assign(builder, { values: (v: Record<string, unknown> | Record<string, unknown>[]) => values(Array.isArray(v) ? v.map(mark) : mark(v)) });
				};
			}
			const v = Reflect.get(t, prop, t);
			return typeof v === 'function' ? v.bind(t) : v;
		}
	});
}

export async function seedDemo(tx: Tx) {
	const r = rng(1611);
	const pick = <T>(a: T[]) => a[Math.floor(r() * a.length)];
	const between = (a: number, b: number) => a + Math.floor(r() * (b - a + 1));
	const phone = (i: number) => `(812) 555-01${pad(i % 100)}`;
	let phoneN = 10;

	const church = churchSettingsSchema.parse({
		name: config.churchName === 'Our Church' ? 'Example Baptist Church' : config.churchName,
		address: '100 Sample Street',
		city: 'Sampletown, IN 47700',
		phone: '(812) 555-0100',
		pastorName: 'Bro. Example Pastor',
		clerkName: 'Sis. Example Clerk'
	});
	await tx.insert(schema.setting).values({ key: 'church', value: church }).onConflictDoUpdate({ target: schema.setting.key, set: { value: church } });

	type P = typeof schema.person.$inferInsert & { id?: string };
	const people: { id: string; householdId: string; role: string; gender: string; birthYear: number; status: 'member' | 'attender' | 'visitor' }[] = [];
	const households: { id: string; name: string; surname: string }[] = [];

	for (let i = 0; i < SURNAMES.length; i++) {
		const surname = SURNAMES[i];
		const [h] = await tx
			.insert(schema.household)
			.values({ name: `${surname} household`, address1: `${100 + i * 12} ${pick(STREETS)}`, city: i % 7 === 3 ? 'Exampleton' : 'Sampletown', state: i % 7 === 3 ? 'KY' : 'IN', postalCode: i % 7 === 3 ? '42400' : '47700', homePhone: i % 3 === 0 ? phone(phoneN++) : null })
			.returning();
		households.push({ id: h.id, name: h.name, surname });
		const shape = i % 5; // 0,1: couple + kids; 2: couple; 3: single adult; 4: widow(er) or single parent
		const headYear = between(1945, 1995);
		const add = async (p: P, role: string, status: 'member' | 'attender' | 'visitor') => {
			const [row] = await tx.insert(schema.person).values({ ...p, householdId: h.id, householdRole: role, nonMemberStatus: status === 'visitor' ? 'visitor' : 'attender' }).returning();
			await tx.insert(schema.householdHistory).values({ personId: row.id, householdId: h.id, role, startDate: day(headYear + 22, 1, 1) });
			people.push({ id: row.id, householdId: h.id, role, gender: p.gender as string, birthYear: Number(String(p.birthDate).slice(0, 4)), status });
			return row;
		};
		const status: 'member' | 'attender' | 'visitor' = i < 18 ? 'member' : i < 22 ? 'attender' : 'visitor';
		const wedding = day(headYear + between(20, 28), between(1, 12), between(1, 28));
		const female = shape === 4 && i % 2 === 0;
		const headFirst = female ? WOMEN[i % WOMEN.length] : MEN[i % MEN.length];
		const head = await add(
			{ firstName: headFirst, lastName: surname, gender: female ? 'female' : 'male', birthDate: day(headYear, between(1, 12), between(1, 28)), mobilePhone: phone(phoneN++), email: `${headFirst.toLowerCase()}.${surname.toLowerCase()}@example.org`, weddingDate: shape <= 2 ? wedding : null, firstVisitDate: status === 'visitor' ? day(2026, between(8, 11), between(1, 28)) : null },
			'head',
			status
		);
		if (shape <= 2) {
			const wf = WOMEN[(i + 7) % WOMEN.length];
			await add({ firstName: wf, lastName: surname, gender: 'female', birthDate: day(headYear + between(-2, 3), between(1, 12), between(1, 28)), mobilePhone: phone(phoneN++), email: r() > 0.4 ? `${wf.toLowerCase()}.${surname.toLowerCase()}@example.org` : null, weddingDate: wedding, firstVisitDate: head.firstVisitDate }, 'spouse', status);
		}
		if (shape <= 1 || (shape === 4 && i % 2 === 1)) {
			const kids = between(1, 3);
			for (let k = 0; k < kids; k++) {
				const girl = r() > 0.5;
				const by = Math.min(headYear + 24 + k * 3, 2022);
				await add({ firstName: girl ? KIDS_F[(i + k) % KIDS_F.length] : KIDS_M[(i + k) % KIDS_M.length], lastName: surname, gender: girl ? 'female' : 'male', birthDate: day(by, between(1, 12), between(1, 28)) }, 'child', by < 2014 ? status : 'attender');
			}
		}
	}

	// Church book: received, some dismissed, one excluded and restored, one death, one letter out.
	const events: (typeof schema.membershipEvent.$inferInsert)[] = [];
	const spiritual: (typeof schema.spiritualRecord.$inferInsert)[] = [];
	const methods = ['received_experience_baptism', 'received_letter', 'received_statement'] as const;
	let idx = 0;
	let adult = 0;
	for (const p of people) {
		idx++;
		if (p.status === 'member' && p.role !== 'child') adult++;
		const adultYear = p.birthYear + 12;
		if (p.status === 'member') {
			// People with scripted dismissals joined early; a few others joined this year.
			// Scripted church book stories, each on a different adult member.
			const story = p.role === 'child' ? 0 : ({ 3: 7, 6: 12, 9: 20, 12: 27 } as Record<number, number>)[adult] ?? 0;
			const scripted = story > 0;
			const y = scripted ? Math.max(adultYear, between(1985, 2010)) : idx % 9 === 4 && adultYear <= 2026 ? 2026 : Math.min(2024, Math.max(adultYear, between(1985, 2022)));
			const type = p.birthYear > 2000 ? 'received_experience_baptism' : methods[idx % 3];
			const date = y === 2026 ? day(2026, between(1, 11), between(1, 28)) : day(y, between(1, 12), between(1, 28));
			events.push({ personId: p.id, type, eventDate: date, church: type === 'received_letter' ? pick(OTHER_CHURCHES) : null, businessMeetingDate: idx % 4 === 0 ? date : null });
			const savedYear = type === 'received_experience_baptism' ? y : Math.max(p.birthYear + 8, y - between(1, 15));
			spiritual.push({ personId: p.id, type: 'salvation', eventDate: day(savedYear, between(1, 12), between(1, 28)), place: pick(['Sunday morning service', 'Revival meeting', 'Home visitation', 'Vacation Bible School', 'Sunday evening service']), byWhom: pick(['Bro. Example Pastor', 'Bro. Sample Deacon', 'a Sunday school teacher', null]) });
			if (type === 'received_experience_baptism') spiritual.push({ personId: p.id, type: 'baptism', eventDate: date, place: church.name, byWhom: 'Bro. Example Pastor' });
			else spiritual.push({ personId: p.id, type: 'baptism', eventDate: day(savedYear, between(1, 12), between(1, 28)), place: pick(OTHER_CHURCHES), elsewhere: true });
			if (story === 7) {
				events.push({ personId: p.id, type: 'dismissed_exclusion', eventDate: day(y + 3, 6, 14) });
				events.push({ personId: p.id, type: 'received_restored', eventDate: day(y + 6, 1, 7) });
			}
			if (story === 12) events.push({ personId: p.id, type: 'dismissed_death', eventDate: '2025-02-03' });
			if (story === 20) {
				events.push({ personId: p.id, type: 'letter_requested', eventDate: '2026-08-02', church: OTHER_CHURCHES[3] });
				events.push({ personId: p.id, type: 'dismissed_letter', eventDate: '2026-09-13', church: OTHER_CHURCHES[3], businessMeetingDate: '2026-09-09' });
			}
			if (story === 27) events.push({ personId: p.id, type: 'dismissed_own_request', eventDate: '2024-05-05' });
		} else if (p.status === 'attender' && idx % 3 === 0 && p.birthYear < 2012) {
			spiritual.push({ personId: p.id, type: 'salvation', eventDate: day(2026, between(1, 10), between(1, 28)), place: 'Sunday evening service', byWhom: 'Bro. Example Pastor' });
		}
	}
	await tx.insert(schema.membershipEvent).values(events);
	await tx.insert(schema.spiritualRecord).values(spiritual);
	const dead = events.find((e) => e.type === 'dismissed_death');
	if (dead) await tx.update(schema.person).set({ deceasedDate: dead.eventDate }).where(sql`id = ${dead.personId}`);
	const firstHead = people.find((p) => p.role === 'head' && p.status === 'member');
	const firstKid = people.find((p) => p.role === 'child' && p.householdId === firstHead?.householdId);
	if (firstHead && firstKid) await tx.insert(schema.relationship).values({ personId: firstHead.id, relatedPersonId: firstKid.id, kind: 'parent' });

	// Funds
	const fundRows = await tx
		.insert(schema.fund)
		.values([
			{ name: 'Tithes and offerings', code: 'TITHE', deductible: true, sortOrder: 1 },
			{ name: 'Missions (faith promise)', code: 'MISSIONS', deductible: true, faithPromise: true, sortOrder: 2 },
			{ name: 'Building', code: 'BUILDING', deductible: true, sortOrder: 3 },
			{ name: 'Benevolence', code: 'BENEV', deductible: true, sortOrder: 4 },
			{ name: 'Designated gift to an individual', code: 'DESIG', deductible: false, sortOrder: 5 }
		])
		.returning();
	const fund = Object.fromEntries(fundRows.map((f) => [f.code!, f.id]));

	// Giving units: 20 households plus one individual, envelopes renumbered for 2026.
	const units: { id: string; env2025: string; env2026: string; weekly: number; check: boolean }[] = [];
	for (let i = 0; i < 20; i++) {
		const h = households[i];
		const heads = people.filter((p) => p.householdId === h.id && (p.role === 'head' || p.role === 'spouse'));
		const names = await tx.execute<{ first_name: string }>(sql`select first_name from person where id in (${sql.join(heads.map((x) => sql`${x.id}::uuid`), sql`, `)}) order by household_role`);
		const [u] = await tx
			.insert(schema.givingUnit)
			.values({ kind: 'household', householdId: h.id, name: `${names.rows.map((x) => x.first_name).join(' and ')} ${h.surname}` })
			.returning();
		const env2025 = String(160 + i * 3);
		const env2026 = i === 0 ? '214' : String(230 + i);
		units.push({ id: u.id, env2025, env2026, weekly: [12000, 24000, 5000, 8000, 15000, 3000, 20000][i % 7], check: i % 3 !== 1 });
	}
	const indiv = people.find((p) => p.role === 'child' && p.birthYear <= 2008);
	if (indiv) {
		const [u] = await tx.insert(schema.givingUnit).values({ kind: 'individual', personId: indiv.id, name: 'Working teen (sample)' }).returning();
		units.push({ id: u.id, env2025: '301', env2026: '301', weekly: 1000, check: false });
	}
	for (const u of units) {
		if (u.env2025 === u.env2026) {
			await tx.insert(schema.envelopeAssignment).values({ givingUnitId: u.id, envelopeNumber: u.env2025, startDate: '2025-01-01' });
		} else {
			await tx.insert(schema.envelopeAssignment).values([
				{ givingUnitId: u.id, envelopeNumber: u.env2025, startDate: '2025-01-01', endDate: '2025-12-31' },
				{ givingUnitId: u.id, envelopeNumber: u.env2026, startDate: '2026-01-01' }
			]);
		}
	}

	// One year of imported giving (Sundays of 2026 through Dec 14).
	const gifts: (typeof schema.contribution.$inferInsert)[] = [];
	const start = new Date(Date.UTC(2026, 0, 4));
	let checkNo = 4000;
	for (let d = new Date(start); d <= new Date(Date.UTC(2026, 11, 14)); d.setUTCDate(d.getUTCDate() + 7)) {
		const date = d.toISOString().slice(0, 10);
		for (const [k, u] of units.entries()) {
			if (r() < 0.12) continue; // away some Sundays
			const method = u.check ? 'check' : 'cash';
			const cn = u.check ? String(checkNo + k * 7 + d.getUTCMonth()) : null;
			const amt = Math.round((u.weekly * (0.85 + r() * 0.3)) / 500) * 500;
			gifts.push({ givingUnitId: u.id, fundId: fund.TITHE, giftDate: date, amountCents: amt, method, checkNumber: cn, batchRef: 'SK import', source: 'import:servant-keeper', envelopeNumber: u.env2026 });
			if (k % 4 === 0 && d.getUTCDate() <= 7) gifts.push({ givingUnitId: u.id, fundId: fund.MISSIONS, giftDate: date, amountCents: 10000, method, checkNumber: cn, batchRef: 'SK import', source: 'import:servant-keeper', envelopeNumber: u.env2026 });
			if (k % 5 === 1 && r() < 0.15) gifts.push({ givingUnitId: u.id, fundId: fund.BUILDING, giftDate: date, amountCents: 5000, method, checkNumber: cn, batchRef: 'SK import', source: 'import:servant-keeper', envelopeNumber: u.env2026 });
		}
		if (r() < 0.5) gifts.push({ givingUnitId: null, fundId: fund.TITHE, giftDate: date, amountCents: between(10, 80) * 100, method: 'cash', batchRef: 'SK import', source: 'import:servant-keeper' });
	}
	// 2025 history for the first units, under their old envelope numbers.
	for (const u of units.slice(0, 5)) {
		for (let m = 1; m <= 12; m++) gifts.push({ givingUnitId: u.id, fundId: fund.TITHE, giftDate: day(2025, m, 7), amountCents: u.weekly * 4, method: 'check', checkNumber: String(3000 + m), batchRef: 'SK import', source: 'import:servant-keeper', envelopeNumber: u.env2025 });
	}
	// A missions banquet ticket (a payment that bought something) and a noncash gift, for the statements.
	gifts.push({ givingUnitId: units[0].id, fundId: fund.MISSIONS, giftDate: '2026-04-12', amountCents: 10000, method: 'check', checkNumber: '4120', batchRef: 'Missions banquet', source: 'manual', envelopeNumber: units[0].env2026, benefitDescription: 'Two missions banquet dinners', benefitValueCents: 4000 });
	gifts.push({ givingUnitId: units[1].id, fundId: fund.BUILDING, giftDate: '2026-08-02', amountCents: 0, method: 'noncash', source: 'manual', envelopeNumber: units[1].env2026, noncashDescription: 'Riding lawn mower, used (sample)', noncashEstimate: '500_5000' });
	for (let i = 0; i < gifts.length; i += 500) await tx.insert(schema.contribution).values(gifts.slice(i, i + 500));

	// Faith promises for 2026: the units that give to missions monthly, and a few who have not started.
	const promises = units.flatMap((u, k) => (k % 4 === 0 ? [{ givingUnitId: u.id, year: 2026, amountCents: 120000, notes: '$100 a month' }] : k % 4 === 2 && k < 12 ? [{ givingUnitId: u.id, year: 2026, amountCents: 60000 }] : []));
	if (promises.length) await tx.insert(schema.faithPromise).values(promises);

	// Groups: a Sunday school class for the demo teacher (more classes below), a ministry and a committee.
	const [cls] = await tx.insert(schema.group).values({ name: 'Junior boys and girls (sample)', kind: 'class', takesAttendance: true, meetingDay: 'Sunday', meetingTime: '9:45 a.m.', room: 'Room 4' }).returning();
	const adults = people.filter((p) => p.role === 'head' || p.role === 'spouse');
	const [choir] = await tx.insert(schema.group).values({ name: 'Adult choir (sample)', kind: 'ministry', description: 'Sings at the Sunday morning service.', meetingDay: 'Wednesday', meetingTime: '6:30 p.m.' }).returning();
	await tx.insert(schema.groupMember).values(adults.slice(0, 9).map((a, i) => ({ groupId: choir.id, personId: a.id, role: i === 0 ? 'leader' : 'member', joinedOn: '2025-09-07' })));
	const [missions] = await tx.insert(schema.group).values({ name: 'Missions committee (sample)', kind: 'committee', meetingDay: 'First Sunday', meetingTime: '5:00 p.m.' }).returning();
	await tx.insert(schema.groupMember).values(adults.slice(9, 14).map((a, i) => ({ groupId: missions.id, personId: a.id, role: i === 0 ? 'leader' : 'member', joinedOn: '2026-01-04' })));

	// Demo users, one per built-in role.
	const demo: [string, string, string][] = [
		['admin', 'Demo Administrator', 'administrator'],
		['pastor', 'Demo Pastor', 'pastor'],
		['clerk', 'Demo Clerk', 'clerk'],
		['treasurer', 'Demo Treasurer', 'treasurer'],
		['counter', 'Demo Counter', 'counter'],
		['superintendent', 'Demo Superintendent', 'superintendent'],
		['teacher', 'Demo Teacher', 'teacher'],
		['deacon', 'Demo Deacon', 'deacon'],
		['visitation', 'Demo Soul-winner', 'visitation'],
		['usher', 'Demo Usher', 'usher']
	];
	for (const [local, name, role] of demo) {
		const email = `${local}@example.org`;
		const exists = await tx.execute(sql`select 1 from "user" where email = ${email}`);
		if (exists.rows.length) continue;
		const u = await insertUser(tx, { name, email, password: config.demoPassword, roleKeys: [role] }, null);
		if (role === 'teacher') await tx.insert(schema.groupMember).values({ groupId: cls.id, userId: u.id, role: 'leader' });
	}
	await seedSundaySchool(tx, cls.id, people, adults);

	// Visitation: some visitors and attenders visited, a few saved, a few follow-ups overdue, some never contacted.
	const userId = async (email: string) => (await tx.execute<{ id: string }>(sql`select id from "user" where email = ${email}`)).rows[0]?.id ?? null;
	const soulWinner = await userId('visitation@example.org');
	const pastorUser = await userId('pastor@example.org');
	const rel = (days: number) => {
		const d = new Date(Date.now() + days * 86_400_000);
		return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
	};
	const prospects = people.filter((p) => (p.status === 'visitor' || p.status === 'attender') && p.role === 'head');
	// Visitation workers are people. The pastor and soul-winner users get person records; two members who
	// have no account go out too. A Tuesday night team (sample) takes some of the follow-ups.
	const workerPerson = async (userIdValue: string | null, first: string, last: string) => {
		const [wp] = await tx.insert(schema.person).values({ firstName: first, lastName: last, nonMemberStatus: 'attender', visitationWorker: true }).returning();
		if (userIdValue) await tx.update(schema.user).set({ personId: wp.id }).where(sql`id = ${userIdValue}`);
		return wp.id;
	};
	const soulWinnerPerson = await workerPerson(soulWinner, 'Demo', 'Soul-winner');
	const pastorPerson = await workerPerson(pastorUser, 'Demo', 'Pastor');
	const volunteers = adults.slice(14, 16);
	if (volunteers.length) await tx.update(schema.person).set({ visitationWorker: true }).where(inArray(schema.person.id, volunteers.map((v) => v.id)));
	const [team] = await tx.insert(schema.group).values({ name: 'Tuesday night team (sample)', kind: 'visitation', meetingDay: 'Tuesday', meetingTime: '6:30 p.m.' }).returning();
	await tx.insert(schema.groupMember).values([
		{ groupId: team.id, personId: soulWinnerPerson, role: 'leader', joinedOn: '2026-01-04' },
		...volunteers.map((v) => ({ groupId: team.id, personId: v.id, role: 'member', joinedOn: '2026-01-04' }))
	]);
	const workers = [
		{ userId: soulWinner, personId: soulWinnerPerson, name: 'Demo Soul-winner' },
		{ userId: pastorUser, personId: pastorPerson, name: 'Demo Pastor' }
	];
	let n = 0;
	for (const p of prospects) {
		n++;
		if (n % 4 === 0) continue; // never contacted
		const assignee = n % 5 === 0 ? { assignedPersonId: null, assignedTeamId: team.id } : { assignedPersonId: n % 3 === 0 ? pastorPerson : soulWinnerPerson, assignedTeamId: null };
		const went = n % 3 === 0 ? [workers[1]] : [workers[0]];
		const first = rel(-between(20, 40));
		await tx.insert(schema.visit).values({ personId: p.id, visitDate: first, outcomes: n % 2 ? ['not_home', 'left_card'] : ['visited', 'invited'], workers: went, source: 'visitation_night', createdBy: soulWinner });
		const saved = n === 2 || n === 5;
		const overdue = n === 3 || n === 7;
		const last = rel(-between(2, 12));
		const outcomes = saved ? ['visited', 'gospel_presented', 'saved'] : ['visited', 'prayed_with'];
		let salvationRecordId: string | null = null;
		if (saved) {
			const [sr] = await tx.insert(schema.spiritualRecord).values({ personId: p.id, type: 'salvation', eventDate: last, place: 'Visitation', byWhom: went[0].name }).returning();
			salvationRecordId = sr.id;
		}
		const nextStep = saved ? 'Talk about baptism' : overdue ? 'Call about Sunday' : 'Pick up for church Sunday';
		const due = overdue ? rel(-between(3, 9)) : rel(between(2, 10));
		await tx.insert(schema.visit).values({ personId: p.id, visitDate: last, outcomes, workers: went, note: saved ? 'Prayed at the kitchen table (sample).' : null, nextStep, nextStepDue: due, ...assignee, source: n % 5 === 0 ? 'bus_route' : 'visitation_night', salvationRecordId, createdBy: soulWinner });
		await tx.update(schema.person).set({ followUpPersonId: assignee.assignedPersonId, followUpTeamId: assignee.assignedTeamId, followUpStep: nextStep, followUpDue: due }).where(sql`id = ${p.id}`);
	}

	// Service head counts, entered by the demo usher.
	await seedAttendance(tx, r, await userId('usher@example.org'));

	// Custom reports: three the pastor saved, one shared with the deacons.
	if (pastorUser) {
		await tx.insert(schema.report).values([
			{ ownerUserId: pastorUser, name: 'Members missing birthdays', description: 'For the birthday list in the bulletin', subject: 'people', filters: { status: 'members', missing: ['birthDate'] }, columns: ['name', 'household', 'mobilePhone', 'birthDate'], groupBy: 'household', sharedRoles: ['deacon'] },
			{ ownerUserId: pastorUser, name: 'Giving by fund this year', subject: 'gifts', filters: { date: { field: 'giftDate', preset: 'this_year' } }, columns: ['month', 'fund', 'count', 'amount'], groupBy: 'fund' },
			{ ownerUserId: pastorUser, name: 'Visitors not baptized', description: 'Who to talk with about baptism', subject: 'people', filters: { status: 'visitors', missing: ['baptism'] }, columns: ['name', 'firstVisitDate', 'mobilePhone', 'baptized'], sort: { key: 'firstVisitDate', dir: 'desc' } }
		]);
	}

	if (firstHead) await tx.insert(schema.pastoralNote).values({ personId: firstHead.id, body: 'Sample note: visited in the hospital; recovering well.' });

	await audit(tx, null, { action: 'import', entity: 'seed', meta: { demo: true, people: people.length, households: households.length, gifts: gifts.length } });
	// When the seed ran (its transaction's now(), the created_at of every row it made), for Settings, Go live.
	await tx.execute(sql`insert into setting (key, value) values ('demo_seed', jsonb_build_object('at', now())) on conflict (key) do update set value = excluded.value, updated_at = now()`);
}

/**
 * Sunday school: every default department (the migration adds them), a class for each children's and youth
 * department with the children placed by age and grade, a Men's and a Ladies class, teachers, and the last
 * eight Sundays of reports. One junior has missed the last three Sundays (for "Missing lately"), and the
 * Teens have not reported the latest Sunday yet.
 */
async function seedSundaySchool(tx: Tx, juniorsId: string, people: { id: string; role: string; gender: string; birthYear: number; status: string }[], adults: { id: string; gender: string }[]) {
	// Its own generator, so the rest of the demo church comes out the same as before Sunday school.
	const r = rng(4111);
	const between = (a: number, b: number) => a + Math.floor(r() * (b - a + 1));
	const deps = Object.fromEntries((await tx.select().from(schema.ssDepartment)).map((d) => [d.name, d.id]));
	const now = new Date();
	const todayIso = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
	const schoolYear = schoolYearOf(todayIso);
	await tx.update(schema.group).set({ departmentId: deps.Juniors ?? null }).where(eq(schema.group.id, juniorsId));
	const mk = async (name: string, dep: string, room: string) => (await tx.insert(schema.group).values({ name, kind: 'class', takesAttendance: true, meetingDay: 'Sunday', meetingTime: '9:45 a.m.', departmentId: deps[dep] ?? null, room }).returning())[0].id;
	const cls = {
		nursery: await mk('Nursery (sample)', 'Nursery', 'Nursery'),
		beginners: await mk('Beginners (sample)', 'Beginners', 'Room 2'),
		primary: await mk('Primary (sample)', 'Primary', 'Room 3'),
		juniors: juniorsId,
		teens: await mk('Teens (sample)', 'Teens', 'Youth room'),
		men: await mk("Men's class (sample)", 'Adults', 'Fellowship hall'),
		ladies: await mk('Ladies class (sample)', 'Adults', 'Room 6')
	};
	const students: Record<keyof typeof cls, string[]> = { nursery: [], beginners: [], primary: [], juniors: [], teens: [], men: [], ladies: [] };
	// Five attender families whose children fill every children's and youth class (the demo church's own
	// children are mostly grown). Birth years follow today's school year, so the classes stay filled.
	const FAMILIES = ['Lessonford', 'Primerton', 'Classworth', 'Rollbook', 'Chapterly'];
	const grades = [-4, -3, -2, -1, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 2, 5, 8, 10, -1, 4];
	const kids = [...people.filter((x) => x.role === 'child')];
	for (const [i, surname] of FAMILIES.entries()) {
		const [h] = await tx.insert(schema.household).values({ name: `${surname} household`, address1: `${300 + i * 14} Fiction Rd`, city: 'Sampletown', state: 'IN', postalCode: '47700' }).returning();
		const add = async (firstName: string, gender: string, birthDate: string, role: string) => {
			const [p] = await tx.insert(schema.person).values({ firstName, lastName: surname, gender, birthDate, householdId: h.id, householdRole: role, nonMemberStatus: 'attender' }).returning();
			await tx.insert(schema.householdHistory).values({ personId: p.id, householdId: h.id, role, startDate: '2024-06-02' });
			return p;
		};
		await add(MEN[(i * 5 + 3) % MEN.length], 'male', `${1980 + i}-0${(i % 9) + 1}-14`, 'head');
		await add(WOMEN[(i * 5 + 4) % WOMEN.length], 'female', `${1982 + i}-0${((i + 3) % 9) + 1}-21`, 'spouse');
		for (let k = 0; k < grades.length; k++) {
			if (k % FAMILIES.length !== i) continue;
			const g = grades[k];
			const girl = (k + i) % 2 === 0;
			const year = schoolYear - g - 5;
			const kid = await add(girl ? KIDS_F[k % KIDS_F.length] : KIDS_M[k % KIDS_M.length], girl ? 'female' : 'male', `${year}-${String(between(1, 7)).padStart(2, '0')}-${String(between(1, 28)).padStart(2, '0')}`, 'child');
			kids.push({ id: kid.id, role: 'child', gender: kid.gender ?? '', birthYear: year, status: 'attender' });
		}
	}
	for (const p of kids.filter((x) => x.role === 'child')) {
		const grade = schoolYear - p.birthYear - 5;
		const age = schoolYear - p.birthYear;
		if (grade > 12) continue;
		if (grade >= 0) await tx.update(schema.person).set({ schoolGrade: grade, schoolGradeYear: schoolYear }).where(eq(schema.person.id, p.id));
		const where = grade >= 7 ? 'teens' : grade >= 4 ? 'juniors' : grade >= 1 ? 'primary' : age >= 4 ? 'beginners' : 'nursery';
		students[where].push(p.id);
	}
	// Teachers are adults on the roll (or attenders), living; the rest of the adults choose a class (or none).
	const living = new Set((await tx.execute<{ id: string }>(sql`select p.id from person p where ${isAssignableSql()}`)).rows.map((x) => x.id));
	const men = adults.filter((a) => a.gender === 'male' && living.has(a.id));
	const women = adults.filter((a) => a.gender === 'female' && living.has(a.id));
	const teachers: [keyof typeof cls, string, 'leader' | 'assistant'][] = [
		['nursery', women[0]?.id, 'leader'],
		['nursery', women[1]?.id, 'assistant'],
		['beginners', women[2]?.id, 'leader'],
		['primary', women[3]?.id, 'leader'],
		['juniors', men[1]?.id, 'assistant'],
		['teens', men[2]?.id, 'leader'],
		['men', men[0]?.id, 'leader'],
		['ladies', women[4]?.id, 'leader']
	].filter((t): t is [keyof typeof cls, string, 'leader' | 'assistant'] => Boolean(t[1]));
	const teaching = new Set(teachers.map((t) => t[1]));
	students.men = men.filter((m) => !teaching.has(m.id)).slice(0, 9).map((m) => m.id);
	students.ladies = women.filter((w) => !teaching.has(w.id)).slice(0, 10).map((w) => w.id);
	await tx.insert(schema.groupMember).values(teachers.map(([k, personId, role]) => ({ groupId: cls[k], personId, role, joinedOn: '2025-09-07' })));
	const rows = (Object.keys(cls) as (keyof typeof cls)[]).flatMap((k) => students[k].map((personId) => ({ groupId: cls[k], personId, role: 'member', joinedOn: '2026-01-04' })));
	if (rows.length) await tx.insert(schema.groupMember).values(rows);

	// Eight Sundays of reports, entered by the teacher (or the superintendent for classes whose teacher has no account).
	const userIdOf = async (email: string) => (await tx.execute<{ id: string }>(sql`select id from "user" where email = ${email}`)).rows[0]?.id ?? null;
	const teacherUser = await userIdOf('teacher@example.org');
	const superUser = await userIdOf('superintendent@example.org');
	const sundays = lastSundays(todayIso, 8);
	const latest = sundays[sundays.length - 1];
	const missing = students.juniors[0];
	const attendance: (typeof schema.groupAttendance.$inferInsert)[] = [];
	const reports: (typeof schema.ssReport.$inferInsert)[] = [];
	for (const k of Object.keys(cls) as (keyof typeof cls)[]) {
		const ids = students[k];
		if (!ids.length) continue;
		const adult = k === 'men' || k === 'ladies';
		for (const [w, d] of sundays.entries()) {
			if (k === 'teens' && d === latest) continue;
			const here = ids.filter((id) => !(id === missing && w >= sundays.length - 3) && r() < (adult ? 0.8 : 0.75));
			for (const id of ids) attendance.push({ groupId: cls[k], personId: id, meetingDate: d, present: here.includes(id), recordedBy: k === 'juniors' ? teacherUser : superUser });
			reports.push({
				groupId: cls[k],
				reportDate: d,
				enrolled: ids.length,
				present: here.length,
				visitors: 0,
				bibles: k === 'nursery' ? null : Math.max(0, here.length - between(0, 2)),
				offeringCents: k === 'nursery' ? null : here.length * between(adult ? 300 : 50, adult ? 800 : 200),
				submittedBy: k === 'juniors' ? teacherUser : superUser
			});
		}
	}
	if (attendance.length) await tx.insert(schema.groupAttendance).values(attendance);
	if (reports.length) await tx.insert(schema.ssReport).values(reports);
}
