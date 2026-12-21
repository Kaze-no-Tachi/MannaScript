<script lang="ts">
	import TwoFactorRisk from '#lib/components/TwoFactorRisk.svelte';
	import { invalidateAll } from '$app/navigation';
	import { call, formObject } from '#lib/api';
	import Section from '#lib/components/Section.svelte';
	import ServicesCard from '#lib/components/ServicesCard.svelte';
	import { tooLightOnWhite } from '#lib/color';
	let { data } = $props();
	let msg = $state<Record<string, string>>({});
	let err = $state<Record<string, string>>({});
	let testTo = $derived(data.myEmail);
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
	// Only the administrator's sections use these; the Giving section alone needs none of them.
	const s = $derived(data.settings!);
	// Branding
	let shortName = $derived(data.settings?.shortName ?? '');
	let tagline = $derived(data.settings?.tagline ?? '');
	let times = $derived((data.settings?.serviceTimes ?? []).join('\n'));
	let primary = $derived(data.settings?.primaryColor || '#14304D');
	let accent = $derived(data.settings?.accentColor || '#1F4E79');
	let usePrimary = $derived(!!data.settings?.primaryColor);
	let useAccent = $derived(!!data.settings?.accentColor);
	const hexOk = (h: string) => /^#[0-9a-fA-F]{6}$/.test(h);
	const lightWarn = $derived(usePrimary && tooLightOnWhite(primary));
	let logoInput: HTMLInputElement | undefined = $state();
	let paperInput: HTMLInputElement | undefined = $state();
	function saveBranding(e: SubmitEvent) {
		e.preventDefault();
		run('branding', () =>
			call('PATCH', '/api/v1/settings/church', {
				shortName,
				tagline,
				serviceTimes: times.split('\n').map((t) => t.trim()).filter(Boolean),
				primaryColor: usePrimary ? primary : '',
				accentColor: useAccent ? accent : ''
			})
		);
	}
	/** A logo change reloads the page data; this keeps branding typed but not saved yet. */
	async function keepingTyped(fn: () => Promise<void>) {
		const kept = { shortName, tagline, times, primary, accent, usePrimary, useAccent };
		await fn();
		({ shortName, tagline, times, primary, accent, usePrimary, useAccent } = kept);
	}
	/** forPaper: the logo for white paper; otherwise the logo for dark backgrounds. */
	function uploadLogo(forPaper: boolean) {
		const input = forPaper ? paperInput : logoInput;
		const f = input?.files?.[0];
		if (!f) return;
		const fd = new FormData();
		fd.append('file', f);
		keepingTyped(() =>
			run('logo', async () => {
				await call('POST', `/api/v1/settings/branding/logo${forPaper ? '?for=paper' : ''}`, fd);
				if (input) input.value = '';
			}, 'Logo saved.')
		);
	}
	const removeLogo = (forPaper: boolean) => keepingTyped(() => run('logo', () => call('DELETE', `/api/v1/settings/branding/logo${forPaper ? '?for=paper' : ''}`), 'Logo removed.'));
	const em = $derived(data.email!);
</script>

