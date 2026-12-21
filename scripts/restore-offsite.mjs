#!/usr/bin/env node
/**
 * Downloads an encrypted off-site backup and decrypts it into the backups folder.
 * Runs inside the MannaScript image (scripts/restore-offsite.sh does that for you).
 *
 *   node scripts/restore-offsite.mjs <backup-name | latest> <age-identity-file>
 *
 * Reads S3_ENDPOINT, S3_REGION, S3_BUCKET, S3_ACCESS_KEY_ID, S3_SECRET_ACCESS_KEY, S3_PREFIX and
 * BACKUP_DIR (default /backups) from the environment. The identity file holds the age private key
 * (AGE-SECRET-KEY-1...); it is read, used and never copied anywhere. Prints the backup name last.
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { S3Client, ListObjectsV2Command, GetObjectCommand } from '@aws-sdk/client-s3';
import { Decrypter } from 'age-encryption';

const [wanted = 'latest', keyFile] = process.argv.slice(2);
if (!keyFile) {
	console.error('usage: node scripts/restore-offsite.mjs <backup-name | latest> <age-identity-file>');
	process.exit(2);
}
const env = (k, d = '') => (process.env[k] ?? d).trim();
const bucket = env('S3_BUCKET');
const prefix = env('S3_PREFIX', 'mannascript/');
const dir = env('BACKUP_DIR', '/backups');
if (!bucket) {
	console.error('S3_BUCKET is not set.');
	process.exit(2);
}
const client = new S3Client({
	region: env('S3_REGION', 'auto'),
	endpoint: env('S3_ENDPOINT') || undefined,
	forcePathStyle: Boolean(env('S3_ENDPOINT')),
	credentials: { accessKeyId: env('S3_ACCESS_KEY_ID'), secretAccessKey: env('S3_SECRET_ACCESS_KEY') },
	requestChecksumCalculation: 'WHEN_REQUIRED',
	responseChecksumValidation: 'WHEN_REQUIRED'
});

const identities = (await readFile(keyFile, 'utf8'))
	.split(/\r?\n/)
	.map((l) => l.trim())
	.filter((l) => l.startsWith('AGE-SECRET-KEY-'));
if (!identities.length) {
	console.error(`${keyFile} has no AGE-SECRET-KEY line.`);
	process.exit(2);
}

let name = wanted;
if (wanted === 'latest') {
	const names = new Set();
	let token;
	do {
		const r = await client.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: prefix, ContinuationToken: token }));
		for (const o of r.Contents ?? []) {
			const m = /^(mannascript-\d{8}-\d{6}(?:-[a-z-]+)?)\.dump\.age$/.exec(path.basename(o.Key ?? ''));
			if (m) names.add(m[1]);
		}
		token = r.IsTruncated ? r.NextContinuationToken : undefined;
	} while (token);
	name = [...names].sort().pop();
	if (!name) {
		console.error(`No encrypted backups under ${bucket}/${prefix}.`);
		process.exit(1);
	}
}

const d = new Decrypter();
for (const id of identities) d.addIdentity(id);
await mkdir(dir, { recursive: true });
// The files archive (documents on the local backend) is there only for backups made since documents.
for (const file of [`${name}.dump`, `${name}-photos.tar.gz`, `${name}-files.tar.gz`]) {
	let r;
	try {
		r = await client.send(new GetObjectCommand({ Bucket: bucket, Key: `${prefix}${file}.age` }));
	} catch (e) {
		if (file.endsWith('-files.tar.gz') && (e?.name === 'NoSuchKey' || e?.$metadata?.httpStatusCode === 404)) continue;
		throw e;
	}
	const encrypted = await r.Body.transformToByteArray();
	const plain = await d.decrypt(encrypted);
	await writeFile(path.join(dir, file), plain);
	console.error(`decrypted ${file} (${plain.length} bytes)`);
}
console.log(name);
