<script lang="ts">
	import SortTh from '#lib/components/SortTh.svelte';
	import SortBar from '#lib/components/SortBar.svelte';
	import { TableSort } from '#lib/tableSort.svelte';
	import { goto, invalidateAll } from '$app/navigation';
	import Section from '#lib/components/Section.svelte';
	import Modal from '#lib/components/Modal.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { call } from '#lib/api';
	import { fmtDate, fmtMoney, todayIso } from '#lib/format';
	let { data } = $props();
	const sort = new TableSort<(typeof data.items)[number]>(
		'deposit-items',
		{
			date: { label: 'Date', type: 'date', get: (x) => x.date },
			what: { label: 'What', type: 'text', get: (x) => x.label },
			cash: { label: 'Cash', type: 'number', get: (x) => x.cashCents },
			checks: { label: 'Checks', type: 'number', get: (x) => checksOf(x) }
		}
	);
	let d = $derived(data.deposit);
	let error = $state('');
	let marking = $state(false);
	let note = $derived(data.deposit.differenceNote ?? '');
	const key = (i: { kind: string; id: string }) => `${i.kind}:${i.id}`;
	async function act(fn: () => Promise<unknown>, done?: () => void) {
		error = '';
		try {
			await fn();
			done?.();
			await invalidateAll();
		} catch (e) {
			error = (e as Error).message;
		}
	}
	const move = (i: { kind: string; id: string }, dir: 'add' | 'remove') => act(() => call('PUT', `/api/v1/deposits/${d.id}/items`, { [dir]: { offerings: i.kind === 'offering' ? [i.id] : [], gifts: i.kind === 'gift' ? [i.id] : [] } }));
	const addAll = () => act(() => call('PUT', `/api/v1/deposits/${d.id}/items`, { add: { offerings: data.candidates.filter((i) => i.kind === 'offering').map((i) => i.id), gifts: data.candidates.filter((i) => i.kind === 'gift').map((i) => i.id) } }));
	function deposited(e: SubmitEvent) {
		e.preventDefault();
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		act(() => call('POST', `/api/v1/deposits/${d.id}/deposited`, { depositDate: String(fd.get('date')), bankReference: String(fd.get('ref') ?? '') }), () => (marking = false));
	}
	const saveNote = () => act(() => call('PATCH', `/api/v1/deposits/${d.id}/note`, { note }));
	const remove = () => {
		if (confirm('Remove this deposit? Its offerings and gifts go back to Not yet deposited.')) act(() => call('DELETE', `/api/v1/deposits/${d.id}`), () => goto('/giving/deposits'));
	};
	const checksOf = (i: { checks: { amountCents: number }[] }) => i.checks.reduce((n, c) => n + c.amountCents, 0);
</script>

