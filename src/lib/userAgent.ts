/**
 * A browser's user agent as a person would say it: "Chrome on Windows", "Safari on iPhone". Client-safe,
 * so the Users page, the sessions list and new-device checks all describe a device the same way.
 */

export type DeviceParts = { browser: string | null; os: string | null };

/** The browser and operating system named in a user agent, or null for each part that isn't recognized. */
export function parseUserAgent(ua: string | null | undefined): DeviceParts {
	const s = (ua ?? '').trim();
	if (!s) return { browser: null, os: null };
	let os: string | null = null;
	// Phones and tablets first: their user agents also say "Mac OS X" or "Linux".
	if (/iPhone|iPod/.test(s)) os = 'iPhone';
	else if (/iPad/.test(s)) os = 'iPad';
	else if (/Android/.test(s)) os = 'Android';
	else if (/CrOS/.test(s)) os = 'ChromeOS';
	else if (/Windows/.test(s)) os = 'Windows';
	else if (/Macintosh|Mac OS X/.test(s)) os = 'Mac';
	else if (/Linux/.test(s)) os = 'Linux';

	let browser: string | null = null;
	// Order matters: Edge and Opera also say Chrome, and Chrome also says Safari.
	if (/\bEdg(e|A|iOS)?\//.test(s)) browser = 'Edge';
	else if (/\bOPR\/|\bOpera\b/.test(s)) browser = 'Opera';
	else if (/\bSamsungBrowser\//.test(s)) browser = 'Samsung Internet';
	else if (/\bFirefox\/|\bFxiOS\//.test(s)) browser = 'Firefox';
	else if (/\bChrome\/|\bCriOS\/|\bChromium\//.test(s)) browser = 'Chrome';
	else if (/\bSafari\//.test(s) && /\bVersion\//.test(s)) browser = 'Safari';
	return { browser, os };
}

/** "Chrome on Windows"; "Safari" or "Windows computer" when only one part is known; "Unknown device" otherwise. */
export function describeUserAgent(ua: string | null | undefined): string {
	const { browser, os } = parseUserAgent(ua);
	if (browser && os) return `${browser} on ${os}`;
	if (browser) return browser;
	if (os) return os === 'iPhone' || os === 'iPad' ? os : os === 'Android' ? 'Android device' : `${os} computer`;
	return 'Unknown device';
}
