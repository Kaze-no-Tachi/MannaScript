<script lang="ts">
	import SortTh from '#lib/components/SortTh.svelte';
	import SortBar from '#lib/components/SortBar.svelte';
	import { TableSort } from '#lib/tableSort.svelte';
	import { goto } from '$app/navigation';
	import { fmtDate, fmtMoney } from '#lib/format';
	let { data } = $props();
	let l = $derived(data.list);
	const METHOD: Record<string, string> = { cash: 'Cash', check: 'Check', other: 'Other' };
	const sort = new TableSort<(typeof data.list.entries)[number]>(
		'direct-gifts',
		{
			date: { label: 'Date', type: 'date', get: (x) => x.giftDate },
			giver: { label: 'Giver', type: 'text', get: (x) => x.name },
			gifts: { label: 'Gifts', type: 'text', get: (x) => x.gifts.map((g) => g.fund).join(', ') },
			method: { label: 'Method', type: 'text', get: (x) => METHOD[x.method] ?? x.method },
			check: { label: 'Check no.', type: 'text', get: (x) => x.checkNumber },
			amount: { label: 'Amount', type: 'number', get: (x) => x.totalCents }
		}
	);
	function filter(e: SubmitEvent) {
		e.preventDefault();
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		goto(`/giving/offerings/direct?from=${fd.get('from')}&to=${fd.get('to')}`);
	}
</script>

<svelte:head><title>Gifts outside offerings · Giving · MannaScript</title></svelte:head>
<a class="back" href="/giving/offerings">Back to offerings</a>
<div class="page-head">
	<h1>Gifts outside offerings</h1>
	<p>Single gifts recorded with Record a gift (by mail, or handed over during the week). They count as soon as they are saved; this list is for matching them to bank deposits.</p>
</div>
<form class="row" style="gap: 12px; align-items: flex-end" onsubmit={filter}>
	<div class="field"><label for="d-from">From</label><input id="d-from" name="from" type="date" value={l.from} /></div>
	<div class="field"><label for="d-to">To</label><input id="d-to" name="to" type="date" value={l.to} /></div>
	<button class="btn" type="submit">Show</button>
</form>
<div class="stats">
	<div class="stat"><div class="lbl">Cash</div><div class="v">{fmtMoney(l.totals.cashCents)}</div></div>
	<div class="stat"><div class="lbl">Checks ({l.totals.checks})</div><div class="v">{fmtMoney(l.totals.checkCents)}</div></div>
	<div class="stat"><div class="lbl">Other</div><div class="v">{fmtMoney(l.totals.otherCents)}</div></div>
	<div class="stat"><div class="lbl">Total</div><div class="v">{fmtMoney(l.totals.totalCents)}</div></div>
</div>
<SortBar sort={sort} />
<div class="table-wrap">
	<table class="t">
		<thead><tr><SortTh sort={sort} key="date">Date</SortTh><SortTh sort={sort} key="giver">Giver</SortTh><SortTh sort={sort} key="gifts">Gifts</SortTh><SortTh sort={sort} key="method">Method</SortTh><SortTh sort={sort} key="check">Check no.</SortTh><SortTh sort={sort} key="amount" class="num">Amount</SortTh></tr></thead>
		<tbody>
			{#each sort.rows(l.entries) as e (e.entryId)}
				<tr>
					<td>{fmtDate(e.giftDate)}</td>
					<td>{#if data.canOpenUnits}<a href="/giving/{e.givingUnitId}">{e.name}</a>{:else}{e.name}{/if}{e.envelopeNumber ? ` (#${e.envelopeNumber})` : ''}{#if e.notes}<div class="sub">{e.notes}</div>{/if}</td>
					<td class="small">{e.gifts.map((g) => `${g.fund} ${fmtMoney(g.amountCents)}`).join(', ')}{#if e.benefit}<div class="sub">Received {e.benefit} · <a href="/api/v1/contributions/{e.contributionId}/receipt" target="_blank" rel="noopener">Receipt</a></div>{/if}</td>
					<td>{METHOD[e.method] ?? e.method}</td>
					<td>{e.checkNumber ?? ''}</td>
					<td class="num">{fmtMoney(e.totalCents)}</td>
				</tr>
			{:else}<tr><td colspan="6" class="muted">No gifts outside offerings from {fmtDate(l.from)} to {fmtDate(l.to)}.</td></tr>{/each}
		</tbody>
		{#if l.entries.length}<tfoot><tr><td colspan="5">{l.entries.length} {l.entries.length === 1 ? 'gift' : 'gifts'}</td><td class="num">{fmtMoney(l.totals.totalCents)}</td></tr></tfoot>{/if}
	</table>
</div>

<style>
	.stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(160px, 1fr)); gap: 16px; }
</style>
