/**
 * The church-wide two-factor policy values and the rule for when an account must use two-factor.
 * Client-safe (no database), so the Users page and unit tests share the server's rule.
 */
export const TWO_FACTOR_POLICIES = ['per_account', 'giving_roles', 'everyone'] as const;
export type TwoFactorPolicy = (typeof TWO_FACTOR_POLICIES)[number];

/** Whether two-factor is required for an account, from its own flag and the church-wide policy. */
export function twoFactorRequiredFor(policy: TwoFactorPolicy, accountFlag: boolean, seesGiving: boolean) {
	return accountFlag || policy === 'everyone' || (policy === 'giving_roles' && seesGiving);
}

/**
 * The one chip the Users list shows: "on" (Two-factor on), "needs" (Needs two-factor: required for this
 * account by policy or its own flag, and not set up), or "off" (nothing to say).
 */
export function twoFactorState(o: { policy: TwoFactorPolicy; accountFlag: boolean; seesGiving: boolean; enabled: boolean }): 'on' | 'needs' | 'off' {
	if (o.enabled) return 'on';
	return twoFactorRequiredFor(o.policy, o.accountFlag, o.seesGiving) ? 'needs' : 'off';
}
