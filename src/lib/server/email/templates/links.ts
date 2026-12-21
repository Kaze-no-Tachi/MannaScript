/** Passes and visit links (required). The links open data, so they are short-lived and say not to forward them. */
import { defineEmail } from '../define';

export const passLink = defineEmail<{ firstName: string; url: string; minutes: number }>({
	key: 'pass_link',
	label: 'Pass setup link',
	group: 'passes',
	required: true,
	defaultOn: true,
	digest: false,
	description: 'An usher or teacher asked for a link to set up their pass on a phone.',
	subject: 'Your pass for {church}',
	intro: 'Open this link on the phone or tablet you will use at church. It sets up your pass for {church}.',
	vars: { firstName: 'their first name' },
	sample: { firstName: 'Pat', url: 'https://church.example.org/pass/in/sample-link-for-preview', minutes: 15 },
	values: (p) => ({ firstName: p.firstName }),
	content: (p) => ({
		greeting: `Hello ${p.firstName},`,
		button: { label: 'Set up this phone', url: p.url },
		after: [
			{ small: `The link works once and stops working in ${p.minutes} minutes. After that, open the page from your home screen.` },
			{ small: 'If you did not ask for this, you can ignore this email.' }
		],
		why: 'You got this email because someone asked for a pass link for this address.'
	})
});

export const passNewPhone = defineEmail<{ firstName: string }>({
	key: 'pass_new_phone',
	label: 'Pass set up on a new phone',
	group: 'passes',
	required: true,
	defaultOn: true,
	digest: false,
	description: 'A pass was set up on a third phone, so the oldest one stopped working.',
	subject: 'Your pass for {church} was set up on a new phone',
	intro: "Your pass was set up on a new phone. If this wasn't you, tell the church office.",
	vars: { firstName: 'their first name' },
	sample: { firstName: 'Pat' },
	values: (p) => ({ firstName: p.firstName }),
	content: (p) => ({
		greeting: `Hello ${p.firstName},`,
		blocks: [{ p: 'The oldest phone that held your pass no longer works.' }],
		why: 'You got this email because it is about the security of your pass. These emails cannot be turned off.'
	})
});

export const visitLink = defineEmail<{ name: string; url: string; until: string }>({
	key: 'visit_link',
	label: 'Visit link',
	group: 'passes',
	required: true,
	defaultOn: true,
	digest: false,
	description: "A worker's visits, sent by the visitation leader.",
	subject: 'Your visits',
	intro: 'Here are your visits.',
	vars: { name: "the worker's name" },
	sample: { name: 'Pat', url: 'https://church.example.org/v/sample-link-for-preview', until: 'Thursday, December 24 at 9:00 pm' },
	values: (p) => ({ name: p.name }),
	content: (p) => ({
		greeting: `Hello ${p.name},`,
		button: { label: 'Open your visits', url: p.url },
		after: [{ small: `The link works until ${p.until}.` }, { strong: "Don't forward it: it opens the addresses of the people you are visiting." }],
		why: 'You got this email because the visitation leader sent you your visits.'
	})
});
