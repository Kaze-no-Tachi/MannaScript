/**
 * The edit person form shows a member's real church status. The bug: the form showed the stored
 * non-member status (which defaults to "attender" for everyone) as a select, so a member read "Attender".
 */
import { describe, it, expect } from 'vitest';
import { as } from '../helpers/session';
import { addEvent, makePerson } from '../helpers/fixtures';

describe('edit person form', () => {
	it('shows a member as a member, from the church book, with no attender select', async () => {
		const p = await makePerson();
		await addEvent(p.id, 'received_experience_baptism', '1994-02-24');
		const html = await (await (await as('clerk')).fetch(`/members/${p.id}/edit`, { headers: { accept: 'text/html' } })).text();
		expect(html).toContain('data-status="member"');
		expect(html).toMatch(/Member, on the roll since Feb 24, 1994/);
		expect(html).toContain('Received by experience and baptism');
		expect(html).not.toContain('id="p-nms"');
		// The stored non-member status is kept as it is when the form is saved.
		expect(html).toMatch(/type="hidden" name="nonMemberStatus" value="attender"/);
		expect(html).toMatch(/data-testid="status-pill"[^>]*>Member</);
	});

	it('lets someone not on the roll pick attender, visitor or prospect', async () => {
		const p = await makePerson({ nonMemberStatus: 'visitor' });
		const html = await (await (await as('clerk')).fetch(`/members/${p.id}/edit`, { headers: { accept: 'text/html' } })).text();
		expect(html).toContain('id="p-nms"');
		expect(html).not.toContain('data-status="member"');
	});

	it('shows example placeholders that do not read as values', async () => {
		const p = await makePerson();
		const html = await (await (await as('clerk')).fetch(`/members/${p.id}/edit`, { headers: { accept: 'text/html' } })).text();
		expect(html).toContain('placeholder="for example Jr."');
		expect(html).not.toContain('placeholder="Jr."');
	});
});
