/**
 * Mailing labels on Avery 5160 (and its look-alikes): 30 to a US letter sheet, 3 across and 10 down,
 * each 2 5/8 by 1 inch. The numbers here go to templates/labels.typ, so the layout is tested in one place.
 */

export const AVERY_5160 = {
	pageWidth: 8.5,
	pageHeight: 11,
	columns: 3,
	rows: 10,
	labelWidth: 2.625,
	labelHeight: 1,
	marginTop: 0.5,
	marginLeft: 0.1875,
	/** Space between columns; rows touch. */
	gutter: 0.125
} as const;

export const LABELS_PER_SHEET = AVERY_5160.columns * AVERY_5160.rows;

/** Splits labels into sheets of 30. */
export function labelSheets<T>(labels: readonly T[]): T[][] {
	const out: T[][] = [];
	for (let i = 0; i < labels.length; i += LABELS_PER_SHEET) out.push(labels.slice(i, i + LABELS_PER_SHEET));
	return out;
}

/** "The Demoford Family", from the head's last name, or the household's name without " household". */
export function familyName(householdName: string | null, headLastName: string | null): string {
	const surname = headLastName?.trim() || (householdName ?? '').replace(/\s+household$/i, '').replace(/^the\s+/i, '').replace(/\s+family$/i, '').trim();
	return surname ? `The ${surname} Family` : (householdName ?? '');
}

export interface MailingLabel {
	name: string;
	lines: string[];
}
