<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { call, formObject } from '$lib/api';
	let { data } = $props();
	let msg = $state<Record<string, string>>({});
	let err = $state<Record<string, string>>({});
	let testTo = $state(data.myEmail);
	let busy = $state(false);

	async function run(section: string, fn: () => Promise<unknown>, ok = 'Saved.') {
		msg = { ...msg, [section]: '' };
		err = { ...err, [section]: '' };
		busy = true;
		try {
			await fn();
			msg = { ...msg, [section]: ok };
			await invalidateAll();
		} catch (e) {
			err = { ...err, [section]: (e as Error).message };
		} finally {
			busy = false;
		}
	}
	function saveChurch(e: SubmitEvent) {
		e.preventDefault();
		const body = formObject(e.currentTarget as HTMLFormElement);
		run('church', () => call('PATCH', '/api/v1/settings/church', body));
	}
	function saveSecurity(e: SubmitEvent) {
		e.preventDefault();
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		run('security', () => call('PATCH', '/api/v1/settings/security', { twoFactorPolicy: String(fd.get('policy')) }));
	}
	function saveEmail(e: SubmitEvent) {
		e.preventDefault();
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		const s = (k: string) => String(fd.get(k) ?? '');
		run('email', () =>
			call('PATCH', '/api/v1/settings/email', {
				host: s('host'),
				port: Number(s('port') || 587),
				user: s('user'),
				password: s('password') || undefined,
				clearPassword: fd.get('clearPassword') === 'on',
				from: s('from'),
				secure: fd.get('secure') === 'on'
			})
		);
	}
	function sendTest() {
		run('test', () => call('POST', '/api/v1/settings/email/test', { to: testTo }), `Test email sent to ${testTo}. Check that inbox (and its spam folder).`);
	}
	const s = $derived(data.settings);
	const em = $derived(data.email);
</script>

<svelte:head><title>Settings · Administration · MannaScript</title></svelte:head>

