/**
 * PDFs with Typst. Data goes to the template as JSON (never spliced into markup), templates and
 * photos are copied into a private temporary folder, and Typst runs with only the bundled fonts.
 */
import { error } from '@sveltejs/kit';
import { and, eq, isNull } from 'drizzle-orm';
import { spawn } from 'node:child_process';
import { copyFile, mkdtemp, readFile, rm, writeFile, mkdir, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { db, schema } from '../db';
import { audit } from '../audit';
import { can, requireAny, type Actor } from '../actor';
import { config } from '../config';
import { getChurch } from './settings';
import { photoBytes } from './photos';
import { logoFiles, printLogo } from './branding';
import { clerkReport, directory } from './reports';
import { depositData, getBatch } from './batches';
import { unitMailing } from './giving';
import { benefitStatus } from '#lib/givingRules';
import { today } from './common';
import { DISMISSED_TYPES, EVENT_LABEL, RECEIVED_TYPES } from '#lib/churchbook';

function longDate(d: string | Date) {
	const dt = typeof d === 'string' ? new Date(d + 'T12:00:00Z') : d;
	return dt.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: typeof d === 'string' ? 'UTC' : config.timeZone });
}

/** pngPage: render that one page as a PNG instead of the PDF (for documentation screenshots and previews). */
export type RenderOpts = { pngPage?: number; inline?: Record<string, string | Buffer>; ppi?: number };

/** Files placed beside the template: a path to copy, or the bytes themselves (photos from the storage layer). */
export type TypstFiles = Record<string, string | Buffer>;

/**
 * Renders a template. Pass creationTimestamp (Unix seconds) for documents that must reprint byte for
 * byte, such as issued statements: otherwise Typst stamps the PDF with the current date.
 */
export async function renderTypst(template: string, data: unknown, files: TypstFiles = {}, creationTimestamp?: number, opts: RenderOpts = {}): Promise<Buffer> {
	return (await compileTypst(template, data, files, creationTimestamp, opts, false))[0];
}

/** Every page as a PNG (letter previews: the page count shows when a letter runs long). */
export async function renderTypstPages(template: string, data: unknown, files: TypstFiles = {}, opts: RenderOpts = {}): Promise<Buffer[]> {
	return compileTypst(template, data, files, undefined, opts, true);
}

