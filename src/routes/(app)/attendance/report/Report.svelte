<script lang="ts">
	/**
	 * The attendance report for one year: a summary per service, one line chart per service, every week,
	 * months, and special meetings. Every table sorts (see tableSort.svelte.ts).
	 */
	import SortTh from '#lib/components/SortTh.svelte';
	import SortBar from '#lib/components/SortBar.svelte';
	import Section from '#lib/components/Section.svelte';
	import LineChart from '#lib/components/LineChart.svelte';
	import { untrack } from 'svelte';
	import { TableSort } from '#lib/tableSort.svelte';
	import { fmtDate, monthName } from '#lib/format';
	import { fmtTime, weekStart, WEEKDAYS } from '#lib/attendance';
	import type { AttendanceReport } from '#lib/server/services/attendance';

	let { report }: { report: AttendanceReport } = $props();

	type Svc = AttendanceReport['services'][number];
	// The page re-creates this component when the year changes ({#key}), so reading the report once is right.
	const services = untrack(() => report.services);

	// Summary: one row per service.
	const summary = new TableSort<Svc>('attendance-summary', {
		name: { label: 'Service', type: 'text', get: (s) => s.name },
		last: { label: 'Latest', type: 'number', get: (s) => s.stats.last?.total },
		avg4: { label: '4-week average', type: 'number', get: (s) => s.stats.avg4 },
		avgYear: { label: 'Year average', type: 'number', get: (s) => s.stats.avgYear },
		high: { label: 'High', type: 'number', get: (s) => s.stats.high?.total },
		low: { label: 'Low', type: 'number', get: (s) => s.stats.low?.total },
		lastYear: { label: 'Same week last year', type: 'number', get: (s) => s.stats.lastYear?.total },
		total: { label: 'Year total', type: 'number', get: (s) => s.yearTotal }
	});

	// Every week: one row per week (Sunday to Saturday), one column per service.
	type Week = { week: string; values: Record<string, number> };
	const weeks: Week[] = (() => {
		const m = new Map<string, Week>();
		for (const s of services)
			for (const p of s.weeks) {
				const w = weekStart(p.date);
				if (!m.has(w)) m.set(w, { week: w, values: {} });
				m.get(w)!.values[s.id] = p.total;
			}
		return [...m.values()].sort((a, b) => (a.week < b.week ? 1 : -1));
	})();
	const weekly = new TableSort<Week>(
		'attendance-weeks',
		{
			week: { label: 'Week of', type: 'date', get: (w) => w.week },
			...Object.fromEntries(services.map((s) => [s.id, { label: s.name, type: 'number' as const, get: (w: Week) => w.values[s.id] }]))
		},
		{ param: 'wk', defaultKey: 'week', defaultDir: 'desc' }
	);

	// Months: one row per service per month.
	type Month = { key: string; month: number; service: string; total: number; average: number | null; counts: number };
	const months: Month[] = services.flatMap((s) => s.months.map((m) => ({ key: `${s.id}-${m.month}`, month: m.month, service: s.name, total: m.total, average: m.average, counts: m.counts })));
	const monthly = new TableSort<Month>(
		'attendance-months',
		{
			month: { label: 'Month', type: 'number', get: (m) => m.month },
			service: { label: 'Service', type: 'text', get: (m) => m.service },
			counts: { label: 'Services counted', type: 'number', get: (m) => m.counts },
			total: { label: 'Total', type: 'number', get: (m) => m.total },
			average: { label: 'Average', type: 'number', get: (m) => m.average }
		},
		{ param: 'mo' }
	);

	type Special = AttendanceReport['specials'][number];
	const specials = new TableSort<Special>(
		'attendance-specials',
		{
			date: { label: 'Date', type: 'date', get: (x) => x.date },
			name: { label: 'Meeting', type: 'text', get: (x) => x.name },
			total: { label: 'Total', type: 'number', get: (x) => x.total }
		},
		{ param: 'sp', defaultKey: 'date', defaultDir: 'desc' }
	);

	const n = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v));
	const pointText = (p: { date: string; total: number } | null) => (p ? `${p.total}` : '');
</script>

