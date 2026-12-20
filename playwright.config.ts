import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;
// localhost, not 127.0.0.1: passkeys (WebAuthn) need a domain name, and localhost counts as secure.
const BASE = `http://localhost:${PORT}`;
const e2eDb = (url: string | undefined) => (url ?? '').replace(/\/[^/]+$/, '/mannascript_e2e');

export default defineConfig({
	testDir: 'tests/e2e',
	fullyParallel: false,
	workers: 1,
	timeout: 120_000,
	expect: { timeout: 15_000 },
	reporter: [['list']],
	use: { baseURL: BASE, trace: 'retain-on-failure', screenshot: 'only-on-failure' },
	projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
	webServer: {
		command: `pnpm exec vite dev --port ${PORT} --host 127.0.0.1 --strictPort`,
		url: `http://127.0.0.1:${PORT}/api/health`,
		timeout: 180_000,
		reuseExistingServer: false,
		env: {
			DATABASE_URL: e2eDb(process.env.DATABASE_URL),
			// Local development convenience: the dev server migrates as the owner. Production never does this.
			DATABASE_OWNER_URL: e2eDb(process.env.TEST_DATABASE_OWNER_URL),
			APP_DB_USER: process.env.APP_DB_USER ?? '',
			APP_DB_PASSWORD: process.env.APP_DB_PASSWORD ?? '',
			BASE_URL: BASE,
			ORIGIN: BASE,
			AUTH_SECRET: 'e2e-secret-e2e-secret-e2e-secret-1234',
			SEED_DEMO: 'true',
			DEMO_PASSWORD: 'demo-password-1',
			JOBS_ENABLED: 'false',
			DATA_DIR: '/tmp/ms-e2e-data',
			BACKUP_DIR: '/tmp/ms-e2e-backups',
			// Email to a mail server named *.test is written here instead of sent (see src/lib/server/mail.ts).
			MAIL_CAPTURE_DIR: '/tmp/ms-e2e-mail'
		}
	}
});
