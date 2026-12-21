/**
 * Backups: pg_dump of the database plus a tar.gz of the photos volume and, with the local storage
 * backend, a tar.gz of the files volume (documents), written to the backup volume, kept for
 * BACKUP_RETENTION_DAYS, optionally copied to S3-compatible storage. With the R2 backend the documents and
 * photos live in R2, which has no undo: each night new and changed objects are copied, encrypted, to the
 * off-site bucket under files/ (copyFilesOffsite).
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
import { sha256, storage, type StorageBackend } from '../storage';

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
	filesBytes: number;
}

async function sizeOf(file: string) {
	try {
		return (await stat(file)).size;
	} catch {
		return 0;
	}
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
		const photosBytes = await sizeOf(path.join(config.backupDir, `${name}-photos.tar.gz`));
		const filesBytes = await sizeOf(path.join(config.backupDir, `${name}-files.tar.gz`));
		out.push({ name, createdAt, kind: m[2]?.slice(1) ?? 'scheduled', databaseBytes: dbStat.size, photosBytes, filesBytes });
	}
	return out.sort((a, b) => b.name.localeCompare(a.name));
}

export async function listBackups(actor: Actor | null) {
	requireAny(actor, 'admin.settings');
	return {
		backups: await listBackupsRaw(),
		retentionDays: config.backupRetentionDays,
		offsite: config.s3.configured,
		offsiteStatus: await offsiteStatus(),
		filesStorage: config.filesStorage,
		filesOffsite: config.filesStorage === 'r2' ? ((await readFilesManifest()).lastRun ?? null) : null
	};
}

/** Makes a backup now. kind: scheduled | manual | pre-restore */
export async function createBackup(kind: 'scheduled' | 'manual' | 'pre-restore' | 'pre-go-live' = 'manual', actor: Actor | null = null) {
	await mkdir(config.backupDir, { recursive: true });
	await mkdir(config.photosDir, { recursive: true });
	const name = `mannascript-${stamp()}${kind === 'scheduled' ? '' : '-' + kind}`;
	const dump = path.join(config.backupDir, `${name}.dump`);
	const photos = path.join(config.backupDir, `${name}-photos.tar.gz`);
	await run(config.pgDumpBin, ['--format=custom', '--no-owner', '--no-privileges', '--exclude-schema=pgboss', `--file=${dump}.partial`, `--dbname=${config.databaseUrl}`]);
	await run('tar', ['-czf', `${photos}.partial`, '-C', config.photosDir, '.']);
	await rename(`${dump}.partial`, dump);
	await rename(`${photos}.partial`, photos);
	const archives = [dump, photos];
	// Documents on the files volume (local backend). With R2 they are copied off-site object by object instead.
	if (config.filesStorage === 'local') {
		const files = path.join(config.backupDir, `${name}-files.tar.gz`);
		await mkdir(config.filesDir, { recursive: true });
		await run('tar', ['-czf', `${files}.partial`, '-C', config.filesDir, '.']);
		await rename(`${files}.partial`, files);
		archives.push(files);
	}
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
				offsite = { encrypted: true, bytes: await uploadOffsite(archives, config.s3.ageRecipient) };
				uploaded = true;
			} catch (e) {
				offsiteError = 'upload_failed';
				console.error('[backup] off-site copy failed:', (e as Error).message);
			}
		}
	}
	let filesCopy: FilesCopyRun | null = null;
	if (config.filesStorage === 'r2' && config.s3.configured && validRecipient(config.s3.ageRecipient)) {
		try {
			filesCopy = await copyFilesOffsite();
		} catch (e) {
			console.error('[backup] off-site copy of files failed:', (e as Error).message);
			filesCopy = await recordFilesCopyError((e as Error).message);
		}
	}
	const removed = await pruneBackups();
	await audit(db, actor ?? { userId: 'system', name: 'Nightly backup', ip: null }, { action: 'backup', entity: 'backup', entityId: name, meta: { kind, uploaded, removed, ...(offsite ?? {}), ...(offsiteError ? { offsiteError } : {}), ...(filesCopy ? { filesCopy: { copied: filesCopy.copied, objects: filesCopy.objects, error: filesCopy.error ?? null } } : {}) } });
	return { name, uploaded, removed, offsiteError, filesCopy };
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

