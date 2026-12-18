<script lang="ts">
	import { goto } from '$app/navigation';
	import StatusChip from '$lib/components/StatusChip.svelte';
	import { fmtDate } from '$lib/format';
	let { data } = $props();
	const years = Array.from({ length: 8 }, (_, i) => new Date().getFullYear() - i);
</script>

<svelte:head><title>Spiritual records · MannaScript</title></svelte:head>
<div class="page-head"><h1>Spiritual records</h1><p>Salvations and baptisms, and who still needs scriptural baptism here.</p></div>

<section class="card">
	<h2>No baptism recorded here</h2>
	<p class="small muted" style="margin: -8px 0 12px">Members, and anyone saved, with no baptism at this church. Baptisms at another church are shown so the pastor can follow up.</p>
	<div class="table-wrap">
		<table class="t">
			<thead><tr><th scope="col">Name</th><th scope="col">Status</th><th scope="col">Saved</th><th scope="col">Baptized elsewhere</th></tr></thead>
			<tbody>
				{#each data.needs as n (n.id)}
					<tr><th scope="row"><a href="/members/{n.id}" style="text-decoration: none">{n.name}</a></th><td><StatusChip status={n.status} /></td><td>{fmtDate(n.savedDate, '—')}</td><td>{n.baptizedElsewhere ?? '—'}</td></tr>
				{:else}<tr><td colspan="4" class="muted">Nobody on this list.</td></tr>{/each}
			</tbody>
		</table>
	</div>
</section>

<section class="card">
	<div class="row" style="justify-content: space-between; margin-bottom: 12px">
		<h2 style="margin: 0">Recorded in {data.year}</h2>
		<label class="sr-only" for="yr">Year</label>
		<select id="yr" style="max-width: 120px" value={String(data.year)} onchange={(e) => goto('/spiritual?year=' + (e.target as HTMLSelectElement).value)}>{#each years as y}<option value={String(y)}>{y}</option>{/each}</select>
	</div>
	<div class="table-wrap">
		<table class="t">
			<thead><tr><th scope="col">Date</th><th scope="col">Name</th><th scope="col">Record</th><th scope="col">Where</th><th scope="col">By</th></tr></thead>
			<tbody>
				{#each data.records as r (r.id)}
					<tr><td>{fmtDate(r.date)}</td><th scope="row"><a href="/members/{r.personId}" style="text-decoration: none">{r.name}</a></th><td>{r.type === 'salvation' ? 'Salvation' : 'Baptism'}{#if r.elsewhere} <span class="chip warn">Elsewhere</span>{/if}</td><td>{r.place ?? ''}</td><td>{r.byWhom ?? ''}</td></tr>
				{:else}<tr><td colspan="5" class="muted">None recorded this year.</td></tr>{/each}
			</tbody>
		</table>
	</div>
</section>
