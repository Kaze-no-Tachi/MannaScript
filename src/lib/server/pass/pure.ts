/**
 * Pass helpers with no database: the service-hours window and the device label. Times are the server's
 * own clock (the church's time zone, TZ), as everywhere else in MannaScript.
 */

export interface WindowService {
	name: string;
	/** 0 = Sunday ... 6 = Saturday. */
	weekday: number;
	/** HH:MM, 24-hour. */
	time: string;
	active: boolean;
}

export interface WindowSettings {
	/** Minutes before each service time that passes start working. */
	minutesBefore: number;
	/** Minutes after each service time that passes keep working. */
	minutesAfter: number;
}

export const DEFAULT_WINDOW: WindowSettings = { minutesBefore: 90, minutesAfter: 180 };

export type PassWindow =
	| { open: true; service: string; until: Date }
	| { open: false; opensAt: Date | null; message: string };

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** "8:15 am", "6:30 pm", "12:00 pm". */
export function clockTime(d: Date) {
	const h = d.getHours();
	const m = String(d.getMinutes()).padStart(2, '0');
	return `${h % 12 === 0 ? 12 : h % 12}:${m} ${h < 12 ? 'am' : 'pm'}`;
}

function sameDay(a: Date, b: Date) {
	return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** "This opens on Sunday at 8:15 am", or "today at" when it is later today. */
export function opensMessage(opensAt: Date | null, now: Date) {
	if (!opensAt) return 'This opens around service times. No services are set up yet, so ask the church office.';
	return sameDay(opensAt, now) ? `This opens today at ${clockTime(opensAt)}.` : `This opens on ${WEEKDAYS[opensAt.getDay()]} at ${clockTime(opensAt)}.`;
}

/**
 * Whether passes work right now: within minutesBefore and minutesAfter of any active service. When
 * closed, when it opens next (within the coming week) and the sentence to show.
 */
export function passWindow(now: Date, services: WindowService[], settings: WindowSettings = DEFAULT_WINDOW): PassWindow {
	const before = settings.minutesBefore * 60_000;
	const after = settings.minutesAfter * 60_000;
	let openUntil: Date | null = null;
	let openService = '';
	let next: Date | null = null;
	for (const s of services) {
		if (!s.active) continue;
		const m = /^(\d{1,2}):(\d{2})$/.exec(s.time);
		if (!m) continue;
		// Yesterday's service can still be open after midnight; look a full week ahead for the next one.
		for (let offset = -1; offset <= 8; offset++) {
			const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset, Number(m[1]), Number(m[2]), 0, 0);
			if (day.getDay() !== s.weekday) continue;
			const start = new Date(day.getTime() - before);
			const end = new Date(day.getTime() + after);
			if (start <= now && now <= end) {
				if (!openUntil || end > openUntil) {
					openUntil = end;
					openService = s.name;
				}
			} else if (start > now && (!next || start < next)) next = start;
		}
	}
	if (openUntil) return { open: true, service: openService, until: openUntil };
	return { open: false, opensAt: next, message: opensMessage(next, now) };
}

/** "iPhone, Safari", "Android phone, Chrome", "Windows computer, Edge": a name for the device list. */
export function deviceLabel(ua: string | null | undefined) {
	const u = ua ?? '';
	const device = /iPad/.test(u)
		? 'iPad'
		: /iPhone|iPod/.test(u)
			? 'iPhone'
			: /Android/.test(u)
				? /Mobile/.test(u)
					? 'Android phone'
					: 'Android tablet'
				: /CrOS/.test(u)
					? 'Chromebook'
					: /Windows/.test(u)
						? 'Windows computer'
						: /Macintosh|Mac OS X/.test(u)
							? 'Mac'
							: /Linux/.test(u)
								? 'Linux computer'
								: 'Unknown device';
	const browser = /EdgA?\//.test(u)
		? 'Edge'
		: /SamsungBrowser\//.test(u)
			? 'Samsung Internet'
			: /Firefox\/|FxiOS\//.test(u)
				? 'Firefox'
				: /OPR\//.test(u)
					? 'Opera'
					: /Chrome\/|CriOS\//.test(u)
						? 'Chrome'
						: /Safari\//.test(u)
							? 'Safari'
							: '';
	return browser ? `${device}, ${browser}` : device;
}
