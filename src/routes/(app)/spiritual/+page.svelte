<script lang="ts">
	import Section from '$lib/components/Section.svelte';
	import { goto } from '$app/navigation';
	import StatusChip from '$lib/components/StatusChip.svelte';
	import { fmtDate } from '$lib/format';
	import { invalidateAll } from '$app/navigation';
	import RecordEvent from '$lib/components/RecordEvent.svelte';
	import DeleteSpiritual from '$lib/components/DeleteSpiritual.svelte';
	let { data } = $props();
	type Row = (typeof data.records)[number];
	let editing = $state<Row | null>(null);
	let deleteId = $state<string | null>(null);
	const years = Array.from({ length: 8 }, (_, i) => new Date().getFullYear() - i);
</script>

<svelte:head><title>Spiritual records · MannaScript</title></svelte:head>
<div class="page-head"><h1>Spiritual records</h1><p>Salvations and baptisms, and who still needs scriptural baptism here.</p></div>

<Section title="Needs baptism here" icon="water" tint="gd">
	<p class="small muted" style="margin: -8px 0 12px">Members and anyone saved who have no baptism here, and baptisms at another church that were not accepted.</p>
	<div class="table-wrap">
		<table class="t">
			<thead><tr><th scope="col">Name</th><th scope="col">Status</th><th scope="col">Saved</th><th scope="col">Baptized elsewhere (not accepted)</th></tr></thead>
			<tbody>
				{#each data.needs as n (n.id)}
					<tr><th scope="row"><a href="/members/{n.id}" style="text-decoration: none">{n.name}</a></th><td><StatusChip status={n.status} /></td><td>{fmtDate(n.savedDate)}</td><td>{n.baptizedElsewhere ?? ''}</td></tr>
				{:else}<tr><td colspan="4" class="muted">Nobody on this list.</td></tr>{/each}
			</tbody>
		</table>
	</div>
</Section>

<Section title="Recorded in {data.year}" subtitle="Salvations and baptisms" icon="water" tint="gd">
	{#snippet actions()}
		<label class="sr-only" for="yr">Year</label>
		<select id="yr" class="hsel" value={String(data.year)} onchange={(e) => goto('/spiritual?year=' + (e.target as HTMLSelectElement).value)}>{#each years as y}<option value={String(y)}>{y}</option>{/each}</select>
	{/snippet}
	<div class="table-wrap">
		<table class="t">
			<thead><tr><th scope="col">Date</th><th scope="col">Name</th><th scope="col">Record</th><th scope="col">Where</th><th scope="col">By</th>{#if data.canEdit}<th scope="col"><span class="sr-only">Actions</span></th>{/if}</tr></thead>
			<tbody>
				{#each data.records as r (r.id)}
					<tr><td>{fmtDate(r.date)}</td><th scope="row"><a href="/members/{r.personId}" style="text-decoration: none">{r.name}</a></th><td>{r.type === 'salvation' ? 'Salvation' : 'Baptism'}{#if r.elsewhere}{' '}(elsewhere){/if}</td><td>{r.place ?? ''}</td><td>{r.byWhom ?? ''}</td>{#if data.canEdit}<td class="acts"><button class="linkbtn small" type="button" onclick={() => (editing = r)} aria-label="Edit {r.name}'s {r.type}">Edit</button> <button class="linkbtn small" type="button" onclick={() => (deleteId = r.id)} aria-label="Delete {r.name}'s {r.type}">Delete</button></td>{/if}</tr>
				{:else}<tr><td colspan={data.canEdit ? 6 : 5} class="muted">None recorded this year.</td></tr>{/each}
			</tbody>
		</table>
	</div>
</Section>

{#if editing}
	<RecordEvent bind:open={() => !!editing, (v) => { if (!v) editing = null; }} personId={editing.personId} personName={editing.name} edit={{ id: editing.id, type: editing.type, eventDate: editing.date, place: editing.place, byWhom: editing.byWhom, notes: editing.notes, elsewhere: editing.elsewhere }} onsaved={() => invalidateAll()} />
{/if}
<DeleteSpiritual bind:id={deleteId} ondeleted={() => invalidateAll()} />

<style>
	.acts { white-space: nowrap; text-align: right; }
	.acts .linkbtn + .linkbtn { margin-left: .5rem; }
</style>
