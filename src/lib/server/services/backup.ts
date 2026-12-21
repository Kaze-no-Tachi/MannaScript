/**
 * Backups: pg_dump of the database plus a tar.gz of the photos, written to the backup volume,
 * kept for BACKUP_RETENTION_DAYS, optionally copied to S3-compatible storage.
 *
 * Restore runs as the app's limited database user, which cannot drop tables. It replaces the data
 * in every table inside one transaction. The audit log is the exception: rows from the backup that
 * are missing are added back, and rows written since the backup stay, so the trail covers the restore too.
 */
import { error } from '@sveltejs/kit';
import { sql } from 'drizzle-orm';
import { spawn } from 'node:child_process';
import { createReadStream, createWriteStream } from 'node:fs';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { mkdir, readdir, rename, rm, stat, writeFile, mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { db } from '../db';
import { audit } from '../audit';
import { requireAny, systemActor, type Actor } from '../actor';
import { config } from '../config';

const NAME = /^mannascript-(\d{8}-\d{6})(-[a-z-]+)?$/;

function run(cmd: string, args: string[], opts: { stdoutFile?: string; env?: NodeJS.ProcessEnv } = {}): Promise<string> {
	return new Promise((resolve, reject) => {
		const p = spawn(cmd, args, { env: { ...process.env, ...opts.env }, stdio: ['ignore', 'pipe', 'pipe'] });
		let out = '';
		let err = '';
		const chunks: Buffer[] = [];
		p.stdout.on('data', (b: Buffer) => (opts.stdoutFile ? chunks.push(b) : (out += b)));
		p.stderr.on('data', (b) => (err += b));
		p.on('error', reject);
		p.on('close', async (code) => {
			if (code !== 0) return reject(new Error(`${cmd} failed (${code}): ${err.slice(0, 2000)}`));
			if (opts.stdoutFile) await writeFile(opts.stdoutFile, Buffer.concat(chunks));
			resolve(out);
		});
	});
}

function stamp(d = new Date()) {
	const p = (n: number) => String(n).padStart(2, '0');
	return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}-${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())}`;
}

export interface BackupInfo {
	name: string;
	createdAt: string;
	kind: string;
	databaseBytes: number;
	photosBytes: number;
}

export async function listBackupsRaw(): Promise<BackupInfo[]> {
	await mkdir(config.backupDir, { recursive: true });
	const files = await readdir(config.backupDir);
	const out: BackupInfo[] = [];
	for (const f of files) {
		if (!f.endsWith('.dump')) continue;
		const name = f.slice(0, -'.dump'.length);
		const m = NAME.exec(name);
		if (!m) continue;
		const s = m[1];
		const createdAt = `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T${s.slice(9, 11)}:${s.slice(11, 13)}:${s.slice(13, 15)}Z`;
		const dbStat = await stat(path.join(config.backupDir, f));
		let photosBytes = 0;
		try {
			photosBytes = (await stat(path.join(config.backupDir, `${name}-photos.tar.gz`))).size;
		} catch {
			/* no photos archive */
		}
		out.push({ name, createdAt, kind: m[2]?.slice(1) ?? 'scheduled', databaseBytes: dbStat.size, photosBytes });
	}
	return out.sort((a, b) => b.name.localeCompare(a.name));
}

export async function listBackups(actor: Actor | null) {
	requireAny(actor, 'admin.settings');
	return { backups: await listBackupsRaw(), retentionDays: config.backupRetentionDays, offsite: config.s3.configured, offsiteStatus: await offsiteStatus() };
}

/** Makes a backup now. kind: scheduled | manual | pre-restore */
export async function createBackup(kind: 'scheduled' | 'manual' | 'pre-restore' = 'manual', actor: Actor | null = null) {
	await mkdir(config.backupDir, { recursive: true });
	await mkdir(config.photosDir, { recursive: true });
	const name = `mannascript-${stamp()}${kind === 'scheduled' ? '' : '-' + kind}`;
	const dump = path.join(config.backupDir, `${name}.dump`);
	const photos = path.join(config.backupDir, `${name}-photos.tar.gz`);
	await run(config.pgDumpBin, ['--format=custom', '--no-owner', '--no-privileges', '--exclude-schema=pgboss', `--file=${dump}.partial`, `--dbname=${config.databaseUrl}`]);
	await run('tar', ['-czf', `${photos}.partial`, '-C', config.photosDir, '.']);
	await rename(`${dump}.partial`, dump);
	await rename(`${photos}.partial`, photos);
	let uploaded = false;
	let offsite: { encrypted: boolean; bytes: number } | null = null;
	let offsiteError: string | null = null;
	if (config.s3.configured) {
		if (!validRecipient(config.s3.ageRecipient)) {
			// Never send an unencrypted copy of the church book to someone else's storage.
			offsiteError = 'no_age_recipient';
			console.error('[backup] off-site copy refused: set BACKUP_AGE_RECIPIENT to an age public key (age1...).');
		} else {
			try {
				offsite = { encrypted: true, bytes: await uploadOffsite([dump, photos], config.s3.ageRecipient) };
				uploaded = true;
			} catch (e) {
				offsiteError = 'upload_failed';
				console.error('[backup] off-site copy failed:', (e as Error).message);
			}
		}
	}
	const removed = await pruneBackups();
	await audit(db, actor ?? { userId: 'system', name: 'Nightly backup', ip: null }, { action: 'backup', entity: 'backup', entityId: name, meta: { kind, uploaded, removed, ...(offsite ?? {}), ...(offsiteError ? { offsiteError } : {}) } });
	return { name, uploaded, removed, offsiteError };
}

export const validRecipient = (r: string) => /^age1[02-9ac-hj-np-z]{58}$/.test(r);

/** Encrypts a file to the age recipient, streaming, next to the original as <file>.age. */
export async function encryptFile(file: string, recipient: string) {
	const { Encrypter } = await import('age-encryption');
	const e = new Encrypter();
	e.addRecipient(recipient);
	const out = `${file}.age`;
	const input = Readable.toWeb(createReadStream(file)) as unknown as ReadableStream<Uint8Array>;
	const encrypted = await e.encrypt(input);
	await pipeline(Readable.fromWeb(encrypted as unknown as import('node:stream/web').ReadableStream), createWriteStream(out));
	return out;
}

/** Encrypts each file and uploads the encrypted copy. Returns the bytes uploaded. */
async function uploadOffsite(files: string[], recipient: string) {
	const { S3Client } = await import('@aws-sdk/client-s3');
	const { Upload } = await import('@aws-sdk/lib-storage');
	const client = new S3Client({
		region: config.s3.region,
		endpoint: config.s3.endpoint || undefined,
		forcePathStyle: Boolean(config.s3.endpoint),
		credentials: { accessKeyId: config.s3.accessKeyId, secretAccessKey: config.s3.secretAccessKey },
		// Plain uploads that every S3-compatible store accepts (R2, B2, MinIO).
		requestChecksumCalculation: 'WHEN_REQUIRED',
		responseChecksumValidation: 'WHEN_REQUIRED'
	});
	let bytes = 0;
	for (const f of files) {
		const enc = await encryptFile(f, recipient);
		try {
			bytes += (await stat(enc)).size;
			await new Upload({ client, params: { Bucket: config.s3.bucket, Key: config.s3.prefix + path.basename(enc), Body: createReadStream(enc) } }).done();
		} finally {
			await rm(enc, { force: true });
		}
	}
	return bytes;
}

/** For Settings > Backups and the warning: the last off-site copy, and whether there is a problem. */
export async function offsiteStatus() {
	if (!config.s3.configured) return { configured: false as const };
	const [good] = (await db.execute<{ at: string; meta: Record<string, unknown> }>(sql`
		select at, meta from audit_log where action = 'backup' and (meta->>'uploaded')::boolean order by id desc limit 1`)).rows;
	const [last] = (await db.execute<{ at: string; meta: Record<string, unknown> }>(sql`select at, meta from audit_log where action = 'backup' order by id desc limit 1`)).rows;
	const recipientSet = validRecipient(config.s3.ageRecipient);
	const lastGood = good ? { at: new Date(good.at).toISOString(), bytes: Number(good.meta.bytes ?? 0) || null, encrypted: good.meta.encrypted === true } : null;
	const stale = !lastGood || Date.now() - Date.parse(lastGood.at) > 48 * 3600_000;
	const lastFailed = last && !(last.meta.uploaded === true);
	return {
		configured: true as const,
		recipientSet,
		lastGood,
		lastError: lastFailed ? String(last.meta.offsiteError ?? 'upload_failed') : null,
		problem: !recipientSet || stale || Boolean(lastFailed)
	};
}

/** Deletes backups older than the retention period. Always keeps the newest one. */
export async function pruneBackups(now = Date.now()) {
	const all = await listBackupsRaw();
	const cutoff = now - config.backupRetentionDays * 86_400_000;
	const removed: string[] = [];
	for (const b of all.slice(1)) {
		if (Date.parse(b.createdAt) < cutoff) {
			await rm(path.join(config.backupDir, `${b.name}.dump`), { force: true });
			await rm(path.join(config.backupDir, `${b.name}-photos.tar.gz`), { force: true });
			removed.push(b.name);
		}
	}
	return removed;
}

export async function backupNow(actor: Actor | null) {
	const a = requireAny(actor, 'admin.settings');
	return createBackup('manual', a);
}

/** Public tables in an order where every table comes after the tables it references. */
async function tablesInDependencyOrder(): Promise<string[]> {
	const tables = (await db.execute<{ t: string }>(sql`select tablename as t from pg_tables where schemaname = 'public'`)).rows.map((r) => r.t);
	const deps = (await db.execute<{ child: string; parent: string }>(sql`
		select c.relname as child, p.relname as parent from pg_constraint k
		join pg_class c on c.oid = k.conrelid join pg_class p on p.oid = k.confrelid
		join pg_namespace n on n.oid = c.relnamespace
		where k.contype = 'f' and n.nspname = 'public' and c.relname <> p.relname`)).rows;
	const out: string[] = [];
	const seen = new Set<string>();
	const visit = (t: string) => {
		if (seen.has(t)) return;
		seen.add(t);
		for (const d of deps.filter((x) => x.child === t)) visit(d.parent);
		out.push(t);
	};
	for (const t of tables.sort()) visit(t);
	return out;
}

const qi = (t: string) => `"${t.replace(/"/g, '""')}"`;

