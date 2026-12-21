<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { call } from '#lib/api';
	import Section from '#lib/components/Section.svelte';
	import Modal from '#lib/components/Modal.svelte';
	let { data } = $props();

	type Email = (typeof data.emails)[number];
	let msg = $state('');
	let err = $state('');
	let busy = $state(false);
	let editing = $state<Email | null>(null);
	let subject = $state('');
	let intro = $state('');
	let editErr = $state('');
	let checks = $state<{ domain: string; checks: { name: string; found: boolean; detail: string; explain: string }[] } | null>(null);
	let checkErr = $state('');

	const grouped = $derived(Object.entries(data.groups).map(([g, label]) => ({ g, label, emails: data.emails.filter((e) => e.group === g) })).filter((x) => x.emails.length));

	async function run(fn: () => Promise<unknown>, ok: string) {
		msg = '';
		err = '';
		busy = true;
		try {
			await fn();
			msg = ok;
			await invalidateAll();
		} catch (e) {
			err = (e as Error).message;
		} finally {
			busy = false;
		}
	}
	function toggle(e: Email, on: boolean) {
		run(() => call('PATCH', `/api/v1/settings/email/templates/${e.key}`, { enabled: on }), `"${e.label}" is ${on ? 'on' : 'off'}.`);
	}
	function edit(e: Email) {
		editing = e;
		subject = e.subject;
		intro = e.intro;
		editErr = '';
	}
	async function save(ev: SubmitEvent) {
		ev.preventDefault();
		if (!editing) return;
		editErr = '';
		try {
			await call('PATCH', `/api/v1/settings/email/templates/${editing.key}`, { subject, intro });
			msg = `Saved "${editing.label}".`;
			editing = null;
			await invalidateAll();
		} catch (e) {
			editErr = (e as Error).message;
		}
	}
	function useDefault() {
		if (!editing) return;
		subject = editing.defaultSubject;
		intro = editing.defaultIntro;
	}
	const previewUrl = (key: string, draft?: { subject: string; intro: string }) =>
		`/api/v1/settings/email/templates/${key}/preview${draft ? `?${new URLSearchParams({ subject: draft.subject, intro: draft.intro })}` : ''}`;
	function sendTest() {
		run(() => call('POST', '/api/v1/settings/email/test', { to: data.myEmail }), `Test email sent to ${data.myEmail}. Check that inbox, and its spam folder. It shows in Sent mail.`);
	}
	async function check() {
		checkErr = '';
		busy = true;
		try {
			checks = await call('POST', '/api/v1/settings/email/deliverability', {});
		} catch (e) {
			checkErr = (e as Error).message;
		} finally {
			busy = false;
		}
	}
	function saveRoles(ev: Event) {
		const form = (ev.currentTarget as HTMLInputElement).form!;
		const roles = new FormData(form).getAll('role').map(String);
		run(() => call('PUT', '/api/v1/settings/email/weekly-summary', { roles }), 'Saved who gets the weekly summary.');
	}
</script>

<svelte:head><title>Email · MannaScript</title></svelte:head>

<div class="row" style="margin-bottom: 1rem; gap: .75rem; flex-wrap: wrap">
	<a class="btn" href="/settings/email/sent">Sent mail</a>
	<button class="btn" type="button" onclick={sendTest} disabled={busy || !data.mail}>Send a test email to me</button>
	<a class="btn" href="/settings/church#email">Mail server</a>
