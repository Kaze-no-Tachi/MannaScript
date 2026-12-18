<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import Modal from '$lib/components/Modal.svelte';
	import { fmtDateTime } from '$lib/format';
	import { call } from '$lib/api';
	let { data } = $props();
	let busy = $state(false);
	let error = $state('');
	let msg = $state('');
	let restoring = $state<string | null>(null);
	let typed = $state('');
	const mb = (n: number) => (n / 1024 / 1024).toFixed(n > 10 * 1024 * 1024 ? 0 : 1) + ' MB';
	async function backup() {
		busy = true;
		error = msg = '';
		try {
			const r = await call('POST', '/api/v1/backups');
			msg = `Backup ${r.name} is done${r.uploaded ? ' and copied off-site' : ''}.`;
			await invalidateAll();
		} catch (e) {
			error = (e as Error).message;
		} finally {
			busy = false;
		}
	}
	async function restore() {
		if (!restoring) return;
		busy = true;
		error = '';
		try {
			await call('POST', `/api/v1/backups/${restoring}/restore`, { confirm: typed });
			goto('/sign-in?restored=1');
		} catch (e) {
			error = (e as Error).message;
			busy = false;
		}
	}
</script>

<svelte:head><title>Backups · MannaScript</title></svelte:head>
<p class="muted">A backup runs every night and is kept for {data.retentionDays} days{data.offsite ? ', with a copy in off-site storage' : ''}. Each backup has the whole database and every photo.</p>
{#if msg}<p class="alert ok" role="status">{msg}</p>{/if}
{#if error && !restoring}<p class="alert error" role="alert">{error}</p>{/if}
<div><button class="btn primary" type="button" onclick={backup} disabled={busy}>{busy ? 'Working…' : 'Back up now'}</button></div>
<div class="table-wrap">
	<table class="t">
		<thead><tr><th scope="col">Backup</th><th scope="col">Made</th><th scope="col">Kind</th><th scope="col" class="num">Database</th><th scope="col" class="num">Photos</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
		<tbody>
			{#each data.backups as b (b.name)}
				<tr><th scope="row" class="small">{b.name}</th><td>{fmtDateTime(b.createdAt)}</td><td>{b.kind}</td><td class="num">{mb(b.databaseBytes)}</td><td class="num">{mb(b.photosBytes)}</td><td><button class="linkbtn" type="button" onclick={() => { restoring = b.name; typed = ''; error = ''; }}>Restore</button></td></tr>
			{:else}<tr><td colspan="6" class="muted">No backups yet. The first runs tonight, or press “Back up now”.</td></tr>{/each}
		</tbody>
	</table>
</div>

<Modal icon="upload" tint="gy" open={restoring !== null} onclose={() => (restoring = null)} title="Restore a backup">
	<form onsubmit={(e) => { e.preventDefault(); restore(); }}>
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<p>This replaces every person, household, gift and setting with the copy from <strong>{restoring}</strong>. Changes made since then are lost (the audit log keeps a record of them). A safety backup of the current data is taken first. Everyone will need to sign in again.</p>
		<div class="field"><label for="typed">Type the backup name to confirm</label><input id="typed" bind:value={typed} autocomplete="off" /></div>
		<button class="btn primary" type="submit" disabled={busy || typed !== restoring}>{busy ? 'Restoring…' : 'Restore'}</button>
	</form>
</Modal>
