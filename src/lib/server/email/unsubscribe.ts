/** The unsubscribe link in a digest: signed for one recipient and one digest, and nothing else. */
import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from '../config';
import { emailDef, isEmailKey } from './catalog';

const RECIPIENT = /^(user:[A-Za-z0-9_-]{1,64}|person:[0-9a-f-]{36})$/;

function unsubscribeKey() {
	return createHmac('sha256', config.authSecret).update('mannascript unsubscribe').digest();
}
function sign(payload: string) {
	return createHmac('sha256', unsubscribeKey()).update(payload).digest('base64url').slice(0, 32);
}

/** A token that unsubscribes this one recipient from this one digest, and nothing else. */
export function unsubscribeToken(recipient: string, key: string) {
	const payload = Buffer.from(`${recipient}|${key}`).toString('base64url');
	return `${payload}.${sign(payload)}`;
}

export function readUnsubscribeToken(token: string): { recipient: string; key: string } | null {
	const [payload, sig] = token.split('.');
	if (!payload || !sig) return null;
	const want = Buffer.from(sign(payload));
	const got = Buffer.from(sig);
	if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
	const [recipient, key] = Buffer.from(payload, 'base64url').toString('utf8').split('|');
	if (!RECIPIENT.test(recipient ?? '') || !key || !isEmailKey(key) || !emailDef(key).digest) return null;
	return { recipient, key };
}

export const unsubscribeUrl = (recipient: string, key: string) => `${config.baseUrl.replace(/\/$/, '')}/unsubscribe/${unsubscribeToken(recipient, key)}`;

