/**
 * The storage layer on both backends (local folders, and R2 through the S3 stand-in in the test stack),
 * the one-time photo move into R2, backups with documents, the nightly off-site copy of R2 files, and
 * Settings, Storage.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { S3Client, CreateBucketCommand, DeleteObjectCommand, GetObjectCommand, ListObjectsV2Command } from '@aws-sdk/client-s3';
import { Decrypter, generateX25519Identity, identityToRecipient } from 'age-encryption';
import { LocalStorage, sha256, newKey, type StorageBackend } from '../../src/lib/server/storage';
import { R2Storage } from '../../src/lib/server/storage-r2';
import { migrateFiles } from '../../scripts/files-migrate.mjs';
import { as, anon } from '../helpers/session';
import { q } from '../helpers/db';
import { makePerson } from '../helpers/fixtures';

const ENDPOINT = process.env.R2_TEST_ENDPOINT ?? '';
const s3 = ENDPOINT
	? new S3Client({ region: 'auto', endpoint: ENDPOINT, forcePathStyle: true, credentials: { accessKeyId: 'test', secretAccessKey: 'test' }, requestChecksumCalculation: 'WHEN_REQUIRED', responseChecksumValidation: 'WHEN_REQUIRED' })
	: null;

/** A new empty bucket on the S3 stand-in (it may take a moment to start with the stack). */
async function bucket(prefix: string) {
	const name = `${prefix}-${randomUUID().slice(0, 8)}`;
	for (let i = 0; ; i++) {
		try {
			await s3!.send(new CreateBucketCommand({ Bucket: name }));
			return name;
		} catch (e) {
			if (i > 60) throw e;
			await new Promise((r) => setTimeout(r, 500));
		}
	}
}

const r2For = (b: string) => new R2Storage({ accountId: '', accessKeyId: 'test', secretAccessKey: 'test', bucket: b, endpoint: ENDPOINT });

async function collect(s: StorageBackend, prefix: string) {
	const out = [];
	for await (const f of s.list(prefix)) out.push(f);
	return out;
}

async function streamText(body: ReadableStream<Uint8Array>) {
	return Buffer.from(await new Response(body).arrayBuffer()).toString();
}

/** What every backend must do the same way. */
function contract(name: string, make: () => Promise<StorageBackend>) {
	describe(`the ${name} backend`, () => {
		let s: StorageBackend;
		beforeAll(async () => {
			s = await make();
		});

		it('writes, reads, streams and sizes a file, with its SHA-256', async () => {
			const key = newKey('documents');
			const bytes = Buffer.from('A letter of transfer from Grace Baptist Church.');
			const put = await s.put(key, bytes, 'application/pdf');
			expect(put).toEqual({ key, size: bytes.length, sha256: sha256(bytes) });
			expect((await s.read(key))!.equals(bytes)).toBe(true);
			const open = await s.open(key);
			expect(open!.size).toBe(bytes.length);
			expect(await streamText(open!.body)).toBe(bytes.toString());
			expect(await s.stat(key)).toEqual({ size: bytes.length });
		});

		it('answers null for a file that is not there, and removing it twice is fine', async () => {
			const key = newKey('documents');
			expect(await s.read(key)).toBeNull();
			expect(await s.open(key)).toBeNull();
			expect(await s.stat(key)).toBeNull();
			await s.put(key, Buffer.from('x'), 'text/plain');
			await s.remove(key);
			await s.remove(key);
			expect(await s.read(key)).toBeNull();
		});

		it('lists by area, with sizes, dates and a change tag that moves when the file changes', async () => {
			const id = randomUUID();
			await s.put(`photos/${id}.jpg`, Buffer.from('full'), 'image/jpeg');
			await s.put(`photos/${id}_t.jpg`, Buffer.from('t'), 'image/jpeg');
			const before = (await collect(s, 'photos/')).filter((f) => f.key.includes(id));
			expect(before.map((f) => [f.key, f.size])).toEqual([
				[`photos/${id}.jpg`, 4],
				[`photos/${id}_t.jpg`, 1]
			]);
			expect(before[0].modifiedAt.getTime()).toBeGreaterThan(Date.now() - 600_000);
			expect((await collect(s, 'documents/')).some((f) => f.key.includes(id))).toBe(false);
			await new Promise((r) => setTimeout(r, 20));
			await s.put(`photos/${id}.jpg`, Buffer.from('changed'), 'image/jpeg');
			const after = (await collect(s, `photos/${id}.jpg`))[0];
			expect(after.tag).not.toBe(before[0].tag);
		});

		it('refuses keys it did not make', async () => {
			for (const bad of ['../etc/passwd', 'documents/../x', 'other/abc', 'documents/a/b', 'documents/', '/documents/x']) {
				await expect(s.put(bad, Buffer.from('x'), 'text/plain')).rejects.toThrow(/Bad storage key/);
			}
		});
	});
}

