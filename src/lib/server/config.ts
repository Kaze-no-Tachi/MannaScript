/**
 * All runtime configuration comes from environment variables. See `.env.example`.
 * This module reads process.env directly so scripts and tests can use it outside SvelteKit.
 */
import path from 'node:path';

const env = (k: string, d = '') => process.env[k] ?? d;
const bool = (k: string, d: boolean) => {
	const v = process.env[k];
	if (v === undefined || v === '') return d;
	return ['1', 'true', 'yes', 'on'].includes(v.toLowerCase());
};
const int = (k: string, d: number) => {
	const v = Number.parseInt(process.env[k] ?? '', 10);
	return Number.isFinite(v) ? v : d;
};

const root = process.cwd();

export const config = {
	get databaseUrl() {
		return env('DATABASE_URL', 'postgres://mannascript:mannascript@localhost:5432/mannascript');
	},
	/** Owner login, used only to run migrations. Leave unset for the app in production. */
	get databaseOwnerUrl() {
		return env('DATABASE_OWNER_URL');
	},
	get appDbUser() {
		return env('APP_DB_USER');
	},
	get appDbPassword() {
		return env('APP_DB_PASSWORD');
	},
	signInLimits: {
		get windowMinutes() {
			return int('SIGNIN_WINDOW_MINUTES', 15);
		},
		get perEmail() {
			return int('SIGNIN_MAX_FAILURES_PER_EMAIL', 10);
		},
		get perIp() {
			return int('SIGNIN_MAX_FAILURES_PER_IP', 50);
		}
	},
	get baseUrl() {
		return env('BASE_URL', env('ORIGIN', 'http://localhost:3000'));
	},
	get authSecret() {
		const s = env('AUTH_SECRET');
		if (!s && process.env.NODE_ENV === 'production') {
			throw new Error('AUTH_SECRET must be set (32+ random characters).');
		}
		return s || 'dev-only-secret-change-me-dev-only-secret';
	},
	get dataDir() {
		return path.resolve(env('DATA_DIR', path.join(root, 'data')));
	},
	get photosDir() {
		return path.join(this.dataDir, 'photos');
	},
	/** Documents (and, once moved, photos) on the local backend: the files volume. */
	get filesDir() {
		return path.resolve(env('FILES_DIR', path.join(this.dataDir, 'files')));
	},
	/** Where documents and photos are kept: r2 when FILES_STORAGE=r2, or when it is unset and the R2 settings are all there; otherwise local. */
	get filesStorage(): 'r2' | 'local' {
		const chosen = env('FILES_STORAGE').toLowerCase();
		if (chosen === 'r2' || chosen === 'local') return chosen;
		const r = this.r2;
		return r.accountId && r.accessKeyId && r.secretAccessKey && r.bucket ? 'r2' : 'local';
	},
	get r2() {
		return {
			accountId: env('R2_ACCOUNT_ID'),
			accessKeyId: env('R2_ACCESS_KEY_ID'),
			secretAccessKey: env('R2_SECRET_ACCESS_KEY'),
			bucket: env('R2_FILES_BUCKET', 'mannascript-files'),
			/** Only for tests and S3-compatible stand-ins (MinIO); R2 itself is reached through the account id. */
			endpoint: env('R2_ENDPOINT')
		};
	},
	get backupDir() {
		return path.resolve(env('BACKUP_DIR', path.join(root, 'backups')));
	},
	get migrationsDir() {
		return path.resolve(env('MIGRATIONS_DIR', path.join(root, 'drizzle')));
	},
	get templatesDir() {
		return path.resolve(env('TEMPLATES_DIR', path.join(root, 'templates')));
	},
	get fontsDir() {
		return path.resolve(env('FONTS_DIR', path.join(root, 'fonts')));
	},
	get presetsDir() {
		return path.resolve(env('IMPORT_PRESETS_DIR', path.join(root, 'import-presets')));
	},
	get typstBin() {
		return env('TYPST_BIN', 'typst');
	},
	get pgDumpBin() {
		return env('PG_DUMP_BIN', 'pg_dump');
	},
	get pgRestoreBin() {
		return env('PG_RESTORE_BIN', 'pg_restore');
	},
	get adminEmail() {
		return env('ADMIN_EMAIL');
	},
	get adminPassword() {
		return env('ADMIN_PASSWORD');
	},
	get adminName() {
		return env('ADMIN_NAME', 'Administrator');
	},
	get seedDemo() {
		return bool('SEED_DEMO', false);
	},
	get demoPassword() {
		return env('DEMO_PASSWORD', 'demo-password-1');
	},
	get churchName() {
		return env('CHURCH_NAME', 'Our Church');
	},
	get jobsEnabled() {
		return bool('JOBS_ENABLED', true);
	},
	get backupEnabled() {
		return bool('BACKUP_ENABLED', true);
	},
	get backupCron() {
		return env('BACKUP_CRON', '0 2 * * *');
	},
	get backupRetentionDays() {
		return int('BACKUP_RETENTION_DAYS', 30);
	},
	get timeZone() {
		return env('TZ', 'America/Chicago');
	},
	get secureCookies() {
		return this.baseUrl.startsWith('https://');
	},
	smtp: {
		get host() {
			return env('SMTP_HOST');
		},
		get port() {
			return int('SMTP_PORT', 587);
		},
		get user() {
			return env('SMTP_USER');
		},
		get pass() {
			return env('SMTP_PASS');
		},
		get from() {
			return env('SMTP_FROM');
		},
		get secure() {
			return bool('SMTP_SECURE', false);
		},
		get configured() {
			return Boolean(env('SMTP_HOST') && env('SMTP_FROM'));
		}
	},
	s3: {
		get endpoint() {
			return env('S3_ENDPOINT');
		},
		get region() {
			return env('S3_REGION', 'auto');
		},
		get bucket() {
			return env('S3_BUCKET');
		},
		get accessKeyId() {
			return env('S3_ACCESS_KEY_ID');
		},
		get secretAccessKey() {
			return env('S3_SECRET_ACCESS_KEY');
		},
		get prefix() {
			return env('S3_PREFIX', 'mannascript/');
		},
		get configured() {
			return Boolean(env('S3_BUCKET') && env('S3_ACCESS_KEY_ID') && env('S3_SECRET_ACCESS_KEY'));
		},
		/** age public key (age1...) that off-site copies are encrypted to. The private key never comes near the server. */
		get ageRecipient() {
			return env('BACKUP_AGE_RECIPIENT');
		}
	}
};
