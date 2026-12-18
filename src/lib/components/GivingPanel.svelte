<script lang="ts">
	/**
	 * The Giving panel on member and household pages. The server sends it only to giving.view holders;
	 * each action shows only with the permission it needs on the giving unit page.
	 */
	import { invalidateAll } from '$app/navigation';
	import { fmtDate, fmtMoney } from '$lib/format';
	import RecordGift from './RecordGift.svelte';
	import NoncashGift from './NoncashGift.svelte';
	import NewEnvelope from './NewEnvelope.svelte';
	import FaithPromiseForm from './FaithPromiseForm.svelte';
	import StatementDialog from './StatementDialog.svelte';
	import SetupGiving from './SetupGiving.svelte';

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
</script>

<section class="card" aria-labelledby="giving-panel-h" data-panel="giving">
	<div class="spread" style="margin-bottom: 10px">
		<div>
			<h2 id="giving-panel-h" style="margin: 0">Giving</h2>
			{#if g}<p class="small muted"><a href="/giving/{g.unit.id}">{g.unit.name}</a>{g.envelopeNumber ? ` · envelope ${g.envelopeNumber}` : ''}{panel.via === 'household' && g.unit.kind === 'household' ? ' · gives as the household' : ''}</p>{/if}
		</div>
	</div>
	{#if g}
		<div class="totals">
			<div><div class="lbl">Given in {g.year}</div><div class="big">{fmtMoney(g.totalCents)}</div></div>
			{#each g.fundTotals as f (f.fundId)}<div><div class="lbl">{f.fundName}</div><div>{fmtMoney(f.cents)}</div></div>{/each}
			{#if g.pendingGifts}<div><div class="lbl">Pending (open offering)</div><div>{fmtMoney(g.pendingCents)}</div></div>{/if}
			<div><div class="lbl">Last gift</div><div>{g.lastGiftDate ? fmtDate(g.lastGiftDate) : 'None yet'}</div></div>
		</div>
		{#if g.faithPromise && g.faithPromise.promisedCents}
			{@const fp = g.faithPromise}
			<div class="fp">
				<div class="small"><strong>Faith promise:</strong> {fmtMoney(fp.givenCents)} of {fmtMoney(fp.promisedCents)} ({fp.percent}%)</div>
				<div class="bar" role="progressbar" aria-label="Faith promise progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.min(100, fp.percent ?? 0)}><div style="width: {Math.min(100, fp.percent ?? 0)}%"></div></div>
			</div>
		{/if}
		{#if g.recent.length}
			<table class="t compact" aria-label="Last five gifts">
				<thead><tr><th scope="col">Date</th><th scope="col">Fund</th><th scope="col">Method</th><th scope="col" class="num">Amount</th></tr></thead>
				<tbody>{#each g.recent as r (r.id)}<tr><td>{fmtDate(r.giftDate)}</td><td>{r.fund}{#if r.noncashDescription}<div class="sub">{r.noncashDescription}</div>{/if}</td><td>{METHOD[r.method] ?? r.method}{r.checkNumber ? ` ${r.checkNumber}` : ''}{r.offering === 'Direct' ? ' · Direct' : ''}</td><td class="num">{r.method === 'noncash' ? 'No value' : fmtMoney(r.amountCents)}</td></tr>{/each}</tbody>
			</table>
		{/if}
		<p class="small" style="margin: 8px 0 0"><a href="/giving/{g.unit.id}">Full giving history</a></p>
		<div class="row actions">
			{#if panel.can.entry}<button class="btn primary small" type="button" onclick={() => (open = 'gift')}>Record a gift</button>{/if}
			{#if panel.can.edit}<button class="btn small" type="button" onclick={() => (open = 'noncash')}>Noncash gift</button>{/if}
			<button class="btn small" type="button" onclick={() => (open = 'statement')}>Statement</button>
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
</section>

<style>
	.totals { display: flex; flex-wrap: wrap; gap: 14px 24px; margin-bottom: 12px; }
	.lbl { font-size: .75rem; color: var(--ms-muted); }
	.big { font-size: 1.25rem; font-weight: 700; }
	.fp { margin-bottom: 12px; }
	.bar { height: 6px; background: var(--ms-line-soft); border-radius: 3px; margin-top: 6px; overflow: hidden; max-width: 320px; }
	.bar > div { height: 100%; background: var(--ms-ink-blue); }
	.actions { margin-top: 12px; gap: 8px; flex-wrap: wrap; }
	.compact :global(td), .compact :global(th) { padding-top: 6px; padding-bottom: 6px; }
</style>
