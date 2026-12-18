<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { call, formObject } from '$lib/api';
	import Section from '$lib/components/Section.svelte';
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

<div class="page-head"><h1>Church settings</h1><p>The church's details, visitation, sign-in and email.</p></div>

<form class="stack" onsubmit={saveChurch} aria-label="Church details">
	{#if msg.church}<p class="alert ok" role="status">{msg.church}</p>{/if}
	{#if err.church}<p class="alert error" role="alert">{err.church}</p>{/if}
	<div class="cols">
		<Section title="The church" subtitle="Printed on letters of transfer, the clerk's report, statements and the directory" icon="home" tint="nv">
			<div class="form-stack">
				<div class="field wide"><label for="cn">Church name</label><input id="cn" name="name" required value={s.name} /></div>
				<div class="field mid"><label for="cp">Phone</label><input id="cp" name="phone" type="tel" value={s.phone} /></div>
			</div>
		</Section>
		<Section title="Address" icon="pin" tint="nv">
			<div class="form-stack">
				<div class="field wide"><label for="ca">Street address</label><input id="ca" name="address" value={s.address} /></div>
				<div class="field wide"><label for="cc">City, state and ZIP</label><input id="cc" name="city" value={s.city} placeholder="for example Sampletown, IN 47700" /></div>
			</div>
		</Section>
		<Section title="Pastor and clerk" subtitle="Names for signatures on printed pieces" icon="people" tint="gn">
			<div class="form-stack">
				<div class="field"><label for="pn">Pastor</label><input id="pn" name="pastorName" value={s.pastorName} /></div>
				<div class="field"><label for="cl">Church clerk</label><input id="cl" name="clerkName" value={s.clerkName} /></div>
			</div>
		</Section>
	</div>
	<div class="form-foot">
		<a class="btn" href="/admin">Cancel</a>
		<button class="btn primary" type="submit" disabled={busy}>Save church details</button>
	</div>
</form>

<Section title="Visitation" subtitle="When a visitor counts as not contacted" icon="walk" tint="nv">
	{#if msg.visitation}<p class="alert ok" role="status">{msg.visitation}</p>{/if}
	{#if err.visitation}<p class="alert error" role="alert">{err.visitation}</p>{/if}
	<form class="form-stack" onsubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget as HTMLFormElement); run('visitation', () => call('PATCH', '/api/v1/settings/visitation', { staleDays: Number(fd.get('staleDays')) })); }}>
		<div class="field narrow" style="max-width: 12rem"><label for="stale">Days without contact</label><input id="stale" name="staleDays" type="number" min="1" max="90" value={data.visitation.staleDays} aria-describedby="stale-h" /><span class="hint" id="stale-h">1 to 90</span></div>
		<div><button class="btn primary" type="submit" disabled={busy}>Save</button></div>
	</form>
</Section>

<Section title="Two-factor sign-in" subtitle="A 6-digit code from a phone app at each sign-in" icon="shield" tint="nv">
	<p class="muted" style="margin-bottom: 1rem">Anyone can turn it on in their own Settings. Here you decide who must use it. You can also require it for one person in Users.</p>
	{#if msg.security}<p class="alert ok" role="status">{msg.security}</p>{/if}
	{#if err.security}<p class="alert error" role="alert">{err.security}</p>{/if}
	<form class="form-stack" onsubmit={saveSecurity}>
		<fieldset>
			<legend>Require two-factor sign-in for</legend>
			<div class="form-stack" style="gap: .5rem">
				<label class="choice"><input type="radio" name="policy" value="per_account" checked={data.security.twoFactorPolicy === 'per_account'} /> No one by default (each account decides, or you require it in Users)</label>
				<label class="choice"><input type="radio" name="policy" value="giving_roles" checked={data.security.twoFactorPolicy === 'giving_roles'} /> Everyone whose role can see giving (Pastor, Treasurer, Counter and similar)</label>
				<label class="choice"><input type="radio" name="policy" value="everyone" checked={data.security.twoFactorPolicy === 'everyone'} /> Everyone</label>
			</div>
		</fieldset>
		<p class="small muted">People who must use it and have not set it up are taken to the setup page at their next sign-in.</p>
		<div><button class="btn primary" type="submit" disabled={busy}>Save</button></div>
	</form>
</Section>

<Section title="Email" subtitle="For password links and statements" icon="mail" tint="nv">
	<p class="muted" style="margin-bottom: 1rem">
		Ask whoever runs your church email for the outgoing (SMTP) server details. Without email, password links are shown to you to pass on.
		{#if em.active === 'environment'} Right now the settings from the server's <code>.env</code> file are in use; anything saved here takes their place.{/if}
	</p>
	{#if msg.email}<p class="alert ok" role="status">{msg.email}</p>{/if}
	{#if err.email}<p class="alert error" role="alert">{err.email}</p>{/if}
	<form class="form-stack" onsubmit={saveEmail}>
		<div class="form-grid">
			<div class="field"><label for="eh">Outgoing mail server</label><input id="eh" name="host" value={em.host} placeholder="for example smtp.example.org" /></div>
			<div class="field narrow"><label for="ep">Port</label><input id="ep" name="port" type="number" value={em.port} aria-describedby="ep-h" /><span class="hint" id="ep-h">Usually 587</span></div>
		</div>
		<label class="checkbox"><input type="checkbox" name="secure" checked={em.secure} /> Use a secure connection from the start (port 465)</label>
		<div class="field"><label for="eu">User name</label><input id="eu" name="user" value={em.user} autocomplete="off" /></div>
		<div class="field">
			<label for="epw">Password</label>
			<input id="epw" name="password" type="password" autocomplete="new-password" aria-describedby="epw-h" />
			<span class="hint" id="epw-h">{em.passwordSet ? 'A password is saved. Leave this blank to keep it.' : 'Leave blank if the server needs none.'}</span>
		</div>
		{#if em.passwordSet}<label class="checkbox"><input type="checkbox" name="clearPassword" /> Remove the saved password</label>{/if}
		<div class="field wide"><label for="ef">Send from</label><input id="ef" name="from" type="email" value={em.from} placeholder="for example office@yourchurch.org" /></div>
		<div><button class="btn primary" type="submit" disabled={busy}>Save email settings</button></div>
	</form>
	<div class="form-stack" style="margin-top: 1.5rem; padding-top: 1.25rem; border-top: 1px solid var(--ln)">
		<div class="field wide"><label for="tt">Send a test email to</label><input id="tt" type="email" bind:value={testTo} /></div>
		<div><button class="btn" type="button" onclick={sendTest} disabled={busy || !em.active}>Send test</button></div>
		{#if msg.test}<p class="alert ok" role="status">{msg.test}</p>{/if}
		{#if err.test}<p class="alert error" role="alert">{err.test}</p>{/if}
	</div>
</Section>
