<script lang="ts">
	import SortTh from '#lib/components/SortTh.svelte';
	import SortBar from '#lib/components/SortBar.svelte';
	import { TableSort } from '#lib/tableSort.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { invalidateAll } from '$app/navigation';
	import { onDestroy } from 'svelte';
	import { fmtDate, fmtDateTime, fmtMoney } from '#lib/format';
	import { call } from '#lib/api';
	let { data } = $props();
	const sort = new TableSort<(typeof data.statements)[number]>(
		'statements',
		{
			name: { label: 'Giving unit', type: 'text', get: (x) => x.name },
			email: { label: 'Email', type: 'text', get: (x) => x.email },
			total: { label: 'Contributed', type: 'number', get: (x) => x.totalCents },
			deductible: { label: 'Deductible', type: 'number', get: (x) => x.deductibleCents },
			notes: { label: 'Notes', type: 'text', get: (x) => [x.noncash ? `${x.noncash} noncash` : '', x.benefits ? `${x.benefits} bought something` : ''].filter(Boolean).join(', ') }
		},
		{ defaultKey: 'name' }
	);
	let r = $derived(data.run);
	let error = $state('');
	let note = $state('');
	let left = $derived(data.statements.filter((s) => s.email && !s.emailedAt).length);
	let noEmail = $derived(data.statements.filter((s) => !s.email).length);
	let poll: ReturnType<typeof setInterval> | undefined;
	$effect(() => {
		clearInterval(poll);
		if (r.sending) poll = setInterval(() => invalidateAll(), 2000);
	});
	onDestroy(() => clearInterval(poll));
	async function email() {
		error = note = '';
		try {
			const res = await call<{ queued: number }>('POST', `/api/v1/statement-runs/${r.id}/email`);
			note = `Sending ${res.queued} ${res.queued === 1 ? 'statement' : 'statements'}. You can leave this page; sending continues.`;
			await invalidateAll();
		} catch (e) {
			error = (e as Error).message;
		}
	}
</script>

<svelte:head><title>Statements for {r.year} · Giving · MannaScript</title></svelte:head>
<a class="back" href="/giving/statements?year={r.year}">Back to statements</a>
<div class="spread">
	<div>
		<h1>Statements, {fmtDate(r.periodStart)} to {fmtDate(r.periodEnd)}</h1>
		<p class="muted" style="margin-top: 6px">Run {fmtDateTime(r.createdAt)} by {r.createdByName} · {r.statementCount} {r.statementCount === 1 ? 'statement' : 'statements'} · {fmtMoney(r.totalCents)} in all</p>
	</div>
	<div class="row">
		<a class="btn primary" href="/api/v1/statement-runs/{r.id}/pdf" target="_blank" rel="noopener"><Icon name="printer" size={18} />Print all (one PDF)</a>
		{#if data.canEmail}<button class="btn" type="button" onclick={email} disabled={r.sending || left === 0 || !data.mailConfigured}>{r.sending ? 'Sending…' : left ? `Email ${left} with an address` : 'All emailed'}</button>{/if}
	</div>
</div>
{#if error}<p class="alert error" role="alert">{error}</p>{/if}
{#if note}<p class="alert info" role="status">{note}</p>{/if}
{#if data.canEmail && !data.mailConfigured}<p class="alert warn">Email is not set up, so these can only be printed. An administrator sets it up in Administration → Settings → Email.</p>{/if}
<p class="small muted">{r.emailed} emailed{r.failed ? `, ${r.failed} not accepted` : ''}{noEmail ? `, ${noEmail} with no email address (print and mail these)` : ''}.</p>

<SortBar sort={sort} />
<div class="table-wrap">
	<table class="t">
		<thead><tr><SortTh sort={sort} key="name">Giving unit</SortTh><SortTh sort={sort} key="email">Email</SortTh><SortTh sort={sort} key="total" class="num">Contributed</SortTh><SortTh sort={sort} key="deductible" class="num">Deductible</SortTh><SortTh sort={sort} key="notes">Notes</SortTh><th scope="col"><span class="sr-only">Statement</span></th></tr></thead>
		<tbody>
			{#each sort.rows(data.statements) as s (s.id)}
				<tr>
					<th scope="row"><a href="/giving/{s.givingUnitId}?year={r.year}" style="text-decoration: none">{s.name}</a></th>
					<td>{#if !s.email}<span class="muted">None, print</span>{:else if s.emailedAt}<span class="chip good">Sent</span> <span class="small muted">{s.email}</span>{:else if s.emailError}<span class="chip warn">Not sent</span> <span class="small">{s.emailError}</span>{:else}<span class="small">{s.email}</span>{/if}</td>
					<td class="num">{fmtMoney(s.totalCents)}</td>
					<td class="num">{fmtMoney(s.deductibleCents)}</td>
					<td class="small">{[s.noncash ? `${s.noncash} noncash` : '', s.benefits ? `${s.benefits} bought something` : ''].filter(Boolean).join(', ')}</td>
					<td><a href="/api/v1/statements/{s.id}/pdf" target="_blank" rel="noopener" aria-label="Statement for {s.name}">PDF</a></td>
				</tr>
			{/each}
		</tbody>
	</table>
</div>
