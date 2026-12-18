import { mkdir } from 'node:fs/promises';
import { config } from './config';
import { runMigrations } from './db/migrate';
import { ensureBuiltinRoles } from './services/roles';
import { ensureSettings } from './services/settings';
import { bootstrapAdmin } from './services/users';

const g = globalThis as unknown as { __msReady?: Promise<void> };

/** Runs once per process: migrations, built-in roles, first admin, optional demo data, background jobs. */
export function startup(): Promise<void> {
	if (!g.__msReady) {
		g.__msReady = (async () => {
			await mkdir(config.photosDir, { recursive: true });
			await mkdir(config.backupDir, { recursive: true });
			await runMigrations();
			await ensureBuiltinRoles();
			await ensureSettings();
			if (await bootstrapAdmin()) console.log(`[startup] created administrator ${config.adminEmail}`);
			if (config.seedDemo) {
				const { seedDemoIfEmpty } = await import('./seed');
				if (await seedDemoIfEmpty()) console.log('[startup] loaded the demo church');
			}
			if (config.jobsEnabled) {
				const { startJobs } = await import('./jobs');
				await startJobs();
			}
		})().catch((e) => {
			g.__msReady = undefined;
			throw e;
		});
	}
	return g.__msReady;
}
