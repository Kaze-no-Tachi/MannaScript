/**
 * Giving, administrator and pastor emails, and the test email.
 * The statement email names no amounts: the statement itself is the attached PDF.
 */
import { count, defineEmail, plainList } from '../define';

export const statement = defineEmail<{ name: string; year: string; periodText: string; message: string; signerName: string; signerTitle: string }>({
	key: 'statement',
	label: 'Contribution statement',
	group: 'giving',
	required: true,
	defaultOn: true,
	digest: false,
	description: 'A giving statement, attached as a PDF. The body names no amounts.',
	subject: 'Your giving statement for {year} from {church}',
	intro: 'Your giving statement for {period} is attached as a PDF.',
	vars: { name: "the giver's name", year: 'the year', period: 'the period the statement covers' },
	sample: { name: 'Pat and Lee Example', year: '2026', periodText: 'January 1 to December 31, 2026', message: 'Thank you for your faithful giving to the Lord through the ministry of our church this year.', signerName: 'Pat Treasurer', signerTitle: 'Treasurer' },
	values: (p) => ({ name: p.name, year: p.year, period: p.periodText }),
	content: (p) => ({
		greeting: `${p.name},`,
		blocks: [...(p.message ? [{ p: p.message }] : []), ...(p.signerName || p.signerTitle ? [{ p: [p.signerName, p.signerTitle].filter(Boolean).join(', ') }] : [])],
		why: 'You got this email because you give to the church and an address is on file for you.'
	})
});

/** A letter from Letters, emailed: the letter as text, and the same letter attached as a PDF. */
export const letter = defineEmail<{ name: string; greeting: string; paragraphs: string[][]; closing: string; signer: string; ps: string }>({
	key: 'letter',
	label: 'Letter',
	group: 'pastor',
	required: true,
	defaultOn: true,
	digest: false,
	description: 'A letter written in MannaScript (Letters), sent by email when its template allows. The letter is attached as a PDF.',
	subject: 'A letter from {church}',
	intro: 'Here is a letter from {church}. It is also attached as a PDF to print or keep.',
	vars: { name: 'who the letter is to' },
	sample: {
		name: 'Pat and Lee Example',
		greeting: 'Dear Pat and Lee,',
		paragraphs: [['Thank you for worshiping with us on Sunday. It was a joy to have you, and we hope you felt at home.'], ['We would love to see you again. Our services are:', 'Sunday school 9:45 am', 'Sunday morning 11:00 am']],
		closing: 'In Christ,',
		signer: 'Pastor John Sample',
		ps: ''
	},
	values: (p) => ({ name: p.name }),
	content: (p) => ({
		greeting: p.greeting,
		blocks: [
			...p.paragraphs.flatMap((lines) => (lines.length > 1 ? [{ p: lines[0] }, { list: lines.slice(1) }] : [{ p: lines[0] ?? '' }])),
			{ p: p.closing },
			{ strong: p.signer },
			...(p.ps ? [{ p: `P.S. ${p.ps}` }] : [])
		],
		why: 'You got this email because the church office sent you this letter.'
	})
});

export const backupFailed = defineEmail<{ name: string; error: string; when: string }>({
	key: 'backup_failed',
	label: 'Backup failed',
	group: 'admins',
	required: true,
	defaultOn: true,
	digest: false,
	description: 'To administrators when the nightly backup fails.',
	subject: 'MannaScript: last night\'s backup failed',
	intro: "Last night's backup of MannaScript did not finish.",
	vars: { name: "the administrator's name" },
	sample: { name: 'Pat Admin', error: 'The backup folder is full.', when: 'Sunday, December 20 at 2:00 am' },
	values: (p) => ({ name: p.name }),
	content: (p) => ({
		greeting: `${p.name},`,
		blocks: [{ rows: [['When', p.when], ['What went wrong', p.error]] }, { p: 'Open Settings, Backups in MannaScript to make a backup now and see the earlier ones.' }],
		why: 'You got this email because you are a MannaScript administrator. These emails cannot be turned off.'
	})
});

export const backupOffsite = defineEmail<{ name: string; why: string }>({
	key: 'backup_offsite',
	label: 'Off-site backup needs attention',
	group: 'admins',
	required: true,
	defaultOn: true,
	digest: false,
	description: 'To administrators once a day while the off-site copy is failing or more than two days old.',
	subject: 'MannaScript: the off-site backup needs attention',
	intro: 'The off-site copy of the MannaScript backup needs attention.',
	vars: { name: "the administrator's name" },
	sample: { name: 'Pat Admin', why: 'The last good off-site copy was made 2026-12-16 02:00 UTC.' },
	values: (p) => ({ name: p.name }),
	content: (p) => ({
		greeting: `${p.name},`,
		blocks: [
			{ strong: p.why },
			{ p: 'Backups on the server itself are still being made, but a fire or a failed disk would take them too. Open Settings, Backups in MannaScript for details.' },
			{ small: 'You will get this email once a day until it is fixed.' }
		],
		why: 'You got this email because you are a MannaScript administrator. These emails cannot be turned off.'
	})
});

