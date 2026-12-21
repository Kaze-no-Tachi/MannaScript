/** Every email MannaScript sends, in the order Settings, Email lists them. */
import type { EmailDef } from './define';
import { accessChanged, invite, passwordLink } from './templates/account';
import { SECURITY_EMAILS } from './templates/security';
import { passLink, passNewPhone, visitLink } from './templates/links';
import { followUpsDue, missingLately, visitAssigned } from './templates/ministry';
import { backupFailed, backupOffsite, letter, signInProblems, statement, testEmail, weeklySummary } from './templates/office';

export const EMAILS: EmailDef[] = [
	invite,
	passwordLink,
	...SECURITY_EMAILS,
	accessChanged,
	passLink,
	passNewPhone,
	visitLink,
	visitAssigned,
	followUpsDue,
	missingLately,
	statement,
	letter,
	backupFailed,
	backupOffsite,
	signInProblems,
	weeklySummary,
	testEmail
];

const BY_KEY = new Map(EMAILS.map((e) => [e.key, e]));

export function emailDef(key: string): EmailDef {
	const d = BY_KEY.get(key);
	if (!d) throw new Error(`unknown email ${key}`);
	return d;
}

export const isEmailKey = (key: string) => BY_KEY.has(key);
