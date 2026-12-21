import { describe, it, expect } from 'vitest';
import {
	ADDRESS_BOX,
	ADDRESS_MAX_LINES,
	FIELD_KEYS,
	LATE_KEYS,
	MERGE_FIELDS,
	WINDOW_10,
	addressee,
	fieldError,
	fieldsIn,
	fitsWindow,
	householdGreeting,
	merge,
	paragraphs,
	unknownFields,
	unmerge,
	usesEvent,
	type GreetPerson
} from '../../src/lib/letters';

const EM_DASH = '\u2014';
const person = (firstName: string, role: string, age: number | null, lastName = 'Demoford', preferredName: string | null = null): GreetPerson => ({ firstName, lastName, role, age, preferredName });

describe('merge fields', () => {
	it('has exactly the fields the prompt lists', () => {
		expect([...FIELD_KEYS].sort()).toEqual(
			['first_name', 'last_name', 'full_name', 'household_greeting', 'family_name', 'address_block', 'first_visit_date', 'last_attended', 'class_name', 'church_name', 'pastor_name', 'service_times', 'today', 'note', 'event_name', 'event_date', 'event_time', 'event_place'].sort()
		);
	});

	it.each(MERGE_FIELDS.map((f) => [f.key, f] as const))('%s fills in with sample data, and prints blank when missing', (key, f) => {
		const text = `Before {${key}} after.`;
		expect(merge(text, { [key]: f.sample })).toBe(`Before ${f.sample} after.`);
		expect(merge(text, {})).toBe('Before  after.');
		expect(f.sample).not.toContain(EM_DASH);
		expect(f.label).not.toContain(EM_DASH);
	});

	it('drops a line that held only a field with no value', () => {
		expect(merge('Our services are:\n{service_times}\nCome again.', { service_times: '' })).toBe('Our services are:\nCome again.');
		expect(merge('Our services are:\n{service_times}', { service_times: 'Sunday 11:00 am' })).toBe('Our services are:\nSunday 11:00 am');
		expect(merge('A\n  {note}  \nB', {}, LATE_KEYS)).toBe('A\n  {note}  \nB');
	});

	it('keeps the note and event fields as written in a draft, filling the rest', () => {
		expect(merge('{first_name}: {note} on {event_date}', { first_name: 'Caleb', note: 'x', event_date: 'y' }, LATE_KEYS)).toBe('Caleb: {note} on {event_date}');
	});

	it('rejects unknown fields, however they are written', () => {
		expect(unknownFields('Dear {first_name}, {First Name} {nme} {}')).toEqual(['First Name', 'nme', '']);
		expect(fieldError('Hello {first_name}')).toBeNull();
		expect(fieldError('Hello {firstname}')).toMatch(/\{firstname\} is not a merge field/);
		expect(fieldError('{a} and {b}')).toMatch(/are not merge fields/);
		// An unknown field is never filled in, so it could never print as if it were.
		expect(merge('{firstname}', { first_name: 'Caleb' })).toBe('{firstname}');
	});

	it('knows which templates ask for an event', () => {
		expect(usesEvent('Come to {event_name}')).toBe(true);
		expect(usesEvent('Dear {first_name}')).toBe(false);
		expect(fieldsIn('{a} {b} {a}')).toEqual(['a', 'b']);
	});

	it('puts one person\'s details back as fields, longest first', () => {
		const values = { first_name: 'Caleb', full_name: 'Caleb Demoford', church_name: 'Maranatha Baptist Church', first_visit_date: 'December 14, 2026', last_name: 'Li' };
		expect(unmerge('Caleb Demoford visited Maranatha Baptist Church on December 14, 2026. Thanks, Caleb. Li', values)).toBe('{full_name} visited {church_name} on {first_visit_date}. Thanks, {first_name}. Li');
	});
});

describe('household greeting', () => {
	it('greets one adult by first name', () => {
		expect(householdGreeting([person('Ruth', 'head', 70)])).toBe('Dear Ruth');
	});

	it('greets a couple, head first', () => {
		expect(householdGreeting([person('Martha', 'spouse', 40), person('Caleb', 'head', 42)])).toBe('Dear Caleb and Martha');
	});

	it('greets a single parent, never the children by name', () => {
		expect(householdGreeting([person('Timmy', 'child', 8), person('Ruth', 'head', 35), person('Sue', 'child', 11)])).toBe('Dear Ruth');
	});

	it('uses the preferred name, and greets everyone when no one is an adult', () => {
		expect(householdGreeting([person('Josiah', 'head', 50, 'Demoford', 'Joe')])).toBe('Dear Joe');
		expect(householdGreeting([person('Timmy', 'child', 8)])).toBe('Dear Timmy');
		expect(householdGreeting([person('Timmy', 'child', 8), person('Sue', 'child', 11)])).toBe('Dear Timmy and Sue');
	});

	it('names the envelope for a couple, one person, or the family', () => {
		expect(addressee([person('Caleb', 'head', 42), person('Martha', 'spouse', 40)], 'The Demoford Family')).toBe('Caleb and Martha Demoford');
		expect(addressee([person('Caleb', 'head', 42), person('Ann', 'spouse', 40, 'Sample')], 'The Demoford Family')).toBe('Caleb Demoford and Ann Sample');
		expect(addressee([person('Ruth', 'head', 35)], 'The Demoford Family')).toBe('Ruth Demoford');
		expect(addressee([person('Ruth', 'head', 35), person('Timmy', 'child', 8)], 'The Demoford Family')).toBe('The Demoford Family');
	});
});

describe('the body', () => {
	it('makes paragraphs, line breaks and bold, and drops a paragraph left empty', () => {
		const p = paragraphs('First **bold** line\nsecond line\n\n\n  \n\nLast\r\n\r\n');
		expect(p).toEqual([
			{ lines: [[{ text: 'First ', bold: false }, { text: 'bold', bold: true }, { text: ' line', bold: false }], [{ text: 'second line', bold: false }]] },
			{ lines: [[{ text: 'Last', bold: false }]] }
		]);
		expect(paragraphs(merge('One\n\n{note}\n\nTwo', { note: '' }))).toHaveLength(2);
	});

	it('leaves an unmatched ** as typed', () => {
		expect(paragraphs('5 ** 2')[0].lines[0]).toEqual([{ text: '5 ** 2', bold: false }]);
	});
});

describe('#10 window envelope', () => {
	it('the window is where a letter folded in thirds sits in a #10 envelope', () => {
		expect(WINDOW_10.left).toBe(0.875);
		expect(WINDOW_10.width).toBe(4.5);
		expect(WINDOW_10.height).toBe(1.125);
		// 4 1/8 inch envelope, window 1/2 inch from the bottom, an 11 inch page folded in thirds resting at the bottom.
		expect(WINDOW_10.top).toBeCloseTo(2.0417, 3);
	});

	it('places the address block inside the window, with room to spare', () => {
		expect(fitsWindow(ADDRESS_BOX)).toBe(true);
		// Room for the most lines the address can have, at about 11 points with tight leading.
		expect(ADDRESS_MAX_LINES * (11 * 1.25) / 72).toBeLessThanOrEqual(ADDRESS_BOX.height);
		// And a box that strays out of the window fails.
		expect(fitsWindow({ ...ADDRESS_BOX, top: 1.9 })).toBe(false);
		expect(fitsWindow({ ...ADDRESS_BOX, left: 0.8 })).toBe(false);
		expect(fitsWindow({ ...ADDRESS_BOX, width: 4.5 })).toBe(false);
	});
});