export const signInProblems = defineEmail<{ name: string; account: string; accountName: string; failures: number; since: string }>({
	key: 'sign_in_problems',
	label: 'Sign-in problems',
	group: 'admins',
	required: true,
	defaultOn: true,
	digest: false,
	description: 'To administrators when one account has 10 failed sign-ins in an hour.',
	subject: 'MannaScript: many failed sign-ins for {account}',
	intro: 'Someone has tried and failed to sign in as {account} many times in the last hour.',
	vars: { name: "the administrator's name", account: 'the account email' },
	sample: { name: 'Pat Admin', account: 'treasurer@example.org', accountName: 'Pat Treasurer', failures: 10, since: 'Tuesday, December 22 at 1:30 pm' },
	values: (p) => ({ name: p.name, account: p.account }),
	content: (p) => ({
		greeting: `${p.name},`,
		blocks: [
			{ rows: [['Account', p.accountName ? `${p.accountName} (${p.account})` : p.account], ['Failed sign-ins', String(p.failures)], ['Since', p.since]] },
			{ p: 'MannaScript is already slowing down sign-in attempts for this account. If the account holder did not forget their password, open Audit history to see where the attempts came from, and consider turning on two-factor for them.' }
		],
		why: 'You got this email because you are a MannaScript administrator. These emails cannot be turned off.'
	})
});

export type WeeklySummary = {
	name: string;
	sunday: string;
	services: [string, string][];
	visitors: string[];
	salvations: string[];
	baptisms: string[];
	overdue: number;
	birthdays: string[];
	anniversaries: string[];
	url: string;
};

export const weeklySummary = defineEmail<WeeklySummary>({
	key: 'weekly_summary',
	label: 'Weekly summary',
	group: 'pastor',
	required: false,
	defaultOn: false,
	digest: true,
	description: "Monday, to the roles chosen below: last Sunday's attendance, new visitors, salvations and baptisms, overdue follow-ups, birthdays and anniversaries. Counts and names only.",
	subject: 'The week at {church}',
	intro: 'Here is the week at {church}.',
	vars: { name: "the reader's name" },
	sample: {
		name: 'Pastor Smith',
		sunday: 'December 20',
		services: [['Sunday school', '84'], ['Sunday morning', '132'], ['Sunday evening', '61']],
		visitors: ['Sam Visitor', 'Lee and Kim Sample'],
		salvations: ['Sam Visitor'],
		baptisms: [],
		overdue: 4,
		birthdays: ['Pat Example (Tuesday)'],
		anniversaries: ['Lee and Kim Sample (Friday)'],
		url: 'https://church.example.org/'
	},
	values: (p) => ({ name: p.name }),
	content: (p) => ({
		greeting: `${p.name},`,
		blocks: [
			{ heading: `Sunday, ${p.sunday}` },
			p.services.length ? { rows: p.services } : { small: 'No head counts were entered.' },
			{ heading: 'New visitors' },
			p.visitors.length ? { list: p.visitors } : { small: 'None recorded.' },
			{ heading: 'Salvations and baptisms' },
			p.salvations.length || p.baptisms.length
				? { list: [...p.salvations.map((n) => `Saved: ${n}`), ...p.baptisms.map((n) => `Baptized: ${n}`)] }
				: { small: 'None recorded.' },
			{ heading: 'Follow-ups' },
			{ p: p.overdue ? `${count(p.overdue, 'follow-up')} overdue.` : 'None overdue.' },
			{ heading: 'This week' },
			p.birthdays.length || p.anniversaries.length
				? { list: [...p.birthdays.map((n) => `Birthday: ${n}`), ...p.anniversaries.map((n) => `Anniversary: ${n}`)] }
				: { small: 'No birthdays or anniversaries.' }
		],
		button: { label: 'Open MannaScript', url: p.url },
		why: 'You got this email because your role gets the weekly summary.'
	})
});

export const testEmail = defineEmail<{ name: string; url: string }>({
	key: 'test',
	label: 'Test email',
	group: 'system',
	required: true,
	defaultOn: true,
	digest: false,
	editable: false,
	description: 'Sent from Settings, Email to check the layout and the mail server.',
	subject: 'MannaScript test email',
	intro: 'This is a test from MannaScript. If you can read this, email is working.',
	vars: {},
	sample: { name: 'Pat Admin', url: 'https://church.example.org/' },
	values: () => ({}),
	content: (p) => ({
		greeting: `Hello ${p.name},`,
		blocks: [
			{ p: 'Every email MannaScript sends looks like this: the church name at the top, one clear button where there is something to do, and the church address at the bottom.' },
			{ rows: [['Sample', 'Sunday morning service'], ['Count', '132']] },
			{ list: ['A sample list item', 'Another sample item'] }
		],
		button: { label: 'Open MannaScript', url: p.url },
		after: [{ small: `Sample people only. ${plainList(['No records', 'no giving', 'no notes'])} are in this email.` }],
		why: 'You got this email because someone sent a test from Settings, Email.'
	})
});
