<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { call } from '$lib/api';
	let { data } = $props();
	let large = $state(data.me.largeType);
	async function toggle() {
		large = !large;
		await call('PATCH', '/api/v1/me/preferences', { largeType: large });
		document.documentElement.classList.toggle('large-type', large);
		await invalidateAll();
	}
	const canExport = data.me.perms.includes('people.view') || data.me.perms.includes('giving.view');
</script>

<svelte:head><title>Settings · MannaScript</title></svelte:head>
<div class="page-head"><h1>Settings</h1><p>{data.me.name} · {data.me.email}</p></div>
<section class="card stack" style="gap: 12px">
	<h2 style="margin: 0">Display</h2>
	<label class="checkbox"><input type="checkbox" checked={large} onchange={toggle} /> Large type (makes all text and buttons bigger)</label>
</section>
<section class="card stack" style="gap: 12px">
	<h2 style="margin: 0">Sign-in</h2>
	<p>Two-factor sign-in is <strong>{data.me.twoFactorEnabled ? 'on' : 'off'}</strong>.{#if !data.me.twoFactorEnabled} <a href="/setup-2fa">Turn it on</a>{/if}</p>
	<p class="muted small">You are signed out after {data.me.idleMinutes} minutes without activity. To change your password, ask your administrator for a password link.</p>
</section>
{#if canExport}
	<section class="card stack" style="gap: 12px">
		<h2 style="margin: 0">Your church's data</h2>
		<p class="muted">Download everything you have access to as CSV files and photos in a zip. The church can always leave with its data.</p>
		<div><a class="btn" href="/api/v1/export">Download export</a></div>
	</section>
{/if}
