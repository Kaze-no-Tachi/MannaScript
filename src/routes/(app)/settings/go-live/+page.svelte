<script lang="ts">
	/**
	 * Settings, Go live: the readiness checklist, then removing the demo church. The removal is a dry run
	 * first: what would go, by kind and count, and every real record that touches a demo one, each with
	 * what will happen or a choice to make. Nothing changes until the confirm step (type the short name).
	 */
	import Section from '#lib/components/Section.svelte';
	import Modal from '#lib/components/Modal.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import { invalidateAll } from '$app/navigation';
	import { call } from '#lib/api';
	import { fmtDate, fmtDateTime } from '#lib/format';
	let { data } = $props();

	const STATUS = { ok: { chip: 'good', text: 'Ready', icon: 'check' }, warn: { chip: 'warn', text: 'Look at this', icon: 'clock' }, stop: { chip: 'danger', text: 'Stop', icon: 'ban' } } as const;
	let busy = $state(false);
	let err = $state('');
	let msg = $state('');
	let confirming = $state(false);
	let typed = $state('');
	let removeErr = $state('');
	let removing = $state(false);

	let dry = $derived(data.dryRun);
	let open = $derived(data.checks.filter((c) => c.status !== 'ok' && !c.dismissed).length);
	let unchosen = $derived(dry.conflicts.filter((c) => !c.choice).length);

	async function act(fn: () => Promise<unknown>, done = '') {
		busy = true;
		err = msg = '';
		try {
			await fn();
			msg = done;
			await invalidateAll();
		} catch (e) {
			err = (e as Error).message;
			await invalidateAll();
		} finally {
			busy = false;
		}
	}
	const dismiss = (key: string, dismissed: boolean) => act(() => call('PUT', `/api/v1/go-live/checks/${key}`, { dismissed }));
	const byHand = (on: boolean) => act(() => call('PUT', '/api/v1/go-live/by-hand', { byHand: on }));
	const choose = (id: string, choice: string) => act(() => call('PUT', '/api/v1/go-live/choices', { choices: [{ id, choice }] }));
	const chooseAll = (kind: string, choice: string) =>
		act(() => call('PUT', '/api/v1/go-live/choices', { choices: dry.conflicts.filter((c) => c.kind === kind && !c.choice && c.options.some((o) => o.value === choice)).map((c) => ({ id: c.id, choice })) }));
	const startOver = () => act(() => call('PUT', '/api/v1/go-live/choices', { reset: true }), 'Choices cleared.');

	async function remove(e: SubmitEvent) {
		e.preventDefault();
		removing = true;
		removeErr = '';
		try {
			await call('POST', '/api/v1/go-live/remove', { confirm: typed });
			confirming = false;
			await invalidateAll();
		} catch (x) {
			removeErr = (x as Error).message;
		} finally {
			removing = false;
		}
	}

	const GROUPS = [
		{ kind: 'household', title: 'Real people in demo households', bulk: [{ value: 'new_household', label: 'Move them all to new households' }] },
		{ kind: 'link', title: 'Real records that belong to demo ones', bulk: [{ value: 'keep', label: 'Keep every demo record they need' }, { value: 'remove', label: 'Remove them all too' }] },
		{ kind: 'mixed', title: 'Real offerings, deposits and statement runs with demo items', bulk: [] },
		{ kind: 'changed', title: 'Demo records changed by hand since, so kept', bulk: [{ value: 'keep', label: 'Keep them all' }, { value: 'remove', label: 'Remove them all with the demo data' }] }
	] as const;
</script>

<svelte:head><title>Go live · MannaScript</title></svelte:head>

