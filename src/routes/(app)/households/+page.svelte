<script lang="ts">
	import { untrack } from 'svelte';
	import TagBar from '#lib/components/TagBar.svelte';
	import { householdShort } from '#lib/format';
	let selected = $state<string[]>([]);
	import { goto } from '$app/navigation';
	import Modal from '#lib/components/Modal.svelte';
	import HouseholdFields from '#lib/components/HouseholdFields.svelte';
	import { call, formObject } from '#lib/api';
	let { data } = $props();
	let q = $state(untrack(() => data.q ?? ''));
	// Back, Forward or Clear all change the search in the address: show it, unless someone is typing in the box.
	$effect.pre(() => {
		const v = data.q ?? '';
		untrack(() => {
			if (document.activeElement?.id !== 'hq') q = v;
		});
	});
	let open = $derived(data.openNew);
	let error = $state('');
	async function create(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		try {
			const h = await call('POST', '/api/v1/households', formObject(e.currentTarget as HTMLFormElement));
			goto(`/households/${h.id}`);
		} catch (err) {
			error = (err as Error).message;
		}
	}
</script>

<svelte:head><title>Households · MannaScript</title></svelte:head>
<div class="spread page-head">
	<div><h1>Households</h1><p>Families and everyone living at one address.</p></div>
	{#if data.canEdit}<button class="btn primary" type="button" onclick={() => (open = true)}>Add household</button>{/if}
</div>
<form class="row" onsubmit={(e) => { e.preventDefault(); goto('/households' + (q ? '?q=' + encodeURIComponent(q) : '')); }}>
	<label for="hq" class="sr-only">Search households</label>
	<input id="hq" type="search" placeholder="Search by name, street or phone" bind:value={q} style="max-width: 420px" />
	<button class="btn" type="submit">Search</button>
</form>
<TagBar kind="household" known={data.tags} bind:selected canEdit={data.canEdit} />
<div class="table-wrap">
	<table class="t t-stack">
		<thead><tr>{#if data.canEdit}<th scope="col" style="width: 2.5rem"><input type="checkbox" aria-label="Select all" checked={selected.length > 0 && selected.length === data.households.length} onchange={(e) => (selected = (e.target as HTMLInputElement).checked ? data.households.map((x) => x.id) : [])} /></th>{/if}<th scope="col">Household</th><th scope="col">People</th><th scope="col">Address</th><th scope="col">Home phone</th></tr></thead>
		<tbody>
			{#each data.households as h (h.id)}
				<tr>
					{#if data.canEdit}<td class="c-check"><input type="checkbox" aria-label="Select {h.name}" bind:group={selected} value={h.id} /></td>{/if}
					<th scope="row" class="c-name"><a href="/households/{h.id}" style="text-decoration: none">{householdShort(h.name)}</a>{#if h.tags.length}<div class="tagpills">{#each h.tags as t (t.id)}<a class="chip info" href="?tags={encodeURIComponent(t.name)}">{t.name}</a>{/each}</div>{/if}</th>
					<td class="c-house">{#each h.people as p, i}<a href="/members/{p.id}">{p.name}</a>{i < h.people.length - 1 ? ', ' : ''}{/each}</td>
					<td class="c-phone">{[h.address1, h.city].filter(Boolean).join(', ')}</td>
					<td class="c-status">{h.homePhone ?? ''}</td>
				</tr>
			{:else}<tr><td colspan="5" class="muted">No households match.</td></tr>{/each}
		</tbody>
	</table>
</div>

<Modal icon="home" tint="nv" bind:open title="Add a household">
	<form onsubmit={create}>
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<HouseholdFields />
		<button class="btn primary" type="submit">Add household</button>
	</form>
</Modal>

<style>
	.tagpills { display: flex; flex-wrap: wrap; gap: .25rem; margin-top: .25rem; }
	.tagpills .chip { font-size: .8125rem; padding: .125rem .5rem; text-decoration: none; font-weight: 700; }
</style>
