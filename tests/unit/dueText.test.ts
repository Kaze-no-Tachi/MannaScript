import { describe, it, expect } from 'vitest';
import { dueText } from '../../src/lib/visitation';

describe('dueText', () => {
	const today = new Date(2026, 11, 20);
	it('says today, tomorrow and how late', () => {
		expect(dueText('2026-12-20', today)).toBe('Due today');
		expect(dueText('2026-12-21', today)).toBe('Due tomorrow');
		expect(dueText('2026-12-19', today)).toBe('1 day late');
		expect(dueText('2026-12-18', today)).toBe('2 days late');
	});
	it('gives the date further out, with the year when it is another year', () => {
		expect(dueText('2026-12-24', today)).toBe('Due Dec 24');
		expect(dueText('2027-01-05', today)).toBe('Due Jan 5, 2027');
	});
});
