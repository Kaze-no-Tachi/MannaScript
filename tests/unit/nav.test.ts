import { describe, it, expect } from 'vitest';
import { existsSync } from 'node:fs';
import { visibleNav, isGroup, currentHref, NAV_TREE } from '../../src/lib/nav';
import { BUILTIN_ROLE_KEYS, builtinPermissions } from '../../src/lib/permissions';

/** The menu as text: "Group > link, link" or "link". */
function outline(perms: string[]) {
	return visibleNav(perms).map((e) => (isGroup(e) ? `${e.label} > ${e.links.map((l) => l.label).join(', ')}` : e.label));
}

describe('the menu per role', () => {
	for (const role of BUILTIN_ROLE_KEYS) {
		it(`renders the right tree for ${role}`, () => {
			expect(outline(builtinPermissions(role))).toMatchSnapshot();
		});
	}

	it('never shows a group with a single link, or an empty one', () => {
		for (const role of BUILTIN_ROLE_KEYS) for (const e of visibleNav(builtinPermissions(role))) if (isGroup(e)) expect(e.links.length, role).toBeGreaterThan(1);
		expect(outline([])).toEqual(['Dashboard', 'My account']);
	});

	it('has no Administration entry, and every link is a real page', () => {
		const all = NAV_TREE.flatMap((e) => (isGroup(e) ? [e, ...e.links] : [e]));
		expect(all.map((e) => e.label)).not.toContain('Administration');
		for (const e of all) {
			const dir = e.href === '/' ? 'src/routes/(app)' : `src/routes/(app)${e.href}`;
			// A page, or a redirect (group labels such as /people go straight to their first list).
		expect(existsSync(`${dir}/+page.svelte`) || existsSync(`${dir}/+page.server.ts`), e.href).toBe(true);
		}
	});

	it('marks the longest matching link current, so the sidebar and page tabs agree', () => {
		const nav = visibleNav(builtinPermissions('treasurer'));
		expect(currentHref(nav, '/giving/offerings/direct')).toBe('/giving/offerings/direct');
		expect(currentHref(nav, '/giving/offerings/123')).toBe('/giving/offerings');
		expect(currentHref(nav, '/giving/abc')).toBe('/giving');
		expect(currentHref(nav, '/settings/import')).toBe('/settings/import');
		expect(currentHref(nav, '/')).toBe('/');
	});
});