</div>
{#if !data.mail}<p class="alert warn" role="status">Email is not set up yet. Enter the mail server under <a href="/settings/church">Church details</a>; until then, password links are shown to you to pass on.</p>{/if}
{#if msg}<p class="alert ok" role="status">{msg}</p>{/if}
{#if err}<p class="alert error" role="alert">{err}</p>{/if}

{#each grouped as grp (grp.g)}
	<Section title={grp.label} icon="mail" tint="nv" data-testid="email-group-{grp.g}">
		<ul class="emails">
			{#each grp.emails as e (e.key)}
				<li data-testid="email-{e.key}">
					<div class="what">
						<div class="name"><strong>{e.label}</strong>{#if e.required}<span class="chip neutral">Required</span>{/if}{#if e.digest}<span class="chip neutral">Digest</span>{/if}{#if e.edited}<span class="chip warn">Edited</span>{/if}</div>
						<div class="small muted">{e.description}</div>
						<div class="small">Subject: {e.subject}</div>
					</div>
					<div class="acts">
						{#if !e.required}<label class="switch"><input type="checkbox" role="switch" checked={e.on} disabled={busy} onchange={(ev) => toggle(e, (ev.currentTarget as HTMLInputElement).checked)} /> {e.on ? 'On' : 'Off'}<span class="sr-only"> for {e.label}</span></label>{/if}
						<a class="btn small" href={previewUrl(e.key)} target="_blank" rel="noopener">Preview<span class="sr-only"> {e.label}</span></a>
						<button class="btn small" type="button" onclick={() => edit(e)}>Edit<span class="sr-only"> {e.label}</span></button>
					</div>
					{#if e.key === 'weekly_summary'}
						<form class="roles" onsubmit={(ev) => ev.preventDefault()}>
							<span class="small muted">Sent to:</span>
							{#each data.roles as r (r.key)}<label class="checkbox"><input type="checkbox" name="role" value={r.key} checked={data.weeklySummaryRoles.includes(r.key)} onchange={saveRoles} disabled={busy} /> {r.name}</label>{/each}
						</form>
					{/if}
				</li>
			{/each}
		</ul>
	</Section>
{/each}

<Section title="Deliverability" subtitle="Whether your domain is set up so church email doesn't land in spam" icon="shield" tint="nv">
	<p class="muted">MannaScript looks up three DNS records for the send-from address's domain. It only looks when you press Check, and it never stops email from being sent.</p>
	<div style="margin: .75rem 0"><button class="btn" type="button" onclick={check} disabled={busy || !data.mail}>Check {data.mail ? data.mail.from.replace(/^.*@/, '').replace(/>$/, '') : ''}</button></div>
	{#if checkErr}<p class="alert error" role="alert">{checkErr}</p>{/if}
	{#if checks}
		<ul class="checks" data-testid="deliverability">
			{#each checks.checks as c (c.name)}
				<li><strong>{c.name}</strong> <span class="chip {c.found ? 'good' : 'warn'}">{c.found ? 'Found' : 'Missing'}</span><div class="small muted">{c.explain}</div><div class="small detail">{c.detail}</div></li>
			{/each}
		</ul>
	{/if}
</Section>

<Modal open={editing !== null} onclose={() => (editing = null)} title={editing ? `Edit "${editing.label}"` : 'Edit'} icon="pencil">
	{#if editing}
		<form onsubmit={save}>
			{#if editErr}<p class="alert error" role="alert">{editErr}</p>{/if}
			<div class="field wide"><label for="es">Subject line</label><input id="es" bind:value={subject} maxlength="200" required /></div>
			<div class="field wide"><label for="ei">Opening paragraph</label><textarea id="ei" bind:value={intro} rows="4" maxlength="1000" required></textarea></div>
			<div class="small muted">
				You can use:
				{#each Object.entries(editing.vars) as [k, v], i (k)}{i ? ', ' : ' '}<code>{'{' + k + '}'}</code> ({v}){/each}.
				The links, expiry and security wording stay as they are.
			</div>
			<div class="row foot">
				<button class="btn" type="button" onclick={useDefault}>Use the original wording</button>
				<a class="btn" href={previewUrl(editing.key, { subject, intro })} target="_blank" rel="noopener">Preview</a>
				<button class="btn" type="button" data-close onclick={() => (editing = null)}>Cancel</button>
				<button class="btn primary" type="submit">Save</button>
			</div>
		</form>
	{/if}
</Modal>

<style>
	.emails { list-style: none; margin: 0; padding: 0; display: grid; gap: 0; }
	.emails li { display: grid; grid-template-columns: 1fr auto; gap: .5rem 1rem; padding: .875rem 0; border-top: 1px solid var(--ln); align-items: center; }
	.emails li:first-child { border-top: 0; }
	.name { display: flex; gap: .5rem; align-items: center; flex-wrap: wrap; }
	.acts { display: flex; gap: .5rem; align-items: center; }
	.roles { grid-column: 1 / -1; display: flex; flex-wrap: wrap; gap: .5rem 1rem; align-items: center; }
	.checks { list-style: none; padding: 0; margin: 0; display: grid; gap: .75rem; }
	.detail { word-break: break-all; }
	@media (max-width: 640px) { .emails li { grid-template-columns: 1fr; } }
</style>
