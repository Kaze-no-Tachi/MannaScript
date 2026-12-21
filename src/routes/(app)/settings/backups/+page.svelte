<script lang="ts">
	import SortTh from '#lib/components/SortTh.svelte';
	import SortBar from '#lib/components/SortBar.svelte';
	import { TableSort } from '#lib/tableSort.svelte';
	import Section from '#lib/components/Section.svelte';
	import { goto, invalidateAll } from '$app/navigation';
	import Modal from '#lib/components/Modal.svelte';
	import { fmtDateTime } from '#lib/format';
	import { call } from '#lib/api';
	let { data } = $props();
	const sort = new TableSort<(typeof data.backups)[number]>(
		'backups',
		{
			name: { label: 'Backup', type: 'text', get: (x) => x.name },
			made: { label: 'Made', type: 'date', get: (x) => x.createdAt },
			kind: { label: 'Kind', type: 'text', get: (x) => x.kind },
			db: { label: 'Database', type: 'number', get: (x) => x.databaseBytes },
			photos: { label: 'Photos', type: 'number', get: (x) => x.photosBytes },
			files: { label: 'Documents', type: 'number', get: (x) => x.filesBytes }
		}
	);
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
<p class="muted">A backup runs every night and is kept for {data.retentionDays} days{data.offsite ? ', with a copy in off-site storage' : ''}. {data.filesStorage === 'r2' ? 'Each backup has the whole database; documents and photos are in R2 and copied off-site each night.' : 'Each backup has the whole database, every photo and every document.'}</p>
<Section title="Download my data" subtitle="Everything you can see, as CSV files and photos in a zip" icon="upload" tint="gy" id="download">
	<p class="muted" style="margin-bottom: 1rem">A copy to keep or to move to other software. The church can always leave with its data.</p>
	<a class="btn" href="/api/v1/export">Download my data</a>
</Section>

{#if data.offsiteStatus.configured}
	{@const o = data.offsiteStatus}
	{#if !o.recipientSet}
		<p class="alert error" role="alert"><strong>Off-site copies are not being made.</strong> They are encrypted before they leave this server, and no key is set. Make an age key pair on your own computer (see docs/DEPLOY.md), put the public key (it starts with age1) in <code>BACKUP_AGE_RECIPIENT</code> in <code>.env</code>, and restart. Keep the private key off this server.</p>
	{:else if o.problem}
		<p class="alert warn" role="alert"><strong>The off-site copy needs attention.</strong> {o.lastGood ? `The last good copy was made ${fmtDateTime(o.lastGood.at)}.` : 'No copy has reached off-site storage yet.'}{o.lastError === 'upload_failed' ? ' The last upload failed: check the S3 settings and the bucket.' : ''} Administrators get an email about this once a day while it lasts.</p>
	{/if}
	<div class="card offsite" aria-label="Off-site copy">
		<div><div class="lbl">Last off-site copy</div><div>{o.lastGood ? fmtDateTime(o.lastGood.at) : 'None yet'}</div></div>
		<div><div class="lbl">Size</div><div>{o.lastGood?.bytes ? mb(o.lastGood.bytes) : '–'}</div></div>
		<div><div class="lbl">Encrypted</div><div>{o.lastGood ? (o.lastGood.encrypted ? 'Yes (age)' : 'No') : '–'}</div></div>
	</div>
	{#if data.filesStorage === 'r2'}
		{@const f = data.filesOffsite}
		<div class="card offsite" aria-label="Off-site copy of documents and photos" data-testid="files-offsite">
			<div><div class="lbl">Documents and photos copied</div><div>{f ? fmtDateTime(f.at) : 'Not yet'}</div></div>
			<div><div class="lbl">Files off-site</div><div>{f ? f.objects.toLocaleString('en-US') : '–'}</div></div>
			<div><div class="lbl">New or changed last time</div><div>{f ? f.copied.toLocaleString('en-US') : '–'}</div></div>
		</div>
		{#if f?.error}<p class="alert warn" role="alert"><strong>The last copy of documents and photos failed.</strong> {f.error}</p>{/if}
	{/if}
{:else}
	<p class="alert info">No off-site storage is set. A fire or a failed disk would take these backups with it. See the S3 and BACKUP_AGE_RECIPIENT settings in docs/DEPLOY.md.</p>
{/if}
{#if msg}<p class="alert ok" role="status">{msg}</p>{/if}
{#if error && !restoring}<p class="alert error" role="alert">{error}</p>{/if}
<div><button class="btn primary" type="button" onclick={backup} disabled={busy}>{busy ? 'Working…' : 'Back up now'}</button></div>
<SortBar sort={sort} />
<div class="table-wrap">
	<table class="t">
		<thead><tr><SortTh sort={sort} key="name">Backup</SortTh><SortTh sort={sort} key="made">Made</SortTh><SortTh sort={sort} key="kind">Kind</SortTh><SortTh sort={sort} key="db" class="num">Database</SortTh><SortTh sort={sort} key="photos" class="num">Photos</SortTh><SortTh sort={sort} key="files" class="num">Documents</SortTh><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
		<tbody>
			{#each sort.rows(data.backups) as b (b.name)}
				<tr><th scope="row" class="small">{b.name}</th><td>{fmtDateTime(b.createdAt)}</td><td>{b.kind}</td><td class="num">{mb(b.databaseBytes)}</td><td class="num">{mb(b.photosBytes)}</td><td class="num">{b.filesBytes ? mb(b.filesBytes) : '–'}</td><td><button class="linkbtn" type="button" onclick={() => { restoring = b.name; typed = ''; error = ''; }}>Restore</button></td></tr>
			{:else}<tr><td colspan="7" class="muted">No backups yet. The first runs tonight, or press “Back up now”.</td></tr>{/each}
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

<style>
	.offsite { display: flex; flex-wrap: wrap; gap: 2rem; margin: 1rem 0; }
</style>
