/** Background jobs with pg-boss (no Redis): the nightly backup and the daily off-site warning. */
import { PgBoss } from 'pg-boss';
import { config } from './config';
import { backupWarningMail, createBackup } from './services/backup';

const g = globalThis as unknown as { __msBoss?: PgBoss };

export async function startJobs() {
	if (g.__msBoss || !config.backupEnabled) return;
	const boss = new PgBoss({ connectionString: config.databaseUrl, schema: 'pgboss' });
	boss.on('error', (e) => console.error('[jobs]', e.message));
	await boss.start();
	await boss.createQueue('nightly-backup');
	await boss.schedule('nightly-backup', config.backupCron, null, { tz: config.timeZone });
	await boss.work('nightly-backup', async () => {
		const r = await createBackup('scheduled');
		console.log(`[jobs] backup ${r.name} done${r.uploaded ? ' (copied off-site)' : ''}`);
	});
	// Off-site backup trouble: one email a day to administrators while it lasts.
	await boss.createQueue('backup-warning');
	await boss.schedule('backup-warning', '0 8 * * *', null, { tz: config.timeZone });
	await boss.work('backup-warning', async () => {
		const r = await backupWarningMail();
		if (r.sent) console.log(`[jobs] backup warning emailed to ${r.sent} administrator(s)`);
	});
	g.__msBoss = boss;
	console.log(`[jobs] nightly backup scheduled (${config.backupCron}, ${config.timeZone})`);
}

export async function stopJobs() {
	await g.__msBoss?.stop({ graceful: true });
	g.__msBoss = undefined;
}
