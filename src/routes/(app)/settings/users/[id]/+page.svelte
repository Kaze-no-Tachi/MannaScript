<script lang="ts">
	/**
	 * Everything about one user. Administrators see all eight sections; a user opening their own page from
	 * My account sees Account, Sign-in and security, Sessions and Connected apps. The server decides
	 * which sections have data (getUserDetail); this page only lays them out.
	 */
	import { goto, invalidateAll } from '$app/navigation';
	import { call } from '#lib/api';
	import { fmtDate, fmtDateTime } from '#lib/format';
	import Section from '#lib/components/Section.svelte';
	import Modal from '#lib/components/Modal.svelte';
	import Icon from '#lib/components/Icon.svelte';
	import ConnectedApps from '#lib/components/ConnectedApps.svelte';
	import AssigneePicker from '#lib/components/AssigneePicker.svelte';
	let { data } = $props();
	let acct = $derived(data.account);
	let si = $derived(data.signIn);
	const day = (iso: string | null | undefined) => (iso ? fmtDate(iso.slice(0, 10)) : '');
	const METHOD: Record<string, string> = { password: 'Password', google: 'Google', passkey: 'Passkey' };
	const method = (m: string | null | undefined) => (m ? (METHOD[m] ?? m) : 'Unknown');
	const ACTION: Record<string, string> = { sign_in: 'Signed in', sign_out: 'Signed out', sign_in_failed: 'Sign-in failed', create: 'Added', update: 'Changed', delete: 'Deleted', two_factor_enabled: 'Turned on two-factor', two_factor_disabled: 'Two-factor turned off', password_reset_link: 'Made a password link', password_reset: 'Set a password', export: 'Exported', import: 'Imported', pdf: 'Printed', disable: 'Disabled', enable: 'Enabled', mcp: 'Used an app' };
	const LINK: Record<string, (id: string) => string> = { person: (i) => `/members/${i}`, household: (i) => `/households/${i}`, user: (i) => `/settings/users/${i}`, group: (i) => `/groups/${i}`, giving_unit: (i) => `/giving/${i}`, giving_batch: (i) => `/giving/offerings/${i}`, deposit: (i) => `/giving/deposits/${i}` };

	let msg = $state('');
	let err = $state('');
	async function act(fn: () => Promise<unknown>, ok: string) {
		msg = '';
		err = '';
		try {
			await fn();
			msg = ok;
			await invalidateAll();
		} catch (e) {
			err = (e as Error).message;
		}
	}
	const base = $derived(`/api/v1/users/${acct.id}`);

	// 1. Account
	// "Link to a real person": the account's person is only a placeholder (services/placeholders.ts).
	let linking = $state(false);
	let linkErr = $state('');
	let realId = $state<string | null>('');
	async function linkReal(e: SubmitEvent) {
		e.preventDefault();
		linkErr = '';
		if (!realId) {
			linkErr = 'Choose the person this account belongs to.';
			return;
		}
		try {
			const r = await call<{ name: string }>('POST', `${base}/link-person`, { personId: realId });
			linking = false;
			msg = `Linked to ${r.name}. The placeholder was merged into them and deleted.`;
			await invalidateAll();
		} catch (x) {
			linkErr = (x as Error).message;
		}
	}
	let editing = $state(false);
	let editErr = $state('');
	let personId = $state<string | null>(null);
	function startEdit() {
		editErr = '';
		personId = acct.person?.id ?? '';
		editing = true;
	}
	async function saveAccount(e: SubmitEvent) {
		e.preventDefault();
		editErr = '';
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		try {
			await call('PATCH', base, { name: String(fd.get('name')), email: String(fd.get('email')), personId: personId || null, staffWithoutPerson: !personId && fd.get('staff') === 'on' });
			editing = false;
			msg = 'Saved.';
			await invalidateAll();
		} catch (x) {
			editErr = (x as Error).message;
		}
	}

	// 2. Roles
	let rolesOpen = $state(false);
	let rolesErr = $state('');
	async function saveRoles(e: SubmitEvent) {
		e.preventDefault();
		rolesErr = '';
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		try {
			await call('PATCH', base, { roleKeys: fd.getAll('roles').map(String) });
			rolesOpen = false;
			msg = 'Roles saved.';
			await invalidateAll();
		} catch (x) {
			rolesErr = (x as Error).message;
		}
	}

	// 3. Sign-in and security
	const removePasskey = (id: string, name: string) => confirm(`Remove the passkey "${name}"?`) && act(() => call('DELETE', `${base}/passkeys/${id}`), 'Passkey removed.');
	const disconnectGoogle = () => confirm('Disconnect Google sign-in?') && act(() => call('DELETE', data.self && !data.full ? '/api/v1/me/google' : `${base}/google`), 'Google is disconnected.');
	const resetTwoFactor = () =>
		confirm(`Reset two-factor for ${acct.name}? Their authenticator app stops working for MannaScript.`) &&
		act(() => call('DELETE', `${base}/two-factor`), si.twoFactor.required ? 'Two-factor was reset. They set it up again the next time they sign in.' : 'Two-factor was reset. It stays off until they turn it on again.');
	const setRequired = (v: boolean) => act(() => call('PATCH', base, { twoFactorRequired: v }), v ? 'Two-factor is now required for this account.' : 'Two-factor is no longer required for this account.');
	const twoFactorRule = $derived(si.twoFactor.accountFlag ? 'Required for this account.' : si.twoFactor.required ? 'Required by the church policy.' : 'Not required.');

	// 4. Sessions
	const signOut = (id: string) => act(() => call('DELETE', `${base}/sessions/${encodeURIComponent(id)}`), 'That session was signed out.');
	const signOutAll = () =>
		confirm(data.self ? 'Sign out every other device?' : `Sign ${acct.name} out everywhere?`) &&
		act(() => call('DELETE', `${base}/sessions`), data.self ? 'Your other devices were signed out.' : `${acct.name} was signed out everywhere.`);

	// 5. Invite
	let link = $state<{ url: string; emailed: boolean } | null>(null);
	const newLink = () =>
		act(async () => {
			link = await call<{ url: string; emailed: boolean }>('POST', `${base}/reset-link`);
		}, 'A new link was made.');
	const INVITE: Record<string, string> = { pending: 'Waiting to be used', expired: 'Expired without being used', used: 'Used', none: 'No link has been made yet' };

	// 8. Danger zone
	const setActive = (active: boolean) => act(() => call('POST', `${base}/${active ? 'enable' : 'disable'}`), active ? `${acct.name} can sign in again.` : `${acct.name} is disabled and signed out everywhere. You can enable the account again.`);
	type Check = { id: string; name: string; kind: 'remove' | 'keep_name'; records: number };
	let del = $state<Check | null>(null);
	let delErr = $state('');
	async function startDelete() {
		delErr = '';
		err = '';
		try {
			del = await call<Check>('GET', `${base}/deletion`);
		} catch (e) {
			err = (e as Error).message;
		}
	}
	async function confirmDelete() {
		if (!del) return;
		delErr = '';
		try {
			await call('DELETE', base);
			await goto('/settings/users');
		} catch (e) {
			delErr = (e as Error).message;
		}
	}