/** The S3 client for the off-site backup bucket. */
async function offsiteClient() {
	const { S3Client } = await import('@aws-sdk/client-s3');
	return new S3Client({
		region: config.s3.region,
		endpoint: config.s3.endpoint || undefined,
		forcePathStyle: Boolean(config.s3.endpoint),
		credentials: { accessKeyId: config.s3.accessKeyId, secretAccessKey: config.s3.secretAccessKey },
		// Plain uploads that every S3-compatible store accepts (R2, B2, MinIO).
		requestChecksumCalculation: 'WHEN_REQUIRED',
		responseChecksumValidation: 'WHEN_REQUIRED'
	});
}

/** Encrypts each file and uploads the encrypted copy. Returns the bytes uploaded. */
async function uploadOffsite(files: string[], recipient: string) {
	const { Upload } = await import('@aws-sdk/lib-storage');
	const client = await offsiteClient();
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
			await rm(path.join(config.backupDir, `${b.name}-files.tar.gz`), { force: true });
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
	const filesArchive = path.join(config.backupDir, `${name}-files.tar.gz`);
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

		// Photos: unpacked inside the photos volume first, then swapped in.
		const photoCount = (await sizeOf(photos)) > 0 ? await swapIn(photos, config.photosDir) : 0;
		// Documents (local backend): the same, for the files volume. A backup made before documents has none.
		const fileCount = config.filesStorage === 'local' && (await sizeOf(filesArchive)) > 0 ? await restoreFilesArchive(name) : 0;
		await audit(db, actor ?? systemActor(), { action: 'restore', entity: 'backup', entityId: name, meta: { safetyBackup: safety.name, photos: photoCount, files: fileCount } });
		return { restored: name, safetyBackup: safety.name };
	} finally {
		await rm(work, { recursive: true, force: true });
	}
}

/**
 * Puts the files volume back as it was in a backup's documents archive (local backend). Unpacks beside it
 * first, then swaps the contents in. Returns how many top-level entries were restored.
 */
export async function restoreFilesArchive(name: string) {
	if (!NAME.test(name)) error(400, 'Unknown backup.');
	return swapIn(path.join(config.backupDir, `${name}-files.tar.gz`), config.filesDir);
}

/**
 * Replaces a folder's contents with an archive's. The archive is unpacked in a folder inside the target,
 * so the moves stay on one volume (the backups, photos and files volumes are separate filesystems, where
 * a rename between them fails), and a broken archive leaves the folder as it was.
 */
