<script lang="ts">
	import SortTh from '#lib/components/SortTh.svelte';
	import SortBar from '#lib/components/SortBar.svelte';
	import { TableSort } from '#lib/tableSort.svelte';
	import Icon from '#lib/components/Icon.svelte';
	/**
	 * The Giving panel on member and household pages. The server sends it only to giving.view holders;
	 * each action shows only with the permission it needs on the giving unit page.
	 */
	import { invalidateAll } from '$app/navigation';
	import { fmtDate, fmtMoney } from '#lib/format';
	import RecordGift from './RecordGift.svelte';
	import NoncashGift from './NoncashGift.svelte';
	import NewEnvelope from './NewEnvelope.svelte';
	import FaithPromiseForm from './FaithPromiseForm.svelte';
	import StatementDialog from './StatementDialog.svelte';
	import SetupGiving from './SetupGiving.svelte';
	import Section from './Section.svelte';

	type Panel = {
		can: { edit: boolean; entry: boolean };
		via: 'household' | 'individual' | null;
		giving: {
			year: number;
			unit: { id: string; name: string; kind: string; active: boolean };
			envelopeNumber: string | null;
			fundTotals: { fundId: string; fundName: string; cents: number }[];
			totalCents: number;
			pendingCents: number;
			pendingGifts: number;
			lastGiftDate: string | null;
			recent: { id: string; giftDate: string; fund: string; amountCents: number; method: string; checkNumber: string | null; offering: string | null; noncashDescription: string | null }[];
			faithPromise: { fundId: string; fundName: string; promisedCents: number; givenCents: number; percent: number | null; notes: string | null } | null;
		} | null;
		setup: { suggestedEnvelope: string; household: { id: string; name: string } | null; individual: { personId: string; name: string } | null } | null;
	};
	let { panel }: { panel: Panel } = $props();
	let g = $derived(panel.giving);
	let open = $state<'' | 'gift' | 'noncash' | 'envelope' | 'promise' | 'statement' | 'setup'>('');
	const refresh = () => invalidateAll();
	const METHOD: Record<string, string> = { cash: 'Cash', check: 'Check', other: 'Other', noncash: 'Noncash' };
	const sort = new TableSort<NonNullable<Panel['giving']>['recent'][number]>(
		'giving-panel',
		{
			date: { label: 'Date', type: 'date', get: (x) => x.giftDate },
			fund: { label: 'Fund', type: 'text', get: (x) => x.fund },
			method: { label: 'Method', type: 'text', get: (x) => METHOD[x.method] ?? x.method },
			amount: { label: 'Amount', type: 'number', get: (x) => x.amountCents }
		},
		{ defaultKey: 'date', defaultDir: 'desc', param: 'gifts' }
	);
</script>

