// @ts-expect-error plain JS module shared with the Docker `migrate` service
import { migrateAndGrant } from '../../../../scripts/migrate.mjs';
import { config } from '../config';

/**
 * Applies pending migrations as the table owner and refreshes the app role's grants.
 * Only runs when DATABASE_OWNER_URL is set (local development). In Docker the `migrate`
 * service does this before the app starts, and the app never receives owner credentials.
 */
export async function runMigrations(ownerUrl = config.databaseOwnerUrl): Promise<boolean> {
	if (!ownerUrl) return false;
	await migrateAndGrant({
		ownerUrl,
		appUser: config.appDbUser || undefined,
		appPassword: config.appDbPassword || undefined,
		migrationsDir: config.migrationsDir
	});
	return true;
}
