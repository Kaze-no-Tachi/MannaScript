/** Deployment part 3: off-site copies are age-encrypted, refused without a key, reported, and warned about. */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import http from 'node:http';
import { readFile, readdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { Decrypter, generateX25519Identity, identityToRecipient } from 'age-encryption';
import { q } from '../helpers/db';

const PORT = 5196;
const stored = new Map<string, Buffer>();
let server: http.Server;
let identity = '';
const saved: Record<string, string | undefined> = {};
const ENV = { S3_ENDPOINT: `http://127.0.0.1:${PORT}`, S3_BUCKET: 'church-backups', S3_ACCESS_KEY_ID: 'test', S3_SECRET_ACCESS_KEY: 'test-secret', S3_PREFIX: 'mannascript/', S3_REGION: 'auto', SMTP_HOST: 'mail.test', SMTP_FROM: 'office@example.org', MAIL_CAPTURE_DIR: '/tmp/ms-mail-offsite' };

/** Undoes aws-chunked framing if the SDK used it. */
function unchunk(b: Buffer) {
	const out: Buffer[] = [];
	let i = 0;
	while (i < b.length) {
		const eol = b.indexOf('\r\n', i);
		const size = parseInt(b.subarray(i, eol).toString().split(';')[0], 16);
		if (!size) break;
		out.push(b.subarray(eol + 2, eol + 2 + size));
		i = eol + 2 + size + 2;
	}
	return Buffer.concat(out);
}

beforeAll(async () => {
	for (const k of [...Object.keys(ENV), 'BACKUP_AGE_RECIPIENT']) saved[k] = process.env[k];
	Object.assign(process.env, ENV);
	server = http.createServer((req, res) => {
		const chunks: Buffer[] = [];
		req.on('data', (c) => chunks.push(c));
		req.on('end', () => {
			if (req.method === 'PUT') {
				let body = Buffer.concat(chunks);
				if (String(req.headers['content-encoding'] ?? '').includes('aws-chunked') || String(req.headers['x-amz-content-sha256'] ?? '').startsWith('STREAMING')) body = unchunk(body);
				stored.set(decodeURIComponent(new URL(req.url!, 'http://x').pathname), body);
				res.writeHead(200, { etag: '"etag"' });
				return res.end();
			}
			const u = new URL(req.url!, 'http://x');
			if (req.method === 'GET' && u.searchParams.get('list-type') === '2') {
				const pre = `/${u.pathname.split('/')[1]}/${u.searchParams.get('prefix') ?? ''}`;
				const keys = [...stored.keys()].filter((k) => k.startsWith(pre)).map((k) => k.split('/').slice(2).join('/'));
				res.writeHead(200, { 'content-type': 'application/xml' });
				return res.end(`<?xml version="1.0" encoding="UTF-8"?><ListBucketResult><Name>church-backups</Name><IsTruncated>false</IsTruncated>${keys.map((k) => `<Contents><Key>${k}</Key><Size>1</Size></Contents>`).join('')}</ListBucketResult>`);
			}
			if (req.method === 'GET' && stored.has(decodeURIComponent(u.pathname))) {
				const b = stored.get(decodeURIComponent(u.pathname))!;
				res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': String(b.length) });
				return res.end(b);
			}
			res.writeHead(404);
			res.end();
		});
	});
	await new Promise<void>((r) => server.listen(PORT, '127.0.0.1', () => r()));
});

afterAll(async () => {
	for (const [k, v] of Object.entries(saved)) {
		if (v === undefined) delete process.env[k];
		else process.env[k] = v;
	}
	server.close();
	await rm('/tmp/ms-mail-offsite', { recursive: true, force: true });
	await (await import('../../src/lib/server/db')).closeDb();
});

describe('off-site backups', () => {
	it('refuses to upload without an age public key, and says so', async () => {
		delete process.env.BACKUP_AGE_RECIPIENT;
		const { createBackup, offsiteStatus } = await import('../../src/lib/server/services/backup');
		const r = await createBackup('manual');
		expect(r).toMatchObject({ uploaded: false, offsiteError: 'no_age_recipient' });
		expect(stored.size).toBe(0);
		const s = await offsiteStatus();
		expect(s).toMatchObject({ configured: true, recipientSet: false, problem: true });
		const [row] = await q(`select meta from audit_log where action = 'backup' and entity_id = $1`, [r.name]);
		expect(row.meta).toMatchObject({ uploaded: false, offsiteError: 'no_age_recipient' });
	});

	it('encrypts all three files (database, photos, documents) with age before they leave, and the private key opens them', async () => {
		identity = await generateX25519Identity();
		process.env.BACKUP_AGE_RECIPIENT = await identityToRecipient(identity);
		const { createBackup, offsiteStatus } = await import('../../src/lib/server/services/backup');
		const r = await createBackup('manual');
		expect(r.uploaded, JSON.stringify(r)).toBe(true);
		const keys = [...stored.keys()].filter((k) => k.includes(r.name));
		expect(keys.sort()).toEqual([`/church-backups/mannascript/${r.name}-files.tar.gz.age`, `/church-backups/mannascript/${r.name}-photos.tar.gz.age`, `/church-backups/mannascript/${r.name}.dump.age`]);
		const backupDir = process.env.BACKUP_DIR ?? '/tmp/ms-backups';
		const d = new Decrypter();
		d.addIdentity(identity);
		for (const k of keys) {
			const body = stored.get(k)!;
			expect(body.subarray(0, 21).toString()).toBe('age-encryption.org/v1');
			const plain = Buffer.from(await d.decrypt(new Uint8Array(body)));
			expect(plain.equals(await readFile(path.join(backupDir, path.basename(k, '.age'))))).toBe(true);
		}
		// No encrypted leftovers next to the local backups.
		expect((await readdir(backupDir)).some((f) => f.endsWith('.age'))).toBe(false);
		const s = await offsiteStatus();
		expect(s).toMatchObject({ configured: true, recipientSet: true, problem: false, lastError: null });
		expect(s.configured && s.lastGood).toMatchObject({ encrypted: true });
		expect(s.configured && s.lastGood && s.lastGood.bytes).toBeGreaterThan(0);
	});

	it('emails administrators once a day while there is a problem', async () => {
		delete process.env.BACKUP_AGE_RECIPIENT;
		const { backupWarningMail } = await import('../../src/lib/server/services/backup');
		await q(`delete from setting where key = 'backup_warning'`);
		const first = await backupWarningMail(new Date('2026-12-20T08:00:00Z'));
		expect(first.reason).toBe('sent');
		expect(first.sent).toBeGreaterThan(0);
		expect((await backupWarningMail(new Date('2026-12-20T15:00:00Z'))).reason).toBe('already_sent');
		expect((await backupWarningMail(new Date('2026-12-21T08:00:00Z'))).reason).toBe('sent');
		const mails = await readdir('/tmp/ms-mail-offsite');
		const text = (await Promise.all(mails.map((m) => readFile(path.join('/tmp/ms-mail-offsite', m), 'utf8')))).join('\n');
		expect(text).toContain('the off-site backup needs attention');
		expect(text).toContain('BACKUP_AGE_RECIPIENT');
	});

	it('restore-offsite.mjs finds the latest copy, downloads it and decrypts it with the private key', async () => {
		const { execFile } = await import('node:child_process');
		const { promisify } = await import('node:util');
		const { mkdtemp, writeFile } = await import('node:fs/promises');
		const out = await mkdtemp('/tmp/ms-restore-');
		const keyFile = path.join(out, 'age-key.txt');
		await writeFile(keyFile, `# created: test\n# public key: x\n${identity}\n`);
		const r = await promisify(execFile)('node', ['scripts/restore-offsite.mjs', 'latest', keyFile], { env: { ...process.env, BACKUP_DIR: out } });
		const name = r.stdout.trim();
		expect(name).toMatch(/^mannascript-\d{8}-\d{6}-manual$/);
		const backupDir = process.env.BACKUP_DIR ?? '/tmp/ms-backups';
		for (const f of [`${name}.dump`, `${name}-photos.tar.gz`, `${name}-files.tar.gz`]) expect((await readFile(path.join(out, f))).equals(await readFile(path.join(backupDir, f)))).toBe(true);
		// The wrong key opens nothing.
		const other = await generateX25519Identity();
		await writeFile(keyFile, `${other}\n`);
		await expect(promisify(execFile)('node', ['scripts/restore-offsite.mjs', name, keyFile], { env: { ...process.env, BACKUP_DIR: out } })).rejects.toThrow();
		await rm(out, { recursive: true, force: true });
	});
});
