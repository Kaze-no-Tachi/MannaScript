<script lang="ts">
	import { goto, invalidateAll } from '$app/navigation';
	import { fmtDate } from '$lib/format';
	import Modal from '$lib/components/Modal.svelte';
	import { call } from '$lib/api';
	let { data } = $props();
	let open = $state(false);
	let editing = $state<(typeof data.users)[number] | null>(null);
	let error = $state('');
	let givingKeys = $derived(new Set(data.roles.filter((r) => r.giving).map((r) => r.key)));
	let link = $state<{ url: string; emailed: boolean; who: string } | null>(null);

	function start(u: (typeof data.users)[number] | null) {
		editing = u;
		error = '';
		open = true;
	}
	async function save(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		const roleKeys = fd.getAll('roles').map(String);
		try {
			if (editing) {
				await call('PATCH', `/api/v1/users/${editing.id}`, { name: String(fd.get('name')), roleKeys, twoFactorRequired: fd.get('tfa') === 'on' });
			} else {
				const r = await call('POST', '/api/v1/users', { name: String(fd.get('name')), email: String(fd.get('email')), roleKeys, twoFactorRequired: fd.get('tfa') === 'on' });
				link = { url: r.resetLink, emailed: false, who: r.user.name };
			}
			open = false;
			await invalidateAll();
		} catch (err) {
			error = (err as Error).message;
		}
	}
	async function reset(u: (typeof data.users)[number]) {
		const r = await call('POST', `/api/v1/users/${u.id}/reset-link`);
		link = { url: r.url, emailed: r.emailed, who: u.name };
	}
	let adminMsg = $state('');
	type U = (typeof data.users)[number];
	/** Disable or Enable: sessions end at once on Disable; either can be undone. */
	async function setActive(u: U, active: boolean) {
		adminMsg = '';
		try {
			await call('POST', `/api/v1/users/${u.id}/${active ? 'enable' : 'disable'}`);
			adminMsg = active ? `${u.name} can sign in again.` : `${u.name} is disabled and signed out everywhere. You can enable the account again.`;
			open = false;
			await invalidateAll();
		} catch (e) {
			adminMsg = (e as Error).message;
			error = adminMsg;
		}
	}

	/** Delete: the confirmation says which kind of delete happens, and asks who takes over open follow-ups. */
	type Check = { id: string; name: string; kind: 'remove' | 'keep_name'; records: number; openFollowUps: { id: string; name: string }[] };
	let del = $state<Check | null>(null);
	let delError = $state('');
	let followUpsTo = $state('');
	async function startDelete(u: U) {
		delError = '';
		followUpsTo = '';
		open = false;
		try {
			del = await call<Check>('GET', `/api/v1/users/${u.id}/deletion`);
		} catch (e) {
			adminMsg = (e as Error).message;
		}
	}
	async function confirmDelete() {
		if (!del) return;
		delError = '';
		if (del.openFollowUps.length && !followUpsTo) {
			delError = 'Choose who takes over the follow-ups, or leave them unassigned.';
			return;
		}
		try {
			const body = del.openFollowUps.length ? { followUpsTo: followUpsTo === 'none' ? null : followUpsTo } : {};
			await call('DELETE', `/api/v1/users/${del.id}`, body);
			adminMsg = `${del.name} was deleted.`;
			del = null;
			await invalidateAll();
		} catch (e) {
			delError = (e as Error).message;
		}
	}
	async function adminRemove(u: { id: string; name: string }, what: 'google' | 'passkeys') {
		const q = what === 'google' ? `Disconnect Google sign-in for ${u.name}?` : `Remove every passkey of ${u.name}? Use this for a lost phone.`;
		if (!confirm(q)) return;
		adminMsg = '';
		try {
			await call('DELETE', `/api/v1/users/${u.id}/${what}`);
			adminMsg = what === 'google' ? `Google disconnected for ${u.name}.` : `Passkeys removed for ${u.name}.`;
			await invalidateAll();
		} catch (e) {
			adminMsg = (e as Error).message;
		}
	}
</script>