{#if !services.some((s) => s.weeks.length) && !report.specials.length}
	<p class="alert info">Nothing was counted in {report.year}. Ushers enter each service’s head count in Record a count.</p>
{/if}

<Section title="Each service" subtitle={`${report.year}, through ${fmtDate(report.asOf)}`} icon="chart" tint="nv" id="summary">
	<SortBar sort={summary} />
	<div class="table-wrap">
		<table class="t">
			<thead>
				<tr>
					<SortTh sort={summary} key="name">Service</SortTh>
					<SortTh sort={summary} key="last" class="num">Latest</SortTh>
					<SortTh sort={summary} key="avg4" class="num">4-week average</SortTh>
					<SortTh sort={summary} key="avgYear" class="num">Year average</SortTh>
					<SortTh sort={summary} key="high" class="num">High</SortTh>
					<SortTh sort={summary} key="low" class="num">Low</SortTh>
					<SortTh sort={summary} key="lastYear" class="num">Same week last year</SortTh>
					<SortTh sort={summary} key="total" class="num">Year total</SortTh>
				</tr>
			</thead>
			<tbody>
				{#each summary.rows(services) as s (s.id)}
					<tr data-testid="service-row">
						<th scope="row">{s.name}<div class="sub">{WEEKDAYS[s.weekday]} {fmtTime(s.time)}{s.active ? '' : ', no longer held'}</div></th>
						<td class="num">{pointText(s.stats.last)}{#if s.stats.last}<div class="sub">{fmtDate(s.stats.last.date)}</div>{/if}</td>
						<td class="num">{n(s.stats.avg4)}</td>
						<td class="num">{n(s.stats.avgYear)}</td>
						<td class="num">{pointText(s.stats.high)}{#if s.stats.high}<div class="sub">{fmtDate(s.stats.high.date)}</div>{/if}</td>
						<td class="num">{pointText(s.stats.low)}{#if s.stats.low}<div class="sub">{fmtDate(s.stats.low.date)}</div>{/if}</td>
						<td class="num">{pointText(s.stats.lastYear)}{#if s.stats.lastYear}<div class="sub">{fmtDate(s.stats.lastYear.date)}</div>{/if}</td>
						<td class="num">{s.yearTotal}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
</Section>

<div class="charts">
	{#each services.filter((s) => s.weeks.length) as s (s.id)}
		<figure class="card chart-card">
			<figcaption><strong>{s.name}</strong> <span class="muted small">week by week{s.weeks.some((w) => w.fromClasses) ? ', from the class reports where classes reported' : ''}</span></figcaption>
			<LineChart points={s.weeks} label={s.name} />
		</figure>
	{/each}
</div>

<Section title="Every week" subtitle="Weeks run Sunday to Saturday" icon="calendar" tint="nv" id="weeks" open={false}>
	<SortBar sort={weekly} />
	<div class="table-wrap">
		<table class="t">
			<thead><tr><SortTh sort={weekly} key="week">Week of</SortTh>{#each services as s (s.id)}<SortTh sort={weekly} key={s.id} class="num">{s.name}</SortTh>{/each}</tr></thead>
			<tbody>
				{#each weekly.rows(weeks) as w (w.week)}
					<tr><td>{fmtDate(w.week)}</td>{#each services as s (s.id)}<td class="num">{n(w.values[s.id])}</td>{/each}</tr>
				{:else}<tr><td colspan={services.length + 1} class="muted">No weeks counted.</td></tr>{/each}
			</tbody>
		</table>
	</div>
</Section>

<Section title="By month" subtitle="Totals and averages" icon="calendar" tint="gn" id="months">
	<SortBar sort={monthly} />
	<div class="table-wrap">
		<table class="t">
			<thead><tr><SortTh sort={monthly} key="month">Month</SortTh><SortTh sort={monthly} key="service">Service</SortTh><SortTh sort={monthly} key="counts" class="num">Services counted</SortTh><SortTh sort={monthly} key="total" class="num">Total</SortTh><SortTh sort={monthly} key="average" class="num">Average</SortTh></tr></thead>
			<tbody>
				{#each monthly.rows(months) as m (m.key)}
					<tr><td>{monthName(m.month)}</td><td>{m.service}</td><td class="num">{m.counts}</td><td class="num">{m.total}</td><td class="num">{n(m.average)}</td></tr>
				{:else}<tr><td colspan="5" class="muted">No months counted.</td></tr>{/each}
			</tbody>
		</table>
	</div>
</Section>

{#if report.specials.length}
	<Section title="Special meetings" subtitle="Counted under Other" icon="calendar" tint="gd" id="specials">
		<SortBar sort={specials} />
		<div class="table-wrap">
			<table class="t">
				<thead><tr><SortTh sort={specials} key="date">Date</SortTh><SortTh sort={specials} key="name">Meeting</SortTh><SortTh sort={specials} key="total" class="num">Total</SortTh></tr></thead>
				<tbody>
					{#each specials.rows(report.specials) as x (x.date + x.name)}<tr><td>{fmtDate(x.date)}</td><td>{x.name}</td><td class="num">{x.total}</td></tr>{/each}
				</tbody>
			</table>
		</div>
	</Section>
{/if}

<style>
	.charts { display: grid; grid-template-columns: repeat(auto-fit, minmax(20rem, 1fr)); gap: 1.375rem; margin: 1.375rem 0; }
	.chart-card { margin: 0; display: grid; gap: .5rem; }
</style>
