/**
 * Settings, Storage: how much MannaScript is using and what it would cost in R2. The page measures most
 * numbers when it is opened; the nightly job (recordStorageStats) also lists the off-site bucket and keeps
 * one storage_stat row a day, for the growth chart, the off-site numbers and the Settings badge.
 */
import { sql } from 'drizzle-orm';
import { mkdir, stat, statfs } from 'node:fs/promises';
import { db } from '../db';
import { requireAny, type Actor } from '../actor';
import { config } from '../config';
import { storage } from '../storage';
import { listBackupsRaw } from './backup';
import { today } from './common';
import { R2_PRICING, bytesText, dollarsText, rateText, monthlyGrowth, projectionText, r2Estimate, yearlyProjection } from '#lib/storageEstimate';

export interface DiskUse {
	label: string;
	used: number;
	free: number;
	total: number;
}

export interface StorageNow {
	at: string;
	backend: 'local' | 'r2';
	databaseBytes: number;
	documents: { count: number; bytes: number; byCategory: { category: string; count: number; bytes: number }[] };
	photos: { count: number; bytes: number };
	localBackups: { count: number; bytes: number };
	/** From the last nightly count: listing the bucket on every visit would cost operations for nothing. */
	offsite: { configured: boolean; count: number; bytes: number; countedAt: string | null; inR2: boolean };
	disks: DiskUse[];
}

export interface StorageWarning {
	kind: 'disk' | 'category' | 'r2';
	text: string;
}

const MONTHS = 6;
const CATEGORY_JUMP = 3;
const CATEGORY_MIN_BYTES = 50_000_000;
const DISK_FULL = 0.8;

/** The off-site bucket is R2 when its endpoint is Cloudflare's (then its copies count toward the R2 estimate). */
function offsiteInR2() {
	return /r2\.cloudflarestorage\.com/i.test(config.s3.endpoint);
}

export async function measureDisks(): Promise<DiskUse[]> {
	const places: [string, string][] = [
		[config.photosDir, 'photos'],
		[config.filesDir, 'documents'],
		[config.backupDir, 'backups']
	];
	const byDevice = new Map<number, { names: string[]; dir: string }>();
	for (const [dir, name] of places) {
		try {
			await mkdir(dir, { recursive: true });
			const dev = (await stat(dir)).dev;
			const hit = byDevice.get(dev);
			if (hit) hit.names.push(name);
			else byDevice.set(dev, { names: [name], dir });
		} catch {
			/* not reachable: leave it out */
		}
	}
	const out: DiskUse[] = [];
	for (const { names, dir } of byDevice.values()) {
		const s = await statfs(dir);
		const total = s.blocks * s.bsize;
		const used = (s.blocks - s.bfree) * s.bsize;
		const label = names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
		out.push({ label: label[0].toUpperCase() + label.slice(1), used, free: s.bavail * s.bsize, total });
	}
	return out;
}

async function measurePhotos() {
	let count = 0;
	let bytes = 0;
	const byMonth = new Map<string, number>();
	for await (const f of storage().list('photos/')) {
		bytes += f.size;
		if (!f.key.endsWith('_t.jpg')) count++;
		const m = f.modifiedAt.toISOString().slice(0, 7);
		byMonth.set(m, (byMonth.get(m) ?? 0) + f.size);
	}
	return { count, bytes, byMonth };
}

/** The off-site bucket: every object under the prefix (backups and file copies). */
async function measureOffsite() {
	const { S3Client, ListObjectsV2Command } = await import('@aws-sdk/client-s3');
	const client = new S3Client({
		region: config.s3.region,
		endpoint: config.s3.endpoint || undefined,
		forcePathStyle: Boolean(config.s3.endpoint),
		credentials: { accessKeyId: config.s3.accessKeyId, secretAccessKey: config.s3.secretAccessKey },
		requestChecksumCalculation: 'WHEN_REQUIRED',
		responseChecksumValidation: 'WHEN_REQUIRED'
	});
	let count = 0;
	let bytes = 0;
	let token: string | undefined;
	do {
		const r = await client.send(new ListObjectsV2Command({ Bucket: config.s3.bucket, Prefix: config.s3.prefix, ContinuationToken: token }));
		for (const o of r.Contents ?? []) {
			count++;
			bytes += Number(o.Size ?? 0);
		}
		token = r.IsTruncated ? r.NextContinuationToken : undefined;
	} while (token);
	return { count, bytes };
}

async function latestStat(): Promise<{ day: string; values: StoredValues } | null> {
	const [row] = (await db.execute<{ day: string; values: StoredValues }>(sql`select day::text as day, values from storage_stat order by day desc limit 1`)).rows;
	return row ?? null;
}

interface StoredValues {
	now: StorageNow;
	warnings: StorageWarning[];
}