<svelte:head><title>Users · MannaScript</title></svelte:head>
{#if link}
	<div class="alert ok" role="status">
		<p><strong>Password link for {link.who}</strong> (works once, for 48 hours){link.emailed ? '. It was also emailed to them.' : '. Give it to them in person or by text:'}</p>
		<p style="margin-top: 6px; word-break: break-all"><code>{link.url}</code></p>
		<button class="btn small" type="button" style="margin-top: 8px" onclick={() => navigator.clipboard?.writeText(link!.url)}>Copy link</button>
	</div>
{/if}
<div class="row" style="justify-content: space-between">
	<p class="muted">Anyone can turn on two-factor sign-in in their Settings. Require it for one account here, or for a whole group in <a href="/settings/church">Church details</a>. Giving the Administrator a giving or pastoral role is a separate, deliberate grant.</p>
	{#if !data.showDeleted}<button class="btn primary" type="button" onclick={() => start(null)}>Add user</button>{/if}
</div>
<label class="checkbox" style="margin: .5rem 0"><input type="checkbox" checked={data.showDeleted} onchange={(e) => goto((e.currentTarget as HTMLInputElement).checked ? '?deleted=1' : '?', { replaceState: true })} /> Show deleted users</label>
{#if data.showDeleted}
	<div class="table-wrap">
		<table class="t" data-testid="deleted-users">
			<thead><tr><th scope="col">Name</th><th scope="col">Email</th><th scope="col">Deleted</th></tr></thead>
			<tbody>
				{#each data.users as u (u.id)}<tr><th scope="row">{u.name}</th><td>{u.deletedEmail ?? ''}</td><td>{u.deletedAt ? fmtDate(new Date(u.deletedAt).toISOString().slice(0, 10)) : ''}</td></tr>{:else}<tr><td colspan="3" class="muted">No deleted users.</td></tr>{/each}
			</tbody>
		</table>
	</div>
{:else}
<div class="table-wrap">
	{#if adminMsg}<p class="alert info" role="status">{adminMsg}</p>{/if}
<table class="t">
		<thead><tr><th scope="col">Name</th><th scope="col">Email</th><th scope="col">Roles</th><th scope="col">Two-factor</th><th scope="col">Other sign-in</th><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
		<tbody>
			{#each data.users as u (u.id)}
				<tr>
					<th scope="row">{u.name}{#if !u.active} <span class="chip neutral">Disabled</span>{/if}</th>
					<td>{u.email}</td>
					<td>{u.roles.map((r) => r.name).join(', ')}</td>
					<td>{u.twoFactorEnabled ? 'On' : 'Off'}{#if u.twoFactorRequired} <span class="chip neutral">Required</span>{/if}{#if !u.twoFactorEnabled && u.roles.some((r) => givingKeys.has(r.key))} <span class="chip warn">Sees giving without two-factor</span>{/if}</td>
					<td>
						{#if u.google}<span class="chip neutral">Google</span> <button class="linkbtn small" type="button" onclick={() => adminRemove(u, 'google')}>Disconnect</button>{/if}
						{#if u.passkeys}<span class="chip neutral">{u.passkeys} {u.passkeys === 1 ? 'passkey' : 'passkeys'}</span> <button class="linkbtn small" type="button" onclick={() => adminRemove(u, 'passkeys')}>Remove</button>{/if}
						{#if !u.google && !u.passkeys}<span class="muted small">Password only</span>{/if}
					</td>
					<td class="row" style="gap: 12px">
						<button class="linkbtn" type="button" onclick={() => start(u)}>Edit</button>
						<button class="linkbtn" type="button" onclick={() => reset(u)}>Password link</button>
						{#if u.id !== data.me}
							<button class="linkbtn" type="button" onclick={() => setActive(u, !u.active)}>{u.active ? 'Disable' : 'Enable'}</button>
							<button class="linkbtn danger" type="button" onclick={() => startDelete(u)}>Delete</button>
						{/if}
					</td>
				</tr>
			{/each}
		</tbody>
	</table>
</div>
{/if}

<Modal icon="trash" tint="rk" open={!!del} onclose={() => (del = null)} title="Delete user">
	{#if del}
		{#if delError}<p class="alert error" role="alert">{delError}</p>{/if}
		<p data-testid="delete-user-question"><strong>Delete {del.name}?</strong>
			{#if del.kind === 'remove'}
				This account was never used to change any records, so it is removed completely.
			{:else}
				{del.name} can no longer sign in. Their name stays on the {del.records} {del.records === 1 ? 'record' : 'records'} they worked on.
			{/if}
		</p>
		{#if del.openFollowUps.length}
			<div class="field">
				<label for="del-fu">Who takes over {del.openFollowUps.length} open follow-up{del.openFollowUps.length === 1 ? '' : 's'} ({del.openFollowUps.map((p) => p.name).join(', ')})</label>
				<select id="del-fu" bind:value={followUpsTo}>
					<option value="">Choose…</option>
					{#each data.workers.filter((w) => w.id !== del?.id) as w (w.id)}<option value={w.id}>{w.name}</option>{/each}
					<option value="none">Leave them unassigned</option>
				</select>
			</div>
		{/if}
		<p class="small muted">Deleting can't be undone. Disabling can: use Disable instead if they might come back.</p>
		<div class="row foot"><button class="btn" type="button" onclick={() => (del = null)}>Cancel</button><button class="btn danger" type="button" onclick={confirmDelete}>Delete {del.name}</button></div>
	{/if}
</Modal>

<Modal icon="person" tint="gy" bind:open title={editing ? `Edit ${editing.name}` : 'Add a user'}>
	<form onsubmit={save}>
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<div class="field"><label for="un">Name</label><input id="un" name="name" required value={editing?.name ?? ''} /></div>
		{#if !editing}<div class="field"><label for="ue">Email</label><input id="ue" name="email" type="email" required /><span class="hint">They get a link to set their own password.</span></div>{/if}
		<fieldset>
			<legend>Roles</legend>
			<div class="stack" style="gap: 6px">
				{#each data.roles as r}<label class="checkbox"><input type="checkbox" name="roles" value={r.key} checked={editing?.roles.some((x) => x.key === r.key) ?? false} /> {r.name}{#if r.giving} <span class="chip warn">Sees giving</span>{/if}</label>{/each}
			</div>
		</fieldset>
		<label class="checkbox"><input type="checkbox" name="tfa" checked={editing?.twoFactorRequired ?? false} /> Require two-factor sign-in for this account</label>
		<div class="row foot">
			{#if editing && editing.id !== data.me}<button class="btn" type="button" onclick={() => editing && setActive(editing, !editing.active)}>{editing.active ? 'Disable' : 'Enable'}</button>{/if}
			<button class="btn primary" type="submit">Save</button>
		</div>
	</form>
</Modal>

<style>
	.linkbtn.danger { color: var(--rk); }
</style>
