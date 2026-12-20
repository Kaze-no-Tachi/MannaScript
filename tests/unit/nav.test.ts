import { describe, it, expect } from 'vitest';
import { existsSync } from 'node:fs';
import { visibleNav, visibleGroup, soonItem, isGroup, currentHref, NAV_TREE, type NavGroup } from '../../src/lib/nav';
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

	it('never shows a group with a single link, or an empty one (a group of planned features may have one)', () => {
		for (const role of BUILTIN_ROLE_KEYS) for (const e of visibleNav(builtinPermissions(role))) if (isGroup(e) && !e.soon) expect(e.links.length, role).toBeGreaterThan(1);
		expect(outline([])).toEqual(['Dashboard', 'My account']);
	});

	it('has no Administration entry, and every link is a real page', () => {
		const all = NAV_TREE.flatMap((e) => (isGroup(e) ? [e, ...e.links] : [e]));
		expect(all.map((e) => e.label)).not.toContain('Administration');
		for (const e of all) {
			const dir = e.href.startsWith('/soon/') ? 'src/routes/(app)/soon/[slug]' : e.href === '/' ? 'src/routes/(app)' : `src/routes/(app)${e.href}`;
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

describe('planned features (Soon)', () => {
	const pastor = builtinPermissions('pastor');
	const soonLabels = (perms: string[], soon = true) =>
		visibleNav(perms, { soon }).flatMap((e) => (isGroup(e) ? e.links : [e])).filter((l) => l.soon).map((l) => l.label);

	it('come after the real links in their group', () => {
		for (const e of visibleNav(pastor)) {
			if (!isGroup(e)) continue;
			const firstSoon = e.links.findIndex((l) => l.soon);
			if (firstSoon >= 0) expect(e.links.slice(firstSoon).every((l) => l.soon), e.label).toBe(true);
		}
		const people = visibleNav(pastor).find((e): e is NavGroup => isGroup(e) && e.label === 'People')!;
		expect(people.links.slice(-2).map((l) => l.label)).toEqual(['Serving schedule', 'Prayer list']);
	});

	it('do not keep a group with one real link from becoming that link', () => {
		// The deacon sees one real Visitation link (Follow-up) and two Soon ones: the group becomes Follow-up.
		const deacon = visibleNav(builtinPermissions('deacon'));
		expect(deacon.some((e) => isGroup(e) && e.label === 'Visitation')).toBe(false);
		expect(deacon.some((e) => !isGroup(e) && e.label === 'Follow-up')).toBe(true);
		expect(soonLabels(builtinPermissions('deacon'))).not.toContain('Bus ministry');
	});

	it('never make an empty group visible, unless every link in the group is Soon', () => {
		// The counter sees nothing in People, so its Soon links do not bring the group back.
		expect(visibleNav(['people.names', 'giving.batch']).some((e) => isGroup(e) && e.label === 'People')).toBe(false);
		// Messages is all Soon: it shows, with the pill on the heading. Services and events has real links now.
		const groups = visibleNav(pastor).filter(isGroup);
		const services = groups.find((g) => g.label === 'Services and events')!;
		expect(services.soon).toBeUndefined();
		expect(services.links.map((l) => l.label)).toEqual(['Record a count', 'Attendance report', 'Events', 'Check-in']);
		expect(groups.find((g) => g.label === 'Messages')).toMatchObject({ soon: true, links: [{ label: 'Email and text' }] });
		// The deacon sees no attendance page, so Events and Check-in do not bring the group back.
		expect(visibleNav(builtinPermissions('deacon')).some((e) => e.label === 'Services and events')).toBe(false);
		expect(groups.find((g) => g.label === 'People')!.soon).toBeUndefined();
	});

	it('Reports is a group with Reports and Custom reports (shipped), Soon setting or not', () => {
		for (const soon of [true, false]) {
			const r = visibleNav(pastor, { soon }).find((e) => e.label === 'Reports')!;
			expect(isGroup(r)).toBe(true);
			expect(r).toMatchObject({ links: [{ label: 'Reports', href: '/reports' }, { label: 'Custom reports', href: '/reports/custom' }] });
			expect((r as { links: { soon?: boolean }[] }).links.some((l) => l.soon)).toBe(false);
		}
	});

	it('the church setting hides every Soon link and every all-Soon group', () => {
		expect(soonLabels(pastor).length).toBeGreaterThan(5);
		expect(soonLabels(pastor, false)).toEqual([]);
		const labels = visibleNav(pastor, { soon: false }).map((e) => e.label);
		expect(labels).toContain('Services and events');
		expect(labels).not.toContain('Messages');
		expect(visibleGroup(pastor, '/services', { soon: false })!.links.map((l) => l.label)).toEqual(['Record a count', 'Attendance report']);
		expect(visibleGroup(pastor, '/messages', { soon: false })).toBeNull();
		expect(soonItem(pastor, 'events', { soon: false })).toBeNull();
	});

	it('still follow permissions', () => {
		// Attendance shipped: Record a count needs attendance.record, the report attendance.view; Events and Check-in need people.view.
		const teacher = builtinPermissions('teacher');
		expect(visibleGroup(teacher, '/services')).toBeNull();
		expect(soonItem(teacher, 'attendance')).toBeNull();
		expect(soonItem(teacher, 'events')).toBeNull();
		expect(visibleNav(builtinPermissions('usher'))).toMatchObject([{ label: 'Dashboard' }, { label: 'Record a count', href: '/attendance' }, { label: 'My account' }]);
		expect(visibleGroup(builtinPermissions('clerk'), '/services')!.links.map((l) => l.label)).toEqual(['Record a count', 'Attendance report', 'Events', 'Check-in']);
		// Missionaries is giving.view; Member portal is admin.settings.
		expect(soonLabels(builtinPermissions('treasurer'))).toContain('Missionaries');
		expect(soonLabels(pastor)).not.toContain('Member portal');
		expect(soonLabels(builtinPermissions('administrator'))).toContain('Member portal');
		expect(soonItem(pastor, 'portal')).toBeNull();
		expect(soonItem(pastor, 'nothing-here')).toBeNull();
	});

	it('are never counted in a badge', () => {
		for (const e of NAV_TREE) for (const l of isGroup(e) ? e.links : [e]) if (l.soon) expect(l.count, l.label).toBeUndefined();
	});
});

