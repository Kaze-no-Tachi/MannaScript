import { config } from './config';

/** Sends a plain-text email when SMTP is configured. Returns false (and sends nothing) otherwise. */
export async function sendMail(msg: { to: string; subject: string; text: string }): Promise<boolean> {
	if (!config.smtp.configured) return false;
	const nodemailer = await import('nodemailer');
	const transport = nodemailer.createTransport({
		host: config.smtp.host,
		port: config.smtp.port,
		secure: config.smtp.secure,
		auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined
	});
	try {
		await transport.sendMail({ from: config.smtp.from, ...msg });
		return true;
	} catch (e) {
		console.error('[mail] send failed:', (e as Error).message);
		return false;
	}
}