async function compileTypst(template: string, data: unknown, files: TypstFiles, creationTimestamp: number | undefined, opts: RenderOpts, allPages: boolean): Promise<Buffer[]> {
	const dir = await mkdtemp(path.join(tmpdir(), 'ms-pdf-'));
	try {
		for (const f of await readdir(config.templatesDir)) await copyFile(path.join(config.templatesDir, f), path.join(dir, f));
		for (const [dest, src] of Object.entries(files)) {
			await mkdir(path.dirname(path.join(dir, dest)), { recursive: true });
			if (typeof src === 'string') await copyFile(src, path.join(dir, dest));
			else await writeFile(path.join(dir, dest), src);
		}
		await writeFile(path.join(dir, 'data.json'), JSON.stringify(data));
		for (const [name, body] of Object.entries(opts.inline ?? {})) await writeFile(path.join(dir, path.basename(name)), body);
		// The church's logo, from the church details the document carries (a statement run keeps the
		// details as issued, so a reprint finds the same logo). common.typ reads brand.json.
		// Everything here prints on white, so it takes the white-paper logo (see printLogo).
		type Logos = { logoKey?: string | null; paperLogoKey?: string | null };
		const d = data as { church?: Logos; settings?: { church?: Logos } } | null;
		const has = (c?: Logos) => !!(c?.logoKey || c?.paperLogoKey);
		const pick = await printLogo(has(d?.church) ? d?.church : d?.settings?.church);
		const logo = await logoFiles(pick.key);
		const brand: { logo: string | null; logoBw: string | null; nameInstead: boolean } = { logo: null, logoBw: null, nameInstead: pick.nameInstead };
		if (logo) {
			brand.logo = 'brand-logo' + path.extname(logo.print);
			brand.logoBw = 'brand-logo-bw.png';
			await copyFile(logo.print, path.join(dir, brand.logo));
			await copyFile(logo.bw, path.join(dir, brand.logoBw));
		}
		await writeFile(path.join(dir, 'brand.json'), JSON.stringify(brand));
		const out = path.join(dir, allPages ? 'out-{p}.png' : opts.pngPage ? 'out.png' : 'out.pdf');
		await new Promise<void>((resolve, reject) => {
			const p = spawn(config.typstBin, ['compile', '--root', dir, '--font-path', config.fontsDir, '--ignore-system-fonts', ...(creationTimestamp !== undefined ? ['--creation-timestamp', String(Math.floor(creationTimestamp))] : []), ...(opts.pngPage ? ['--pages', String(opts.pngPage)] : []), ...(opts.pngPage || allPages ? ['--ppi', String(opts.ppi ?? 110)] : []), path.join(dir, template), out], { stdio: ['ignore', 'ignore', 'pipe'] });
			let stderr = '';
			p.stderr.on('data', (b) => (stderr += b));
			const timer = setTimeout(() => p.kill('SIGKILL'), 120_000);
			p.on('error', (e) => {
				clearTimeout(timer);
				reject(e);
			});
			p.on('close', (code) => {
				clearTimeout(timer);
				if (code === 0) resolve();
				else reject(new Error(`typst failed (${code}): ${stderr.slice(0, 2000)}`));
			});
		});
		if (!allPages) return [await readFile(out)];
		const pages = (await readdir(dir)).filter((f) => /^out-\d+\.png$/.test(f)).sort((x, y) => Number(x.slice(4, -4)) - Number(y.slice(4, -4)));
		return Promise.all(pages.map((f) => readFile(path.join(dir, f))));
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}

async function logPdf(actor: Actor, kind: string, meta: Record<string, unknown> = {}) {
	await audit(db, actor, { action: 'pdf', entity: 'pdf', entityId: kind, meta });
}

export async function directoryPdf(actor: Actor | null, opts: RenderOpts = {}) {
	const a = requireAny(actor, 'people.view');
	const church = await getChurch();
	const households = await directory(a);
	const printTags = (await (await import('./tags')).tagSettings()).inPrintedDirectory;
	const files: TypstFiles = {};
	const wanted: Record<string, string> = {};
	const rows = households.map((h) => {
		const key = h.photoKey ?? h.people.find((p) => p.photoKey)?.photoKey ?? null;
		let photo: string | null = null;
		if (key) {
			photo = `photos/${key}.jpg`;
			wanted[photo] = key;
		}
		const names = h.people.map((p) => p.name.split(' ')[0]);
		return {
			tags: printTags ? h.tags : [],
			name: h.name.replace(/ household$/i, ''),
			initials: h.name.charAt(0),
			people: names,
			address: h.address,
			phone: h.homePhone ?? h.people.find((p) => p.mobilePhone)?.mobilePhone ?? null,
			photo
		};
	});
	// Skip photos whose file is missing rather than failing the whole directory.
	for (const [dest, key] of Object.entries(wanted)) {
		const bytes = await photoBytes(key);
		if (bytes) files[dest] = bytes;
		else for (const r of rows) if (r.photo === dest) r.photo = null;
	}
	const pdf = await renderTypst('directory.typ', { church, date: longDate(new Date()), households: rows }, files, undefined, opts);
	await logPdf(a, 'directory', { households: rows.length });
	return pdf;
}

export async function letterOfTransferPdf(actor: Actor | null, eventId: string) {
	const a = requireAny(actor, 'people.view');
	const [ev] = await db.select().from(schema.membershipEvent).where(and(eq(schema.membershipEvent.id, eventId), isNull(schema.membershipEvent.deletedAt)));
	if (!ev) error(404, 'Event not found.');
	if (ev.type !== 'dismissed_letter') error(400, 'A letter of transfer is made from a "Dismissed by letter" event.');
	const [p] = await db.select().from(schema.person).where(eq(schema.person.id, ev.personId));
	const [received] = await db
		.select()
		.from(schema.membershipEvent)
		.where(and(eq(schema.membershipEvent.personId, ev.personId), isNull(schema.membershipEvent.deletedAt)))
		.then((rows) => rows.filter((r) => r.type.startsWith('received_') && r.eventDate <= ev.eventDate).sort((x, y) => y.eventDate.localeCompare(x.eventDate)));
	const church = await getChurch();
	const how: Record<string, string> = {
		received_experience_baptism: 'by experience and baptism',
		received_letter: 'by letter',
		received_statement: 'by statement',
		received_restored: 'by restoration'
	};
	const data = {
		church,
		date: longDate(new Date()),
		name: [p.firstName, p.middleName, p.lastName, p.suffix].filter(Boolean).join(' '),
		toChurch: ev.church,
		receivedDate: received?.eventDate ?? null,
		receivedDateText: received ? longDate(received.eventDate) : null,
		receivedHow: received ? how[received.type] : null,
		meetingDateText: ev.businessMeetingDate ? longDate(ev.businessMeetingDate) : null,
		dismissedDateText: longDate(ev.eventDate)
	};
	const pdf = await renderTypst('letter-of-transfer.typ', data);
	await logPdf(a, 'letter_of_transfer', { personId: p.id, eventId });
	const fileName = `letter-of-transfer-${p.lastName.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf`;
	// The first time it is printed, the letter is kept in the person's Documents (documents.md).
	const { hasMade, saveMade } = await import('./documents');
	const { fmtDate } = await import('#lib/format');
	const title = `Letter of transfer${ev.church ? ` to ${ev.church}` : ''}, ${fmtDate(ev.eventDate)}`.slice(0, 200);
	if (!(await hasMade(p.id, 'letter_of_transfer', title))) await saveMade(a, { personId: p.id, householdId: null, title, fileName, pdf, source: 'letter_of_transfer' });
	return { pdf, fileName };
}

export async function clerkReportPdf(actor: Actor | null, year: number) {
	const a = requireAny(actor, 'people.view');
	const r = await clerkReport(a, year);
	const church = await getChurch();
	const group = (t: string, list: { name: string; date: string; church: string | null }[]) => ({
		label: EVENT_LABEL[t],
		title: EVENT_LABEL[t],
		count: list.length,
		names: list.map((n) => ({ name: n.name, dateText: longDate(n.date), church: n.church }))
	});
	const data = {
		church,
		year,
		date: longDate(new Date()),
		received: RECEIVED_TYPES.map((t) => group(t, r.received[t])),
		dismissed: DISMISSED_TYPES.map((t) => group(t, r.dismissed[t])),
		totalReceived: r.totalReceived,
		totalDismissed: r.totalDismissed,
		netText: (r.netChange > 0 ? '+' : '') + r.netChange,
		rollAtStart: r.rollAtStart,
		rollAtEnd: r.rollAtEnd,
		baptismsHere: r.baptismsHere
	};
	const pdf = await renderTypst('clerk-report.typ', data);
	await logPdf(a, 'clerk_report', { year });
	return pdf;
}

export async function depositPdf(actor: Actor | null, batchId: string) {
	const a = requireAny(actor, 'giving.batch', 'giving.entry', 'giving.view');
	const d = await depositData(a, batchId);
	const church = await getChurch();
	const pdf = await renderTypst('deposit-report.typ', {
		church,
		label: d.batch.label,
		dateText: longDate(d.batch.batchDate),
		statusText: d.batch.status === 'closed' ? 'Closed' : 'Open (not yet closed)',
		cashCents: d.summary.cashCents,
		checkCents: d.summary.checkCents,
		otherCents: d.summary.otherCents,
		checks: d.checks,
		byFund: d.byFund,
		openedBy: d.batch.openedByName,
		secondCounter: d.batch.secondCounterName
	});
	await logPdf(a, 'deposit_report', { batchId });
	return { pdf, fileName: `deposit-${d.batch.batchDate}.pdf` };
}

export async function visitationSheetPdf(actor: Actor | null, input: unknown) {
	const a = requireAny(actor, 'visitation.log');
	const { visitationSheet } = await import('./visits');
	const { OUTCOME_LABEL } = await import('#lib/visitation');
	const sheet = await visitationSheet(a, input);
	const church = await getChurch();
	const short = (d: string | null) => (d ? new Date(d + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }) : '');
	const data = {
		church,
		date: longDate(new Date()),
		area: sheet.filters.zip ?? '',
		groups: sheet.groups.map((g) => ({
			assignee: g.assignee,
			entries: g.entries.map((e) => ({
				names: e.names,
				address: e.address,
				phone: e.phone ?? '',
				firstVisit: short(e.firstVisitDate),
				lastContact: e.lastContactDate ? `${short(e.lastContactDate)} (${e.lastContactOutcomes.map((o) => OUTCOME_LABEL[o as keyof typeof OUTCOME_LABEL] ?? o).join(', ')})` : 'Not contacted',
				nextStep: [e.nextStep, e.nextStepDue ? `by ${short(e.nextStepDue)}${e.nextStepDue < today() ? " (overdue)" : ""}` : null].filter(Boolean).join(" ")
			}))
		}))
	};
	const pdf = await renderTypst('visitation-sheet.typ', data);
	await logPdf(a, 'visitation-sheet', { team: sheet.filters.team, zip: sheet.filters.zip ?? null, entries: sheet.groups.reduce((n, g) => n + g.entries.length, 0) });
	return pdf;
}

