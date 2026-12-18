<script lang="ts">
	import Icon from '$lib/components/Icon.svelte';
	/**
	 * A statement for one giver, any time: a calendar year or a date range. Preview first, then Issue
	 * (Treasurer). An issued statement can be downloaded and, when there is an address, emailed.
	 */
	import { untrack } from 'svelte';
	import Modal from './Modal.svelte';
	import { call } from '$lib/api';
	import { fmtMoney } from '$lib/format';
	let { open = $bindable(false), unitId, unitName, onissued }: { open?: boolean; unitId: string; unitName: string; onissued?: () => void } = $props();

	const now = new Date();
	const defaultYear = now.getMonth() + 1 <= 4 ? now.getFullYear() - 1 : now.getFullYear();
	const years = Array.from({ length: 6 }, (_, i) => now.getFullYear() - i);
	let mode = $state<'year' | 'range'>('year');
	let year = $state(String(defaultYear));
	let from = $state(`${now.getFullYear()}-01-01`);
	let to = $state(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`);
	type Check = { title: string; periodText: string; gifts: number; noncash: number; totalCents: number; deductibleCents: number; pendingGifts: number; pendingCents: number; email: string | null; mailConfigured: boolean; canIssue: boolean };
	let check = $state<Check | null>(null);
	let error = $state('');
	let busy = $state(false);
	let issued = $state<{ statementId: string; title: string; email: string | null; totalCents: number } | null>(null);
	let emailed = $state('');

	let params = $derived(mode === 'year' ? `year=${year}` : `from=${from}&to=${to}`);
	// Reset and re-check only when the dialog opens or the period changes; a page refresh after Issue
	// (new data, same giver) must not clear the "Issued" message.
	$effect(() => {
		if (!open) return;
		const p = params;
		const id = untrack(() => unitId);
		error = '';
		check = null;
		issued = null;
		emailed = '';
		call<Check>('GET', `/api/v1/giving-units/${id}/statement/check?${p}`)
			.then((c) => {
				if (p === params) check = c;
			})
			.catch((e) => (error = (e as Error).message));
	});
	async function issue() {
		error = '';
		busy = true;
		try {
			issued = await call('POST', `/api/v1/giving-units/${unitId}/statements`, mode === 'year' ? { year: Number(year) } : { from, to });
			onissued?.();
		} catch (e) {
			error = (e as Error).message;
		} finally {
			busy = false;
		}
	}
	async function email() {
		error = '';
		busy = true;
		try {
			const r = await call<{ to: string }>('POST', `/api/v1/statements/${issued!.statementId}/email`);
			emailed = `Emailed to ${r.to}.`;
			onissued?.();
		} catch (e) {
			error = (e as Error).message;
		} finally {
			busy = false;
		}
	}
</script>

<Modal icon="doc" tint="nv" bind:open title="Statement for {unitName}">
	<div class="stack" style="gap: 12px">
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<fieldset class="row" style="gap: 16px; border: 0; padding: 0; margin: 0" disabled={Boolean(issued)}>
			<legend class="small" style="font-weight: 600; margin-bottom: 6px">Period</legend>
			<label class="checkbox"><input type="radio" value="year" bind:group={mode} /> Calendar year</label>
			<label class="checkbox"><input type="radio" value="range" bind:group={mode} /> Date range</label>
		</fieldset>
		{#if mode === 'year'}
			<div class="field" style="max-width: 160px"><label for="sd-year">Year</label><select id="sd-year" bind:value={year} disabled={Boolean(issued)}>{#each years as y}<option value={String(y)}>{y}</option>{/each}</select></div>
		{:else}
			<div class="form-grid">
				<div class="field"><label for="sd-from">From</label><input id="sd-from" type="date" bind:value={from} disabled={Boolean(issued)} /></div>
				<div class="field"><label for="sd-to">To</label><input id="sd-to" type="date" bind:value={to} disabled={Boolean(issued)} /></div>
			</div>
		{/if}
		{#if check}
			<div class="card subtle" data-testid="statement-check">
				<strong>{check.title}</strong>{#if check.title === 'Contribution statement'}<span class="muted">, {check.periodText}</span>{/if}
				<p class="small" style="margin: 6px 0 0">{check.gifts} {check.gifts === 1 ? 'gift' : 'gifts'}, {fmtMoney(check.totalCents)} contributed{check.deductibleCents !== check.totalCents ? `, ${fmtMoney(check.deductibleCents)} deductible` : ''}{check.noncash ? `, ${check.noncash} noncash` : ''}.</p>
				{#if check.pendingGifts}<p class="small" style="margin: 6px 0 0; color: var(--wn)">{check.pendingGifts} {check.pendingGifts === 1 ? 'gift' : 'gifts'} ({fmtMoney(check.pendingCents)}) in open offerings {check.pendingGifts === 1 ? 'is' : 'are'} left out until the offering is closed.</p>{/if}
			</div>
		{/if}
		{#if issued}
			<p class="alert ok" role="status">Issued: {issued.title}, {fmtMoney(issued.totalCents)}. It is kept exactly as issued in this giver's statement history.</p>
			{#if emailed}<p class="alert ok" role="status">{emailed}</p>{/if}
			<div class="row">
				<a class="btn primary" href="/api/v1/statements/{issued.statementId}/pdf" target="_blank" rel="noopener"><Icon name="printer" size={18} />Download or print</a>
				{#if issued.email && check?.mailConfigured && !emailed}<button class="btn" type="button" onclick={email} disabled={busy}>Email to {issued.email}</button>{/if}
			</div>
			{#if !issued.email}<p class="small muted">No email address on file; print it or hand it over.</p>{:else if !check?.mailConfigured}<p class="small muted">Email is not set up, so download or print it.</p>{/if}
		{:else}
			<div class="row">
				<a class="btn" class:disabled={!check?.gifts && !check?.noncash} href="/api/v1/giving-units/{unitId}/statement?{params}" target="_blank" rel="noopener">Preview</a>
				{#if check?.canIssue}<button class="btn primary" type="button" onclick={issue} disabled={busy || !check || (!check.gifts && !check.noncash)}>Issue</button>{/if}
			</div>
			{#if check && !check.gifts && !check.noncash}<p class="small muted">No deductible gifts are recorded in this period.</p>{/if}
		{/if}
	</div>
</Modal>