/** Everything but the off-site listing, which comes from the last nightly count unless listOffsite is set. */
export async function measureNow(opts: { listOffsite?: boolean } = {}): Promise<StorageNow & { photoMonths: Map<string, number> }> {
	const [dbRow] = (await db.execute<{ n: string }>(sql`select pg_database_size(current_database())::text as n`)).rows;
	const docs = (await db.execute<{ category: string; count: number; bytes: string }>(sql`
		select category, count(*)::int as count, coalesce(sum(size), 0)::text as bytes from document where purged_at is null group by category order by category`)).rows;
	const photos = await measurePhotos();
	const backups = await listBackupsRaw();
	let offsite: StorageNow['offsite'] = { configured: config.s3.configured, count: 0, bytes: 0, countedAt: null, inR2: offsiteInR2() };
	if (config.s3.configured) {
		if (opts.listOffsite) {
			try {
				offsite = { ...offsite, ...(await measureOffsite()), countedAt: new Date().toISOString() };
			} catch (e) {
				console.error('[storage] could not list the off-site bucket:', (e as Error).message);
			}
		} else {
			const last = await latestStat();
			if (last?.values?.now?.offsite?.countedAt) offsite = { ...last.values.now.offsite, configured: true, inR2: offsiteInR2() };
		}
	}
	const byCategory = docs.map((d) => ({ category: d.category, count: d.count, bytes: Number(d.bytes) }));
	return {
		at: new Date().toISOString(),
		backend: config.filesStorage,
		databaseBytes: Number(dbRow?.n ?? 0),
		documents: { count: byCategory.reduce((n, c) => n + c.count, 0), bytes: byCategory.reduce((n, c) => n + c.bytes, 0), byCategory },
		photos: { count: photos.count, bytes: photos.bytes },
		localBackups: { count: backups.length, bytes: backups.reduce((n, b) => n + b.databaseBytes + b.photosBytes + b.filesBytes, 0) },
		offsite,
		disks: await measureDisks(),
		photoMonths: photos.byMonth
	};
}

/** The last `count` months, oldest first, as YYYY-MM. */
export function lastMonths(now: Date, count = MONTHS): string[] {
	const out: string[] = [];
	for (let i = count - 1; i >= 0; i--) {
		const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
		out.push(d.toISOString().slice(0, 7));
	}
	return out;
}

export interface GrowthMonth {
	month: string;
	documents: number;
	photos: number;
	/** Change in local backups from the month before, from the nightly numbers; null when they are missing. */
	backups: number | null;
	total: number;
}

/** Per category: bytes added in the last 30 days, and the usual 30 days (the average of the 150 days before). */
export interface CategoryPace {
	category: string;
	recent: number;
	usual: number;
}

async function categoryPace(at: Date): Promise<CategoryPace[]> {
	const rows = (await db.execute<{ category: string; recent: string; before: string }>(sql`
		select category,
			coalesce(sum(size) filter (where created_at >= ${at.toISOString()}::timestamptz - interval '30 days'), 0)::text as recent,
			coalesce(sum(size) filter (where created_at < ${at.toISOString()}::timestamptz - interval '30 days'), 0)::text as before
		from document where created_at >= ${at.toISOString()}::timestamptz - interval '180 days' group by category`)).rows;
	return rows.map((r) => ({ category: r.category, recent: Number(r.recent), usual: Number(r.before) / 5 }));
}

async function growth(now: Date, photoMonths: Map<string, number>): Promise<{ months: GrowthMonth[]; pace: CategoryPace[] }> {
	const months = lastMonths(now);
	const first = `${months[0]}-01`;
	const docRows = (await db.execute<{ month: string; bytes: string }>(sql`
		select to_char(created_at at time zone 'UTC', 'YYYY-MM') as month, coalesce(sum(size), 0)::text as bytes
		from document where created_at >= ${first}::date group by 1`)).rows;
	const docMonths = new Map(docRows.map((r) => [r.month, Number(r.bytes)]));
	// Local backups at the end of each month (the last nightly row in it), and the month before the first.
	const ends = (await db.execute<{ month: string; bytes: string | null }>(sql`
		select distinct on (to_char(day, 'YYYY-MM')) to_char(day, 'YYYY-MM') as month, (values->'now'->'localBackups'->>'bytes') as bytes
		from storage_stat where day >= (${first}::date - interval '1 month') order by to_char(day, 'YYYY-MM'), day desc`)).rows;
	const endOf = new Map(ends.filter((e) => e.bytes !== null).map((e) => [e.month, Number(e.bytes)]));
	const prev = (m: string) => {
		const [y, mo] = m.split('-').map(Number);
		return new Date(Date.UTC(y, mo - 2, 1)).toISOString().slice(0, 7);
	};
	const out = months.map((month) => {
		const documents = docMonths.get(month) ?? 0;
		const photos = photoMonths.get(month) ?? 0;
		const a = endOf.get(month);
		const b = endOf.get(prev(month));
		const backups = a !== undefined && b !== undefined ? a - b : null;
		return { month, documents, photos, backups, total: documents + photos + Math.max(0, backups ?? 0) };
	});
	return { months: out, pace: await categoryPace(now) };
}

