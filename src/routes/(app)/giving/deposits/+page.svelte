<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import Section from '#lib/components/Section.svelte';
	import Modal from '#lib/components/Modal.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { call } from '#lib/api';
	import { fmtDate, fmtMoney, monthName, todayIso } from '#lib/format';
	let { data } = $props();
	let starting = $state(false);
	let error = $state('');
	let accountsText = $derived(data.accounts.join('\n'));
	let saved = $state('');
	async function start(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		try {
			const d = await call<{ id: string }>('POST', '/api/v1/deposits', { depositDate: String(fd.get('date')), accountName: String(fd.get('account') ?? '') });
			goto(`/giving/deposits/${d.id}`);
		} catch (err) {
			error = (err as Error).message;
		}
	}
	async function saveAccounts() {
		saved = '';
		await call('PATCH', '/api/v1/settings/deposits', { accounts: accountsText.split('\n').map((s) => s.trim()).filter(Boolean) });
		saved = 'Saved.';
		await invalidateAll();
	}
	const year = $derived(data.list.year);
</script>

<svelte:head><title>Deposits · Giving · MannaScript</title></svelte:head>
<div class="spread page-head">
	<div><h1>Deposits</h1><p>Counted money grouped as it goes to the bank, for matching the bank statement. Giving totals and statements do not change.</p></div>
	<div class="row">
		<label for="dy" class="small" style="font-weight: 700">Year</label>
		<select id="dy" class="hsel" value={String(year)} onchange={(e) => goto(`/giving/deposits?year=${(e.target as HTMLSelectElement).value}`)}>{#each [year + 1, year, year - 1, year - 2] as y}<option value={String(y)}>{y}</option>{/each}</select>
		{#if data.canBuild}<button class="btn primary" type="button" onclick={() => (starting = true)}><Icon name="plus" size={18} />Start a deposit</button>{/if}
	</div>
</div>

<Section title="Not yet deposited" subtitle="{data.waiting.items.length} {data.waiting.items.length === 1 ? 'item' : 'items'}, {fmtMoney(data.waiting.totals.totalCents)}" icon="clock" tint="gd">
	{#if data.waiting.items.length}
		<div class="tiles" style="margin-bottom: 1rem">
			<div class="tile"><div class="lbl">Cash</div><div class="v">{fmtMoney(data.waiting.totals.cashCents)}</div></div>
			<div class="tile"><div class="lbl">Checks ({data.waiting.totals.checkCount})</div><div class="v">{fmtMoney(data.waiting.totals.checkCents)}</div></div>
		</div>
		<table class="t">
			<thead><tr><th scope="col">Date</th><th scope="col">What</th><th scope="col" class="num">Cash</th><th scope="col" class="num">Checks</th></tr></thead>
			<tbody>{#each data.waiting.items as i (i.kind + i.id)}<tr><td>{fmtDate(i.date)}</td><td>{i.label}</td><td class="num">{fmtMoney(i.cashCents)}</td><td class="num">{fmtMoney(i.checks.reduce((n, c) => n + c.amountCents, 0))}</td></tr>{/each}</tbody>
		</table>
	{:else}<p class="muted">Everything counted is in a deposit.</p>{/if}
</Section>

<Section title="Deposits in {year}" subtitle="By month, newest first" icon="landmark" tint="nv">
	{#each data.list.months as m (m.month)}
		<details class="mo" open>
			<summary><span class="cv" aria-hidden="true"><Icon name="chevron" size={14} /></span><span>{monthName(Number(m.month.slice(5, 7)))} {m.month.slice(0, 4)}</span><span class="num" style="margin-left: auto">{fmtMoney(m.totalCents)}</span></summary>
			<div class="mo-body">
				<table class="t">
					<thead><tr><th scope="col">Date</th><th scope="col">Account</th><th scope="col">Status</th><th scope="col">Bank reference</th><th scope="col" class="num">Cash</th><th scope="col" class="num">Checks</th><th scope="col" class="num">Total</th></tr></thead>
					<tbody>{#each m.deposits as d (d.id)}<tr><td><a href="/giving/deposits/{d.id}">{fmtDate(d.depositDate)}</a></td><td>{d.accountName ?? ''}</td><td>{#if d.status === 'deposited'}<span class="chip good">Deposited</span>{:else}<span class="chip warn">Open</span>{/if}</td><td>{d.bankReference ?? ''}</td><td class="num">{fmtMoney(d.cashCents)}</td><td class="num">{fmtMoney(d.checkCents)}</td><td class="num">{fmtMoney(d.totalCents)}</td></tr>{/each}</tbody>
				</table>
			</div>
		</details>
	{:else}<p class="muted">No deposits in {year}.</p>{/each}
</Section>

{#if data.canAccounts}
	<Section title="Bank accounts" subtitle="The accounts deposits go to, one per line" icon="landmark" tint="gy" open={false}>
		<div class="field wide"><label for="acc">Accounts</label><textarea id="acc" bind:value={accountsText} placeholder="for example General fund checking"></textarea></div>
		<div class="row" style="margin-top: .75rem"><button class="btn" type="button" onclick={saveAccounts}>Save accounts</button>{#if saved}<span class="small" role="status">{saved}</span>{/if}</div>
	</Section>
{/if}

<Modal bind:open={starting} title="Start a deposit" icon="landmark">
	<form onsubmit={start}>
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<div class="field mid"><label for="dd">Deposit date</label><input id="dd" name="date" type="date" required value={todayIso()} /></div>
		{#if data.accounts.length}<div class="field"><label for="da">Account</label><select id="da" name="account">{#each data.accounts as acc}<option value={acc}>{acc}</option>{/each}</select></div>{/if}
		<div class="row foot"><button class="btn" type="button" data-close onclick={() => (starting = false)}>Cancel</button><button class="btn primary" type="submit">Start</button></div>
	</form>
</Modal>
