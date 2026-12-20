<script lang="ts">
	/**
	 * One simple line: a service's head count week by week. Plain SVG, no library, no outside requests.
	 * The y axis starts at zero so a small dip doesn't look like a collapse. Screen readers hear a one-line
	 * summary; the numbers themselves are in the tables on the same page.
	 */
	import { fmtDate } from '#lib/format';
	let { points, label }: { points: { date: string; total: number }[]; label: string } = $props();

	// About the size it is drawn at (a card half the page wide), so the labels stay readable.
	const W = 420;
	const H = 160;
	const L = 34;
	const R = 10;
	const T = 10;
	const B = 26;

	const max = $derived(Math.max(10, ...points.map((p) => p.total)));
	// A round top for the axis: 10, 20, 50, 100, 150, 200...
	const top = $derived.by(() => {
		const step = max <= 50 ? 10 : max <= 200 ? 20 : max <= 500 ? 50 : 100;
		return Math.ceil(max / step) * step;
	});
	const x = (i: number) => (points.length < 2 ? L + (W - L - R) / 2 : L + (i * (W - L - R)) / (points.length - 1));
	const y = (v: number) => T + (H - T - B) * (1 - v / top);
	const path = $derived(points.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.total).toFixed(1)}`).join(' '));
	const ticks = $derived([0, Math.round(top / 2), top]);
	const summary = $derived.by(() => {
		if (!points.length) return `${label}: nothing counted yet.`;
		const vals = points.map((p) => p.total);
		return `${label}: ${points.length} ${points.length === 1 ? 'count' : 'counts'} from ${fmtDate(points[0].date)} to ${fmtDate(points.at(-1)!.date)}, between ${Math.min(...vals)} and ${Math.max(...vals)}; the latest is ${vals.at(-1)}.`;
	});
</script>

<svg viewBox="0 0 {W} {H}" role="img" aria-label={summary} class="chart">
	{#each ticks as t (t)}
		<line x1={L} x2={W - R} y1={y(t)} y2={y(t)} class="grid" />
		<text x={L - 6} y={y(t) + 4} class="tick" text-anchor="end">{t}</text>
	{/each}
	{#if points.length}
		<path d={path} class="line" />
		{#each points as p, i (p.date)}<circle cx={x(i)} cy={y(p.total)} r={points.length > 30 ? 2 : 3} class="dot"><title>{fmtDate(p.date)}: {p.total}</title></circle>{/each}
		<text x={x(0)} y={H - 8} class="tick" text-anchor={points.length < 2 ? 'middle' : 'start'}>{fmtDate(points[0].date)}</text>
		{#if points.length > 1}<text x={x(points.length - 1)} y={H - 8} class="tick" text-anchor="end">{fmtDate(points.at(-1)!.date)}</text>{/if}
	{/if}
</svg>

<style>
	.chart { width: 100%; height: auto; display: block; overflow: visible; }
	.grid { stroke: var(--ln); stroke-width: 1; vector-effect: non-scaling-stroke; }
	.line { fill: none; stroke: var(--pr); stroke-width: 2.5; stroke-linejoin: round; stroke-linecap: round; vector-effect: non-scaling-stroke; }
	.dot { fill: var(--pr); }
	.tick { fill: var(--mu); font-size: 13px; font-variant-numeric: tabular-nums; }
</style>
