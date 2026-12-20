<script lang="ts">
	/**
	 * Connected apps (MCP clients): each with its last use and a Disconnect button. For yourself, also a
	 * personal access token for local clients such as Claude Code, shown once. Administrators see another
	 * user's apps with `userId` set (no token making there).
	 */
	import { onMount } from 'svelte';
	import { call } from '#lib/api';
	type App = { id: string; name: string; kind: string; scopes: string[]; createdAt: string; lastUsedAt: string | null; expiresAt: string | null };
	let { userId = undefined }: { userId?: string } = $props();
	let apps = $state<App[]>([]);
	let enabled = $state(false);
	let loaded = $state(false);
	let error = $state('');
	let made = $state<{ token: string; expiresAt: string } | null>(null);
	let name = $state('');
	let write = $state(false);
	let days = $state(30);
	let busy = $state(false);
	const when = (d: string | null) => (d ? new Date(d).toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'Never');

	async function load() {
		try {
			const r = await call<{ enabled: boolean; apps: App[] }>('GET', `/api/v1/apps${userId ? `?user=${encodeURIComponent(userId)}` : ''}`);
			apps = r.apps;
			enabled = r.enabled;
		} catch (e) {
			error = (e as Error).message;
		}
		loaded = true;
	}
	onMount(load);

	async function off(a: App) {
		if (!confirm(`Disconnect ${a.name}? It stops working at once.`)) return;
		error = '';
		try {
			await call('DELETE', `/api/v1/apps/${a.id}`);
			await load();
		} catch (e) {
			error = (e as Error).message;
		}
	}
	async function makeToken(e: SubmitEvent) {
		e.preventDefault();
		busy = true;
		error = '';
		try {
			made = await call<{ token: string; expiresAt: string }>('POST', '/api/v1/apps', { name, scopes: write ? ['mannascript:read', 'mannascript:write'] : ['mannascript:read'], days });
			name = '';
			await load();
		} catch (err) {
			error = (err as Error).message;
		}
		busy = false;
	}
</script>

<div class="apps" data-testid="connected-apps">
	{#if error}<p class="alert error" role="alert">{error}</p>{/if}
	{#if loaded && !apps.length}<p class="muted">{userId ? 'No connected apps.' : 'No apps are connected to your account.'}</p>{/if}
	{#if apps.length}
		<ul class="list">
			{#each apps as a (a.id)}
				<li>
					<div class="tx">
						<strong>{a.name}</strong>
						<span class="small muted">{a.kind === 'personal' ? 'Personal access token' : 'Connected app'} · {a.scopes.includes('mannascript:write') ? 'Read and write' : 'Read only'} · Last used {when(a.lastUsedAt)}{a.expiresAt ? ` · Until ${when(a.expiresAt)}` : ''}</span>
					</div>
					<button class="btn small danger" type="button" onclick={() => off(a)}>Disconnect</button>
				</li>
			{/each}
		</ul>
	{/if}
	{#if !userId && loaded}
		{#if !enabled}
			<p class="small muted">An administrator can turn on MCP in Settings › Church details › Integrations.</p>
		{:else}
			{#if made}
				<div class="alert ok" role="status">
					<p><strong>Copy this token now.</strong> It is shown only once and works until {when(made.expiresAt)}.</p>
					<code class="tok">{made.token}</code>
					<div><button class="btn small" type="button" onclick={() => navigator.clipboard?.writeText(made!.token)}>Copy</button> <button class="linkbtn small" type="button" onclick={() => (made = null)}>Done</button></div>
				</div>
			{/if}
			<form class="form-stack pat" onsubmit={makeToken}>
				<h3 class="h3">New personal access token</h3>
				<p class="small muted">For local clients that cannot sign in through a browser, such as Claude Code or a script. It acts as you, with your permissions.</p>
				<div class="field"><label for="pat-name">Name</label><input id="pat-name" bind:value={name} required maxlength="80" placeholder="Claude Code on my laptop" /></div>
				<label class="checkbox"><input type="checkbox" bind:checked={write} /> Also allow everyday changes (record visits, assign follow-up, tags, add a visitor, salvation and baptism)</label>
				<div class="field narrow"><label for="pat-days">Works for (days)</label><input id="pat-days" type="number" min="1" max="90" bind:value={days} required aria-describedby="pat-days-h" /><span class="hint" id="pat-days-h">At most 90</span></div>
				<div><button class="btn primary" type="submit" disabled={busy}>Make a token</button></div>
			</form>
		{/if}
	{/if}
</div>

<style>
	.list { list-style: none; margin: 0 0 1rem; padding: 0; display: grid; gap: .625rem; }
	.list li { display: flex; align-items: center; justify-content: space-between; gap: .75rem; flex-wrap: wrap; }
	.tx { display: flex; flex-direction: column; min-width: 0; }
	.tok { display: block; word-break: break-all; margin: .5rem 0; padding: .5rem; background: var(--sf); border-radius: .5rem; }
	.pat { margin-top: 1rem; }
	.h3 { font-size: 1rem; margin: 0; }
</style>