{#if msg}<p class="alert ok" role="status">{msg}</p>{/if}
{#if err}<p class="alert error" role="alert">{err}</p>{/if}

<Section title="Ready to go live?" subtitle={open ? `${open} ${open === 1 ? 'item needs' : 'items need'} a look` : 'Everything is ready, or dismissed'} icon="check" tint={open ? 'gd' : 'gn'} id="checklist">
	<ul class="checks" aria-label="Readiness checklist">
		{#each data.checks as c (c.key)}
			{@const st = STATUS[c.status]}
			<li class="check" data-key={c.key} data-status={c.status} class:dim={c.dismissed}>
				<span class="mark {c.status}" aria-hidden="true"><Icon name={st.icon} size={18} /></span>
				<div class="body">
					<div class="head">
						<strong>{c.label}</strong>
						<span class="chip {c.dismissed ? 'neutral' : st.chip}">{c.dismissed ? 'Dismissed' : st.text}</span>
					</div>
					{#each c.detail as line, i (i)}<p>{line}</p>{/each}
					{#if c.key === 'seed_demo' && c.status !== 'ok'}<p class="muted small">This is set on the server, in the <code>.env</code> file beside docker-compose.yml.</p>{/if}
					<div class="row acts">
						{#if c.href && c.status !== 'ok'}<a class="btn small" href={c.href}>{c.key === 'demo' ? 'Remove it below' : 'Fix this'}</a>{/if}
						{#if c.key === 'import' && c.status !== 'ok'}<button class="btn small" type="button" disabled={busy} onclick={() => byHand(true)}>We're entering by hand</button>{/if}
						{#if c.key === 'import' && c.status === 'ok' && c.detail[0]?.startsWith('Marked')}<button class="linkbtn" type="button" disabled={busy} onclick={() => byHand(false)}>Undo</button>{/if}
						{#if c.status !== 'ok'}
							{#if c.dismissed}
								<span class="muted small">Dismissed by {c.dismissed.by}, {fmtDateTime(c.dismissed.at)}.</span>
								<button class="linkbtn" type="button" disabled={busy} onclick={() => dismiss(c.key, false)}>Show again</button>
							{:else}
								<button class="linkbtn" type="button" disabled={busy} onclick={() => dismiss(c.key, true)}>Dismiss</button>
							{/if}
						{/if}
					</div>
				</div>
			</li>
		{/each}
	</ul>
</Section>

<Section title="Remove the demo church" subtitle="Everything the demo made, and nothing real" icon="trash" tint="rk" id="remove">
	{#if dry.removed}
		<p class="alert ok" role="status" data-testid="demo-removed"><strong>Demo data removed</strong> on {fmtDate(dry.removed.at.slice(0, 10))} by {dry.removed.by}. A backup was taken first ({dry.removed.backup}).</p>
	{:else if dry.total === 0}
		<p class="muted" data-testid="no-demo">No demo data was found. There is nothing to remove.</p>
	{:else}
		<p>This is a dry run: nothing has changed yet. It shows what would be removed, and every real record that touches demo data, with what will happen to it.</p>

		<h3>What would be removed</h3>
		<p class="counts" data-testid="demo-counts">{dry.counts.map((c) => `${c.count.toLocaleString('en-US')} ${c.label}`).join(', ')}.</p>

		{#if dry.closedUsers.length}
			<p class="alert info">Real records were made with {dry.closedUsers.length === 1 ? 'this demo account' : 'these demo accounts'}: {dry.closedUsers.join(', ')}. {dry.closedUsers.length === 1 ? 'It is' : 'They are'} closed the way Settings, Users deletes an account that worked on records: no one can sign in with {dry.closedUsers.length === 1 ? 'it' : 'them'}, and the name stays on that history.</p>
		{/if}

		{#if dry.conflicts.length}
			<h3>Real records that touch demo ones</h3>
			<p class="muted">{unchosen ? `Choose what happens to each one. ${unchosen} still ${unchosen === 1 ? 'needs' : 'need'} a choice.` : 'Every one has a choice.'} <button class="linkbtn" type="button" disabled={busy} onclick={startOver}>Start over</button></p>
			{#each GROUPS as g (g.kind)}
				{@const list = dry.conflicts.filter((c) => c.kind === g.kind)}
				{#if list.length}
					<div class="group" data-kind={g.kind}>
						<div class="row ghead"><h4>{g.title} ({list.length})</h4>
							{#if list.length > 1}{#each g.bulk as b (b.value)}<button class="btn small" type="button" disabled={busy} onclick={() => chooseAll(g.kind, b.value)}>{b.label}</button>{/each}{/if}
						</div>
						<ul class="conflicts">
							{#each list as c (c.id)}
								<li class="conflict" data-id={c.id}>
									<fieldset>
										<legend>{c.text}</legend>
										{#each c.options as o (o.value)}
											<label class="choice"><input type="radio" name="c-{c.id}" value={o.value} checked={c.choice === o.value} disabled={busy} onchange={() => choose(c.id, o.value)} /> {o.label}</label>
										{/each}
									</fieldset>
								</li>
							{/each}
						</ul>
					</div>
				{/if}
			{/each}
		{/if}

		{#if dry.handled.length}
			<details class="handled">
				<summary>Handled for you ({dry.handled.length + dry.handledMore})</summary>
				<ul>
					{#each dry.handled as h, i (i)}<li>{h.text}</li>{/each}
					{#if dry.handledMore}<li class="muted">And {dry.handledMore} more like these.</li>{/if}
				</ul>
			</details>
		{/if}

		{#each dry.blockers as b, i (i)}<p class="alert error" role="alert">{b}</p>{/each}

		<p class="muted">Removing takes a fresh backup first and stops if the backup fails. Then every demo record is deleted for good, with its photos and documents. The audit history keeps one entry with the counts and the backup's name.</p>
		<button class="btn danger" type="button" disabled={!dry.ready || busy} onclick={() => { typed = ''; removeErr = ''; confirming = true; }}>Remove the demo data</button>
		{#if !dry.ready && !dry.blockers.length && unchosen}<p class="muted small">Choose what happens to every real record above first.</p>{/if}
	{/if}
</Section>

<Modal icon="trash" tint="rk" bind:open={confirming} title="Remove the demo data">
	<form onsubmit={remove}>
		{#if removeErr}<p class="alert error" role="alert">{removeErr}</p>{/if}
		<p>This deletes {dry.total.toLocaleString('en-US')} demo records for good, with their photos and documents, after taking a backup. Real records are kept as chosen above.</p>
		<div class="field"><label for="typed">Type <strong>{dry.confirmText}</strong> to confirm</label><input id="typed" bind:value={typed} autocomplete="off" /></div>
		<div class="row foot">
			<button class="btn" type="button" data-close onclick={() => (confirming = false)}>Cancel</button>
			<button class="btn danger" type="submit" disabled={removing || typed.trim().toLowerCase() !== dry.confirmText.trim().toLowerCase()}>{removing ? 'Backing up and removing…' : 'Back up and remove'}</button>
		</div>
	</form>
</Modal>

<style>
	.checks { list-style: none; margin: 0; padding: 0; display: grid; gap: .25rem; }
	.check { display: flex; gap: .875rem; align-items: flex-start; padding: .875rem 0; border-top: 1px solid var(--ln); }
	.check:first-child { border-top: none; }
	.check.dim { opacity: .75; }
	.check p { margin: .25rem 0 0; }
	.mark { flex: none; display: inline-flex; align-items: center; justify-content: center; width: 2rem; height: 2rem; border-radius: 999px; }
	.mark.ok { background: var(--okb); color: var(--ok); }
	.mark.warn { background: var(--wnb); color: var(--wn); }
	.mark.stop { background: var(--rkb); color: var(--rk); }
	.body { flex: 1; min-width: 0; }
	.head { display: flex; flex-wrap: wrap; gap: .5rem; align-items: center; }
	.acts { margin-top: .5rem; gap: .75rem; align-items: center; flex-wrap: wrap; }
	.counts { font-size: 1.0625rem; }
	h3 { margin: 1.25rem 0 .5rem; font-size: 1.125rem; }
	h4 { margin: 0; font-size: 1rem; }
	.group { margin: 1rem 0; }
	.ghead { gap: .75rem; align-items: center; flex-wrap: wrap; margin-bottom: .5rem; }
	.conflicts { list-style: none; margin: 0; padding: 0; display: grid; gap: .5rem; }
	.conflict fieldset { border: 1px solid var(--ln); border-radius: var(--r-ctl); padding: .75rem 1rem; margin: 0; }
	.conflict legend { font-weight: 700; padding: 0 .25rem; }
	.choice { display: flex; gap: .5rem; align-items: center; margin-top: .375rem; }
	.handled { margin: 1rem 0; }
	.handled ul { margin: .5rem 0 0; }
	.foot { gap: .75rem; justify-content: flex-end; margin-top: 1rem; }
</style>
