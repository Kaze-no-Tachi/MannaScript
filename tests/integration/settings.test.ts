import { describe, it, expect, afterAll, beforeAll } from 'vitest';
import { as, base } from '../helpers/session';
import { Client } from '../helpers/client';
import { one } from '../helpers/db';
import { enrollTotp } from '../setup/global';

/** An administrator with two-factor on, so policies that cover administrators can be set. */
let secureAdmin: Client;
beforeAll(async () => {
	const email = 'secure-admin@test.example';
	const password = 'secure-admin-password';
	await (await as('administrator')).post('/api/v1/users', { name: 'Secure Admin', email, password, roleKeys: ['administrator'] });
	const secret = await enrollTotp(base(), email, password);
	secureAdmin = new Client(base());
	if (!(await secureAdmin.signIn(email, password, secret)).ok) throw new Error('secure admin sign-in failed');
});

async function policy(p: 'per_account' | 'giving_roles' | 'everyone') {
	const r = await secureAdmin.patch('/api/v1/settings/security', { twoFactorPolicy: p });
	expect(r.status).toBe(200);
}

afterAll(async () => {
	await policy('per_account');
	await secureAdmin.patch('/api/v1/settings/email', { host: '', from: '', clearPassword: true });
});

describe('church-wide two-factor policy', () => {
	it('can require two-factor for roles that see giving', async () => {
		const admin = await as('administrator');
		await admin.post('/api/v1/users', { name: 'Policy Treasurer', email: 'policy-treasurer@test.example', password: 'policy-password-1', roleKeys: ['treasurer'] });
		await admin.post('/api/v1/users', { name: 'Policy Clerk', email: 'policy-clerk@test.example', password: 'policy-password-1', roleKeys: ['clerk'] });

		await policy('giving_roles');
		const t = new Client(base());
		await t.signIn('policy-treasurer@test.example', 'policy-password-1');
		expect((await t.get('/api/v1/giving-units')).status).toBe(403);
		expect((await t.fetch('/members')).headers.get('location')).toBe('/setup-2fa');
		const c = new Client(base());
		await c.signIn('policy-clerk@test.example', 'policy-password-1');
		expect((await c.get('/api/v1/people')).status).toBe(200);

		await policy('everyone');
		expect((await c.get('/api/v1/people')).status).toBe(403);

		await policy('per_account');
		expect((await c.get('/api/v1/people')).status).toBe(200);
		expect((await t.get('/api/v1/giving-units')).status).toBe(200);
	});

	it('does not let someone turn two-factor off while the policy requires it', async () => {
		await (await as('administrator')).post('/api/v1/users', { name: 'Policy Deacon', email: 'policy-deacon@test.example', password: 'policy-password-1', roleKeys: ['deacon'] });
		const secret = await enrollTotp(base(), 'policy-deacon@test.example', 'policy-password-1');
		await policy('everyone');
		const c = new Client(base());
		expect((await c.signIn('policy-deacon@test.example', 'policy-password-1', secret)).ok).toBe(true);
		expect((await c.form('/settings/account?/disableTwoFactor', { password: 'policy-password-1' })).status).toBe(403);
		await policy('per_account');
	});

	it('will not let an administrator without two-factor lock themselves out', async () => {
		const r = await (await as('administrator')).patch('/api/v1/settings/security', { twoFactorPolicy: 'everyone' });
		expect(r.status).toBe(409);
		expect((await (await as('administrator')).patch('/api/v1/settings/security', { twoFactorPolicy: 'giving_roles' })).status).toBe(200);
		await policy('per_account');
	});

	it('is only for administrators', async () => {
		for (const role of ['clerk', 'treasurer', 'pastor'] as const) {
			expect((await (await as(role)).patch('/api/v1/settings/security', { twoFactorPolicy: 'per_account' })).status).toBe(403);
		}
	});
});

describe('email settings', () => {
	it('saves the password but never returns it', async () => {
		const admin = await as('administrator');
		const r = await admin.patch('/api/v1/settings/email', { host: '127.0.0.1', port: 1, user: 'office', password: 'smtp-secret-123', from: 'office@example.org', secure: false });
		expect(r.status).toBe(200);
		expect(JSON.stringify(r.body)).not.toContain('smtp-secret-123');
		const g = await admin.get('/api/v1/settings/email');
		expect(g.body).toMatchObject({ host: '127.0.0.1', port: 1, user: 'office', passwordSet: true, active: 'settings' });
		expect(JSON.stringify(g.body)).not.toContain('smtp-secret-123');
		// Saving again without a password keeps the saved one.
		await admin.patch('/api/v1/settings/email', { host: '127.0.0.1', port: 1, user: 'office', from: 'office@example.org' });
		const stored = await one(`select value from setting where key = 'email'`);
		expect(stored.value.password).toBe('smtp-secret-123');
	});

	it('reports a mail server that cannot be reached', async () => {
		const admin = await as('administrator');
		const r = await admin.post('/api/v1/settings/email/test', { to: 'someone@example.org' });
		expect(r.status).toBe(502);
		expect(r.body.error).toMatch(/did not accept/);
		expect((await admin.post('/api/v1/settings/email/test', { to: 'not-an-email' })).status).toBe(400);
	});

	it('refuses a send-from address that is not an email', async () => {
		const r = await (await as('administrator')).patch('/api/v1/settings/email', { host: 'smtp.example.org', from: 'office' });
		expect(r.status).toBe(400);
	});
});