/**
 * The IRC 6115 receipt for a payment that was partly a gift and partly for goods or services, printable as
 * soon as the gift is entered (the disclosure is due when the payment is received, not at year end).
 */
export async function benefitReceiptPdf(actor: Actor | null, contributionId: string) {
	const a = requireAny(actor, 'giving.batch', 'giving.entry', 'giving.view');
	if (!/^[0-9a-f-]{36}$/i.test(contributionId)) error(404, 'Gift not found.');
	const [c] = await db.select().from(schema.contribution).where(and(eq(schema.contribution.id, contributionId), isNull(schema.contribution.deletedAt)));
	if (!c || !c.givingUnitId) error(404, 'Gift not found.');
	// A counter may print the receipt only for a gift in their own open offering; getBatch enforces that.
	if (!can(a, 'giving.view')) {
		if (!c.batchId) error(404, 'Gift not found.');
		await getBatch(a, c.batchId);
	}
	const status = benefitStatus(c.amountCents, c.benefitValueCents, c.benefitToken, c.giftDate);
	if (!c.benefitDescription || !status) error(400, 'This gift did not buy anything, so it needs no receipt of this kind.');
	if (status.insubstantial) error(400, 'The benefit for this gift is insubstantial, so no disclosure is needed. ' + status.reason);
	const [unit] = await db.select().from(schema.givingUnit).where(eq(schema.givingUnit.id, c.givingUnitId));
	const [f] = await db.select().from(schema.fund).where(eq(schema.fund.id, c.fundId));
	const mailing = await unitMailing(db, unit);
	const church = await getChurch();
	const pdf = await renderTypst('benefit-receipt.typ', {
		church,
		date: longDate(new Date()),
		name: unit.name,
		address: mailing.lines,
		giftDateText: longDate(c.giftDate),
		fund: f.name,
		amountCents: c.amountCents,
		benefit: c.benefitDescription,
		valueCents: c.benefitValueCents,
		deductibleCents: status.deductibleCents,
		envelope: c.envelopeNumber ?? '',
		signer: 'For the church'
	});
	await logPdf(a, 'benefit_receipt', { contributionId });
	return { pdf, fileName: `receipt-${c.giftDate}.pdf` };
}

