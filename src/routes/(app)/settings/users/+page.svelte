<script lang="ts">
	/**
	 * Settings › Users: a list to scan (name and email, roles, sign-in methods, last active) with one
	 * Manage action. Everything about one user is on their own page, /settings/users/[id].
	 */
	import SortTh from '#lib/components/SortTh.svelte';
	import SortBar from '#lib/components/SortBar.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import Modal from '#lib/components/Modal.svelte';
	import { TableSort } from '#lib/tableSort.svelte';
	import { goto, invalidateAll } from '$app/navigation';
	import { fmtDate } from '#lib/format';
	import { call } from '#lib/api';
	let { data } = $props();
	type U = (typeof data.users)[number];
	const TWO_FACTOR_ORDER = { needs: 0, off: 1, on: 2 } as const;
	const sort = new TableSort<U>('users', {
		name: { label: 'Name', type: 'name', get: (x) => x.name },
		roles: { label: 'Roles', type: 'text', get: (x) => x.roles.map((r) => r.name).join(', ') },
		signin: { label: 'Sign-in', type: 'number', get: (x) => TWO_FACTOR_ORDER[x.twoFactor] },
		active: { label: 'Last active', type: 'date', get: (x) => x.lastActiveAt }
	});
	const deletedSort = new TableSort<U & { deletedEmail?: string | null; deletedAt?: string | Date | null }>(
		'deleted-users',
		{
			name: { label: 'Name', type: 'name', get: (x) => x.name },
			email: { label: 'Email', type: 'text', get: (x) => x.deletedEmail },
			deleted: { label: 'Deleted', type: 'date', get: (x) => x.deletedAt }
		},
		{ param: 'deleted' }
	);

	/** People who can see giving and have no two-factor (the amber note and its "Show them"). */
	let exposed = $derived(data.users.filter((u) => u.active && u.seesGiving && !u.twoFactorEnabled));
	let onlyExposed = $state(false);
	let shown = $derived(onlyExposed ? data.users.filter((u) => exposed.some((x) => x.id === u.id)) : data.users);
	let policyMsg = $state('');
	async function requireForGiving() {
		policyMsg = '';
		try {
			await call('PATCH', '/api/v1/settings/security', { twoFactorPolicy: 'giving_roles' });
			await invalidateAll();
		} catch (e) {
			policyMsg = (e as Error).message;
		}
	}

	let adding = $state(false);
	let error = $state('');
	let link = $state<{ url: string; who: string; id: string; emailed: boolean } | null>(null);
	/** "Send a new invite" on a row whose invite ran out: a fresh link, emailed as the invite. */
	let reinvited = $state<{ url: string; who: string; emailed: boolean } | null>(null);
	let reinviteErr = $state('');
	async function reinvite(u: U) {
		reinviteErr = '';
		try {
			const r = await call<{ url: string; emailed: boolean }>('POST', `/api/v1/users/${u.id}/invite`);
			reinvited = { url: r.url, who: u.name, emailed: r.emailed };
			await invalidateAll();
		} catch (e) {
			reinviteErr = (e as Error).message;
		}
	}
	async function add(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		try {
			const r = await call<{ user: { id: string; name: string }; resetLink: string; invited: boolean }>('POST', '/api/v1/users', { name: String(fd.get('name')), email: String(fd.get('email')), roleKeys: fd.getAll('roles').map(String), twoFactorRequired: fd.get('tfa') === 'on' });
			link = { url: r.resetLink, who: r.user.name, id: r.user.id, emailed: r.invited };
			adding = false;
			await invalidateAll();
		} catch (err) {
			error = (err as Error).message;
		}
	}
	const manage = (u: U) => goto(`/settings/users/${u.id}`);
	/** The whole row opens the user's page, except clicks on its own links and buttons. */
	function rowClick(e: MouseEvent, u: U) {
		if ((e.target as HTMLElement).closest('a, button')) return;
		manage(u);
	}
</script>