</script>

<svelte:head><title>{acct.name} · Users · MannaScript</title></svelte:head>
{#if data.full}<a class="back" href="/settings/users">Users</a>{:else}<a class="back" href="/settings/account">My account</a>{/if}
<div class="page-head">
	<h1>{acct.name}</h1>
	<p>{acct.email} · {acct.lastActive}{#if !acct.active} · <span class="chip neutral">Disabled</span>{/if}</p>
</div>
{#if msg}<p class="alert ok" role="status">{msg}</p>{/if}
{#if err}<p class="alert error" role="alert">{err}</p>{/if}

<Section title="Account" subtitle="Name, email and the person record" icon="person" tint="nv" id="account">
	{#snippet actions()}{#if data.full}<button class="btn small" type="button" onclick={startEdit}><Icon name="pencil" size={16} />Edit</button>{/if}{/snippet}
	<dl class="kv">
		<dt>Name</dt><dd>{acct.name}</dd>
		<dt>Email</dt><dd>{acct.email}</dd>
		<dt>Person</dt>
		<dd>
			{#if acct.person?.placeholder}
				<span>{acct.person.name}</span> <span class="chip warn" data-testid="placeholder-chip">Placeholder</span>
				<div class="muted small">Made only to stand in for this account, so it is left out of Visitors, follow-up, reports and letters.</div>
				{#if data.full}<button class="btn small" type="button" style="margin-top: .4rem" onclick={() => { linkErr = ''; realId = ''; linking = true; }}>Link to a real person</button>{/if}
			{:else if acct.person}<a href="/members/{acct.person.id}">{acct.person.name}</a>{:else if acct.staffWithoutPerson}<span data-testid="staff-without-person">Staff without a person record</span>{:else}<span class="muted">Not linked</span>{#if data.full}{' '}<button class="linkbtn" type="button" onclick={startEdit}>Link to a person</button>{/if}{/if}
		</dd>
		<dt>Status</dt><dd>{#if acct.active}<span class="chip good">Active</span>{:else}<span class="chip neutral">Disabled</span>{/if}</dd>
		<dt>Added</dt><dd>{day(acct.createdAt)}{#if acct.createdBy} by {acct.createdBy}{/if}</dd>
		<dt>Last changed</dt><dd>{fmtDateTime(acct.updatedAt)}</dd>
		<dt>Last active</dt><dd>{acct.lastActive}</dd>
	</dl>
</Section>

{#if data.full}
	<Section title="Roles and access" subtitle="What this user can open and change" icon="shield" tint="nv" id="roles">
		{#snippet actions()}<button class="btn small" type="button" onclick={() => { rolesErr = ''; rolesOpen = true; }}>Change roles</button>{/snippet}
		<div class="chips">{#each data.roles as r}<span class="chip">{r.name}</span>{:else}<span class="muted">No role. They can sign in but see almost nothing.</span>{/each}</div>
		<ul class="access" data-testid="access-summary">{#each data.access as x}<li class:yes={x.yes}>{x.label}: {x.yes ? 'yes' : 'no'}.</li>{/each}</ul>
		<p class="muted small">Roles and what each allows are set in <a href="/settings/roles">Roles</a>.</p>
	</Section>
{/if}

<Section title="Sign-in and security" subtitle="Ways to sign in, two-factor, and recent sign-ins" icon="key" tint="nv" id="security">
	<div class="grid">
		<div>
			<h3 class="h3">Ways to sign in</h3>
			<ul class="plain">
				<li><Icon name="lock" size={16} /><span>Password: {#if si.password}set, last changed {day(si.password.changedAt)}{:else}<span class="muted">not set</span>{/if}</span></li>
				{#if si.googleEnabled || si.google}
					<li><Icon name="mail" size={16} /><span>Google: {#if si.google}linked ({si.google.email}) <button class="linkbtn small" type="button" onclick={disconnectGoogle}>Disconnect</button>{:else}<span class="muted">not linked</span>{/if}</span></li>
				{/if}
				<li><Icon name="key" size={16} /><span>Passkeys: {#if !si.passkeys.length}<span class="muted">none</span>{:else}{si.passkeys.length}{/if}</span></li>
			</ul>
			{#if si.passkeys.length}
				<ul class="plain pk">
					{#each si.passkeys as k (k.id)}
						<li><strong>{k.name}</strong> <span class="muted small">added {day(k.createdAt)}{k.lastUsedAt ? `, last used ${day(k.lastUsedAt)}` : ', not used yet'}</span> <button class="linkbtn small" type="button" onclick={() => removePasskey(k.id, k.name)}>Remove<span class="sr-only"> {k.name}</span></button></li>
					{/each}
				</ul>
			{/if}
			{#if data.self}<p class="muted small">Add a passkey or connect Google in <a href="/settings/account">My account</a>.</p>{/if}
		</div>
		<div>
			<h3 class="h3">Two-factor</h3>
			<p>{#if si.twoFactor.enabled}<span class="chip good">On</span>{:else if si.twoFactor.required}<span class="chip warn">Off, needs two-factor</span>{:else}<span class="chip neutral">Off</span>{/if} {twoFactorRule}</p>
			{#if data.full}
				<label class="checkbox"><input type="checkbox" checked={si.twoFactor.accountFlag} onchange={(e) => setRequired((e.currentTarget as HTMLInputElement).checked)} /> Require two-factor for this account</label>
				{#if si.twoFactor.enabled}<div style="margin-top: .5rem"><button class="btn small" type="button" onclick={resetTwoFactor}>Reset two-factor</button></div>{/if}
			{/if}
			{#if si.codeLockedUntil}<p class="alert warn">Too many wrong codes: two-factor sign-in is paused until {fmtDateTime(si.codeLockedUntil)}.</p>{/if}
		</div>
		<div>
			<h3 class="h3">Last sign-in</h3>
			{#if si.last}
				<p data-testid="last-sign-in">{fmtDateTime(si.last.at)}<br /><span class="muted small">{method(si.last.method)}{si.last.device ? `, ${si.last.device}` : ''}{si.last.ip ? `, ${si.last.ip}` : ''}</span></p>
			{:else}<p class="muted">Never signed in.</p>{/if}
		</div>
		<div>
			<h3 class="h3">Failed sign-ins, last {si.failed.days} days</h3>
			<p data-testid="failed-sign-ins">{si.failed.count === 0 ? 'None.' : si.failed.count === 1 ? '1 failed sign-in.' : `${si.failed.count} failed sign-ins.`}</p>
			{#if si.failed.recent.length}<ul class="plain small">{#each si.failed.recent as f}<li>{fmtDateTime(f.at)}{f.ip ? `, ${f.ip}` : ''}</li>{/each}</ul>{/if}
			{#if si.lockedUntil}<p class="alert warn">Too many wrong passwords: sign-in with this email is paused until {fmtDateTime(si.lockedUntil)}.</p>{/if}
		</div>
	</div>
</Section>

<Section title="Sessions" subtitle={data.sessions.length === 1 ? '1 device signed in' : `${data.sessions.length} devices signed in`} icon="clock" tint="gy" id="sessions">
	{#snippet actions()}{#if data.sessions.some((s) => !s.current)}<button class="btn small" type="button" onclick={signOutAll}>{data.self ? 'Sign out other sessions' : 'Sign out everywhere'}</button>{/if}{/snippet}
	{#if data.sessions.length}
		<div class="table-wrap">
			<table class="t" data-testid="sessions">
				<thead><tr><th scope="col">Device</th><th scope="col">IP address</th><th scope="col">Signed in</th><th scope="col">Last active</th><th scope="col"><span class="sr-only">Sign out</span></th></tr></thead>
				<tbody>
					{#each data.sessions as s (s.id)}
						<tr>
							<th scope="row">{s.device}{#if s.current} <span class="chip good">This device</span>{/if}<div class="muted small">{method(s.method)}</div></th>
							<td>{s.ip ?? ''}</td>
							<td>{fmtDateTime(s.createdAt)}</td>
							<td>{fmtDateTime(s.lastSeenAt)}</td>
							<td class="act">{#if !s.current}<button class="linkbtn" type="button" onclick={() => signOut(s.id)}>Sign out<span class="sr-only"> {s.device}</span></button>{/if}</td>
						</tr>
					{/each}
				</tbody>
			</table>
		</div>
	{:else}<p class="muted">Not signed in anywhere.</p>{/if}
</Section>

{#if data.invite}
	<Section title="Invite" subtitle="Their password link, until they first sign in" icon="mail" tint="nv" id="invite">
		<p data-testid="invite-status"><strong>{INVITE[data.invite.status]}.</strong>
			{#if data.invite.createdAt}Made {fmtDateTime(data.invite.createdAt)}{#if data.invite.createdBy} by {data.invite.createdBy}{/if}{#if data.invite.status === 'pending'}, works until {fmtDateTime(data.invite.expiresAt)}{/if}.{/if}
		</p>
		{#if link}
			<div class="alert ok" role="status">
				<p>The new link works once, for 48 hours{link.emailed ? '. It was also emailed to them.' : '. Give it to them in person or by text:'}</p>
				<p style="margin-top: 6px; word-break: break-all"><code>{link.url}</code></p>
				<button class="btn small" type="button" style="margin-top: 8px" onclick={() => navigator.clipboard?.writeText(link!.url)}>Copy link</button>
			</div>
		{/if}
		<div style="margin-top: .75rem"><button class="btn" type="button" onclick={newLink}>{data.invite.status === 'expired' ? 'Send a new invite' : 'Send a new link'}</button></div>
	</Section>
{/if}

<Section title="Connected apps" subtitle="AI assistants and tools that use MannaScript as this user (MCP)" icon="layers" tint="nv" id="apps">
	{#key acct.id}<ConnectedApps userId={data.self ? undefined : acct.id} />{/key}
</Section>

{#if data.activity}
	<Section title="Recent activity" subtitle="Their last 20 entries in the audit log" icon="scroll" tint="gy" id="activity">
		{#snippet actions()}<a class="btn small" href="/settings/audit?user={acct.id}">See all in Audit history</a>{/snippet}
		<div class="table-wrap">
			<table class="t" data-testid="activity">
				<thead><tr><th scope="col">When</th><th scope="col">What</th><th scope="col">Record</th></tr></thead>
				<tbody>
					{#each data.activity as r (r.id)}
						<tr>
							<td style="white-space: nowrap">{fmtDateTime(r.at)}</td>
							<td>{ACTION[r.action] ?? r.action.replaceAll('_', ' ')}</td>
							<td>{#if r.entityId && LINK[r.entity] && r.action !== 'delete'}<a href={LINK[r.entity](r.entityId)}>{r.entity.replaceAll('_', ' ')}</a>{:else}{r.entity.replaceAll('_', ' ')}{/if}</td>
						</tr>
					{:else}
						<tr><td colspan="3" class="muted">Nothing yet.</td></tr>
					{/each}
				</tbody>
			</table>
		</div>
	</Section>
{/if}

{#if data.full && !data.self}
	<Section title="Danger zone" subtitle="Disable or delete this account" icon="lock" tint="rk" id="danger">
		<div class="danger">
			<div>
				<p><strong>{acct.active ? 'Disable' : 'Enable'}</strong>: {acct.active ? 'they can no longer sign in, and are signed out everywhere at once. You can enable the account again.' : 'they can sign in again with the ways they had.'}</p>
				<button class="btn" type="button" onclick={() => setActive(!acct.active)}>{acct.active ? 'Disable' : 'Enable'}</button>
			</div>
			<div>
				<p><strong>Delete</strong>: can't be undone. Records they worked on keep their name.</p>
				<button class="btn danger" type="button" onclick={startDelete}>Delete</button>
			</div>
		</div>
	</Section>
{/if}

<Modal icon="person" tint="nv" bind:open={linking} title="Link {acct.name} to a real person">
	<form onsubmit={linkReal} class="form-stack">
		<p>Choose the person in the church this account belongs to. Everything on the placeholder (visits, follow-up assignments, team places) moves to them, the account is linked to them, and the placeholder is deleted.</p>
		<div class="field"><label for="real-person">Person</label><AssigneePicker id="real-person" name="real" teams={false} bind:value={realId} nobody="Nobody yet" /></div>
		{#if linkErr}<p class="alert error" role="alert">{linkErr}</p>{/if}
		<div class="row foot"><button class="btn" type="button" data-close onclick={() => (linking = false)}>Cancel</button><button class="btn primary" type="submit">Link and merge</button></div>
	</form>
</Modal>

<Modal icon="person" tint="nv" bind:open={editing} title="Edit {acct.name}">
	<form onsubmit={saveAccount}>
		{#if editErr}<p class="alert error" role="alert">{editErr}</p>{/if}
		<div class="field"><label for="un">Name</label><input id="un" name="name" required value={acct.name} /></div>
		<div class="field"><label for="ue">Email</label><input id="ue" name="email" type="email" required value={acct.email} /><span class="hint">They sign in with this address.</span></div>
		<div class="field"><label for="up">Person</label><AssigneePicker id="up" name="person" teams={false} bind:value={personId} label={acct.person?.name ?? ''} nobody="Not linked" /><span class="hint">The member or attender this account belongs to.</span></div>
		{#if !personId}<label class="checkbox"><input type="checkbox" name="staff" checked={acct.staffWithoutPerson} /> Staff without a person record (someone who works for the church but is not in the church book)</label>{/if}
		<div class="row foot"><button class="btn" type="button" data-close onclick={() => (editing = false)}>Cancel</button><button class="btn primary" type="submit">Save</button></div>
	</form>
</Modal>

<Modal icon="shield" tint="nv" bind:open={rolesOpen} title="Roles for {acct.name}">
	<form onsubmit={saveRoles}>
		{#if rolesErr}<p class="alert error" role="alert">{rolesErr}</p>{/if}
		<fieldset>
			<legend>Roles</legend>
			<div class="stack" style="gap: 6px">
				{#each data.allRoles as r}<label class="checkbox"><input type="checkbox" name="roles" value={r.key} checked={data.roles.some((x) => x.key === r.key)} /> {r.name}{#if r.giving} <span class="chip warn">Sees giving</span>{/if}</label>{/each}
			</div>
		</fieldset>
		<div class="row foot"><button class="btn" type="button" data-close onclick={() => (rolesOpen = false)}>Cancel</button><button class="btn primary" type="submit">Save roles</button></div>
	</form>
</Modal>

<Modal icon="trash" tint="rk" open={!!del} onclose={() => (del = null)} title="Delete user">
	{#if del}
		{#if delErr}<p class="alert error" role="alert">{delErr}</p>{/if}
		<p data-testid="delete-user-question"><strong>Delete {del.name}?</strong>
			{#if del.kind === 'remove'}
				This account was never used to change any records, so it is removed completely.
			{:else}
				{del.name} can no longer sign in. Their name stays on the {del.records} {del.records === 1 ? 'record' : 'records'} they worked on.
			{/if}
		</p>
		<p class="small muted">Deleting can't be undone. Disabling can: use Disable instead if they might come back.</p>
		<div class="row foot"><button class="btn" type="button" data-close onclick={() => (del = null)}>Cancel</button><button class="btn danger" type="button" onclick={confirmDelete}>Delete {del.name}</button></div>
	{/if}
</Modal>

<style>
	.kv { display: grid; grid-template-columns: max-content 1fr; gap: .5rem 1.5rem; margin: 0; }
	.kv dt { font-weight: 700; color: var(--t2); }
	.kv dd { margin: 0; }
	.chips { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: .75rem; }
	.access { list-style: none; padding: 0; margin: 0 0 .5rem; display: flex; flex-wrap: wrap; gap: .25rem 1.25rem; }
	.access li { color: var(--mu); }
	.access li.yes { color: var(--tx); font-weight: 700; }
	.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(16rem, 1fr)); gap: 1.25rem 2rem; }
	.h3 { font-size: 1rem; margin: 0 0 .5rem; }
	.plain { list-style: none; padding: 0; margin: 0; display: grid; gap: .375rem; }
	.plain li { display: flex; align-items: flex-start; gap: 6px; }
	.plain li > :global(svg) { flex: none; margin-top: .2rem; }
	.pk { margin: .375rem 0 0 1.375rem; }
	.pk li { flex-wrap: wrap; align-items: center; }
	.act { text-align: right; white-space: nowrap; }
	.danger { display: grid; gap: 1rem; }
	.danger p { margin: 0 0 .5rem; }
</style>