/** A group's roster, optionally with photos. Leaders first, then members, current only. */
export async function groupRosterPdf(actor: Actor | null, groupId: string, photos: boolean) {
	const { roster } = await import('./groups');
	const a = requireAny(actor, 'groups.view', 'groups.edit', 'ss.view', 'ss.edit', 'ss.class');
	const r = await roster(a, groupId);
	const files: TypstFiles = {};
	const people = [];
	for (const p of r.people) {
		let photo: string | null = null;
		if (photos && p.photoKey) {
			const bytes = await photoBytes(p.photoKey);
			if (bytes) {
				photo = `photos/${p.photoKey}.jpg`;
				files[photo] = bytes;
			}
		}
		people.push({ name: p.name, role: r.roleLabels[p.role as keyof typeof r.roleLabels] ?? p.role, household: p.household ?? '', phone: p.phone ?? '', email: p.email ?? '', photo, initials: p.name.split(' ').map((w) => w[0]).slice(0, 2).join('') });
	}
	const church = await getChurch();
	const meets = [r.group.meetingDay, r.group.meetingTime].filter(Boolean).join(', ');
	const pdf = await renderTypst('group-roster.typ', { church, date: longDate(new Date()), name: r.group.name, kind: r.kindLabel, meets, photos, people }, files);
	await logPdf(a, 'group_roster', { groupId, people: people.length, photos });
	return { pdf, fileName: `${r.group.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')}-roster.pdf` };
}

