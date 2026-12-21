// Copies the photos volume (and any documents on the files volume) into the R2 bucket, once, when a church
// moves from local storage to R2. Each file is uploaded with its SHA-256, read back and checked; a file
// already in R2 with the same hash is left alone, so it is safe to run again. Nothing local is removed:
// the photos volume also holds the church logo and letter signatures, and stays.
//
//   pnpm files:migrate            (in Docker: docker compose exec app pnpm files:migrate)
//   pnpm files:migrate --dry-run  lists what would be copied
//
// Environment: R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_FILES_BUCKET (default
// mannascript-files), DATA_DIR (default ./data), FILES_DIR (default DATA_DIR/files). R2_ENDPOINT is only for
// tests and S3-compatible stand-ins. Then set FILES_STORAGE=r2 and restart.
import { createHash } from 'node:crypto';
import { readdir, readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { S3Client, PutObjectCommand, GetObjectCommand, HeadObjectCommand } from '@aws-sdk/client-s3';

const PHOTO = /^[0-9a-f-]{36}(_t)?\.jpg$/;
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,120}$/;

const sha256 = (b) => createHash('sha256').update(b).digest('hex');

/** The local files to copy: [storage key, file path]. */
async function sources(photosDir, documentsDir) {
	const out = [];
	for (const [dir, area, ok] of [
		[photosDir, 'photos', (n) => PHOTO.test(n)],
		[documentsDir, 'documents', (n) => NAME.test(n) && !n.includes('.partial-')]
	]) {
		let names = [];
		try {
			names = await readdir(dir);
		} catch (e) {
			if (e.code !== 'ENOENT') throw e;
		}
		for (const n of names.sort()) {
			if (!ok(n)) continue;
			const file = path.join(dir, n);
			if ((await stat(file)).isFile()) out.push([`${area}/${n}`, file]);
		}
	}
	return out;
}

/**
 * @param {{ photosDir: string, documentsDir: string, r2: { accountId?: string, accessKeyId: string, secretAccessKey: string, bucket: string, endpoint?: string }, dryRun?: boolean, log?: (s: string) => void }} o
 * @returns {Promise<{ total: number, copied: number, alreadyThere: number, failed: { key: string, reason: string }[] }>}
 */
export async function migrateFiles(o) {
	const log = o.log ?? ((s) => console.log(s));
	const client = new S3Client({
		region: 'auto',
		endpoint: o.r2.endpoint || `https://${o.r2.accountId}.r2.cloudflarestorage.com`,
		forcePathStyle: Boolean(o.r2.endpoint),
		credentials: { accessKeyId: o.r2.accessKeyId, secretAccessKey: o.r2.secretAccessKey },
		requestChecksumCalculation: 'WHEN_REQUIRED',
		responseChecksumValidation: 'WHEN_REQUIRED'
	});
	const Bucket = o.r2.bucket;
	const files = await sources(o.photosDir, o.documentsDir);
	const report = { total: files.length, copied: 0, alreadyThere: 0, failed: [] };
	for (const [Key, file] of files) {
		try {
			const bytes = await readFile(file);
			const hash = sha256(bytes);
			let there = null;
			try {
				there = (await client.send(new HeadObjectCommand({ Bucket, Key }))).Metadata?.sha256 ?? null;
			} catch (e) {
				if (e?.$metadata?.httpStatusCode !== 404 && e?.name !== 'NotFound' && e?.name !== 'NoSuchKey') throw e;
			}
			if (there === hash) {
				report.alreadyThere++;
				continue;
			}
			if (o.dryRun) {
				log(`would copy ${Key} (${bytes.length} bytes)`);
				continue;
			}
			const contentType = Key.endsWith('.jpg') ? 'image/jpeg' : 'application/octet-stream';
			await client.send(new PutObjectCommand({ Bucket, Key, Body: bytes, ContentType: contentType, ContentLength: bytes.length, Metadata: { sha256: hash } }));
			const back = await client.send(new GetObjectCommand({ Bucket, Key }));
			const copy = Buffer.from(await back.Body.transformToByteArray());
			if (sha256(copy) !== hash) {
				report.failed.push({ key: Key, reason: 'the copy in R2 does not match the file' });
				continue;
			}
			report.copied++;
		} catch (e) {
			report.failed.push({ key: Key, reason: e.message });
		}
	}
	log(`${report.total} file(s): ${report.copied} copied and checked, ${report.alreadyThere} already in R2, ${report.failed.length} failed.`);
	for (const f of report.failed) log(`  failed: ${f.key}: ${f.reason}`);
	return report;
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;
if (isMain) {
	const env = process.env;
	const r2 = { accountId: env.R2_ACCOUNT_ID ?? '', accessKeyId: env.R2_ACCESS_KEY_ID ?? '', secretAccessKey: env.R2_SECRET_ACCESS_KEY ?? '', bucket: env.R2_FILES_BUCKET || 'mannascript-files', endpoint: env.R2_ENDPOINT ?? '' };
	if (!(r2.accountId || r2.endpoint) || !r2.accessKeyId || !r2.secretAccessKey) {
		console.error('Set R2_ACCOUNT_ID, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY (and R2_FILES_BUCKET if it is not mannascript-files).');
		process.exit(1);
	}
	const dataDir = path.resolve(env.DATA_DIR || 'data');
	const filesDir = path.resolve(env.FILES_DIR || path.join(dataDir, 'files'));
	migrateFiles({ photosDir: path.join(dataDir, 'photos'), documentsDir: path.join(filesDir, 'documents'), r2, dryRun: process.argv.includes('--dry-run') })
		.then((r) => {
			if (r.failed.length) process.exit(1);
			if (!process.argv.includes('--dry-run')) console.log('Every file is in R2 and checked. Set FILES_STORAGE=r2 and restart MannaScript.');
		})
		.catch((e) => {
			console.error('[files:migrate] failed:', e.message);
			process.exit(1);
		});
}
