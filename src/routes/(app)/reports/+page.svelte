<script lang="ts">
	import SortTh from '#lib/components/SortTh.svelte';
	import SortBar from '#lib/components/SortBar.svelte';
	import { TableSort } from '#lib/tableSort.svelte';
	import Section from '#lib/components/Section.svelte';
	import CustomReportList from '#lib/components/CustomReportList.svelte';
	import { goto, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { EVENT_LABEL, RECEIVED_TYPES, DISMISSED_TYPES } from '#lib/churchbook';
	import { fmtDate, fmtMoney, monthName } from '#lib/format';
	import { call } from '#lib/api';
	let { data } = $props();
	type FundRow = NonNullable<typeof data.funds>['funds'][number];
	/** Giving by fund: by name, any month, the year or last year. */
	const fundSort = new TableSort<FundRow>('giving-by-fund', {
		name: { label: 'Fund', type: 'text', get: (x) => x.name },
		...Object.fromEntries(
			Array.from({ length: 12 }, (_, i) => [`m${i + 1}`, { label: monthName(i + 1), type: 'number' as const, get: (x: FundRow) => x.months[i] || null }])
		),
		year: { label: 'This year', type: 'number', get: (x) => x.totalCents },
		prior: { label: 'Last year', type: 'number', get: (x) => x.priorYearCents }
	});
	const thisYear = new Date().getFullYear();
	const years = Array.from({ length: 12 }, (_, i) => thisYear - i);
	function set(k: string, v: string) {
		const u = new URL(page.url.href);
		u.searchParams.set(k, v);
		goto(u.pathname + u.search + u.hash, { reset: false });
	}
	async function removeList(id: string) {
		if (!confirm('Remove this saved list?')) return;
		await call('DELETE', `/api/v1/lists/${id}`);
		await invalidateAll();
	}
	const day = (d: string) => Number(d.slice(8, 10));
</script>

<svelte:head><title>Reports · MannaScript</title></svelte:head>
<div class="page-head">
	<h1>Reports</h1><p>For the bulletin, the business meeting and the treasurer.</p>
	{#if data.canExport}<p class="small">Want everything you can see, in files? <a href="/settings/account#data">Download my data</a> in Settings.</p>{/if}
</div>

{#if data.bulletin}
	<Section title="Birthdays and anniversaries" subtitle="For the bulletin" icon="calendar" tint="nv" id="bulletin">
		{#snippet actions()}
			<label class="sr-only" for="month">Month</label>
			<select id="month" class="hsel" value={String(data.month)} onchange={(e) => set('month', (e.target as HTMLSelectElement).value)}>
				{#each Array.from({ length: 12 }, (_, i) => i + 1) as m}<option value={String(m)}>{monthName(m)}</option>{/each}
			</select>
		{/snippet}
		<div class="grid2">
			<div>
				<h3>Birthdays</h3>
				<ul class="plain">{#each data.bulletin.birthdays as b}<li><span class="d">{monthName(data.month).slice(0, 3)} {day(b.date)}</span> <a href="/members/{b.id}">{b.name}</a></li>{:else}<li class="muted">None this month.</li>{/each}</ul>
			</div>
			<div>
				<h3>Anniversaries</h3>
				<ul class="plain">{#each data.bulletin.anniversaries as b}<li><span class="d">{monthName(data.month).slice(0, 3)} {day(b.date)}</span> {#if b.householdId}<a href="/households/{b.householdId}">{b.name}</a>{:else}{b.name}{/if} <span class="muted small">({data.year - Number(b.date.slice(0, 4))} years)</span></li>{:else}<li class="muted">None this month.</li>{/each}</ul>
			</div>
		</div>
	</Section>
{/if}

{#if data.clerk}
	{@const c = data.clerk}
	<Section title="Annual clerk's report" subtitle="Received and dismissed, for the association letter" icon="book" tint="gn" id="clerk">
		{#snippet actions()}
			<label class="sr-only" for="year">Year</label>
			<select id="year" class="hsel" value={String(data.year)} onchange={(e) => set('year', (e.target as HTMLSelectElement).value)}>{#each years as y}<option value={String(y)}>{y}</option>{/each}</select>
			<a class="btn small" href="/api/v1/pdf/clerk-report?year={data.year}" target="_blank" rel="noopener">PDF</a>
		{/snippet}
		<div class="table-wrap">
			<table class="t report">
				<tbody>
					<tr><th scope="row">On the roll, January 1</th><td class="num">{c.rollAtStart}</td></tr>
					{#each RECEIVED_TYPES as t}<tr><td>{EVENT_LABEL[t]}</td><td class="num">{c.received[t].length}</td></tr>{/each}
					<tr><th scope="row">Total received</th><td class="num"><strong>{c.totalReceived}</strong></td></tr>
					{#each DISMISSED_TYPES as t}<tr><td>{EVENT_LABEL[t]}</td><td class="num">{c.dismissed[t].length}</td></tr>{/each}
					<tr><th scope="row">Total dismissed</th><td class="num"><strong>{c.totalDismissed}</strong></td></tr>
					<tr><th scope="row">Net change</th><td class="num"><strong>{c.netChange > 0 ? '+' : ''}{c.netChange}</strong></td></tr>
					<tr><th scope="row">On the roll, December 31</th><td class="num">{c.rollAtEnd}</td></tr>
					{#if c.baptismsHere !== null}<tr><td>Baptisms here</td><td class="num">{c.baptismsHere}</td></tr>{/if}
				</tbody>
			</table>
		</div>
	</Section>
{/if}

{#if data.sundaySchool}
	{@const s = data.sundaySchool}
	<Section title="Sunday school report" subtitle="The record board: classes and departments, with last week and last year" icon="book" tint="nv" id="sunday-school">
		{#snippet actions()}
			<a class="btn small" href="/sunday-school/report?date={s.date}">Open</a>
			<a class="btn small" href="/api/v1/pdf/sunday-school-report?date={s.date}" target="_blank" rel="noopener">PDF</a>
		{/snippet}
		<div class="table-wrap">
			<table class="t report">
				<tbody>
					<tr><th scope="row">Sunday</th><td class="num">{fmtDate(s.date)}</td></tr>
					<tr><td>Classes reported</td><td class="num">{s.reported} of {s.classCount}</td></tr>
					<tr><td>Enrolled</td><td class="num">{s.totals.enrolled}</td></tr>
					<tr><td>Present</td><td class="num"><strong>{s.totals.present}</strong></td></tr>
					<tr><td>Visitors</td><td class="num">{s.totals.visitors}</td></tr>
					{#if s.hasLastWeek}<tr><td>Present last week</td><td class="num">{s.lastWeek.present}</td></tr>{/if}
					{#if s.hasLastYear}<tr><td>Present the same Sunday last year</td><td class="num">{s.lastYear.present}</td></tr>{/if}
				</tbody>
			</table>
		</div>
	</Section>
{/if}

{#if data.funds}
	{@const f = data.funds}
	<Section title="Giving by fund" subtitle="By month, with last year for comparison" icon="coins" tint="nv" id="giving">
		{#snippet actions()}
			<label class="sr-only" for="gyear">Year</label>
			<select id="gyear" class="hsel" value={String(data.givingYear)} onchange={(e) => set('givingYear', (e.target as HTMLSelectElement).value)}>{#each years as y}<option value={String(y)}>{y}</option>{/each}</select>
		{/snippet}
		<SortBar sort={fundSort} />
		<div class="table-wrap">
			<table class="t" style="min-width: 1100px">
				<thead><tr><SortTh sort={fundSort} key="name">Fund</SortTh>{#each Array.from({ length: 12 }, (_, i) => i + 1) as m}<SortTh sort={fundSort} key="m{m}" class="num">{monthName(m).slice(0, 3)}</SortTh>{/each}<SortTh sort={fundSort} key="year" class="num">{f.year}</SortTh><SortTh sort={fundSort} key="prior" class="num">{f.year - 1}</SortTh></tr></thead>
				<tbody>
					{#each fundSort.rows(f.funds) as row (row.fundId)}
						<tr><th scope="row">{row.name}{#if !row.deductible} <span class="chip neutral">Not deductible</span>{/if}</th>{#each row.months as m}<td class="num">{m ? fmtMoney(m) : ''}</td>{/each}<td class="num"><strong>{fmtMoney(row.totalCents)}</strong></td><td class="num muted">{fmtMoney(row.priorYearCents)}</td></tr>
					{/each}
				</tbody>
				<tfoot><tr><td>Total</td>{#each f.months as m}<td class="num">{m ? fmtMoney(m) : ''}</td>{/each}<td class="num">{fmtMoney(f.totalCents)}</td><td class="num">{fmtMoney(f.priorYearCents)}</td></tr></tfoot>
			</table>
		</div>
	</Section>
{/if}

{#if data.attendance}
	<Section title="Attendance" subtitle="Head counts for each service" icon="chart" tint="nv" id="attendance">
		{#if data.attendance.last}<p>Last Sunday ({fmtDate(data.attendance.last.date)}): {data.attendance.last.items.map((i) => `${i.total} at ${i.name}`).join(', ')}.</p>{:else}<p class="muted">Nothing counted on a Sunday in the last six weeks.</p>{/if}
		<p><a href="/attendance/report">Attendance report</a>: each service by week, the 4-week and year averages, high and low, the same week last year, and months.</p>
	</Section>
{/if}

{#if data.lists.length}
	<Section title="Saved lists" icon="list" tint="gy" id="lists">
		<ul class="plain">{#each data.lists as l}<li><a href="/members?list={l.id}">{l.name}</a> <span class="small muted">saved {fmtDate(new Date(l.createdAt).toISOString().slice(0, 10))}</span> <button class="linkbtn small" type="button" onclick={() => removeList(l.id)}>Remove</button></li>{/each}</ul>
	</Section>
{/if}

<!-- My reports: custom reports I saved, and Church reports shared with my role (reports.md part 2). -->
<div class="spread my-head">
	<h2>My reports</h2>
	<div class="row"><a class="btn" href="/reports/custom">All custom reports</a><a class="btn primary" href="/reports/new">New report</a></div>
</div>
<CustomReportList mine={data.custom.mine} shared={data.custom.shared} />

<style>
	.my-head { margin-top: 1.5rem; align-items: center; }
	.my-head h2 { margin: 0; }
	.my-head .row { display: flex; gap: .5rem; }
	/* A report table stays narrow, so each number sits next to its label. */
	.t.report { width: 100%; max-width: 560px; }
	.plain { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 6px; }
	.d { display: inline-block; width: 56px; color: var(--mu); font-variant-numeric: tabular-nums; }
</style>