let localRoot = '';
contract('local', async () => {
	localRoot = await mkdtemp(path.join(tmpdir(), 'ms-storage-'));
	return new LocalStorage({ documents: path.join(localRoot, 'files', 'documents'), photos: path.join(localRoot, 'photos') });
});

describe.skipIf(!ENDPOINT)('R2 (through the S3 stand-in)', () => {
	contract('R2', async () => r2For(await bucket('ms-files')));

	it('stores the SHA-256 with each object and counts operations for the Storage page', async () => {
		await q(`delete from setting where key = 'r2_ops'`);
		const r2 = r2For(await bucket('ms-ops'));
		const key = newKey('documents');
		const bytes = Buffer.from('signed membership form');
		await r2.put(key, bytes, 'application/pdf');
		await r2.read(key);
		const head = await s3!.send(new GetObjectCommand({ Bucket: (r2 as unknown as { bucket: string }).bucket, Key: key }));
		expect(head.Metadata?.sha256).toBe(sha256(bytes));
		let ops: { a: number; b: number } | undefined;
		for (let i = 0; i < 50 && !(ops && ops.a >= 1 && ops.b >= 1); i++) {
			await new Promise((r) => setTimeout(r, 100));
			ops = (await q(`select value from setting where key = 'r2_ops'`))[0]?.value;
		}
		expect(ops).toMatchObject({ month: new Date().toISOString().slice(0, 7) });
		expect(ops!.a).toBeGreaterThanOrEqual(1);
		expect(ops!.b).toBeGreaterThanOrEqual(1);
	});

	it('files:migrate copies the photos volume and local documents into R2, checks each by hash, and can run again', async () => {
		const root = await mkdtemp(path.join(tmpdir(), 'ms-migrate-'));
		const photosDir = path.join(root, 'photos');
		const documentsDir = path.join(root, 'files', 'documents');
		await mkdir(path.join(photosDir, 'branding'), { recursive: true });
		await mkdir(documentsDir, { recursive: true });
		const id = randomUUID();
		await writeFile(path.join(photosDir, `${id}.jpg`), 'full photo bytes');
		await writeFile(path.join(photosDir, `${id}_t.jpg`), 'thumb');
		await writeFile(path.join(photosDir, 'branding', 'logo.png'), 'the church logo stays');
		await writeFile(path.join(photosDir, 'notes.txt'), 'not a photo');
		await writeFile(path.join(documentsDir, 'f2c1d1e4-doc'), 'a baptism certificate');
		const b = await bucket('ms-migrate');
		const r2 = { accessKeyId: 'test', secretAccessKey: 'test', bucket: b, endpoint: ENDPOINT };
		const lines: string[] = [];
		const first = await migrateFiles({ photosDir, documentsDir, r2, log: (s: string) => lines.push(s) });
		expect(first).toEqual({ total: 3, copied: 3, alreadyThere: 0, failed: [] });
		expect(lines[0]).toBe('3 file(s): 3 copied and checked, 0 already in R2, 0 failed.');
		const store = r2For(b);
		expect((await store.read(`photos/${id}.jpg`))!.toString()).toBe('full photo bytes');
		expect((await store.read(`photos/${id}_t.jpg`))!.toString()).toBe('thumb');
		expect((await store.read('documents/f2c1d1e4-doc'))!.toString()).toBe('a baptism certificate');
		expect((await collect(store, 'photos/')).length).toBe(2);
		// Again: nothing to copy, and nothing local was removed.
		expect(await migrateFiles({ photosDir, documentsDir, r2, log: () => {} })).toEqual({ total: 3, copied: 0, alreadyThere: 3, failed: [] });
		expect(await readFile(path.join(photosDir, `${id}.jpg`), 'utf8')).toBe('full photo bytes');
		// A file that changed since is copied again.
		await writeFile(path.join(photosDir, `${id}.jpg`), 'a newer photo');
		expect(await migrateFiles({ photosDir, documentsDir, r2, log: () => {} })).toMatchObject({ copied: 1, alreadyThere: 2 });
		await rm(root, { recursive: true, force: true });
	});

	describe('the nightly off-site copy of R2 files', () => {
		const saved: Record<string, string | undefined> = {};
		let identity = '';
		let offsite = '';
		let src: R2Storage;
		const KEYS = ['S3_ENDPOINT', 'S3_REGION', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY', 'S3_PREFIX', 'BACKUP_AGE_RECIPIENT'];
		beforeAll(async () => {
			for (const k of KEYS) saved[k] = process.env[k];
			offsite = await bucket('ms-offsite');
			identity = await generateX25519Identity();
			Object.assign(process.env, { S3_ENDPOINT: ENDPOINT, S3_REGION: 'auto', S3_BUCKET: offsite, S3_ACCESS_KEY_ID: 'test', S3_SECRET_ACCESS_KEY: 'test', S3_PREFIX: 'church/', BACKUP_AGE_RECIPIENT: await identityToRecipient(identity) });
			src = r2For(await bucket('ms-src'));
			src.countOps = false;
			await q(`delete from setting where key = 'files_offsite'`);
		});
		afterAll(() => {
			for (const [k, v] of Object.entries(saved)) {
				if (v === undefined) delete process.env[k];
				else process.env[k] = v;
			}
		});
		const copies = async () => (await s3!.send(new ListObjectsV2Command({ Bucket: offsite, Prefix: 'church/files/' }))).Contents?.map((o) => o.Key!).sort() ?? [];

		it('copies new files encrypted, skips unchanged ones, recopies changed or missing ones, and removes a copy 30 days after its file left', async () => {
			const { copyFilesOffsite } = await import('../../src/lib/server/services/backup');
			const doc = newKey('documents');
			const photo = `photos/${randomUUID()}.jpg`;
			await src.put(doc, Buffer.from('letter of transfer'), 'application/pdf');
			await src.put(photo, Buffer.from('photo bytes'), 'image/jpeg');

			const t0 = new Date('2026-12-01T03:00:00Z');
			expect(await copyFilesOffsite(t0, src)).toMatchObject({ copied: 2, unchanged: 0, removed: 0, objects: 2 });
			expect(await copies()).toEqual([`church/files/${doc}.age`, `church/files/${photo}.age`].sort());
			const sealed = await s3!.send(new GetObjectCommand({ Bucket: offsite, Key: `church/files/${doc}.age` }));
			const body = Buffer.from(await sealed.Body!.transformToByteArray());
			expect(body.subarray(0, 21).toString()).toBe('age-encryption.org/v1');
			const d = new Decrypter();
			d.addIdentity(identity);
			expect(Buffer.from(await d.decrypt(new Uint8Array(body))).toString()).toBe('letter of transfer');

			// Nothing changed: nothing read or copied.
			expect(await copyFilesOffsite(new Date('2026-12-02T03:00:00Z'), src)).toMatchObject({ copied: 0, unchanged: 2 });
			// A changed file, and a copy someone deleted from the bucket.
			await src.put(doc, Buffer.from('letter of transfer, signed'), 'application/pdf');
			await s3!.send(new DeleteObjectCommand({ Bucket: offsite, Key: `church/files/${photo}.age` }));
			expect(await copyFilesOffsite(new Date('2026-12-03T03:00:00Z'), src)).toMatchObject({ copied: 2, unchanged: 0 });
			// The photo leaves R2: its copy stays for 30 days, then goes.
			await src.remove(photo);
			expect(await copyFilesOffsite(new Date('2026-12-04T03:00:00Z'), src)).toMatchObject({ copied: 0, removed: 0, objects: 2 });
			expect(await copyFilesOffsite(new Date('2027-01-02T03:00:00Z'), src)).toMatchObject({ removed: 0, objects: 2 });
			const last = await copyFilesOffsite(new Date('2027-01-04T03:00:00Z'), src);
			expect(last).toMatchObject({ removed: 1, objects: 1 });
			expect(await copies()).toEqual([`church/files/${doc}.age`]);
			// The Backups page shows the last copy.
			const { readFilesManifest } = await import('../../src/lib/server/services/backup');
			expect((await readFilesManifest()).lastRun).toMatchObject({ at: '2027-01-04T03:00:00.000Z', objects: 1 });
		});
	});
});

describe('backups with documents (local)', () => {
	it('adds a documents archive beside the dump and photos, and restore puts the files volume back', async () => {
		const { createBackup, listBackupsRaw, restoreFilesArchive } = await import('../../src/lib/server/services/backup');
		const { storage } = await import('../../src/lib/server/storage');
		const { config } = await import('../../src/lib/server/config');
		expect(config.filesStorage).toBe('local');
		const key = newKey('documents');
		await storage().put(key, Buffer.from('a scanned visitor card'), 'image/jpeg');
		const b = await createBackup('manual');
		const listed = (await listBackupsRaw()).find((x) => x.name === b.name)!;
		expect(listed.filesBytes).toBeGreaterThan(0);
		expect(listed.databaseBytes).toBeGreaterThan(0);

		await storage().remove(key);
		const stray = newKey('documents');
		await storage().put(stray, Buffer.from('added after the backup'), 'text/plain');
		expect(await restoreFilesArchive(b.name)).toBeGreaterThan(0);
		expect((await storage().read(key))!.toString()).toBe('a scanned visitor card');
		expect(await storage().read(stray)).toBeNull();
	});
});

describe('Settings, Storage', () => {
	let docId = '';
	afterAll(async () => {
		if (docId) await q(`delete from document where id = $1`, [docId]);
		await q(`delete from storage_stat where day > '2900-01-01'`);
		await (await import('../../src/lib/server/db')).closeDb();
	});

	it('shows administrators what is used, growth, the projection and the R2 estimate', async () => {
		const p = await makePerson();
		const [row] = await q(
			`insert into document (person_id, title, category, original_name, content_type, size, sha256, storage_key, uploaded_by)
			 values ($1, 'Baptism certificate', 'Certificate', 'certificate.pdf', 'application/pdf', 123456, $2, $3, 'test') returning id`,
			[p.id, sha256(Buffer.from('x')), newKey('documents')]
		);
		docId = row.id;
		const admin = await as('administrator');
		const r = await admin.get('/api/v1/settings/storage');
		expect(r.status).toBe(200);
		const s = r.body;
		expect(s.now.backend).toBe('local');
		expect(s.now.databaseBytes).toBeGreaterThan(1_000_000);
		const cert = s.now.documents.byCategory.find((c: { category: string }) => c.category === 'Certificate');
		expect(cert.count).toBeGreaterThanOrEqual(1);
		expect(cert.bytes).toBeGreaterThanOrEqual(123456);
		expect(s.now.disks.length).toBeGreaterThanOrEqual(1);
		expect(s.now.disks[0].total).toBeGreaterThan(0);
		expect(s.growth).toHaveLength(6);
		expect(s.growth[5].month).toBe(new Date().toISOString().slice(0, 7));
		expect(s.growth[5].documents).toBeGreaterThanOrEqual(123456);
		expect(s.projection.text).toMatch(/^At this rate: /);
		expect(s.r2).toMatchObject({ usingR2: false, pricing: { freeGBMonth: 10, dollarsPerGBMonth: 0.015 }, operations: null });
		expect(s.r2.bytes).toBeGreaterThanOrEqual(123456);
		expect(s.now.offsite.configured).toBe(false);
	});

	it('is for administrators only', async () => {
		expect((await anon().get('/api/v1/settings/storage')).status).toBe(401);
		for (const role of ['clerk', 'pastor', 'treasurer'] as const) {
			expect((await (await as(role)).get('/api/v1/settings/storage')).status).toBe(403);
			expect((await (await as(role)).post('/api/v1/settings/storage', {})).status).toBe(403);
			expect((await (await as(role)).fetch('/settings/storage')).status).toBe(403);
		}
		expect((await (await as('administrator')).fetch('/settings/storage')).status).toBe(200);
	});

	it('counts again on request, as the nightly job does, and the badge reads the last count', async () => {
		const admin = await as('administrator');
		const r = await admin.post('/api/v1/settings/storage', {});
		expect(r.status).toBe(201);
		const [row] = await q(`select day::text as day, values from storage_stat where day = $1::date`, [r.body.day]);
		expect(row.values.now.databaseBytes).toBeGreaterThan(0);
		expect(Array.isArray(row.values.warnings)).toBe(true);
		const { storageWarningCount } = await import('../../src/lib/server/services/storageReport');
		await q(`insert into storage_stat (day, values) values ('2999-01-01', $1)`, [JSON.stringify({ now: row.values.now, warnings: [{ kind: 'disk', text: 'x' }, { kind: 'r2', text: 'y' }] })]);
		expect(await storageWarningCount()).toBe(2);
	});

	it('warns with what to do: backups filling the disk, files on a full disk, a fast-growing category, R2 past the free amount', async () => {
		const { storageWarnings } = await import('../../src/lib/server/services/storageReport');
		const base = {
			at: new Date().toISOString(),
			backend: 'local' as const,
			databaseBytes: 50e6,
			documents: { count: 0, bytes: 0, byCategory: [] },
			photos: { count: 0, bytes: 0 },
			localBackups: { count: 30, bytes: 70e9 },
			offsite: { configured: false, count: 0, bytes: 0, countedAt: null, inR2: false },
			disks: [{ label: 'Photos, documents and backups', used: 85e9, free: 15e9, total: 100e9 }]
		};
		const month = (b = 0) => ({ month: '2026-12', documents: b, photos: 0, backups: null, total: b });
		expect(storageWarnings(base, [month()], []).map((w) => w.text)).toEqual([
			'The server disk (photos, documents and backups) is 85% full. Delete old local backups, or keep them fewer days (BACKUP_RETENTION_DAYS).'
		]);
		expect(storageWarnings({ ...base, localBackups: { count: 2, bytes: 1e9 } }, [month()], [])[0].text).toMatch(/Move files to R2/);
		expect(storageWarnings({ ...base, disks: [{ ...base.disks[0], used: 50e9 }] }, [month()], [])).toEqual([]);
		const fast = storageWarnings({ ...base, disks: [] }, [month()], [{ category: 'Form', recent: 400e6, usual: 20e6 }, { category: 'Letter', recent: 60e6, usual: 50e6 }]);
		expect(fast.map((w) => w.kind)).toEqual(['category']);
		expect(fast[0].text).toMatch(/^Documents filed as Form grew 400 MB in the last 30 days, much faster than usual/);
		const r2 = storageWarnings({ ...base, backend: 'r2', disks: [], documents: { count: 9, bytes: 14e9, byCategory: [] } }, [month()], []);
		expect(r2.map((w) => w.kind)).toEqual(['r2']);
		expect(r2[0].text).toMatch(/past the free 10 GB-month: about \$0\.06 this month/);
		// On local, R2 numbers are only an estimate: no R2 warning.
		expect(storageWarnings({ ...base, disks: [], documents: { count: 9, bytes: 14e9, byCategory: [] } }, [month()], [])).toEqual([]);
	});
});

afterAll(async () => {
	if (localRoot) await rm(localRoot, { recursive: true, force: true });
});
