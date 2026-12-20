<script lang="ts">
	import SortTh from '#lib/components/SortTh.svelte';
	import SortBar from '#lib/components/SortBar.svelte';
	import { TableSort } from '#lib/tableSort.svelte';
	import Section from '#lib/components/Section.svelte';
	import { goto } from '$app/navigation';
	import StatusChip from '#lib/components/StatusChip.svelte';
	import { fmtDate } from '#lib/format';
	import { invalidateAll } from '$app/navigation';
	import RecordEvent from '#lib/components/RecordEvent.svelte';
	import DeleteSpiritual from '#lib/components/DeleteSpiritual.svelte';
	let { data } = $props();
	const sort = new TableSort<(typeof data.records)[number]>(
		'spiritual-records',
		{
			date: { label: 'Date', type: 'date', get: (x) => x.date },
			name: { label: 'Name', type: 'name', get: (x) => x.name },
			record: { label: 'Record', type: 'text', get: (x) => x.type === 'salvation' ? 'Salvation' : 'Baptism' },
			where: { label: 'Where', type: 'text', get: (x) => x.place },
			by: { label: 'By', type: 'text', get: (x) => x.byWhom }
		}
	);
	const nrSort = new TableSort<(typeof data.notRecorded)[number]>(
		'not-recorded',
		{
			name: { label: 'Name', type: 'name', get: (x) => x.name },
			status: { label: 'Status', type: 'status', get: (x) => x.status },
			received: { label: 'Received', type: 'date', get: (x) => x.receivedDate }
		},
		{ param: 'waiting' }
	);
	type Row = (typeof data.records)[number];
	let editing = $state<Row | null>(null);
	let deleteId = $state<string | null>(null);
	const years = Array.from({ length: 8 }, (_, i) => new Date().getFullYear() - i);
</script>

<svelte:head><title>Spiritual records · MannaScript</title></svelte:head>
<div class="page-head"><h1>Spiritual records</h1><p>Salvations and baptisms, and members whose baptism is not recorded.</p></div>

<Section title="Baptism not recorded" icon="water" tint="gd">
	<p class="small muted" style="margin: -8px 0 12px">Members received by experience and baptism who have no baptism record. Record the baptism from their page.</p>
	<SortBar sort={nrSort} />
	<div class="table-wrap">
		<table class="t">
			<thead><tr><SortTh sort={nrSort} key="name">Name</SortTh><SortTh sort={nrSort} key="status">Status</SortTh><SortTh sort={nrSort} key="received">Received</SortTh></tr></thead>
			<tbody>
				{#each nrSort.rows(data.notRecorded) as n (n.id)}
					<tr><th scope="row"><a href="/members/{n.id}#spiritual" style="text-decoration: none">{n.name}</a></th><td><StatusChip status={n.status} /></td><td>{fmtDate(n.receivedDate)}</td></tr>
				{:else}<tr><td colspan="3" class="muted">Nobody on this list.</td></tr>{/each}
			</tbody>
		</table>
	</div>
</Section>

<Section title="Recorded in {data.year}" subtitle="Salvations and baptisms" icon="water" tint="gd">
	{#snippet actions()}
		<label class="sr-only" for="yr">Year</label>
		<select id="yr" class="hsel" value={String(data.year)} onchange={(e) => goto('/spiritual?year=' + (e.target as HTMLSelectElement).value)}>{#each years as y}<option value={String(y)}>{y}</option>{/each}</select>
	{/snippet}
	<SortBar sort={sort} />
	<div class="table-wrap">
		<table class="t">
			<thead><tr><SortTh sort={sort} key="date">Date</SortTh><SortTh sort={sort} key="name">Name</SortTh><SortTh sort={sort} key="record">Record</SortTh><SortTh sort={sort} key="where">Where</SortTh><SortTh sort={sort} key="by">By</SortTh>{#if data.canEdit}<th scope="col"><span class="sr-only">Actions</span></th>{/if}</tr></thead>
			<tbody>
				{#each sort.rows(data.records) as r (r.id)}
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