<svelte:head><title>Deposit {fmtDate(d.depositDate)} · Giving · MannaScript</title></svelte:head>
<a class="back" href="/giving/deposits">Back to Deposits</a>
<div class="head-card">
	<div class="mono" aria-hidden="true"><Icon name="landmark" size={40} /></div>
	<div class="who">
		<h1>Deposit, {fmtDate(d.depositDate)}</h1>
		<div class="pills">
			{#if d.status === 'deposited'}<span class="chip good">Deposited{d.bankReference ? `, ref. ${d.bankReference}` : ''}</span>{:else}<span class="chip warn">Open</span>{/if}
			{#if d.accountName}<span class="chip neutral">{d.accountName}</span>{/if}
			<span class="chip neutral">{data.items.length} {data.items.length === 1 ? 'item' : 'items'}</span>
		</div>
	</div>
	<div class="acts">
		<a class="btn" href="/api/v1/deposits/{d.id}/slip" target="_blank" rel="noopener"><Icon name="printer" size={18} />Print deposit slip</a>
		{#if data.can.markDeposited}<button class="btn primary" type="button" onclick={() => (marking = true)} disabled={!data.items.length}>Mark deposited</button>{/if}
	</div>
</div>
{#if error}<p class="alert error" role="alert">{error}</p>{/if}

<div class="tiles">
	<div class="tile"><div class="lbl">Currency and coin</div><div class="v">{fmtMoney(data.totals.cashCents)}</div></div>
	<div class="tile"><div class="lbl">Checks ({data.totals.checkCount})</div><div class="v">{fmtMoney(data.totals.checkCents)}</div></div>
	<div class="tile"><div class="lbl">Total deposit</div><div class="v">{fmtMoney(data.totals.totalCents)}</div></div>
	{#if data.difference && data.difference.totalCents !== 0}<div class="tile warn"><div class="lbl">Difference since deposited</div><div class="v">{fmtMoney(data.difference.totalCents)}</div></div>{/if}
</div>

{#if data.difference && data.difference.totalCents !== 0}
	<Section title="Difference to explain" subtitle="A gift in this deposit changed after the bank took it (for example, it was voided)" icon="ban" tint="rk">
		<p>Deposited {fmtMoney(data.difference.deposited.totalCents)}; the items now total {fmtMoney(data.totals.totalCents)}.</p>
		<div class="field wide" style="margin-top: .75rem"><label for="dn">Note</label><textarea id="dn" bind:value={note} disabled={!data.can.note}></textarea></div>
		{#if data.can.note}<div class="row" style="margin-top: .75rem"><button class="btn" type="button" onclick={saveNote}>Save note</button></div>{/if}
	</Section>
{/if}

<Section title="In this deposit" subtitle={d.status === 'open' ? 'Move items in and out freely until it is marked deposited' : 'Locked'} icon="landmark" tint="nv">
	<SortBar sort={sort} />
	<table class="t">
		<thead><tr><SortTh sort={sort} key="date">Date</SortTh><SortTh sort={sort} key="what">What</SortTh><SortTh sort={sort} key="cash" class="num">Cash</SortTh><SortTh sort={sort} key="checks" class="num">Checks</SortTh>{#if data.can.build}<th scope="col"><span class="sr-only">Actions</span></th>{/if}</tr></thead>
		<tbody>
			{#each sort.rows(data.items) as i (key(i))}
				<tr><td>{fmtDate(i.date)}</td><td>{i.label}{#if i.checks.length}<div class="sub">Checks {i.checks.map((c) => `${c.checkNumber ?? '?'} ${fmtMoney(c.amountCents)}`).join(', ')}</div>{/if}</td><td class="num">{fmtMoney(i.cashCents)}</td><td class="num">{fmtMoney(checksOf(i))}</td>{#if data.can.build}<td><button class="linkbtn small" type="button" onclick={() => move(i, 'remove')}>Take out</button></td>{/if}</tr>
			{:else}<tr><td colspan="5" class="muted">Nothing in this deposit yet.</td></tr>{/each}
		</tbody>
	</table>
</Section>

{#if data.can.build}
	<Section title="Counted, not yet deposited" subtitle="Tick what is going to the bank" icon="clock" tint="gd">
		{#snippet actions()}{#if data.candidates.length}<button class="btn small" type="button" onclick={addAll}><Icon name="plus" size={18} />Add all</button>{/if}{/snippet}
		<table class="t">
			<thead><tr><SortTh sort={sort} key="date">Date</SortTh><SortTh sort={sort} key="what">What</SortTh><SortTh sort={sort} key="cash" class="num">Cash</SortTh><SortTh sort={sort} key="checks" class="num">Checks</SortTh><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
			<tbody>
				{#each sort.rows(data.candidates) as i (key(i))}
					<tr><td>{fmtDate(i.date)}</td><td>{i.label}</td><td class="num">{fmtMoney(i.cashCents)}</td><td class="num">{fmtMoney(checksOf(i))}</td><td><button class="linkbtn small" type="button" onclick={() => move(i, 'add')}>Add</button></td></tr>
				{:else}<tr><td colspan="5" class="muted">Nothing else is waiting.</td></tr>{/each}
			</tbody>
		</table>
	</Section>
	<Section title="Remove this deposit" subtitle="Its items go back to Not yet deposited" icon="ban" tint="rk" open={false}>
		<button class="btn danger" type="button" onclick={remove}>Remove deposit</button>
	</Section>
{/if}

<Modal bind:open={marking} title="Mark deposited" subtitle="Locks this deposit." icon="landmark">
	<form onsubmit={deposited}>
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<p>{fmtMoney(data.totals.totalCents)}: {fmtMoney(data.totals.cashCents)} cash and {data.totals.checkCount} {data.totals.checkCount === 1 ? 'check' : 'checks'}.</p>
		<div class="field mid"><label for="md">Date deposited</label><input id="md" name="date" type="date" required value={todayIso()} /></div>
		<div class="field"><label for="mr">Bank reference</label><input id="mr" name="ref" aria-describedby="mr-h" /><span class="hint" id="mr-h">Optional, from the bank receipt</span></div>
		<div class="row foot"><button class="btn" type="button" data-close onclick={() => (marking = false)}>Cancel</button><button class="btn primary" type="submit">Mark deposited</button></div>
	</form>
</Modal>
