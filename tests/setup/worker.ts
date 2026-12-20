/**
 * Runs in each integration worker before each test file: points the file at its worker's own server,
 * database, folders and Google stand-in (see tests/setup/global.ts).
 */
import { inject } from 'vitest';

const servers = inject('servers');
const s = servers[(Number(process.env.VITEST_POOL_ID ?? 1) - 1) % servers.length];
Object.assign(process.env, {
	MS_TEST_BASE_URL: s.baseUrl,
	DATABASE_URL: s.dbUrl,
	TEST_DATABASE_OWNER_URL: s.ownerUrl,
	DATA_DIR: s.dataDir,
	BACKUP_DIR: s.backupDir,
	MAIL_CAPTURE_DIR: s.mailDir,
	MOCK_GOOGLE_URL: s.google
});