/** The deposit slip: currency, every check by number and amount, and the total, to copy onto the bank's slip. */
export async function depositSlipPdf(actor: Actor | null, depositId: string) {
	const { depositSlipData } = await import('./deposits');
	const d = await depositSlipData(actor, depositId);
	const church = await getChurch();
	const pdf = await renderTypst('deposit-slip.typ', {
		church,
		dateText: longDate(d.deposit.depositDate),
		account: d.deposit.accountName ?? '',
		status: d.deposit.status === 'deposited' ? `Deposited${d.deposit.bankReference ? `, reference ${d.deposit.bankReference}` : ''}` : 'Not yet deposited',
		cashCents: d.totals.cashCents,
		checkCents: d.totals.checkCents,
		totalCents: d.totals.totalCents,
		checks: d.checks.map((c) => ({ checkNumber: c.checkNumber ?? '', amountCents: c.amountCents })),
		items: d.items.map((i) => ({ label: i.label, dateText: longDate(i.date), cents: i.cashCents + i.checks.reduce((n, c) => n + c.amountCents, 0) }))
	});
	await logPdf(d.actor, 'deposit_slip', { depositId });
	return { pdf, fileName: `deposit-slip-${d.deposit.depositDate}.pdf` };
}

/** One page with the letterhead, colors and logo, for checking on the church's printer. */
export async function brandingSamplePdf(actor: Actor | null) {
	const a = requireAny(actor, 'admin.settings');
	const church = await getChurch();
	const pdf = await renderTypst('branding-sample.typ', { church, dateText: longDate(today()) });
	await logPdf(a, 'branding_sample');
	return pdf;
}

/**
 * Visit sheets: one stop per half-letter sheet, two to a letter page, one side only. Every QR code is a
 * visit link that works without signing in until the time chosen (linksForPrint), or the link just made
 * on Send visit link (`link`). Printing makes links, so it needs visitation.log.
 */