<Section title="Giving" subtitle={g ? `${g.unit.name}${g.envelopeNumber ? `, envelope ${g.envelopeNumber}` : ''}` : 'Not set up'} icon="coins" tint="nv" data-panel="giving">
	{#snippet actions()}{#if g && panel.can.entry}<button class="btn small" type="button" onclick={() => (open = 'gift')}><Icon name="plus" size={18} />Record a gift</button>{/if}{/snippet}
	{#if g}
		<div class="tiles" style="margin-bottom: .875rem">
			<div class="tile"><div class="lbl">Given in {g.year}</div><div class="v big">{fmtMoney(g.totalCents)}</div></div>
			{#if g.pendingGifts}<div class="tile warn"><div class="lbl">Pending (open offering)</div><div class="v">{fmtMoney(g.pendingCents)}</div></div>{/if}
			<div class="tile"><div class="lbl">Last gift</div><div class="v sm">{g.lastGiftDate ? fmtDate(g.lastGiftDate) : 'None yet'}</div></div>
		</div>
		{#if g.fundTotals.length}<div class="funds">{#each g.fundTotals as f (f.fundId)}<div><span class="muted">{f.fundName}</span> <strong>{fmtMoney(f.cents)}</strong></div>{/each}</div>{/if}
		{#if g.faithPromise && g.faithPromise.promisedCents}
			{@const fp = g.faithPromise}
			<div class="fp">
				<div class="small"><strong>Faith promise:</strong> {fmtMoney(fp.givenCents)} of {fmtMoney(fp.promisedCents)} ({fp.percent}%)</div>
				<div class="bar" role="progressbar" aria-label="Faith promise progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.min(100, fp.percent ?? 0)}><div style="width: {Math.min(100, fp.percent ?? 0)}%"></div></div>
			</div>
		{/if}
		{#if g.recent.length}
			<SortBar sort={sort} />
			<table class="t compact" aria-label="Last five gifts">
				<thead><tr><SortTh sort={sort} key="date">Date</SortTh><SortTh sort={sort} key="fund">Fund</SortTh><SortTh sort={sort} key="method">Method</SortTh><SortTh sort={sort} key="amount" class="num">Amount</SortTh></tr></thead>
				<tbody>{#each sort.rows(g.recent) as r (r.id)}<tr><td>{fmtDate(r.giftDate)}</td><td>{r.fund}{#if r.noncashDescription}<div class="sub">{r.noncashDescription}</div>{/if}</td><td>{METHOD[r.method] ?? r.method}{r.checkNumber ? ` ${r.checkNumber}` : ''}{r.offering === 'Direct' ? ' · Direct' : ''}</td><td class="num">{r.method === 'noncash' ? 'No value' : fmtMoney(r.amountCents)}</td></tr>{/each}</tbody>
			</table>
		{/if}
		<p class="small" style="margin: 8px 0 0"><a href="/giving/{g.unit.id}">Full giving history</a></p>
		<div class="row actions">
			{#if panel.can.edit}<button class="btn small" type="button" onclick={() => (open = 'noncash')}>Noncash gift</button>{/if}
			<button class="btn small" type="button" onclick={() => (open = 'statement')}><Icon name="doc" size={18} />Statement</button>
			{#if panel.can.edit}<button class="btn small" type="button" onclick={() => (open = 'envelope')}>New envelope number</button>{/if}
			{#if panel.can.edit && g.faithPromise}<button class="btn small" type="button" onclick={() => (open = 'promise')}>Faith promise</button>{/if}
		</div>
		<RecordGift bind:open={() => open === 'gift', (v) => (open = v ? 'gift' : '')} giver={{ id: g.unit.id, name: g.unit.name, envelopeNumber: g.envelopeNumber }} onsaved={refresh} />
		<NoncashGift bind:open={() => open === 'noncash', (v) => (open = v ? 'noncash' : '')} unitId={g.unit.id} onsaved={refresh} />
		<NewEnvelope bind:open={() => open === 'envelope', (v) => (open = v ? 'envelope' : '')} unitId={g.unit.id} onsaved={refresh} />
		<FaithPromiseForm bind:open={() => open === 'promise', (v) => (open = v ? 'promise' : '')} unitId={g.unit.id} unitName={g.unit.name} year={g.year} current={g.faithPromise} onsaved={refresh} />
		<StatementDialog bind:open={() => open === 'statement', (v) => (open = v ? 'statement' : '')} unitId={g.unit.id} unitName={g.unit.name} onissued={refresh} />
	{:else if panel.setup}
		<p class="muted" style="margin: 0">No giving is set up {panel.setup.individual && !panel.setup.household ? 'for this person' : panel.setup.individual ? 'for this person or their household' : 'for this household'} yet.</p>
		{#if panel.can.edit}
			<div class="row actions"><button class="btn primary small" type="button" onclick={() => (open = 'setup')}>Set up giving</button></div>
			<SetupGiving bind:open={() => open === 'setup', (v) => (open = v ? 'setup' : '')} setup={panel.setup} onsaved={refresh} />
		{/if}
	{/if}
</Section>

<style>
	.funds { display: flex; flex-wrap: wrap; gap: .375rem 1.25rem; margin-bottom: .875rem; font-variant-numeric: tabular-nums; }
	.v.sm { font-size: 1.125rem; }
	.fp { margin-bottom: .875rem; }
	.fp .bar { margin-top: .375rem; max-width: 20rem; }
	.actions { margin-top: .875rem; gap: .5rem; flex-wrap: wrap; }
</style>
