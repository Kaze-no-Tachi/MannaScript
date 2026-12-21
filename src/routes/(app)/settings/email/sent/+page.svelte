<script lang="ts">
	import SortTh from '#lib/components/SortTh.svelte';
	import SortBar from '#lib/components/SortBar.svelte';
	import { TableSort } from '#lib/tableSort.svelte';
	import { fmtDateTime } from '#lib/format';
	let { data } = $props();
	type Row = (typeof data.rows)[number];
	const sort = new TableSort<Row>(
		'sent-mail',
		{
			at: { label: 'Time', type: 'date', get: (x) => String(x.at) },
			to: { label: 'To', type: 'text', get: (x) => x.to },
			email: { label: 'Email', type: 'text', get: (x) => x.label },
			status: { label: 'Status', type: 'text', get: (x) => x.status },
			by: { label: 'Caused by', type: 'name', get: (x) => x.by }
		},
		{ defaultKey: 'at', defaultDir: 'desc' }
	);
	const STATUS: Record<string, { label: string; chip: string }> = {
		queued: { label: 'Waiting', chip: 'neutral' },
		sent: { label: 'Sent', chip: 'good' },
		retrying: { label: 'Trying again', chip: 'warn' },
		failed: { label: 'Failed', chip: 'danger' }
	};
</script>

<svelte:head><title>Sent mail · MannaScript</title></svelte:head>

<div class="spread" style="margin-bottom: .75rem"><h2>Sent mail</h2><a class="btn small" href="/settings/email">All emails</a></div>
<p class="muted">The last 200 emails MannaScript sent or tried to send. The words of each email and any links in it are never kept.</p>

{#if data.counts.failed || data.counts.retrying}
	<p class="alert warn" role="status">{data.counts.failed ? `${data.counts.failed} failed in the last 7 days.` : ''} {data.counts.retrying ? `${data.counts.retrying} waiting to be tried again.` : ''} Check the mail server under Church details if this keeps happening.</p>
{/if}

<nav class="row" aria-label="Show" style="gap: .5rem; flex-wrap: wrap; margin-bottom: .75rem">
	<a class="pill" href="/settings/email/sent" aria-current={data.status === '' ? 'page' : undefined}>All</a>
	{#each Object.entries(STATUS) as [k, s] (k)}<a class="pill" href="/settings/email/sent?status={k}" aria-current={data.status === k ? 'page' : undefined}>{s.label}</a>{/each}
</nav>

{#if data.rows.length}
	<SortBar {sort} />
	<div class="table-wrap">
		<table class="t" data-testid="sent-mail">
			<thead><tr><SortTh {sort} key="at">Time</SortTh><SortTh {sort} key="to">To</SortTh><SortTh {sort} key="email">Email</SortTh><SortTh {sort} key="status">Status</SortTh><SortTh {sort} key="by">Caused by</SortTh></tr></thead>
			<tbody>
				{#each sort.rows(data.rows) as r (r.id)}
					<tr>
						<td>{fmtDateTime(r.at)}</td>
						<td>{r.to}</td>
						<td>{r.label}<div class="small muted">{r.subject}</div></td>
						<td><span class="chip {STATUS[r.status]?.chip ?? 'neutral'}">{STATUS[r.status]?.label ?? r.status}</span>{#if r.attempts > 1}<span class="small muted"> after {r.attempts} tries</span>{/if}{#if r.error}<div class="small">{r.error}</div>{/if}</td>
						<td>{r.by}</td>
					</tr>
				{/each}
			</tbody>
		</table>
	</div>
{:else}
	<p class="muted">No emails yet.</p>
{/if}
