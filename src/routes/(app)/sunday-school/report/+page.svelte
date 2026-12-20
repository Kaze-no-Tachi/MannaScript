<script lang="ts">
	import { goto } from '$app/navigation';
	import Icon from '#lib/components/Icon.svelte';
	import { fmtDate, fmtDateLong, fmtMoney } from '#lib/format';
	let { data } = $props();
	let r = $derived(data.report);
	const n = (v: number | null | undefined) => (v === null || v === undefined ? '' : String(v));
	const change = (now: number, then: number, has: boolean) => (has ? `${now - then >= 0 ? '+' : ''}${now - then}` : '');
</script>

<svelte:head><title>Sunday school report · MannaScript</title></svelte:head>
<a class="back" href="/sunday-school">Back to Sunday school</a>
<div class="spread page-head">
	<div><h1>Sunday school report</h1><p>{fmtDateLong(r.date)}: {r.reported} of {r.classCount} classes reported. Compared with {fmtDate(r.lastWeekDate)} and {fmtDate(r.lastYearDate)}.</p></div>
	<div class="row">
		<div class="field"><label for="rp-date">Sunday</label><input id="rp-date" type="date" value={r.date} max={data.today} onchange={(e) => { const v = (e.currentTarget as HTMLInputElement).value; if (v) goto(`?date=${v}`); }} /></div>
		<a class="btn" href="/api/v1/pdf/sunday-school-report?date={r.date}" target="_blank" rel="noopener"><Icon name="printer" size={18} />PDF</a>
	</div>
</div>

<div class="tiles" style="margin-bottom: 1.25rem">
	<div class="tile"><div class="lbl">Present</div><div class="v">{r.totals.present}</div><div class="small muted">{r.hasLastWeek ? `${change(r.totals.present, r.lastWeek.present, true)} from last week` : 'No report last week'}</div></div>
	<div class="tile"><div class="lbl">Enrolled</div><div class="v">{r.totals.enrolled}</div></div>
	<div class="tile"><div class="lbl">Visitors</div><div class="v">{r.totals.visitors}</div></div>
	<div class="tile"><div class="lbl">Bibles</div><div class="v">{r.totals.bibles}</div></div>
	<div class="tile"><div class="lbl">Class offerings</div><div class="v">{fmtMoney(r.totals.offeringCents)}</div></div>
	<div class="tile"><div class="lbl">Same Sunday last year</div><div class="v">{r.hasLastYear ? r.lastYear.present : 'None'}</div></div>
</div>

{#each r.departments as d (d.id ?? 'none')}
	<section class="dep" aria-labelledby="rd-{d.id ?? 'none'}">
		<h2 id="rd-{d.id ?? 'none'}">{d.name}</h2>
		<div class="table-wrap">
			<table class="t">
				<thead><tr><th>Class</th><th class="num">Enrolled</th><th class="num">Present</th><th class="num">Visitors</th><th class="num">Bibles</th><th class="num">Offering</th><th class="num">Last week</th><th class="num">Last year</th></tr></thead>
				<tbody>
					{#each d.classes as c (c.id)}
						<tr>
							<th scope="row">{c.name}{#if !c.reported} <span class="chip warn">No report</span>{/if}</th>
							<td class="num">{n(c.enrolled)}</td><td class="num">{n(c.present)}</td><td class="num">{n(c.visitors)}</td><td class="num">{n(c.bibles)}</td>
							<td class="num">{c.offeringCents === null ? '' : fmtMoney(c.offeringCents)}</td><td class="num">{n(c.lastWeekPresent)}</td><td class="num">{n(c.lastYearPresent)}</td>
						</tr>
					{/each}
				</tbody>
				<tfoot><tr><td>Department total</td><td class="num">{d.totals.enrolled}</td><td class="num">{d.totals.present}</td><td class="num">{d.totals.visitors}</td><td class="num">{d.totals.bibles}</td><td class="num">{fmtMoney(d.totals.offeringCents)}</td><td class="num">{r.hasLastWeek ? d.lastWeek.present : ''}</td><td class="num">{r.hasLastYear ? d.lastYear.present : ''}</td></tr></tfoot>
			</table>
		</div>
	</section>
{:else}<p class="muted">No classes yet.</p>{/each}

<div class="table-wrap">
	<table class="t">
		<thead><tr><th>Church</th><th class="num">Enrolled</th><th class="num">Present</th><th class="num">Visitors</th><th class="num">Bibles</th><th class="num">Offering</th></tr></thead>
		<tbody>
			<tr><th scope="row">{fmtDate(r.date)}</th><td class="num">{r.totals.enrolled}</td><td class="num">{r.totals.present}</td><td class="num">{r.totals.visitors}</td><td class="num">{r.totals.bibles}</td><td class="num">{fmtMoney(r.totals.offeringCents)}</td></tr>
			{#if r.hasLastWeek}<tr><th scope="row">Last week, {fmtDate(r.lastWeekDate)}</th><td class="num">{r.lastWeek.enrolled}</td><td class="num">{r.lastWeek.present}</td><td class="num">{r.lastWeek.visitors}</td><td class="num">{r.lastWeek.bibles}</td><td class="num">{fmtMoney(r.lastWeek.offeringCents)}</td></tr>{/if}
			{#if r.hasLastYear}<tr><th scope="row">Last year, {fmtDate(r.lastYearDate)}</th><td class="num">{r.lastYear.enrolled}</td><td class="num">{r.lastYear.present}</td><td class="num">{r.lastYear.visitors}</td><td class="num">{r.lastYear.bibles}</td><td class="num">{fmtMoney(r.lastYear.offeringCents)}</td></tr>{/if}
		</tbody>
	</table>
</div>
<p class="small muted" style="margin-top: .75rem">The class offering is for this report. The money is counted with the church offering, so it is never entered as giving.</p>

<style>
	.dep { margin-bottom: 1.5rem; }
	.dep h2 { font-size: 1.25rem; margin: 0 0 .625rem; }
</style>
