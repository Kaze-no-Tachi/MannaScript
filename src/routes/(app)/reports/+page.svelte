<script lang="ts">
	import Section from '#lib/components/Section.svelte';
	import CustomReportList from '#lib/components/CustomReportList.svelte';
	import { goto, invalidateAll } from '$app/navigation';
	import { page } from '$app/state';
	import { EVENT_LABEL, RECEIVED_TYPES, DISMISSED_TYPES } from '#lib/churchbook';
	import { fmtDate, monthName } from '#lib/format';
	import { call } from '#lib/api';
	import type { IconName, Tint } from '#lib/icons';
	let { data } = $props();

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

	const LOOK: Record<string, { icon: IconName; tint: Tint; subtitle: string }> = {
		church_book: { icon: 'book', tint: 'gn', subtitle: 'The roll, and who was received and dismissed' },
		outreach: { icon: 'heart', tint: 'gd', subtitle: 'Visitors, salvations, baptisms and visitation' },
		attendance: { icon: 'userCheck', tint: 'nv', subtitle: 'Services and Sunday school' },
		giving: { icon: 'coins', tint: 'nv', subtitle: 'Funds, givers and faith promise' },
		people: { icon: 'people', tint: 'gy', subtitle: 'The bulletin, and the church book’s loose ends' }
	};
	const section = (k: string) => data.sections.find((s) => s.key === k)!;
	// Reports kept from before (and still where they were) count toward a section being shown.
	const shown = $derived({
		church_book: section('church_book').reports.length > 0 || !!data.clerk,
		outreach: section('outreach').reports.length > 0,
		attendance: section('attendance').reports.length > 0 || !!data.attendance || !!data.sundaySchool,
		giving: section('giving').reports.length > 0,
		people: section('people').reports.length > 0 || !!data.bulletin
	});
</script>

<svelte:head><title>Reports · MannaScript</title></svelte:head>
<div class="page-head">
	<h1>Reports</h1><p>For the bulletin, the business meeting and the treasurer. Each report opens with a date range, sorts by its headers, and saves as CSV or PDF.</p>
	{#if data.canExport}<p class="small">Want everything you can see, in files? <a href="/settings/account#data">Download my data</a> in Settings.</p>{/if}
</div>

	{#snippet extraChurch()}
		{#if data.clerk}<li><a href="#clerk">Annual clerk's report</a><span class="small muted">Received and dismissed for one year, for the association letter</span></li>{/if}
	{/snippet}

	{#snippet extraAttendance()}
		{#if data.attendance}<li><a href="/attendance/report">Attendance report</a><span class="small muted">Head counts by week, the 4-week and year averages, high and low, the same week last year</span></li>{/if}
		{#if data.sundaySchool}<li><a href="/sunday-school/report?date={data.sundaySchool.date}">Sunday school report</a><span class="small muted">The record board for one Sunday, with last week and last year</span></li>{/if}
	{/snippet}

	{#snippet extraPeople()}
		{#if data.bulletin}<li><a href="#bulletin">Birthdays and anniversaries</a><span class="small muted">For the bulletin, by month</span></li>{/if}
	{/snippet}

{#snippet links(key: string, extra?: import('svelte').Snippet)}
	<ul class="reports" data-testid="reports-{key}">
		{#each section(key).reports as r (r.id)}
			<li><a href="/reports/{r.id}">{r.title}</a><span class="small muted">{r.description}</span></li>
		{/each}
		{@render extra?.()}
	</ul>
{/snippet}

{#if shown.church_book}
	<Section title="Church book" subtitle={LOOK.church_book.subtitle} icon={LOOK.church_book.icon} tint={LOOK.church_book.tint} id="church-book">
		{@render links('church_book', extraChurch)}
	</Section>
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
{/if}

{#if shown.outreach}
	<Section title="Outreach" subtitle={LOOK.outreach.subtitle} icon={LOOK.outreach.icon} tint={LOOK.outreach.tint} id="outreach">
		{@render links('outreach')}
	</Section>
{/if}

{#if shown.attendance}
	<Section title="Attendance" subtitle={LOOK.attendance.subtitle} icon={LOOK.attendance.icon} tint={LOOK.attendance.tint} id="attendance">
		{@render links('attendance', extraAttendance)}
		{#if data.attendance}
			{#if data.attendance.last}<p class="small after" data-testid="last-sunday">Last Sunday ({fmtDate(data.attendance.last.date)}): {data.attendance.last.items.map((i) => `${i.total} at ${i.name}`).join(', ')}.</p>{:else}<p class="small muted after">Nothing counted on a Sunday in the last six weeks.</p>{/if}
		{/if}
		{#if data.sundaySchool}
			{@const s = data.sundaySchool}
			<p class="small after">Sunday school, {fmtDate(s.date)}: {s.totals.present} present in {s.reported} of {s.classCount} classes{s.hasLastWeek ? `, ${s.lastWeek.present} the week before` : ''}. <a href="/api/v1/pdf/sunday-school-report?date={s.date}" target="_blank" rel="noopener">PDF</a></p>
		{/if}
	</Section>
{/if}

{#if shown.giving}
	<Section title="Giving" subtitle={LOOK.giving.subtitle} icon={LOOK.giving.icon} tint={LOOK.giving.tint} id="giving">
		{@render links('giving')}
	</Section>
{/if}

{#if shown.people}
	<Section title="People" subtitle={LOOK.people.subtitle} icon={LOOK.people.icon} tint={LOOK.people.tint} id="people">
		{@render links('people', extraPeople)}
	</Section>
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
{/if}

<!-- My reports: custom reports I saved, and Church reports shared with my role (reports.md part 2). -->
{#if data.custom}
	<div class="spread my-head">
		<h2>My reports</h2>
		<div class="row"><a class="btn" href="/reports/custom">All custom reports</a><a class="btn primary" href="/reports/new">New report</a></div>
	</div>
	<CustomReportList mine={data.custom.mine} shared={data.custom.shared} />
{/if}

{#if data.lists.length}
	<Section title="Saved lists" icon="list" tint="gy" id="lists">
		<ul class="plain">{#each data.lists as l}<li><a href="/members?list={l.id}">{l.name}</a> <span class="small muted">saved {fmtDate(new Date(l.createdAt).toISOString().slice(0, 10))}</span> <button class="linkbtn small" type="button" onclick={() => removeList(l.id)}>Remove</button></li>{/each}</ul>
	</Section>
{/if}


<style>
	.my-head { margin-top: 1.5rem; align-items: center; }
	.my-head h2 { margin: 0; }
	.my-head .row { display: flex; gap: .5rem; }
	/* A report table stays narrow, so each number sits next to its label. */
	.t.report { width: 100%; max-width: 560px; }
	.plain { list-style: none; padding: 0; margin: 0; display: flex; flex-direction: column; gap: 6px; }
	.d { display: inline-block; width: 56px; color: var(--mu); font-variant-numeric: tabular-nums; }
	.reports { list-style: none; padding: 0; margin: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(17rem, 1fr)); gap: .5rem .875rem; }
	.reports li { display: flex; flex-direction: column; gap: 2px; padding: .625rem .75rem; border: 1px solid var(--ln); border-radius: var(--r-ctl); background: var(--sf); }
	.reports a { font-weight: 700; }
	.after { margin: .75rem 0 0; }
	.after + .after { margin-top: .25rem; }
</style>
