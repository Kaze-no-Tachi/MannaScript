/** Tags: the clerk tags a person on their page, tags several members at once, and filters by the tag. */
import { test, expect, type Page } from '@playwright/test';

async function signIn(page: Page, email: string) {
	await page.goto('/sign-in');
	await page.getByLabel('Email').fill(email);
	await page.getByLabel('Password').fill('demo-password-1');
	await page.getByRole('button', { name: 'Sign in' }).click();
	await page.waitForURL((u) => !u.pathname.startsWith('/sign-in'));
	await page.waitForLoadState('networkidle');
}

test('tag a person, tag several at once, and filter by the tag', async ({ page }) => {
	await page.setViewportSize({ width: 1440, height: 1000 });
	await signIn(page, 'clerk@example.org');
	const people = await (await page.request.get('/api/v1/people?q=Sampleton')).json();
	await page.goto(`/members/${people[0].id}`);
	await page.waitForLoadState('networkidle');
	const tags = page.getByRole('region', { name: 'Tags' });
	await tags.getByLabel('Add a tag').fill('Piano');
	await tags.getByRole('button', { name: 'Add', exact: true }).click();
	await expect(tags.getByRole('link', { name: 'Piano' })).toBeVisible();

	await page.goto('/members?q=Sampleton');
	await page.waitForLoadState('networkidle');
	await page.getByRole('checkbox', { name: 'Select all' }).check();
	await page.getByLabel('Tag', { exact: true }).fill('Sampleton family');
	await page.getByRole('button', { name: 'Add tag' }).click();
	await expect(page.getByRole('status')).toContainText('Added “Sampleton family” to');

	await page.goto('/members?tags=Sampleton%20family,Piano');
	await expect(page.getByRole('row')).toHaveCount(2); // header and the one person with both tags
	await page.goto(`/members?q=${encodeURIComponent('#piano')}`);
	await expect(page.getByRole('row')).toHaveCount(2);
	for (const theme of ['light', 'dark'] as const) {
		await page.emulateMedia({ colorScheme: theme });
		await page.goto('/members?tags=Sampleton%20family');
		await page.screenshot({ path: `docs/screenshots/tags/members-tag-filter-${theme}.png` });
		await page.goto('/settings/tags');
		await page.screenshot({ path: `docs/screenshots/tags/settings-tags-${theme}.png` });
	}
});
