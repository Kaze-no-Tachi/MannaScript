<script lang="ts">
	import SortTh from '#lib/components/SortTh.svelte';
	import SortBar from '#lib/components/SortBar.svelte';
	import { TableSort } from '#lib/tableSort.svelte';
	import { untrack, onDestroy } from 'svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { goto } from '$app/navigation';
	import Modal from '#lib/components/Modal.svelte';
	import StartBatch from '#lib/components/StartBatch.svelte';
	import RecordGift from '#lib/components/RecordGift.svelte';
	import { invalidateAll as refreshAll } from '$app/navigation';
	let gift = $state(false);
	import { fmtMoney } from '#lib/format';
	import { call } from '#lib/api';
	let { data } = $props();
	const sort = new TableSort<(typeof data.units)[number]>(
		'giving-units',
		{
			envelope: { label: 'Envelope', type: 'text', get: (x) => x.envelopeNumber },
			name: { label: 'Giving unit', type: 'text', get: (x) => x.name },
			kind: { label: 'Kind', type: 'text', get: (x) => x.kind === 'household' ? 'Household' : 'Individual' },
			gifts: { label: 'Gifts', type: 'number', get: (x) => x.gifts },
			total: { label: 'Total', type: 'number', get: (x) => x.yearTotalCents }
		},
		{ defaultKey: 'envelope' }
	);
	/** Kind is shown only when the list mixes households and individuals. */
	let showKind = $derived(new Set(data.units.map((u) => u.kind)).size > 1);
	/** Searches as you type (after a short pause); Enter searches at once. */
	let timer: ReturnType<typeof setTimeout> | undefined;
	// A search typed just before leaving must not pull the user back here after they've gone.
	onDestroy(() => clearTimeout(timer));
	function search() {
		goto(`/giving?year=${data.year}${q ? '&q=' + encodeURIComponent(q) : ''}`, { reset: false, replace: true });
	}
	let q = $state(untrack(() => data.q ?? ''));
	// Back, Forward or Clear all change the search in the address: show it, unless someone is typing in the box.
	$effect.pre(() => {
		const v = data.q ?? '';
		untrack(() => {
			if (document.activeElement?.id !== 'gq') q = v;
		});
	});
	let open = $state(false);
	let recording = $state(false);
	let kind = $state<'household' | 'individual'>('household');
	let error = $state('');
	let personQuery = $state('');
	let personResults = $state<{ id: string; firstName: string; lastName: string }[]>([]);
	const years = Array.from({ length: 8 }, (_, i) => new Date().getFullYear() - i);
	async function findPerson() {
		if (personQuery.trim().length < 2) return;
		personResults = await call('GET', `/api/v1/people?q=${encodeURIComponent(personQuery)}&limit=20`);
	}
	async function create(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		const s = (k: string) => String(fd.get(k) ?? '');
		try {
			const u = await call('POST', '/api/v1/giving-units', {
				kind,
				householdId: kind === 'household' ? s('householdId') : null,
				personId: kind === 'individual' ? s('personId') : null,
				name: s('name'),
				envelopeNumber: s('envelope') || undefined,
				startDate: s('start') || undefined
			});
			goto(`/giving/${u.id}`);
		} catch (err) {
			error = (err as Error).message;
		}
	}
</script>

