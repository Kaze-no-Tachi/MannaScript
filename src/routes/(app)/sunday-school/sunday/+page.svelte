<script lang="ts">
	import { goto } from '$app/navigation';
	import { fmtDate, fmtDateLong } from '#lib/format';
	let { data } = $props();
	let r = $derived(data.report);
	let missing = $derived(r.departments.flatMap((d) => d.classes.filter((c) => !c.reported)));
</script>

<svelte:head><title>Sunday report · Sunday school · MannaScript</title></svelte:head>
<div class="spread page-head">
	<div><h1>Sunday report</h1><p>{fmtDateLong(r.date)}: {r.reported} of {r.classCount} classes have reported{missing.length ? `; waiting on ${missing.length}` : ''}.</p></div>
	<div class="row">
		<div class="field"><label for="sv-date">Sunday</label><input id="sv-date" type="date" value={r.date} max={data.today} onchange={(e) => { const v = (e.currentTarget as HTMLInputElement).value; if (v) goto(`?date=${v}`); }} /></div>
		<a class="btn" href="/sunday-school/report?date={r.date}">Sunday school report</a>
	</div>
</div>
{#each r.departments as d (d.id ?? 'none')}
	<section class="dep" aria-labelledby="sd-{d.id ?? 'none'}">
		<h2 id="sd-{d.id ?? 'none'}">{d.name}</h2>
		<div class="table-wrap">
			<table class="t t-stack">
				<thead><tr><th>Class</th><th>Status</th><th class="num">Present</th><th class="num">Visitors</th><th>Entered by</th><th><span class="sr-only">Enter</span></th></tr></thead>
				<tbody>
					{#each d.classes as c (c.id)}
						<tr>
							<th scope="row"><a href="/sunday-school/classes/{c.id}">{c.name}</a></th>
							<td>{#if c.reported}<span class="chip good">Reported</span>{:else}<span class="chip warn">Not yet</span>{/if}</td>
							<td class="num">{c.present ?? ''}</td>
							<td class="num">{c.visitors ?? ''}</td>
							<td>{c.enteredBy ?? ''}</td>
							<td><a class="btn small" href="/sunday-school/my-class?class={c.id}&date={r.date}">{c.reported ? 'Change' : 'Enter report'}<span class="sr-only"> for {c.name}</span></a></td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	</section>
{:else}<p class="muted">No classes yet. Add classes on the Sunday school page.</p>{/each}
<p class="small muted">Showing {fmtDate(r.date)}. Entries from a teacher's phone show "(pass)".</p>

<style>
	.dep { margin-bottom: 1.5rem; }
	.dep h2 { font-size: 1.25rem; margin: 0 0 .625rem; }
</style>