async function swapIn(archive: string, target: string) {
	await mkdir(target, { recursive: true });
	const work = await mkdtemp(path.join(target, '.restore-'));
	const workName = path.basename(work);
	try {
		await run('tar', ['-xzf', archive, '-C', work]);
		for (const f of await readdir(target)) if (f !== workName) await rm(path.join(target, f), { force: true, recursive: true });
		let n = 0;
		for (const f of await readdir(work)) {
			await rename(path.join(work, f), path.join(target, f));
			n++;
		}
		return n;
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

// ---------------------------------------------------------------------------
// Off-site copy of the files in R2
// ---------------------------------------------------------------------------

/** How long a copy is kept after its file left R2 (the document purge, or a mistake someone has time to notice). */
export const FILES_OFFSITE_GRACE_DAYS = 30;

export interface FilesCopyRun {
	at: string;
	copied: number;
	copiedBytes: number;
	unchanged: number;
	removed: number;
	/** Objects with a copy off-site, and their size before encryption. */
	objects: number;
	bytes: number;
	error?: string;
}

interface FilesManifest {
	/** What is off-site, by storage key: the change tag and hash it was copied with, and when it left R2. */
	objects: Record<string, { tag: string; sha256: string; size: number; missingSince?: string }>;
	lastRun?: FilesCopyRun;
}

export async function readFilesManifest(): Promise<FilesManifest> {
	const [row] = (await db.execute<{ value: FilesManifest }>(sql`select value from setting where key = 'files_offsite'`)).rows;
	return { objects: row?.value?.objects ?? {}, lastRun: row?.value?.lastRun };
}

async function saveFilesManifest(m: FilesManifest) {
	await db.execute(sql`insert into setting (key, value) values ('files_offsite', ${JSON.stringify(m)}::jsonb) on conflict (key) do update set value = excluded.value, updated_at = now()`);
}

async function recordFilesCopyError(message: string): Promise<FilesCopyRun> {
	const m = await readFilesManifest();
	const last = m.lastRun;
	m.lastRun = { at: new Date().toISOString(), copied: 0, copiedBytes: 0, unchanged: 0, removed: 0, objects: last?.objects ?? 0, bytes: last?.bytes ?? 0, error: message.slice(0, 300) };
	await saveFilesManifest(m);
	return m.lastRun;
}

/**
 * Copies new and changed documents and photos from R2 to the off-site bucket under <prefix>files/, each
 * encrypted with age to BACKUP_AGE_RECIPIENT. A file whose change tag is unchanged and whose copy is still
 * in the bucket is skipped without reading it; a changed tag is read and hashed, and copied only when the
 * hash differs. A copy that went missing (a lifecycle rule, say) is made again. A copy is deleted
 * FILES_OFFSITE_GRACE_DAYS after its file left R2.
 */
export async function copyFilesOffsite(now = new Date(), src: StorageBackend = storage()): Promise<FilesCopyRun> {
	if (!config.s3.configured) throw new Error('No off-site bucket is set.');
	if (!validRecipient(config.s3.ageRecipient)) throw new Error('No age public key is set (BACKUP_AGE_RECIPIENT).');
	const { PutObjectCommand, DeleteObjectCommand, ListObjectsV2Command } = await import('@aws-sdk/client-s3');
	const { Encrypter } = await import('age-encryption');
	const client = await offsiteClient();
	const m = await readFilesManifest();
	const base = `${config.s3.prefix}files/`;
	const offsite = new Set<string>();
	let token: string | undefined;
	do {
		const r = await client.send(new ListObjectsV2Command({ Bucket: config.s3.bucket, Prefix: base, ContinuationToken: token }));
		for (const o of r.Contents ?? []) if (o.Key?.endsWith('.age')) offsite.add(o.Key.slice(base.length, -'.age'.length));
		token = r.IsTruncated ? r.NextContinuationToken : undefined;
	} while (token);
	const seen = new Set<string>();
	const run: FilesCopyRun = { at: now.toISOString(), copied: 0, copiedBytes: 0, unchanged: 0, removed: 0, objects: 0, bytes: 0 };
	for (const area of ['documents/', 'photos/']) {
		for await (const f of src.list(area)) {
			seen.add(f.key);
			const known = offsite.has(f.key) ? m.objects[f.key] : undefined;
			if (known && known.tag === f.tag && known.size === f.size) {
				delete known.missingSince;
				run.unchanged++;
				continue;
			}
			const bytes = await src.read(f.key);
			if (!bytes) continue;
			const hash = sha256(bytes);
			if (known && known.sha256 === hash) {
				m.objects[f.key] = { tag: f.tag, sha256: hash, size: bytes.length };
				run.unchanged++;
				continue;
			}
			const e = new Encrypter();
			e.addRecipient(config.s3.ageRecipient);
			const sealed = await e.encrypt(new Uint8Array(bytes));
			await client.send(new PutObjectCommand({ Bucket: config.s3.bucket, Key: `${base}${f.key}.age`, Body: sealed, ContentLength: sealed.length }));
			m.objects[f.key] = { tag: f.tag, sha256: hash, size: bytes.length };
			run.copied++;
			run.copiedBytes += sealed.length;
		}
	}
	for (const [key, o] of Object.entries(m.objects)) {
		if (seen.has(key)) continue;
		if (!o.missingSince) o.missingSince = now.toISOString();
		else if (now.getTime() - Date.parse(o.missingSince) > FILES_OFFSITE_GRACE_DAYS * 86_400_000) {
			await client.send(new DeleteObjectCommand({ Bucket: config.s3.bucket, Key: `${base}${key}.age` }));
			delete m.objects[key];
			run.removed++;
		}
	}
	const kept = Object.values(m.objects);
	run.objects = kept.length;
	run.bytes = kept.reduce((n, o) => n + o.size, 0);
	m.lastRun = run;
	await saveFilesManifest(m);
	return run;
}
