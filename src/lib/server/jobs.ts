/**
 * Background jobs with pg-boss (no Redis): sending email (with retries), the Monday digests, the nightly
 * backup and the daily off-site warning, the nightly storage count, and the nightly purge of deleted documents.
 */
import { PgBoss } from 'pg-boss';
import { config } from './config';

const g = globalThis as unknown as { __msBoss?: PgBoss };

export async function startJobs() {
	if (g.__msBoss) return;
	const boss = new PgBoss({ connectionString: config.databaseUrl, schema: 'pgboss' });
	boss.on('error', (e) => console.error('[jobs]', e.message));
	await boss.start();

	// Email: each message is a job, tried 3 times over about 15 minutes.
	const { EMAIL_QUEUE, EMAIL_QUEUE_OPTIONS, deliverQueued } = await import('./email/send');
	await boss.createQueue(EMAIL_QUEUE, EMAIL_QUEUE_OPTIONS);
	await boss.work<{ id: string; sealed: string }>(EMAIL_QUEUE, async (jobs) => {
		for (const j of jobs) await deliverQueued(j.data);
	});

	// "You've been assigned a visit": one email per worker for assignments made within 10 minutes.
	const digests = await import('./email/digests');
	await boss.createQueue(digests.ASSIGNMENT_QUEUE);
	await boss.work<{ workerPersonId: string }>(digests.ASSIGNMENT_QUEUE, async (jobs) => {
		for (const j of jobs) await digests.flushAssignmentNotices(j.data.workerPersonId);
	});

	// Monday digests, each only when the church has it on.
	await boss.createQueue('monday-digests');
	await boss.schedule('monday-digests', '0 7 * * 1', null, { tz: config.timeZone });
	await boss.work('monday-digests', async () => {
		const r = await digests.sendMondayDigests();
		console.log(`[jobs] Monday digests: ${JSON.stringify(r)}`);
	});

	await startDocumentPurge(boss);

	if (config.backupEnabled) {
		const { backupFailedMail, backupWarningMail, createBackup } = await import('./services/backup');
		await boss.createQueue('nightly-backup');
		await boss.schedule('nightly-backup', config.backupCron, null, { tz: config.timeZone });
		await boss.work('nightly-backup', async () => {
			try {
				const r = await createBackup('scheduled');
				console.log(`[jobs] backup ${r.name} done${r.uploaded ? ' (copied off-site)' : ''}`);
			} catch (e) {
				await backupFailedMail((e as Error).message).catch((m) => console.error('[jobs] backup failure email', (m as Error).message));
				throw e;
			}
		});
		// Off-site backup trouble: one email a day to administrators while it lasts.
		await boss.createQueue('backup-warning');
		await boss.schedule('backup-warning', '0 8 * * *', null, { tz: config.timeZone });
		await boss.work('backup-warning', async () => {
			const r = await backupWarningMail();
			if (r.sent) console.log(`[jobs] backup warning emailed to ${r.sent} administrator(s)`);
		});
		console.log(`[jobs] nightly backup scheduled (${config.backupCron}, ${config.timeZone})`);
	}
	await scheduleStorageStats(boss);
	g.__msBoss = boss;
}

/** Settings, Storage: the nightly count (database, documents, photos, backups, off-site, disk) and its warnings. */
async function scheduleStorageStats(boss: PgBoss) {
	await boss.createQueue('storage-stats');
	await boss.schedule('storage-stats', '30 3 * * *', null, { tz: config.timeZone });
	await boss.work('storage-stats', async () => {
		const { recordStorageStats } = await import('./services/storageReport');
		const r = await recordStorageStats();
		console.log(`[jobs] storage counted for ${r.day}${r.warnings.length ? ` (${r.warnings.length} warning(s))` : ''}`);
	});
}

/** Deleted documents: each file is removed 30 days after the document was deleted (documents.md). */
async function startDocumentPurge(boss: PgBoss) {
	const { purgeDeletedDocuments } = await import('./services/documents');
	await boss.createQueue('document-purge');
	await boss.schedule('document-purge', '45 3 * * *', null, { tz: config.timeZone });
	await boss.work('document-purge', async () => {
		const r = await purgeDeletedDocuments();
		if (r.purged) console.log(`[jobs] purged ${r.purged} deleted document file(s)`);
	});
}

export async function stopJobs() {
	await g.__msBoss?.stop({ graceful: true });
	g.__msBoss = undefined;
}