export async function restoreBackupRaw(name: string, actor: Actor | null) {
	if (!NAME.test(name)) error(400, 'Unknown backup.');
	const dump = path.join(config.backupDir, `${name}.dump`);
	const photos = path.join(config.backupDir, `${name}-photos.tar.gz`);
	try {
		await stat(dump);
	} catch {
		error(404, 'That backup is not on the backup volume.');
	}
	const safety = await createBackup('pre-restore', actor);

	const tables = (await tablesInDependencyOrder()).filter((t) => t !== 'audit_log');
	const work = await mkdtemp(path.join(config.backupDir, '.restore-'));
	try {
		const parts: string[] = ['SET client_min_messages = warning;'];
		for (const t of [...tables].reverse()) parts.push(`DELETE FROM public.${qi(t)};`);
		for (const t of tables) {
			parts.push(await run(config.pgRestoreBin, ['--data-only', '--no-owner', '--no-privileges', '--schema=public', `--table=${t}`, '--file=-', dump]));
		}
		// Audit log: add back what the backup has, keep everything written since.
		const auditData = await run(config.pgRestoreBin, ['--data-only', '--no-owner', '--schema=public', '--table=audit_log', '--file=-', dump]);
		parts.push('CREATE TEMP TABLE audit_restore (LIKE public.audit_log);');
		parts.push(auditData.replace(/COPY public\.audit_log /g, 'COPY pg_temp.audit_restore ').replace(/SELECT pg_catalog\.setval[^\n]*\n/g, ''));
		parts.push(`
SET search_path = public, pg_temp;
CREATE TEMP TABLE audit_missing AS
	SELECT r.* FROM pg_temp.audit_restore r
	WHERE NOT EXISTS (SELECT 1 FROM public.audit_log x WHERE x.at = r.at AND x.action = r.action AND x.entity = r.entity
		AND x.entity_id IS NOT DISTINCT FROM r.entity_id AND x.user_id IS NOT DISTINCT FROM r.user_id);
INSERT INTO public.audit_log (id, at, user_id, user_name, action, entity, entity_id, before, after, meta, ip)
	SELECT m.id, m.at, m.user_id, m.user_name, m.action, m.entity, m.entity_id, m.before, m.after, m.meta, m.ip
	FROM pg_temp.audit_missing m WHERE NOT EXISTS (SELECT 1 FROM public.audit_log x WHERE x.id = m.id) ORDER BY m.id;
SELECT setval('public.audit_log_id_seq', GREATEST((SELECT coalesce(max(id), 1) FROM public.audit_log), 1));
INSERT INTO public.audit_log (at, user_id, user_name, action, entity, entity_id, before, after, meta, ip)
	SELECT m.at, m.user_id, m.user_name, m.action, m.entity, m.entity_id, m.before, m.after, m.meta, m.ip
	FROM pg_temp.audit_missing m WHERE EXISTS (SELECT 1 FROM public.audit_log x WHERE x.id = m.id AND NOT (x.at = m.at AND x.action = m.action)) ORDER BY m.id;
DELETE FROM public.session;
`);
		const script = path.join(work, 'restore.sql');
		await writeFile(script, parts.join('\n'));
		await run('psql', ['-X', '-q', '-v', 'ON_ERROR_STOP=1', '--single-transaction', `--dbname=${config.databaseUrl}`, '-f', script]);

		// Photos: unpack beside the live folder, then swap the files in.
		let photoCount = 0;
		try {
			await stat(photos);
			const unpack = path.join(work, 'photos');
			await mkdir(unpack, { recursive: true });
			await run('tar', ['-xzf', photos, '-C', unpack]);
			await mkdir(config.photosDir, { recursive: true });
			for (const f of await readdir(config.photosDir)) await rm(path.join(config.photosDir, f), { force: true, recursive: true });
			for (const f of await readdir(unpack)) {
				await rename(path.join(unpack, f), path.join(config.photosDir, f));
				photoCount++;
			}
		} catch (e) {
			if ((e as NodeJS.ErrnoException).code !== 'ENOENT') throw e;
		}
		await audit(db, actor ?? systemActor(), { action: 'restore', entity: 'backup', entityId: name, meta: { safetyBackup: safety.name, photos: photoCount } });
		return { restored: name, safetyBackup: safety.name };
	} finally {
		await rm(work, { recursive: true, force: true });
	}
}