<svelte:head><title>Users · MannaScript</title></svelte:head>
{#if link}
	<div class="alert ok" role="status">
		<p><strong>{link.who} was added.</strong> {#if link.emailed}An invite was emailed to them. Its password link works once, for 48 hours; you can also give it to them in person or by text:{:else}Their password link works once, for 48 hours. Give it to them in person or by text, or send it from <a href="/settings/users/{link.id}">their page</a>:{/if}</p>
		<p style="margin-top: 6px; word-break: break-all"><code>{link.url}</code></p>
		<button class="btn small" type="button" style="margin-top: 8px" onclick={() => navigator.clipboard?.writeText(link!.url)}>Copy link</button>
	</div>
{/if}
{#if reinvited}
	<div class="alert ok" role="status" data-testid="reinvited">
		<p><strong>A new invite for {reinvited.who}.</strong> {reinvited.emailed ? 'It was emailed to them. ' : ''}The link works once, for 48 hours{reinvited.emailed ? '; you can also give it to them in person or by text:' : '. Give it to them in person or by text:'}</p>
		<p style="margin-top: 6px; word-break: break-all"><code>{reinvited.url}</code></p>
		<button class="btn small" type="button" style="margin-top: 8px" onclick={() => navigator.clipboard?.writeText(reinvited!.url)}>Copy link</button>
	</div>
{/if}
{#if reinviteErr}<p class="alert error" role="alert">{reinviteErr}</p>{/if}
{#if !data.showDeleted}
	<div class="spread head">
		<p class="counts" data-testid="user-counts"><strong>{data.counts.active}</strong> active · <strong>{data.counts.disabled}</strong> disabled · <strong>{data.counts.neverSignedIn}</strong> never signed in</p>
		<button class="btn primary" type="button" onclick={() => { error = ''; adding = true; }}><Icon name="plus" size={18} />Add user</button>
	</div>
	{#if exposed.length}
		<div class="alert warn" role="status" data-testid="giving-2fa-note">
			<strong>{exposed.length} {exposed.length === 1 ? 'person can' : 'people can'} see giving without two-factor.</strong>
			<button class="linkbtn" type="button" onclick={() => (onlyExposed = !onlyExposed)}>{onlyExposed ? 'Show everyone' : 'Show them'}</button>
			{#if data.canSettings && data.policy === 'per_account'}<button class="btn small" type="button" onclick={requireForGiving}>Require two-factor for giving roles</button>{/if}
			{#if policyMsg}<p role="alert">{policyMsg}</p>{/if}
		</div>
	{/if}
{/if}
<label class="checkbox" style="margin: .5rem 0"><input type="checkbox" checked={data.showDeleted} onchange={(e) => goto((e.currentTarget as HTMLInputElement).checked ? '?deleted=1' : '?', { replace: true })} /> Show deleted users</label>
{#if data.showDeleted}
	<SortBar sort={deletedSort} />
	<div class="table-wrap">
		<table class="t" data-testid="deleted-users">
			<thead><tr><SortTh sort={deletedSort} key="name">Name</SortTh><SortTh sort={deletedSort} key="email">Email</SortTh><SortTh sort={deletedSort} key="deleted">Deleted</SortTh></tr></thead>
			<tbody>
				{#each deletedSort.rows(data.users) as u (u.id)}<tr><th scope="row">{u.name}</th><td>{u.deletedEmail ?? ''}</td><td>{u.deletedAt ? fmtDate(new Date(u.deletedAt).toISOString().slice(0, 10)) : ''}</td></tr>{:else}<tr><td colspan="3" class="muted">No deleted users.</td></tr>{/each}
			</tbody>
		</table>
	</div>
{:else}
	<SortBar {sort} />
	<div class="table-wrap">
		<table class="t users" data-testid="users">
			<thead><tr><SortTh {sort} key="name">Name</SortTh><SortTh {sort} key="roles">Roles</SortTh><SortTh {sort} key="signin">Sign-in</SortTh><SortTh {sort} key="active">Last active</SortTh><th scope="col"><span class="sr-only">Manage</span></th></tr></thead>
			<tbody>
				{#each sort.rows(shown) as u (u.id)}
					<tr class="click" onclick={(e) => rowClick(e, u)}>
						<th scope="row">
							<div class="nm">
								{#if u.personId}<a href="/members/{u.personId}">{u.name}</a>{:else}<span>{u.name}</span>{/if}
								{#if !u.active}<span class="chip neutral">Disabled</span>{/if}
								{#if !u.personId}<span class="chip neutral">Not linked</span>{/if}
								{#if u.placeholder}<span class="chip warn" title="The person record is only a stand-in for this account. Open the user to link the real person.">Placeholder person</span>{/if}
							</div>
							<div class="em">{u.email}</div>
						</th>
						<td>
							<span class="roles" title={u.roles.map((r) => r.name).join(', ')}>
								{#each u.roles.slice(0, 2) as r}<span class="chip">{r.name}</span>{/each}
								{#if u.roles.length > 2}<span class="chip neutral">+{u.roles.length - 2}</span>{/if}
								{#if !u.roles.length}<span class="muted small">No role</span>{/if}
							</span>
						</td>
						<td>
							<span class="ways">
								{#if u.password}<span class="way"><Icon name="lock" size={14} />Password</span>{/if}
								{#if u.google}<span class="way"><Icon name="mail" size={14} />Google</span>{/if}
								{#if u.passkeys}<span class="way"><Icon name="key" size={14} />Passkey</span>{/if}
								{#if !u.password && !u.google && !u.passkeys}<span class="muted small">None yet</span>{/if}
							</span>
							{#if u.twoFactor === 'on'}<span class="chip good">Two-factor on</span>{:else if u.twoFactor === 'needs'}<span class="chip warn">Needs two-factor</span>{/if}
						</td>
						<td class="last">{#if u.invite === 'expired'}<span class="chip warn">Invite expired</span> <button class="linkbtn small" type="button" onclick={() => reinvite(u)}>Send a new invite<span class="sr-only"> to {u.name}</span></button>{:else}{u.lastActive}{/if}</td>
						<td class="act"><a class="btn small" href="/settings/users/{u.id}">Manage<span class="sr-only"> {u.name}</span></a></td>
					</tr>
				{:else}
					<tr><td colspan="5" class="muted">No users.</td></tr>
				{/each}
			</tbody>
		</table>
	</div>
	<p class="muted small" style="margin-top: .75rem">Anyone can turn on two-factor sign-in in their Settings. Require it for one account on their page, or for a whole group in <a href="/settings/church">Church details</a>. Giving the Administrator a giving or pastoral role is a separate, deliberate grant.</p>
{/if}

<Modal icon="person" tint="gy" bind:open={adding} title="Add a user">
	<form onsubmit={add}>
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<div class="field"><label for="un">Name</label><input id="un" name="name" required /></div>
		<div class="field"><label for="ue">Email</label><input id="ue" name="email" type="email" required /><span class="hint">They get a link to set their own password.</span></div>
		<fieldset>
			<legend>Roles</legend>
			<div class="stack" style="gap: 6px">
				{#each data.roles as r}<label class="checkbox"><input type="checkbox" name="roles" value={r.key} /> {r.name}{#if r.giving} <span class="chip warn">Sees giving</span>{/if}</label>{/each}
			</div>
		</fieldset>
		<label class="checkbox"><input type="checkbox" name="tfa" /> Require two-factor sign-in for this account</label>
		<div class="row foot"><button class="btn" type="button" data-close onclick={() => (adding = false)}>Cancel</button><button class="btn primary" type="submit">Add user</button></div>
	</form>
</Modal>

<style>
	.head { align-items: center; margin-bottom: .75rem; }
	.counts { margin: 0; color: var(--t2); }
	.alert.warn { display: flex; flex-wrap: wrap; align-items: center; gap: .5rem 1rem; }
	.alert.warn p { flex-basis: 100%; margin: 0; }
	.users tr.click { cursor: pointer; }
	.nm { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; font-weight: 700; }
	.em { font-size: .875rem; font-weight: 400; color: var(--mu); overflow-wrap: anywhere; }
	.roles { display: flex; flex-wrap: wrap; gap: 4px; }
	.ways { display: flex; flex-wrap: wrap; gap: 4px 10px; font-size: .875rem; margin-bottom: 4px; }
	.way { display: inline-flex; align-items: center; gap: 4px; }
	.last { white-space: nowrap; }
	.act { text-align: right; white-space: nowrap; }
</style>
