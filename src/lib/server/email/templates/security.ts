/**
 * Security notices (required), sent to the user after the change. Never a code or a link that undoes the
 * change: only what happened, when, and "If this wasn't you, contact the church office".
 */
import { defineEmail, type EmailDef } from '../define';
import type { Block } from '../layout';

export type SecurityParams = { name: string; when: string; device?: string | null; ip?: string | null; detail?: string | null };

const WHY = 'You got this email because it is about the security of your MannaScript account. These emails cannot be turned off.';
const SAMPLE: SecurityParams = { name: 'Pat Example', when: 'Tuesday, December 22 at 2:14 pm', device: 'Chrome on Windows', ip: '203.0.113.24', detail: null };

function facts(p: SecurityParams): Block[] {
	const rows: [string, string][] = [['When', p.when]];
	if (p.device) rows.push(['Device', p.device]);
	if (p.ip) rows.push(['Internet address', p.ip]);
	return [{ rows }];
}

function notice(d: Pick<EmailDef<SecurityParams>, 'key' | 'label' | 'description' | 'subject' | 'intro'> & { detailLabel?: string; sample?: SecurityParams }) {
	return defineEmail<SecurityParams>({
		...d,
		group: 'account',
		required: true,
		defaultOn: true,
		digest: false,
		vars: { name: "the user's name", when: 'when it happened', detail: 'what changed (a passkey or app name)' },
		sample: d.sample ?? SAMPLE,
		values: (p) => ({ name: p.name, when: p.when, detail: p.detail ?? '' }),
		content: (p) => ({
			greeting: `Hello ${p.name},`,
			blocks: [...(p.detail && d.detailLabel ? [{ rows: [[d.detailLabel, p.detail]] as [string, string][] }] : []), ...facts(p)],
			after: [{ strong: "If this wasn't you, contact the church office." }],
			why: WHY
		})
	});
}

export const passwordChanged = notice({
	key: 'security_password_changed',
	label: 'Password changed',
	description: "After a user's password is changed.",
	subject: 'Your MannaScript password was changed',
	intro: 'The password for your MannaScript account was changed.'
});

export const twoFactorOff = notice({
	key: 'security_two_factor_off',
	label: 'Two-factor turned off or reset',
	description: 'After two-factor sign-in is turned off, or reset by an administrator.',
	subject: 'Two-factor sign-in was {detail} on your MannaScript account',
	intro: 'Two-factor sign-in was {detail} on your MannaScript account.',
	sample: { ...SAMPLE, detail: 'turned off' }
});

export const passkeyAdded = notice({
	key: 'security_passkey_added',
	label: 'Passkey added',
	detailLabel: 'Passkey',
	description: 'After a passkey is added to an account.',
	subject: 'A passkey was added to your MannaScript account',
	intro: 'A passkey was added to your MannaScript account. It can be used to sign in without a password.',
	sample: { ...SAMPLE, detail: 'Work laptop' }
});

export const appConnected = notice({
	key: 'security_app_connected',
	label: 'App connected',
	detailLabel: 'App',
	description: 'After an AI assistant or other app is connected to an account (MCP), or an app token is made.',
	subject: 'An app was connected to your MannaScript account',
	intro: 'An app was connected to your MannaScript account. It can read church records as you, and change them if you allowed it.',
	sample: { ...SAMPLE, detail: 'Claude' }
});

export const newDevice = notice({
	key: 'security_new_device',
	label: 'Signed in from a new device',
	description: 'After a sign-in from a device and place not seen in the last 90 days.',
	subject: 'New sign-in to your MannaScript account',
	intro: 'Your MannaScript account was signed in from a device we have not seen before.'
});

export const SECURITY_EMAILS = [passwordChanged, twoFactorOff, passkeyAdded, appConnected, newDevice];