<svelte:head><title>Settings · Administration · MannaScript</title></svelte:head>
{#if data.admin && data.settings && data.email && data.security && data.visitation && data.sundaySchool}
{#if data.twoFactorRisk}<TwoFactorRisk />{/if}



<form class="stack" onsubmit={saveChurch} aria-label="Church details" data-guard>
	{#if msg.church}<p class="alert ok" role="status">{msg.church}</p>{/if}
	{#if err.church}<p class="alert error" role="alert">{err.church}</p>{/if}
	<div class="cols">
		<Section title="The church" subtitle="Printed on letters of transfer, the clerk's report, statements and the directory" icon="home" tint="nv">
			<div class="form-stack">
				<div class="field wide"><label for="cn">Church name</label><input id="cn" name="name" required value={s.name} /></div>
				<div class="field mid"><label for="cp">Phone</label><input id="cp" name="phone" type="tel" value={s.phone} /></div>
				<div class="field"><label for="ce">Email</label><input id="ce" name="email" type="email" value={s.email} /></div>
				<div class="field"><label for="cre">Office email for replies</label><input id="cre" name="replyToEmail" type="email" value={s.replyToEmail} aria-describedby="cre-h" /><span class="hint" id="cre-h">Replies to MannaScript's emails go here. Blank uses the send-from address below.</span></div>
				<div class="field"><label for="cw">Website</label><input id="cw" name="website" value={s.website} placeholder="for example examplebaptist.org" /></div>
			</div>
		</Section>
		<Section title="Address" icon="pin" tint="nv">
			<div class="form-stack">
				<div class="field wide"><label for="ca">Street address</label><input id="ca" name="address" value={s.address} /></div>
				<div class="field"><label for="cc">City</label><input id="cc" name="city" value={s.city} /></div>
				<div class="row" style="gap: 1rem; align-items: flex-end">
					<div class="field narrow" style="max-width: 8rem"><label for="cst">State</label><input id="cst" name="state" value={s.state} autocomplete="address-level1" /></div>
					<div class="field narrow" style="max-width: 10rem"><label for="czp">ZIP</label><input id="czp" name="zip" value={s.zip} inputmode="numeric" autocomplete="postal-code" /></div>
				</div>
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
		<a class="btn" href="/settings">Cancel</a>
		<button class="btn primary" type="submit" disabled={busy}>Save church details</button>
	</div>
</form>

<form onsubmit={saveBranding} aria-label="Branding" data-guard>
	<Section title="Branding" subtitle="The church's logo, short name, tagline and colors on printed pieces. Screens keep MannaScript's colors." icon="palette" tint="gd" data-branding="">
		{#if msg.branding}<p class="alert ok" role="status">{msg.branding}</p>{/if}
		{#if err.branding}<p class="alert error" role="alert">{err.branding}</p>{/if}
		<div class="brand-grid">
			<div class="form-stack">
				<div class="field"><label for="bs">Short name</label><input id="bs" bind:value={shortName} maxlength="40" aria-describedby="bs-h" /><span class="hint" id="bs-h">For tight spaces, such as "Example Baptist"</span></div>
				<div class="field wide"><label for="bt">Tagline</label><input id="bt" bind:value={tagline} maxlength="120" aria-describedby="bt-h" /><span class="hint" id="bt-h">Optional, one line</span></div>
				<div class="field wide"><label for="bv">Service times</label><textarea id="bv" bind:value={times} rows="4" aria-describedby="bv-h" placeholder="Sunday School 10:00 a.m."></textarea><span class="hint" id="bv-h">One per line, in the order they should print</span></div>
				<fieldset>
					<legend>Colors</legend>
					<div class="form-stack" style="gap: .75rem">
						<div class="row" style="gap: .6rem; align-items: center">
							<label class="choice"><input type="checkbox" bind:checked={usePrimary} /> Primary color</label>
							<input type="color" aria-label="Primary color picker" bind:value={primary} disabled={!usePrimary} />
							<input class="hex" aria-label="Primary color hex" bind:value={primary} disabled={!usePrimary} maxlength="7" aria-invalid={usePrimary && !hexOk(primary)} />
						</div>
						<div class="row" style="gap: .6rem; align-items: center">
							<label class="choice"><input type="checkbox" bind:checked={useAccent} /> Accent color</label>
							<input type="color" aria-label="Accent color picker" bind:value={accent} disabled={!useAccent} />
							<input class="hex" aria-label="Accent color hex" bind:value={accent} disabled={!useAccent} maxlength="7" aria-invalid={useAccent && !hexOk(accent)} />
						</div>
						{#if lightWarn}<p class="alert warn" role="status">This primary color is light for text on white paper (below 4.5 to 1). Headings may be hard to read; you can still use it.</p>{/if}
						<p class="small muted">Unticked colors print in MannaScript's ink and blue. Body text always prints near black.</p>
					</div>
				</fieldset>
			</div>
			<div class="form-stack">
				<div class="sample" aria-label="Sample in these colors" role="img">
					<div class="s-h" style="color: {usePrimary && hexOk(primary) ? primary : '#14304D'}">{s.name}</div>
					{#if tagline}<div class="s-t" style="color: {useAccent && hexOk(accent) ? accent : '#1F4E79'}">{tagline}</div>{/if}
					<div class="s-rule" style="background: {useAccent && hexOk(accent) ? accent : '#1F4E79'}"></div>
					<div class="s-th" style="background: {usePrimary && hexOk(primary) ? primary : '#14304D'}"><span>Table heading</span><span>Amount</span></div>
					<div class="s-td"><span>Body text stays near black</span><span>$12.00</span></div>
				</div>
				<div>
					<div class="lbl" style="margin-bottom: .4rem">Logo</div>
					<div class="logo-prev">
						<div class="logo-slot">
							<div class="on-light" data-testid="logo-light">
								{#if s.paperLogoKey}<img src="/api/v1/branding/logo/{s.paperLogoKey}" alt="Logo for white paper" />
								{:else if s.logoKey && !data.logoLight}<img src="/api/v1/branding/logo/{s.logoKey}" alt="Church logo on white paper" />
								{:else if s.logoKey}<span class="name-instead" style="color: {usePrimary && hexOk(primary) ? primary : '#14304D'}">{shortName || s.name}</span>
								{:else}<span class="muted small">MannaScript's book mark</span>{/if}
							</div>
							{#if !s.paperLogoKey && s.logoKey && data.logoLight}<p class="hint warn" data-testid="light-logo-hint">This logo is light and won't show on white paper. Upload a dark version.</p>{/if}
							<div class="field"><label for="bl-paper">Logo for white paper</label><input id="bl-paper" type="file" accept="image/png,image/jpeg,image/svg+xml,.svg" bind:this={paperInput} onchange={() => uploadLogo(true)} aria-describedby="bl-paper-h" /><span class="hint" id="bl-paper-h">Letters, statements, the directory, email and the sign-in page</span></div>
							{#if s.paperLogoKey}<button class="linkbtn small" type="button" onclick={() => removeLogo(true)}>Remove</button>{/if}
						</div>
						<div class="logo-slot">
							<div class="on-dark" data-testid="logo-dark">
								{#if s.logoKey}<img src="/api/v1/branding/logo/{s.logoKey}" alt="Logo for dark backgrounds" />{:else}<span class="small" style="color: #c9d3df">No logo</span>{/if}
							</div>
							<div class="field"><label for="bl">Logo for dark backgrounds</label><input id="bl" type="file" accept="image/png,image/jpeg,image/svg+xml,.svg" bind:this={logoInput} onchange={() => uploadLogo(false)} aria-describedby="bl-h" /><span class="hint" id="bl-h">The menu bar</span></div>
							{#if s.logoKey}<button class="linkbtn small" type="button" onclick={() => removeLogo(false)}>Remove</button>{/if}
						</div>
					</div>
					<p class="hint">PNG, JPG or SVG, up to 2 MB each. Without a logo for white paper, printed pieces use the other logo, or the church name when that logo is light.</p>
					{#if msg.logo}<p class="alert ok" role="status">{msg.logo}</p>{/if}
					{#if err.logo}<p class="alert error" role="alert">{err.logo}</p>{/if}
				</div>
			</div>
		</div>
		<div class="form-foot">
			<a class="btn" href="/api/v1/settings/branding/sample" target="_blank" rel="noopener">Print sample</a>
			<button class="btn primary" type="submit" disabled={busy}>Save branding</button>
		</div>
	</Section>
</form>

<Section title="Visitation" subtitle="When a visitor counts as not contacted" icon="walk" tint="nv">
	{#if msg.visitation}<p class="alert ok" role="status">{msg.visitation}</p>{/if}
	{#if err.visitation}<p class="alert error" role="alert">{err.visitation}</p>{/if}
	<form class="form-stack" onsubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget as HTMLFormElement); run('visitation', () => call('PATCH', '/api/v1/settings/visitation', { staleDays: Number(fd.get('staleDays')) })); }}>
		<div class="field narrow" style="max-width: 12rem"><label for="stale">Days without contact</label><input id="stale" name="staleDays" type="number" min="1" max="90" value={data.visitation.staleDays} aria-describedby="stale-h" /><span class="hint" id="stale-h">1 to 90</span></div>
		<div><button class="btn primary" type="submit" disabled={busy}>Save</button></div>
	</form>
</Section>

{#if data.services}<ServicesCard services={data.services} />{/if}

<Section title="Sunday school" subtitle="Promotion Sunday and when a student shows as missing" icon="book" tint="nv" id="sunday-school">
	{#if msg.ss}<p class="alert ok" role="status">{msg.ss}</p>{/if}
	{#if err.ss}<p class="alert error" role="alert">{err.ss}</p>{/if}
	<form class="form-stack" onsubmit={(e) => { e.preventDefault(); const fd = new FormData(e.currentTarget as HTMLFormElement); run('ss', () => call('PATCH', '/api/v1/settings/sunday-school', { promotionDate: String(fd.get('promotionDate') ?? ''), absentWeeks: Number(fd.get('absentWeeks')) })); }}>
		<div class="form-grid">
			<div class="field mid"><label for="ss-promo">Promotion Sunday</label><input id="ss-promo" name="promotionDate" type="date" value={data.sundaySchool.promotionDate ?? ''} aria-describedby="ss-promo-h" /><span class="hint" id="ss-promo-h">Blank: the first Sunday of September</span></div>
			<div class="field narrow"><label for="ss-absent">Missing after</label><input id="ss-absent" name="absentWeeks" type="number" min="1" max="12" value={data.sundaySchool.absentWeeks} aria-describedby="ss-absent-h" /><span class="hint" id="ss-absent-h">Sundays in a row (1 to 12)</span></div>
		</div>
		<div><button class="btn primary" type="submit" disabled={busy}>Save</button></div>
	</form>
</Section>

<Section title="Menu" subtitle="Planned features, marked Soon, so the church sees what is coming" icon="list" tint="nv">
	{#if msg.menu}<p class="alert ok" role="status">{msg.menu}</p>{/if}
	{#if err.menu}<p class="alert error" role="alert">{err.menu}</p>{/if}
	<label class="checkbox"><input type="checkbox" checked={s.showSoon} onchange={(e) => run('menu', () => call('PATCH', '/api/v1/settings/church', { showSoon: (e.currentTarget as HTMLInputElement).checked }))} /> Show coming soon features in the menu</label>
</Section>

<Section title="Integrations" subtitle="Let AI assistants such as Claude work with MannaScript (MCP)" icon="layers" tint="nv" id="integrations">
	{#if msg.mcp}<p class="alert ok" role="status">{msg.mcp}</p>{/if}
	{#if err.mcp}<p class="alert error" role="alert">{err.mcp}</p>{/if}
	<p class="muted">When this is on, each person can connect an assistant to their own account in Settings › My account › Connected apps. It acts as them, with only their permissions, and never sees pastoral notes, changes money, or deletes anything. Every call is recorded in the audit log.</p>
	<p class="muted"><strong>Whatever a tool returns is sent to the AI service the person connects.</strong> Turn this on only if the church is comfortable with that.</p>
	<label class="checkbox"><input type="checkbox" checked={s.mcpEnabled} onchange={(e) => run('mcp', () => call('PATCH', '/api/v1/settings/church', { mcpEnabled: (e.currentTarget as HTMLInputElement).checked }))} /> Allow AI assistants (MCP)</label>
	<p class="small muted">Address for the connector: <code>{data.mcpUrl}</code></p>
</Section>

<Section title="Two-factor sign-in" subtitle="A 6-digit code from a phone app at each sign-in" icon="shield" tint="nv" id="two-factor">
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

<Section title="Email" subtitle="The outgoing mail server" icon="mail" tint="nv" id="email">
	<p class="muted" style="margin-bottom: 1rem">
		Ask whoever runs your church email for the outgoing (SMTP) server details. Without email, password links are shown to you to pass on.
		The emails themselves, which ones are sent, and the sent mail are under <a href="/settings/email">Settings, Email</a>.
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
{/if}

{#if data.giving}
	<Section title="Giving" subtitle="How offerings are counted" icon="gift" tint="gd" id="giving">
		{#if msg.giving}<p class="alert ok" role="status">{msg.giving}</p>{/if}
		{#if err.giving}<p class="alert error" role="alert">{err.giving}</p>{/if}
		<label class="checkbox"><input type="checkbox" checked={data.giving.secondCounterRequired} onchange={(e) => run('giving', () => call('PATCH', '/api/v1/settings/giving', { secondCounterRequired: (e.currentTarget as HTMLInputElement).checked }))} /> Require a second counter to sign off before an offering is closed</label>
	</Section>
{/if}

<style>
	.brand-grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 1.5rem; }
	@media (max-width: 900px) { .brand-grid { grid-template-columns: 1fr; } }
	.hex { width: 7rem; font-family: var(--font-mono, monospace); }
	input[type='color'] { width: 2.75rem; height: 2.25rem; padding: 2px; border: 1px solid var(--ln); border-radius: 8px; background: var(--sf); }
	.sample { background: #ffffff; color: #1b2430; border: 1px solid var(--ln); border-radius: 12px; padding: 1rem 1.1rem; font-family: var(--font-brand); }
	.s-h { font-size: 1.4rem; }
	.s-t { font-style: italic; font-size: .95rem; }
	.s-rule { height: 2px; margin: .6rem 0 .8rem; }
	.s-th, .s-td { display: flex; justify-content: space-between; padding: .35rem .5rem; font-size: .9rem; }
	.s-th { color: #ffffff; font-weight: 700; }
	.s-td { border-bottom: 1px solid #e3e6eb; }
	.logo-prev { display: grid; grid-template-columns: 1fr 1fr; gap: .6rem; }
	.on-light, .on-dark { border-radius: 10px; padding: .8rem; display: grid; place-items: center; min-height: 6rem; border: 1px solid var(--ln); }
	.on-light { background: #ffffff; }
	.on-dark { background: #14304d; }
	.logo-prev img { max-width: 100%; max-height: 5rem; }
	.logo-slot { display: grid; gap: .45rem; align-content: start; }
	.logo-slot .field { margin: 0; }
	.logo-slot .linkbtn { justify-self: start; }
	.name-instead { font-family: var(--font-brand); font-size: 1.15rem; text-align: center; }
	.hint.warn { color: var(--wn); margin: 0; }
</style>