<svelte:head><title>Giving · MannaScript</title></svelte:head>
<div class="spread page-head">
	<div><h1>Giving units</h1><p>Who gives, by envelope number. Each unit is what a year-end statement is addressed to.</p></div>
	<div class="row">
		{#if data.canEdit}<button class="btn" type="button" onclick={() => (open = true)}>Add giving unit</button>{/if}
		{#if data.canGift}<button class="btn primary" type="button" onclick={() => (gift = true)}><Icon name="plus" size={18} />Record a gift</button>{/if}
		{#if data.canRecord}<button class="btn" type="button" onclick={() => (recording = true)}>Record an offering</button>{/if}
	</div>
</div>
<form class="row" onsubmit={(e) => { e.preventDefault(); clearTimeout(timer); search(); }}>
	<label for="gq" class="sr-only">Search giving units</label>
	<input id="gq" type="search" placeholder="Name or envelope number" bind:value={q} style="max-width: 320px" oninput={() => { clearTimeout(timer); timer = setTimeout(search, 250); }} />
	<label for="gy" class="sr-only">Year</label>
	<select id="gy" style="max-width: 120px" value={String(data.year)} onchange={(e) => goto(`/giving?year=${(e.target as HTMLSelectElement).value}`)}>{#each years as y}<option value={String(y)}>{y}</option>{/each}</select>
</form>
<SortBar sort={sort} />
<div class="table-wrap">
	<table class="t">
		<thead><tr><SortTh sort={sort} key="envelope">Envelope</SortTh><SortTh sort={sort} key="name">Giving unit</SortTh>{#if showKind}<SortTh sort={sort} key="kind">Kind</SortTh>{/if}<SortTh sort={sort} key="gifts" class="num">Gifts in {data.year}</SortTh><SortTh sort={sort} key="total" class="num">Total {data.year}</SortTh></tr></thead>
		<tbody>
			{#each sort.rows(data.units) as u (u.id)}
				<tr>
					<td>{#if u.envelopeNumber}<strong>#{u.envelopeNumber}</strong>{/if}</td>
					<th scope="row"><a href="/giving/{u.id}?year={data.year}" style="text-decoration: none">{u.name}</a>{#if !u.active} <span class="chip neutral">Inactive</span>{/if}</th>
					{#if showKind}<td>{u.kind === 'household' ? 'Household' : 'Individual'}</td>{/if}
					<td class="num">{u.gifts}</td>
					<td class="num">{fmtMoney(u.yearTotalCents)}</td>
				</tr>
			{:else}<tr><td colspan="5" class="muted">No giving units yet. Add one{#if data.canEdit}, or <a href="/settings/import?target=giving">import giving history</a>{/if}.</td></tr>{/each}
		</tbody>
	</table>
</div>

<Modal icon="coins" tint="nv" bind:open title="Add a giving unit">
	<form onsubmit={create}>
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<div role="radiogroup" aria-label="Kind" class="row">
			<label class="checkbox"><input type="radio" name="kind" checked={kind === 'household'} onchange={() => (kind = 'household')} /> A household</label>
			<label class="checkbox"><input type="radio" name="kind" checked={kind === 'individual'} onchange={() => (kind = 'individual')} /> One person</label>
		</div>
		{#if kind === 'household'}
			<div class="field"><label for="u-h">Household</label><select id="u-h" name="householdId" required><option value="">Choose…</option>{#each data.households as h}<option value={h.id}>{h.name}</option>{/each}</select></div>
		{:else}
			<div class="field"><label for="u-pq">Find the person</label><input id="u-pq" bind:value={personQuery} oninput={findPerson} autocomplete="off" /></div>
			<div class="field"><label for="u-p">Person</label><select id="u-p" name="personId" required><option value="">Choose…</option>{#each personResults as p}<option value={p.id}>{p.firstName} {p.lastName}</option>{/each}</select></div>
		{/if}
		<div class="field"><label for="u-name">Statement name</label><input id="u-name" name="name" required placeholder="for example John and Mary Smith" /></div>
		<div class="form-grid">
			<div class="field"><label for="u-env">Envelope number</label><input id="u-env" name="envelope" /></div>
			<div class="field"><label for="u-start">In use from</label><input id="u-start" name="start" type="date" /></div>
		</div>
		<button class="btn primary" type="submit">Add giving unit</button>
	</form>
</Modal>

<StartBatch bind:open={recording} />
{#if data.canGift}<RecordGift bind:open={gift} onsaved={() => refreshAll()} />{/if}
