/**
 * A report's chart as plain SVG text: a line or bar chart with at most two series (this range, and the
 * same range last year). The same SVG shows on screen and goes into the PDF, so what prints is what was
 * on screen. No library, no outside requests, no scripts. Text is escaped.
 */
import type { ReportChart } from './reports';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export interface ChartColors {
	/** This range. */
	main: string;
	/** Last year, beside it. */
	prior: string;
	grid: string;
	text: string;
}

/** Colors for print and for the screen's light theme; the screen passes CSS variables instead. */
export const PRINT_COLORS: ChartColors = { main: '#1F4E79', prior: '#A9B4C2', grid: '#E3E6EB', text: '#5B6573' };

function niceTop(max: number) {
	if (max <= 0) return 10;
	const mag = 10 ** Math.floor(Math.log10(max));
	for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * mag >= max) return m * mag;
	return 10 * mag;
}

function axisText(v: number, cents: boolean) {
	if (!cents) return v >= 10_000 ? `${Math.round(v / 1000)}k` : v.toLocaleString('en-US');
	const d = v / 100;
	return d >= 10_000 ? `$${Math.round(d / 1000)}k` : `$${d.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
}

/** A one-sentence description for screen readers (the numbers are also in the table). */
export function chartSummary(c: ReportChart): string {
	const parts = c.series.map((s) => {
		const vals = s.values.filter((v): v is number => v !== null);
		if (!vals.length) return `${s.label}: nothing yet`;
		const fmt = (v: number) => (c.valueType === 'cents' ? `$${Math.round(v / 100).toLocaleString('en-US')}` : v.toLocaleString('en-US'));
		return `${s.label}: from ${fmt(Math.min(...vals))} to ${fmt(Math.max(...vals))}, total ${fmt(vals.reduce((a, b) => a + b, 0))}`;
	});
	return `${c.title}. ${parts.join('. ')}.`;
}

export function chartSvg(c: ReportChart, colors: ChartColors = PRINT_COLORS, size = { width: 640, height: 220 }): string {
	const W = size.width;
	const H = size.height;
	const L = 52;
	const R = 12;
	const T = 14;
	const B = c.series.length > 1 ? 44 : 28;
	const n = c.labels.length;
	const all = c.series.flatMap((s) => s.values.filter((v): v is number => v !== null));
	const top = niceTop(Math.max(0, ...all));
	const cents = c.valueType === 'cents';
	const y = (v: number) => T + (H - T - B) * (1 - v / top);
	const plotW = W - L - R;
	const out: string[] = [];
	out.push(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${esc(chartSummary(c))}" font-family="sans-serif" font-size="11">`);
	for (const t of [0, top / 2, top]) {
		out.push(`<line x1="${L}" x2="${W - R}" y1="${y(t).toFixed(1)}" y2="${y(t).toFixed(1)}" stroke="${colors.grid}" stroke-width="1"/>`);
		out.push(`<text x="${L - 6}" y="${(y(t) + 4).toFixed(1)}" text-anchor="end" fill="${colors.text}">${esc(axisText(t, cents))}</text>`);
	}
	// Label every point when there are few, else about eight evenly spaced.
	const every = Math.max(1, Math.ceil(n / 8));
	const colors2 = [colors.main, colors.prior];
	if (c.kind === 'bar') {
		const slot = plotW / Math.max(1, n);
		const k = c.series.length;
		const bw = Math.max(2, Math.min(28, (slot * 0.75) / k));
		c.series.forEach((s, si) => {
			// Last year's bar sits to the left, this range's to the right.
			const order = k === 2 ? 1 - si : 0;
			s.values.forEach((v, i) => {
				if (v === null) return;
				const x = L + slot * i + (slot - bw * k) / 2 + order * bw;
				out.push(`<rect x="${x.toFixed(1)}" y="${y(v).toFixed(1)}" width="${bw.toFixed(1)}" height="${(y(0) - y(v)).toFixed(1)}" fill="${colors2[si]}" rx="1.5"/>`);
			});
		});
		c.labels.forEach((lb, i) => {
			if (i % every) return;
			out.push(`<text x="${(L + slot * i + slot / 2).toFixed(1)}" y="${H - B + 16}" text-anchor="middle" fill="${colors.text}">${esc(lb)}</text>`);
		});
	} else {
		const x = (i: number) => (n < 2 ? L + plotW / 2 : L + (i * plotW) / (n - 1));
		// Draw last year first so this range sits on top.
		[...c.series.keys()].reverse().forEach((si) => {
			const s = c.series[si];
			let d = '';
			let pen = false;
			s.values.forEach((v, i) => {
				if (v === null) {
					pen = false;
					return;
				}
				d += `${pen ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)} `;
				pen = true;
			});
			if (d) out.push(`<path d="${d.trim()}" fill="none" stroke="${colors2[si]}" stroke-width="${si ? 1.75 : 2.5}" stroke-linejoin="round" stroke-linecap="round"${si ? ' stroke-dasharray="5 4"' : ''}/>`);
		});
		c.labels.forEach((lb, i) => {
			if (i % every) return;
			out.push(`<text x="${x(i).toFixed(1)}" y="${H - B + 16}" text-anchor="middle" fill="${colors.text}">${esc(lb)}</text>`);
		});
	}
	if (c.series.length > 1) {
		let lx = L;
		c.series.forEach((s, si) => {
			out.push(`<rect x="${lx}" y="${H - 14}" width="12" height="4" fill="${colors2[si]}" rx="1"/>`);
			out.push(`<text x="${lx + 17}" y="${H - 9}" fill="${colors.text}">${esc(s.label)}</text>`);
			lx += 30 + s.label.length * 6.5;
		});
	}
	out.push('</svg>');
	return out.join('');
}
