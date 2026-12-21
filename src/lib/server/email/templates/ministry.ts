/**
 * Visitation and Sunday school emails (optional). Names and next steps only: no addresses, notes or
 * phone numbers. The worker opens My visits (or their visit link) for the rest.
 */
import { count, defineEmail, shortDate } from '../define';

export type AssignedItem = { person: string; step: string | null };

export const visitAssigned = defineEmail<{ name: string; items: AssignedItem[]; url: string | null }>({
	key: 'visit_assigned',
	label: "You've been assigned a visit",
	group: 'visitation',
	required: false,
	defaultOn: true,
	digest: false,
	description: 'To a worker with an email, when a follow-up is assigned to them. Several within 10 minutes go in one email.',
	subject: "You've been assigned {visits}",
	intro: "You've been assigned {visits} at {church}.",
	vars: { name: "the worker's name", visits: '"a visit" or "3 visits"' },
	sample: { name: 'Pat', items: [{ person: 'Sam Visitor', step: 'Visit this week' }, { person: 'Lee Sample', step: 'Call about Sunday school' }], url: 'https://church.example.org/visitors?filter=mine' },
	values: (p) => ({ name: p.name, visits: p.items.length === 1 ? 'a visit' : count(p.items.length, 'visit') }),
	content: (p) => ({
		greeting: `Hello ${p.name},`,
		blocks: [{ list: p.items.map((i) => (i.step ? `${i.person}: ${i.step}` : i.person)) }],
		...(p.url ? { button: { label: 'Open My visits', url: p.url } } : {}),
		after: p.url ? [] : [{ small: 'The visitation leader will send you a link with their addresses.' }],
		why: 'You got this email because you are a visitation worker. The church office can turn these emails off.'
	})
});

export type DueItem = { person: string; step: string | null; due: string | null; overdue: boolean };

export const followUpsDue = defineEmail<{ name: string; items: DueItem[]; url: string | null }>({
	key: 'follow_ups_due',
	label: 'Follow-ups due this week',
	group: 'visitation',
	required: false,
	defaultOn: true,
	digest: true,
	description: 'Monday morning, to each worker with follow-ups due this week or overdue.',
	subject: 'Follow-ups due this week',
	intro: 'Here are your follow-ups that are due this week or overdue.',
	vars: { name: "the worker's name" },
	sample: {
		name: 'Pat',
		items: [
			{ person: 'Sam Visitor', step: 'Visit', due: '2026-12-18', overdue: true },
			{ person: 'Lee Sample', step: 'Call about Sunday school', due: '2026-12-23', overdue: false }
		],
		url: 'https://church.example.org/visitors?filter=mine'
	},
	values: (p) => ({ name: p.name }),
	content: (p) => ({
		greeting: `Hello ${p.name},`,
		blocks: [{ list: p.items.map((i) => `${i.person}${i.step ? `: ${i.step}` : ''}${i.due ? ` (${i.overdue ? 'was due' : 'due'} ${shortDate(i.due)})` : ''}`) }],
		...(p.url ? { button: { label: 'Open My visits', url: p.url } } : {}),
		after: p.url ? [] : [{ small: 'The visitation leader will send you a link with their addresses.' }],
		why: 'You got this email because you have follow-ups assigned to you.'
	})
});

export const missingLately = defineEmail<{ name: string; className: string; weeks: number; students: { name: string; lastPresent: string | null }[]; url: string | null }>({
	key: 'missing_lately',
	label: 'Missing lately',
	group: 'sundaySchool',
	required: false,
	defaultOn: false,
	digest: true,
	description: 'Monday, to each teacher: students who have missed the last Sundays in a row (the number set under Church details, Sunday school).',
	subject: 'Missing from {class} lately',
	intro: 'These students in {class} have missed the last {weeks} Sundays.',
	vars: { name: "the teacher's name", class: 'the class', weeks: 'how many Sundays' },
	sample: { name: 'Pat', className: 'Junior boys and girls (sample)', weeks: 3, students: [{ name: 'Sam Student', lastPresent: '2026-11-22' }, { name: 'Lee Sample', lastPresent: null }], url: 'https://church.example.org/sunday-school/my-class' },
	values: (p) => ({ name: p.name, class: p.className, weeks: String(p.weeks) }),
	content: (p) => ({
		greeting: `Hello ${p.name},`,
		blocks: [{ list: p.students.map((s) => `${s.name}${s.lastPresent ? `, last here ${shortDate(s.lastPresent)}` : ''}`) }, { p: 'A call or a card this week can mean a lot.' }],
		...(p.url ? { button: { label: 'Open My class', url: p.url } } : {}),
		why: 'You got this email because you teach this class.'
	})
});
