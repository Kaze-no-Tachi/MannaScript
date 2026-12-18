/** Value parsing for imports. Each returns null for blank input and throws a readable Error for bad input. */

export type DateOrder = 'MDY' | 'YMD' | 'DMY';

export function parseDate(raw: string | undefined, order: DateOrder = 'MDY'): string | null {
	const s = (raw ?? '').trim();
	if (!s) return null;
	let y: number, m: number, d: number;
	const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[T ].*)?$/.exec(s);
	const parts = /^(\d{1,4})[/.-](\d{1,2})[/.-](\d{1,4})(?: .*)?$/.exec(s);
	if (iso) [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
	else if (parts) {
		const [a, b, c] = [Number(parts[1]), Number(parts[2]), Number(parts[3])];
		if (parts[1].length === 4 || order === 'YMD') [y, m, d] = [a, b, c];
		else if (order === 'DMY') [d, m, y] = [a, b, c];
		else [m, d, y] = [a, b, c];
		if (y < 100) y += y >= 30 ? 1900 : 2000;
	} else throw new Error(`"${s}" is not a date`);
	const dt = new Date(Date.UTC(y, m - 1, d));
	if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) throw new Error(`"${s}" is not a real date`);
	return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/** "$1,234.50", "1234.5", "(12.00)" and "-12" all work. Returns integer cents. */
export function parseMoney(raw: string | undefined): number | null {
	let s = (raw ?? '').trim();
	if (!s) return null;
	let neg = false;
	if (/^\(.*\)$/.test(s)) {
		neg = true;
		s = s.slice(1, -1);
	}
	s = s.replace(/[$,\s]/g, '');
	if (s.startsWith('-')) {
		neg = !neg;
		s = s.slice(1);
	}
	if (!/^\d+(\.\d{1,2})?$/.test(s)) throw new Error(`"${raw}" is not an amount`);
	const [whole, frac = ''] = s.split('.');
	const cents = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
	return neg ? -cents : cents;
}

export function parseBool(raw: string | undefined): boolean | null {
	const s = (raw ?? '').trim().toLowerCase();
	if (!s) return null;
	if (['y', 'yes', 'true', '1', 'x'].includes(s)) return true;
	if (['n', 'no', 'false', '0'].includes(s)) return false;
	throw new Error(`"${raw}" is not yes or no`);
}

export function clean(raw: string | undefined): string | null {
	const s = (raw ?? '').trim();
	return s ? s : null;
}
