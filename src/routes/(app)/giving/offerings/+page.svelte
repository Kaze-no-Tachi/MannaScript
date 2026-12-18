<script lang="ts">
	import Icon from '$lib/components/Icon.svelte';
	import { invalidateAll } from '$app/navigation';
	import StartBatch from '$lib/components/StartBatch.svelte';
	import RecordGift from '$lib/components/RecordGift.svelte';
	let gift = $state(false);
	import { fmtDate, fmtMoney } from '$lib/format';
	import { call } from '$lib/api';
	let { data } = $props();
	let open = $state(false);
	async function setSecond(v: boolean) {
		await call('PATCH', '/api/v1/settings/giving', { secondCounterRequired: v });
		await invalidateAll();
	}
</script>

<svelte:head><title>Offerings · MannaScript</title></svelte:head>
<div class="spread page-head">
	<div><h1>Offerings</h1><p>{data.seesAll ? 'Each offering counted, open and closed.' : 'The offerings you are counting. An offering leaves your list once it is closed.'}</p></div>
	<div class="row">
		{#if data.canOpen}<button class="btn primary" type="button" onclick={() => (open = true)}>Record an offering</button>{/if}
		{#if data.canGift}<button class="btn" type="button" onclick={() => (gift = true)}><Icon name="plus" size={18} />Record a gift</button>{/if}
	</div>
</div>
{#if data.canSettings}
	<label class="checkbox"><input type="checkbox" checked={data.settings.secondCounterRequired} onchange={(e) => setSecond((e.target as HTMLInputElement).checked)} /> Require a second counter to sign off before an offering is closed</label>
{/if}
{#if data.seesDirect}<p class="small" style="margin: 0"><a href="/giving/offerings/direct">Gifts outside offerings</a>: single gifts recorded with Record a gift, for matching to bank deposits.</p>{/if}
<div class="table-wrap">
	<table class="t">
		<thead><tr><th scope="col">Date</th><th scope="col">Offering</th><th scope="col">Status</th><th scope="col">Counted by</th><th scope="col" class="num">Gifts</th><th scope="col" class="num">Cash</th><th scope="col" class="num">Checks</th><th scope="col" class="num">Total</th></tr></thead>
		<tbody>
			{#each data.batches as b (b.id)}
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
