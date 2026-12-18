/** Background jobs with pg-boss (no Redis): the nightly backup. */
import { PgBoss } from 'pg-boss';
import { config } from './config';
import { createBackup } from './services/backup';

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
	g.__msBoss = boss;
	console.log(`[jobs] nightly backup scheduled (${config.backupCron}, ${config.timeZone})`);
}

export async function stopJobs() {
	await g.__msBoss?.stop({ graceful: true });
	g.__msBoss = undefined;
}
