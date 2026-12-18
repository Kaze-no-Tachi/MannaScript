/**
 * The church-wide two-factor policy (Administration → Settings). Kept apart from the settings service
 * so the per-request actor check can read it without a circular import. Cached briefly; updates clear it.
 */
import { eq } from 'drizzle-orm';
import { db, schema } from '../db';

export const TWO_FACTOR_POLICIES = ['per_account', 'giving_roles', 'everyone'] as const;
export type TwoFactorPolicy = (typeof TWO_FACTOR_POLICIES)[number];

let cache: { value: TwoFactorPolicy; at: number } | null = null;

export async function getTwoFactorPolicy(): Promise<TwoFactorPolicy> {
	if (cache && Date.now() - cache.at < 30_000) return cache.value;
	const [row] = await db.select().from(schema.setting).where(eq(schema.setting.key, 'security'));
	const v = (row?.value as { twoFactorPolicy?: string } | undefined)?.twoFactorPolicy;
	const value = (TWO_FACTOR_POLICIES as readonly string[]).includes(v ?? '') ? (v as TwoFactorPolicy) : 'per_account';
	cache = { value, at: Date.now() };
	return value;
}

export function clearTwoFactorPolicyCache() {
	cache = null;
}

/** Whether two-factor is required for an account, from its own flag and the church-wide policy. */
export function twoFactorRequiredFor(policy: TwoFactorPolicy, accountFlag: boolean, seesGiving: boolean) {
	return accountFlag || policy === 'everyone' || (policy === 'giving_roles' && seesGiving);
}