export async function visitSheetsPdf(actor: Actor | null, input: unknown, opts: RenderOpts = {}, link: { id: string; url: string; personIds: string[]; expiresAt?: Date } | null = null) {
	const vs = await import('./visitSheets');
	const vl = await import('./visitLinks');
	const a = requireAny(actor, 'visitation.log');
	const people = link ? link.personIds : await vs.sheetPeople(a, vs.sheetsQuerySchema.parse(input));
	if (!people.length) error(400, 'Choose at least one person.');
	const stops = await vs.stopData(a, people);
	const links = link ? null : await vl.linksForPrint(a, stops.map((s) => s.personId), input);
	const church = await getChurch();
	const extra: Record<string, string> = {};
	const until = (d: Date) => d.toLocaleString('en-US', { weekday: 'long', hour: 'numeric', minute: '2-digit' }).replace(',', '');
	const list = [];
	for (const [i, c] of stops.entries()) {
		const l = link ? { url: link.url, expiresAt: link.expiresAt ?? null } : links!.get(c.personId)!;
		extra[`qr-${i}.svg`] = await vs.qrSvg(l.url);
		list.push({
			name: c.name,
			address: c.address,
			phones: c.phones,
			reason: c.reason,
			assignment: c.assignment,
			spiritual: c.spiritual,
			qrFile: `qr-${i}.svg`,
			qrUrl: l.url,
			qrLabel: 'Scan to report this visit',
			qrUntil: l.expiresAt ? `Works until ${until(l.expiresAt)}` : '',
			firstVisitText: c.firstVisit ? longDate(c.firstVisit) : null,
			lastVisit: c.lastVisit ? { date: c.lastVisit.date, workers: c.lastVisit.workers, outcomes: c.lastVisit.outcomes, dateText: longDate(c.lastVisit.date) } : null,
			household: c.household.map((m) => (m.age !== null && m.age < 18 ? `${m.name.split(' ')[0]} (${m.age})` : m.name.split(' ')[0]))
		});
	}
	const pdf = await renderTypst('visit-sheet.typ', { church, checks: vs.REPORT_CHECKS, sheets: list }, {}, undefined, { ...opts, inline: extra });
	if (!opts.pngPage) await vs.auditSheetPrint(a, stops, link?.id ?? null);
	return { pdf, fileName: stops.length === 1 ? `visit-sheet-${stops[0].name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.pdf` : 'visit-sheets.pdf', count: stops.length };
}

/** The Sunday school report (the record board) for one Sunday: classes by department, with totals. */
export async function sundaySchoolReportPdf(actor: Actor | null, date: string | null) {
	const a = requireAny(actor, 'ss.view');
	const { sundaySchoolReport } = await import('./sundaySchool');
	const r = await sundaySchoolReport(a, date);
	const n = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v));
	const money = (c: number | null | undefined) => (c === null || c === undefined ? '' : `$${(c / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`);
	const totals = (t: { enrolled: number; present: number; visitors: number; bibles: number; offeringCents: number }, lw: { present: number }, ly: { present: number }) => ({
		enrolled: n(t.enrolled),
		present: n(t.present),
		visitors: n(t.visitors),
		bibles: n(t.bibles),
		offering: money(t.offeringCents),
		lastWeek: r.hasLastWeek ? n(lw.present) : '',
		lastYear: r.hasLastYear ? n(ly.present) : ''
	});
	const data = {
		church: await getChurch(),
		dateText: longDate(r.date),
		lastWeekText: longDate(r.lastWeekDate),
		lastYearText: longDate(r.lastYearDate),
		reported: r.reported,
		classCount: r.classCount,
		departments: r.departments.map((d) => ({
			name: d.name,
			classes: d.classes.map((c) => ({ name: c.reported ? c.name : `${c.name} (no report)`, enrolled: n(c.enrolled), present: n(c.present), visitors: n(c.visitors), bibles: n(c.bibles), offering: money(c.offeringCents), lastWeek: n(c.lastWeekPresent), lastYear: n(c.lastYearPresent) })),
			totals: totals(d.totals, d.lastWeek, d.lastYear)
		})),
		totals: totals(r.totals, r.lastWeek, r.lastYear)
	};
	const pdf = await renderTypst('sunday-school-report.typ', data);
	await logPdf(a, 'sunday_school_report', { date: r.date });
	return { pdf, date: r.date };
}
