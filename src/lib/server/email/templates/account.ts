/** Account emails (all required): the invite, the password link, and access changed. */
import { defineEmail, rolesInWords, plainList } from '../define';

const SAMPLE_URL = 'https://church.example.org/reset-password/sample-link-for-preview';

export const invite = defineEmail<{ name: string; inviter: string; roles: string[]; url: string; expiresHours: number; google: boolean }>({
	key: 'invite',
	label: 'Invite',
	group: 'account',
	required: true,
	defaultOn: true,
	digest: false,
	description: 'When a user is added without a password: who added them, their roles, and a link to set a password.',
	subject: "{inviter} added you to {church}'s MannaScript",
	intro: "{inviter} added you to {church}'s MannaScript as {roles}.",
	vars: { name: "the new user's name", inviter: 'who added them', roles: 'their roles in plain words, like "a Clerk and Treasurer"' },
	sample: { name: 'Pat Example', inviter: 'Pastor Smith', roles: ['Clerk', 'Treasurer'], url: SAMPLE_URL, expiresHours: 48, google: true },
	values: (p) => ({ name: p.name, inviter: p.inviter, roles: rolesInWords(p.roles) }),
	content: (p) => ({
		preheader: 'Set your password to start using MannaScript.',
		greeting: `Hello ${p.name},`,
		blocks: [{ p: 'MannaScript is where the church keeps its records: the church book, attendance, visitation and giving.' }],
		button: { label: 'Set your password', url: p.url },
		after: [
			{ small: `The link works once and expires in ${p.expiresHours} hours. If it expires, ask the church office for a new one.` },
			...(p.google ? [{ small: 'Or sign in with Google using this email address.' }] : []),
			{ small: "If you weren't expecting this, you can ignore this email." }
		],
		why: `You got this email because ${p.inviter} added you as a MannaScript user.`
	})
});

export const passwordLink = defineEmail<{ name: string; url: string; expiresHours: number }>({
	key: 'password_link',
	label: 'Password link',
	group: 'account',
	required: true,
	defaultOn: true,
	digest: false,
	description: 'A link to set a new password, made by an administrator on the Users page.',
	subject: 'Set your MannaScript password',
	intro: 'Use the button below to set your MannaScript password.',
	vars: { name: "the user's name" },
	sample: { name: 'Pat Example', url: SAMPLE_URL, expiresHours: 48 },
	values: (p) => ({ name: p.name }),
	content: (p) => ({
		preheader: 'A link to set your MannaScript password.',
		greeting: `Hello ${p.name},`,
		button: { label: 'Set your password', url: p.url },
		after: [{ small: `The link works once and expires in ${p.expiresHours} hours.` }, { small: "If you didn't ask for this, you can ignore it. Your password stays the same." }],
		why: 'You got this email because someone at the church office made a password link for your account.'
	})
});

export const accessChanged = defineEmail<{ name: string; by: string; roles: string[] }>({
	key: 'access_changed',
	label: 'Access changed',
	group: 'account',
	required: true,
	defaultOn: true,
	digest: false,
	description: "When someone's roles change: their new roles in plain words.",
	subject: "Your access to {church}'s MannaScript changed",
	intro: '{by} changed what you can do in MannaScript.',
	vars: { name: "the user's name", by: 'who changed it' },
	sample: { name: 'Pat Example', by: 'Pastor Smith', roles: ['Clerk', 'Sunday school superintendent'] },
	values: (p) => ({ name: p.name, by: p.by }),
	content: (p) => ({
		greeting: `Hello ${p.name},`,
		blocks: [p.roles.length ? { strong: `Your roles now: ${plainList(p.roles)}.` } : { strong: 'You have no roles now, so you can sign in but see very little.' }],
		after: [{ small: "If this wasn't expected, contact the church office." }],
		why: 'You got this email because your MannaScript access changed. These emails cannot be turned off.'
	})
});
