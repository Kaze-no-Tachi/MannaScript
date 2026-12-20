<script lang="ts">
	/**
	 * Send visit link: pick a worker, tick their stops, choose until when (11:59 pm tonight by default, at
	 * most 7 days), and get a link and QR code to copy or share from your own phone, or email it. Active
	 * links can be revoked at any time.
	 */
	import { invalidateAll } from '$app/navigation';
	import { call } from '#lib/api';
	import { fmtDate } from '#lib/format';
	import Section from '#lib/components/Section.svelte';
	import AssigneePicker from '#lib/components/AssigneePicker.svelte';

	let { data } = $props();
	type Assignment = { id: string; name: string; household: string | null; step: string | null; due: string | null };
	type Made = { id: string; url: string; expiresAt: string; worker: { name: string; email: string | null }; qr: string; canEmail: boolean };
	let worker = $state('');
	let stops = $state<Assignment[]>([]);
	let chosen = $state<string[]>([]);
	let until = $state('');
	let made = $state<Made | null>(null);
	let error = $state('');
	let msg = $state('');
	let busy = $state(false);

	const localInput = (iso: string) => {
		const d = new Date(iso);
		const p = (n: number) => String(n).padStart(2, '0');
		return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
	};
	$effect.pre(() => {
		until = localInput(data.defaultExpires);
		worker = data.worker;
	});
	$effect(() => {
		const w = worker;
		stops = [];
		chosen = [];
		if (!w) return;
		call<Assignment[]>('GET', `/api/v1/visit-links/worker/${w}`).then((r) => {
			stops = r;
			chosen = r.map((x) => x.id);
		});
	});

	async function create(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		msg = '';
		busy = true;
		try {
			made = await call<Made>('POST', '/api/v1/visit-links', { workerPersonId: worker, personIds: chosen, expiresAt: new Date(until).toISOString() });
			await invalidateAll();
		} catch (err) {
			error = (err as Error).message;
		} finally {
			busy = false;
		}
	}
	async function share() {
		if (!made) return;
		if (navigator.share) await navigator.share({ title: 'Your visits', text: `Your visits for tonight, ${made.worker.name}`, url: made.url }).catch(() => {});
		else await copy();
	}
	async function copy() {
		if (!made) return;
		await navigator.clipboard?.writeText(made.url);
		msg = 'Link copied.';
	}
	async function email() {
		if (!made) return;
		try {
			const r = await call<{ sent: boolean }>('POST', `/api/v1/visit-links/${made.id}/email`, { url: made.url });
			msg = r.sent ? `Emailed to ${made.worker.email}.` : 'The email could not be sent.';
		} catch (err) {
			msg = (err as Error).message;
		}
	}
	async function revoke(id: string, who: string) {
		if (!confirm(`Revoke ${who}'s visit link? It stops working at once.`)) return;
		await call('DELETE', `/api/v1/visit-links/${id}`);
		if (made?.id === id) made = null;
		await invalidateAll();
	}
</script>

<svelte:head><title>Send visit link · MannaScript</title></svelte:head>
<a class="back" href="/visitation">Visitation</a>
<div class="page-head"><h1>Send visit link</h1><p>For a worker without a MannaScript account: their stops for tonight on their own phone, and a way to report each visit. Reports wait for you to approve them.</p></div>

{#if made}
	<div class="card made" data-testid="link-made">
		<h2>Link for {made.worker.name}</h2>
		<p class="small muted">Works until {new Date(made.expiresAt).toLocaleString('en-US', { weekday: 'long', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}. This is the only time the link is shown.</p>
		<div class="qr" aria-label="QR code for the link">{@html made.qr}</div>
		<p class="url"><code>{made.url}</code></p>
		<div class="row">
			<button class="btn primary" type="button" onclick={share}>Share</button>
			<button class="btn" type="button" onclick={copy}>Copy link</button>
			{#if made.canEmail}<button class="btn" type="button" onclick={email}>Email to {made.worker.email}</button>{/if}
			<form method="POST" action="/api/v1/visit-sheets" target="_blank" style="display: contents">
				<input type="hidden" name="linkId" value={made.id} /><input type="hidden" name="url" value={made.url} />
				<button class="btn" type="submit" title="One stop per half sheet; each QR code opens this link">Print visit sheets</button>
			</form>
			<button class="btn" type="button" onclick={() => (made = null)}>Done</button>
		</div>
		{#if msg}<p class="alert info" role="status">{msg}</p>{/if}
	</div>
{:else}
	<form class="card form-stack" onsubmit={create}>
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<div class="field wide">
			<label for="vl-worker">Worker</label>
			<AssigneePicker id="vl-worker" name="worker" bind:value={worker} teams={false} nobody="Choose someone" label={data.workers.find((w) => w.id === data.worker)?.name ?? ''} />
		</div>
		{#if worker}
			<fieldset>
				<legend>Stops on the link</legend>
				{#each stops as s (s.id)}
					<label class="checkbox"><input type="checkbox" value={s.id} bind:group={chosen} /> {s.name}{#if s.step}<span class="small muted"> · {s.step}{s.due ? `, by ${fmtDate(s.due)}` : ''}</span>{/if}</label>
				{:else}<p class="muted">Nothing is assigned to this worker or their team. Assign visits first.</p>{/each}
			</fieldset>
			<div class="field"><label for="vl-until">Works until</label><input id="vl-until" type="datetime-local" bind:value={until} required /><span class="hint">At most 7 days from now</span></div>
			<div><button class="btn primary" type="submit" disabled={busy || !chosen.length}>Make the link</button></div>
		{/if}
	</form>
{/if}

<Section title="Active links" subtitle={data.links.length ? `${data.links.length} working now` : ''} icon="walk" tint="nv">
	{#each data.links as l (l.id)}
		<div class="rowline">
			<div><strong>{l.printed ? `Printed sheets, ${new Date(l.createdAt).toLocaleDateString('en-US', { weekday: 'long' })}: ` : ''}{l.worker}</strong> · {l.stops} {l.stops === 1 ? 'stop' : 'stops'}<div class="small muted">Until {new Date(l.expiresAt).toLocaleString('en-US', { weekday: 'short', hour: 'numeric', minute: '2-digit' })}{l.createdBy ? `, made by ${l.createdBy}` : ''}{l.lastOpenedAt ? '; opened' : '; not opened yet'}</div></div>
			<button class="btn small danger" type="button" onclick={() => revoke(l.id, l.worker)}>Revoke</button>
		</div>
	{:else}<p class="muted">No links are working right now.</p>{/each}
</Section>

<style>
	.made { display: grid; gap: .75rem; margin-bottom: 1.5rem; }
	.qr { width: 220px; height: 220px; background: #fff; padding: 8px; border-radius: .5rem; }
	.qr :global(svg) { width: 100%; height: 100%; }
	.url { word-break: break-all; }
	.rowline { display: flex; justify-content: space-between; align-items: center; gap: 1rem; padding: .625rem 0; border-bottom: 1px solid var(--ln); }
	.card { margin-bottom: 1.5rem; }
</style>
