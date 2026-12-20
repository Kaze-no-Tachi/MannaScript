/**
 * /pass: on a phone without a pass, the email form ("Send me a link"); with one, the person's home, their
 * jobs as big buttons. The form gives the same answer whatever is typed.
 */
import { PASS_COOKIE, SENT_MESSAGE, clearPassCookie, currentWindow, loadPass, requestPassLink } from '#lib/server/pass';
import { isMailConfigured } from '#lib/server/mail';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async (event) => {
	const pass = await loadPass(event);
	if (!pass) {
		// A cookie that no longer works (revoked, expired, or the person left): drop it and say so.
		const inactive = Boolean(event.cookies.get(PASS_COOKIE));
		if (inactive) clearPassCookie(event.cookies);
		return { mode: 'setup' as const, mailReady: await isMailConfigured(), inactive };
	}
	const w = await currentWindow();
	return {
		mode: 'home' as const,
		jobs: pass.jobs,
		window: w.open ? { open: true, message: `Open for ${w.service} until ${w.until.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).toLowerCase()}.` } : { open: false, message: w.message },
		// Just set up: show the home-screen steps open.
		fresh: Date.now() - pass.device.createdAt.getTime() < 10 * 60_000
	};
};

export const actions: Actions = {
	send: async ({ request, locals }) => {
		const fd = await request.formData();
		// The emails go out in the background, so the answer does not reveal whether one was sent.
		await requestPassLink({ email: fd.get('email') }, locals.ip ?? null);
		return { sent: SENT_MESSAGE };
	}
};