<section class="card">
	<h2>Church</h2>
	<p class="muted" style="margin: -8px 0 14px">Printed on letters of transfer, the clerk's report and the directory.</p>
	{#if msg.church}<p class="alert ok" role="status">{msg.church}</p>{/if}
	{#if err.church}<p class="alert error" role="alert">{err.church}</p>{/if}
	<form class="stack" onsubmit={saveChurch}>
		<div class="form-grid">
			<div class="field"><label for="cn">Church name</label><input id="cn" name="name" required value={s.name} /></div>
			<div class="field"><label for="ca">Street address</label><input id="ca" name="address" value={s.address} /></div>
			<div class="field"><label for="cc">City, state ZIP</label><input id="cc" name="city" value={s.city} /></div>
			<div class="field"><label for="cp">Phone</label><input id="cp" name="phone" value={s.phone} /></div>
			<div class="field"><label for="pn">Pastor</label><input id="pn" name="pastorName" value={s.pastorName} /></div>
			<div class="field"><label for="cl">Church clerk</label><input id="cl" name="clerkName" value={s.clerkName} /></div>
		</div>
		<div><button class="btn primary" type="submit" disabled={busy}>Save</button></div>
	</form>
</section>

<section class="card">
	<h2>Visitation</h2>
	{#if msg.visitation}<p class="alert ok" role="status">{msg.visitation}</p>{/if}
	{#if err.visitation}<p class="alert error" role="alert">{err.visitation}</p>{/if}
	<form class="row" style="align-items: flex-end" onsubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget as HTMLFormElement); run('visitation', () => call('PATCH', '/api/v1/settings/visitation', { staleDays: Number(fd.get('staleDays')) })); }}>
		<div class="field" style="max-width: 320px"><label for="stale">Flag visitors not contacted in this many days</label><input id="stale" name="staleDays" type="number" min="1" max="90" value={data.visitation.staleDays} /></div>
		<button class="btn primary" type="submit" disabled={busy}>Save</button>
	</form>
</section>

<section class="card">
	<h2>Two-factor sign-in</h2>
	<p class="muted" style="margin: -8px 0 14px">Two-factor sign-in asks for a 6-digit code from a phone app at each sign-in. Anyone can turn it on in their own Settings. Here you decide who must use it. You can also require it for one person in Users.</p>
	{#if msg.security}<p class="alert ok" role="status">{msg.security}</p>{/if}
	{#if err.security}<p class="alert error" role="alert">{err.security}</p>{/if}
	<form class="stack" onsubmit={saveSecurity}>
		<fieldset>
			<legend>Require two-factor sign-in for</legend>
			<div class="stack" style="gap: 8px">
				<label class="checkbox"><input type="radio" name="policy" value="per_account" checked={data.security.twoFactorPolicy === 'per_account'} /> No one by default (each account decides, or you require it in Users)</label>
				<label class="checkbox"><input type="radio" name="policy" value="giving_roles" checked={data.security.twoFactorPolicy === 'giving_roles'} /> Everyone whose role can see giving (Pastor, Treasurer, Counter and similar)</label>
				<label class="checkbox"><input type="radio" name="policy" value="everyone" checked={data.security.twoFactorPolicy === 'everyone'} /> Everyone</label>
			</div>
		</fieldset>
		<p class="small muted">People who must use it and have not set it up are taken to the setup page at their next sign-in.</p>
		<div><button class="btn primary" type="submit" disabled={busy}>Save</button></div>
	</form>
</section>

<section class="card">
	<h2>Email</h2>
	<p class="muted" style="margin: -8px 0 14px">
		Used to send password links. Ask whoever runs your church email for the outgoing (SMTP) server details. Without email, password links are shown to you to pass on.
		{#if em.active === 'environment'} Right now the settings from the server's <code>.env</code> file are in use; anything saved here takes their place.{/if}
	</p>
	{#if msg.email}<p class="alert ok" role="status">{msg.email}</p>{/if}
	{#if err.email}<p class="alert error" role="alert">{err.email}</p>{/if}
	<form class="stack" onsubmit={saveEmail}>
		<div class="form-grid">
			<div class="field"><label for="eh">Outgoing mail server</label><input id="eh" name="host" value={em.host} placeholder="smtp.example.org" /></div>
			<div class="field"><label for="ep">Port</label><input id="ep" name="port" type="number" value={em.port} /><span class="hint">Usually 587, or 465 with the box below checked.</span></div>
			<div class="field"><label for="eu">User name</label><input id="eu" name="user" value={em.user} autocomplete="off" /></div>
			<div class="field">
				<label for="epw">Password</label>
				<input id="epw" name="password" type="password" autocomplete="new-password" placeholder={em.passwordSet ? 'Saved (leave blank to keep)' : ''} />
			</div>
			<div class="field"><label for="ef">Send from</label><input id="ef" name="from" value={em.from} placeholder="office@yourchurch.org" /></div>
		</div>
		<label class="checkbox"><input type="checkbox" name="secure" checked={em.secure} /> Use a secure connection from the start (port 465)</label>
		{#if em.passwordSet}<label class="checkbox"><input type="checkbox" name="clearPassword" /> Remove the saved password</label>{/if}
		<div><button class="btn primary" type="submit" disabled={busy}>Save email settings</button></div>
	</form>
	<div class="row" style="margin-top: 16px; align-items: flex-end">
		<div class="field" style="flex: 1 1 260px; max-width: 360px"><label for="tt">Send a test email to</label><input id="tt" type="email" bind:value={testTo} /></div>
		<button class="btn" type="button" onclick={sendTest} disabled={busy || !em.active}>Send test</button>
	</div>
	{#if msg.test}<p class="alert ok" role="status" style="margin-top: 10px">{msg.test}</p>{/if}
	{#if err.test}<p class="alert error" role="alert" style="margin-top: 10px">{err.test}</p>{/if}
</section>
