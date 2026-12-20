<script lang="ts">
	import SortTh from '#lib/components/SortTh.svelte';
	import SortBar from '#lib/components/SortBar.svelte';
	import { TableSort } from '#lib/tableSort.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import StartBatch from '#lib/components/StartBatch.svelte';
	import RecordGift from '#lib/components/RecordGift.svelte';
	let gift = $state(false);
	import { fmtDate, fmtMoney } from '#lib/format';
	let { data } = $props();
	const sort = new TableSort<(typeof data.batches)[number]>(
		'offerings',
		{
			date: { label: 'Date', type: 'date', get: (x) => x.batchDate },
			label: { label: 'Offering', type: 'text', get: (x) => x.label },
			status: { label: 'Status', type: 'text', get: (x) => x.status === 'closed' ? 'Closed' : 'Open' },
			by: { label: 'Counted by', type: 'name', get: (x) => x.openedByName },
			gifts: { label: 'Gifts', type: 'number', get: (x) => x.entries },
			cash: { label: 'Cash', type: 'number', get: (x) => x.cashCents },
			checks: { label: 'Checks', type: 'number', get: (x) => x.checkCents },
			total: { label: 'Total', type: 'number', get: (x) => x.totalCents }
		}
	);
	let open = $state(false);
</script>

<svelte:head><title>Offerings · MannaScript</title></svelte:head>
<div class="spread page-head">
	<div><h1>Offerings</h1><p>{data.seesAll ? 'Each offering counted, open and closed.' : 'The offerings you are counting. An offering leaves your list once it is closed.'}</p></div>
	<div class="row">
		{#if data.canOpen}<button class="btn primary" type="button" onclick={() => (open = true)}>Record an offering</button>{/if}
		{#if data.canGift}<button class="btn" type="button" onclick={() => (gift = true)}><Icon name="plus" size={18} />Record a gift</button>{/if}
	</div>
</div>
{#if data.canSettings && data.settings.secondCounterRequired}<p class="small muted" style="margin: 0">A second counter signs off before an offering is closed. <a href="/settings/church#giving">Change in Settings</a></p>{/if}
{#if data.seesDirect}<p class="small" style="margin: 0"><a href="/giving/offerings/direct">Gifts outside offerings</a>: single gifts recorded with Record a gift, for matching to bank deposits.</p>{/if}
<SortBar sort={sort} />
<div class="table-wrap">
	<table class="t">
		<thead><tr><SortTh sort={sort} key="date">Date</SortTh><SortTh sort={sort} key="label">Offering</SortTh><SortTh sort={sort} key="status">Status</SortTh><SortTh sort={sort} key="by">Counted by</SortTh><SortTh sort={sort} key="gifts" class="num">Gifts</SortTh><SortTh sort={sort} key="cash" class="num">Cash</SortTh><SortTh sort={sort} key="checks" class="num">Checks</SortTh><SortTh sort={sort} key="total" class="num">Total</SortTh></tr></thead>
		<tbody>
			{#each sort.rows(data.batches) as b (b.id)}
				{@const balanced = b.cashCents === b.expectedCashCents && b.checkCents === b.expectedCheckCents}
				<tr>
					<td>{fmtDate(b.batchDate)}</td>
					<th scope="row"><a href="/giving/offerings/{b.id}" style="text-decoration: none">{b.label}</a></th>
					<td>{#if b.status === 'closed'}<span class="chip good">Closed</span>{:else if balanced && b.entries}<span class="chip good">Balanced, open</span>{:else}<span class="chip warn">Open</span>{/if}</td>
					<td>{b.openedByName}</td>
					<td class="num">{b.entries}</td>
					<td class="num">{fmtMoney(b.cashCents)}</td>
					<td class="num">{fmtMoney(b.checkCents)}</td>
					<td class="num">{fmtMoney(b.totalCents)}</td>
				</tr>
			{:else}<tr><td colspan="8" class="muted">No offerings yet.{#if data.canOpen}{" "}Press “Record an offering”.{/if}</td></tr>{/each}
		</tbody>
	</table>
</div>

<StartBatch bind:open />
{#if data.canGift}<RecordGift bind:open={gift} />{/if}
