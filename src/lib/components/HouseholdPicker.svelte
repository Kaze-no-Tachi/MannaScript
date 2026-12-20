<script module lang="ts">
	export type HouseholdChoice = { id: string; name: string } | { newName: string } | null;
</script>

<script lang="ts">
	/**
	 * Type-ahead search for a household, with "Start a new household" as the last choice. The choice is
	 * bound: { id, name } for an existing household, { newName } for a new one, or null.
	 */
	import { call } from '$lib/api';
	let { value = $bindable(null), exclude = null, suggestedName = '', id = 'hp' }: { value?: HouseholdChoice; exclude?: string | null; suggestedName?: string; id?: string } = $props();

	type Row = { id: string; name: string; city: string | null; people: { id: string; name: string }[] };
	let query = $state('');
	let results = $state<Row[]>([]);
	let searched = $state(false);
	let newName = $state('');
	let timer: ReturnType<typeof setTimeout> | undefined;

	function search() {
		clearTimeout(timer);
		const qv = query.trim();
		if (qv.length < 2) {
			results = [];
			searched = false;
			return;
		}
		timer = setTimeout(async () => {
			const rows = await call<Row[]>('GET', `/api/v1/households?q=${encodeURIComponent(qv)}`);
			results = rows.filter((r) => r.id !== exclude).slice(0, 12);
			searched = true;
		}, 200);
	}
	function pick(r: Row) {
		value = { id: r.id, name: r.name };
	}
	function startNew() {
		newName = newName || suggestedName;
		value = { newName };
	}
	let isNew = $derived(value !== null && 'newName' in value);
</script>

{#if value && 'id' in value}
	<div class="picked"><span><strong>{value.name}</strong></span><button class="linkbtn small" type="button" onclick={() => (value = null)}>Change</button></div>
{:else if isNew}
	<div class="field wide">
		<label for="{id}-new">New household name</label>
		<input id="{id}-new" bind:value={newName} oninput={() => (value = { newName })} required />
		<button class="linkbtn small" type="button" onclick={() => (value = null)}>Pick an existing household instead</button>
	</div>
{:else}
	<div class="field wide">
		<label for="{id}-q">Household</label>
		<input id="{id}-q" type="search" bind:value={query} oninput={search} placeholder="Type a name, address or phone" autocomplete="off" aria-describedby="{id}-h" />
		<span class="hint" id="{id}-h">At least two letters</span>
	</div>
	<ul class="results" role="listbox" aria-label="Households">
		{#each results as r (r.id)}
			<li><button type="button" class="opt" onclick={() => pick(r)}><span class="nm">{r.name}</span><span class="small muted">{r.people.map((x) => x.name).join(', ') || 'No one yet'}{r.city ? ` · ${r.city}` : ''}</span></button></li>
		{/each}
		{#if searched && !results.length}<li class="muted small">No household matches.</li>{/if}
		<li><button type="button" class="opt new" onclick={startNew}>Start a new household</button></li>
	</ul>
{/if}

<style>
	.results { list-style: none; margin: 0 0 .75rem; padding: 0; display: grid; gap: .375rem; }
	.opt { display: flex; flex-direction: column; align-items: flex-start; width: 100%; text-align: left; padding: .5rem .75rem; border: 1px solid var(--ln); border-radius: .5rem; background: var(--sf, transparent); color: inherit; cursor: pointer; font: inherit; }
	.opt:hover, .opt:focus-visible { border-color: var(--nv); }
	.opt.new { font-weight: 600; }
	.nm { font-weight: 600; }
	.picked { display: flex; justify-content: space-between; align-items: center; gap: .75rem; padding: .5rem .75rem; border: 1px solid var(--ln); border-radius: .5rem; margin-bottom: .75rem; }
</style>