export async function restoreBackup(actor: Actor | null, name: string) {
	const a = requireAny(actor, 'admin.settings');
	return restoreBackupRaw(name, a);
}

/**
 * Once a day while the off-site copy has a problem (no key, failing, or the last good copy more than
 * two days old), email every active administrator, if email is set up. Returns how many were emailed.
 */
export async function backupWarningMail(now = new Date()) {
	const s = await offsiteStatus();
	if (!s.configured || !s.problem) return { sent: 0, reason: 'no_problem' as const };
	const { resolveMailConfig } = await import('../mail');
	const { sendEmail } = await import('../email/send');
	if (!(await resolveMailConfig())) return { sent: 0, reason: 'no_email' as const };
	const day = now.toISOString().slice(0, 10);
	const [row] = (await db.execute<{ value: { sentOn?: string } }>(sql`select value from setting where key = 'backup_warning'`)).rows;
	if (row?.value?.sentOn === day) return { sent: 0, reason: 'already_sent' as const };
	const admins = await settingsAdmins();
	const why = !s.recipientSet
		? 'Off-site copies are not being made because no encryption key is set (BACKUP_AGE_RECIPIENT).'
		: s.lastGood
			? `The last good off-site copy was made ${s.lastGood.at.slice(0, 16).replace('T', ' ')} UTC.`
			: 'No backup has reached off-site storage yet.';
	let sent = 0;
	for (const a of admins) {
		const r = await sendEmail({ key: 'backup_offsite', to: a.email, recipient: `user:${a.id}`, params: { name: a.name, why } });
		if (r.ok) sent++;
	}
	await db.execute(sql`insert into setting (key, value) values ('backup_warning', ${JSON.stringify({ sentOn: day })}::jsonb) on conflict (key) do update set value = excluded.value, updated_at = now()`);
	return { sent, reason: 'sent' as const };
}

/** Active users who can change settings: they get the backup and sign-in emails. */
export async function settingsAdmins() {
	return (
		await db.execute<{ id: string; email: string; name: string }>(sql`
		select distinct u.id, u.email, u.name from "user" u join user_role ur on ur.user_id = u.id join role r on r.id = ur.role_id
		where u.active and u.deleted_at is null and 'admin.settings' = any(r.permissions)`)
	).rows;
}

/** The nightly backup failed: tell every administrator, if email is set up. */
export async function backupFailedMail(problem: string, now = new Date()) {
	const { sendEmail } = await import('../email/send');
	const { when } = await import('../email/define');
	let sent = 0;
	for (const a of await settingsAdmins()) {
		const r = await sendEmail({ key: 'backup_failed', to: a.email, recipient: `user:${a.id}`, params: { name: a.name, error: problem.slice(0, 300), when: when(now, config.timeZone) } });
		if (r.ok) sent++;
	}
	return { sent };
}