/** The bytes that are, or would be, in R2: documents and photos, plus off-site copies when that bucket is R2. */
function r2Bytes(now: StorageNow) {
	return now.documents.bytes + now.photos.bytes + (now.offsite.inR2 ? now.offsite.bytes : 0);
}

export function storageWarnings(now: StorageNow, months: GrowthMonth[], pace: CategoryPace[]): StorageWarning[] {
	const out: StorageWarning[] = [];
	for (const d of now.disks) {
		if (!d.total || d.used / d.total <= DISK_FULL) continue;
		const pct = Math.round((d.used / d.total) * 100);
		const what = `The server disk (${d.label.toLowerCase()}) is ${pct}% full.`;
		if (now.localBackups.bytes > d.used / 2) out.push({ kind: 'disk', text: `${what} Delete old local backups, or keep them fewer days (BACKUP_RETENTION_DAYS).` });
		else if (now.backend === 'local') out.push({ kind: 'disk', text: `${what} Move files to R2 (docs/DEPLOY.md, Documents and photos in R2).` });
		else out.push({ kind: 'disk', text: `${what} Give the server more disk space.` });
	}
	// One category growing much faster than usual.
	for (const c of pace) {
		if (c.recent >= CATEGORY_MIN_BYTES && c.recent > CATEGORY_JUMP * Math.max(c.usual, 1)) {
			out.push({ kind: 'category', text: `Documents filed as ${c.category} grew ${bytesText(c.recent)} in the last 30 days, much faster than usual (about ${bytesText(c.usual)} in a usual 30 days). Check for very large or repeated uploads.` });
		}
	}
	const est = r2Estimate(r2Bytes(now), monthlyGrowth(months.map((m) => m.documents + m.photos)));
	if (now.backend === 'r2' || now.offsite.inR2) {
		if (est.month.overFree) out.push({ kind: 'r2', text: `R2 storage is past the free ${R2_PRICING.freeGBMonth} GB-month: about ${dollarsText(est.month.dollars)} this month and ${dollarsText(est.yearDollars)} over a year. Delete documents that are no longer needed if the cost matters.` });
		else if (est.leavesFreeTier) out.push({ kind: 'r2', text: `At this rate R2 storage passes the free ${R2_PRICING.freeGBMonth} GB-month within a year. After that it costs ${rateText(R2_PRICING.dollarsPerGBMonth)} per GB-month; nothing needs doing yet.` });
	}
	return out;
}

/** The nightly job: measures everything (the off-site bucket too) and keeps today's row. */
export async function recordStorageStats(at = new Date()) {
	const now = await measureNow({ listOffsite: true });
	const { photoMonths, ...plain } = now;
	const g = await growth(at, photoMonths);
	const warnings = storageWarnings(plain, g.months, g.pace);
	const values: StoredValues = { now: plain, warnings };
	const day = today();
	await db.execute(sql`insert into storage_stat (day, values) values (${day}::date, ${JSON.stringify(values)}::jsonb)
		on conflict (day) do update set values = excluded.values, created_at = now()`);
	return { day, ...values };
}

/** How many storage warnings the last nightly count found (the Settings badge). */
export async function storageWarningCount(): Promise<number> {
	const last = await latestStat();
	return last?.values?.warnings?.length ?? 0;
}

async function r2Operations() {
	const [row] = (await db.execute<{ value: { month?: string; a?: number; b?: number } }>(sql`select value from setting where key = 'r2_ops'`)).rows;
	const month = new Date().toISOString().slice(0, 7);
	if (!row || row.value.month !== month) return { month, classA: 0, classB: 0 };
	return { month, classA: Number(row.value.a ?? 0), classB: Number(row.value.b ?? 0) };
}

/** Everything Settings, Storage shows. */
export async function storagePage(actor: Actor | null) {
	requireAny(actor, 'admin.settings');
	const at = new Date();
	const measured = await measureNow();
	const { photoMonths, ...now } = measured;
	const g = await growth(at, photoMonths);
	const monthlyFiles = g.months.map((m) => m.documents + m.photos);
	const monthlyAll = g.months.map((m) => m.total);
	const r2 = r2Estimate(r2Bytes(now), monthlyGrowth(monthlyFiles));
	const last = await latestStat();
	return {
		now,
		growth: g.months,
		projection: { text: projectionText(monthlyAll), bytesPerYear: yearlyProjection(monthlyAll) },
		r2: {
			usingR2: now.backend === 'r2' || now.offsite.inR2,
			bytes: r2Bytes(now),
			estimate: r2,
			pricing: R2_PRICING,
			operations: now.backend === 'r2' ? await r2Operations() : null
		},
		warnings: storageWarnings(now, g.months, g.pace),
		lastNightly: last?.day ?? null
	};
}
