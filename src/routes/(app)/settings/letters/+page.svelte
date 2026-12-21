<script lang="ts">
	import { invalidateAll } from '$app/navigation';
	import { call } from '#lib/api';
	import { fmtDateTime } from '#lib/format';
	import { MERGE_FIELDS, fieldError, roughLines } from '#lib/letters';
	import Section from '#lib/components/Section.svelte';
	import LeaveGuard from '#lib/components/LeaveGuard.svelte';
	let { data } = $props();

	type Tpl = (typeof data.templates)[number];
	const blank = { name: '', body: '', closing: 'In Christ,', signatureName: '', signatureTitle: 'Pastor', allowEmail: false };
	let editing = $state<Tpl | null>(null);
	let adding = $state(false);
	let form = $state({ ...blank });
	let msg = $state('');
	let err = $state('');
	let busy = $state(false);
	let preview = $state<{ pages: number; images: string[] } | null>(null);
	let previewErr = $state('');
	let history = $state<{ version: number; name: string; createdAt: string; createdByName: string | null }[] | null>(null);
	let area: HTMLTextAreaElement | undefined = $state();
	let fieldPick = $state('');
	const bodyErr = $derived(fieldError(form.body));
	const long = $derived(roughLines(form.body) > 30);

	function open(t: Tpl | null) {
		msg = '';
		err = '';
		history = null;
		preview = null;
		editing = t;
		adding = !t;
		form = t ? { name: t.name, body: t.body, closing: t.closing, signatureName: t.signatureName, signatureTitle: t.signatureTitle, allowEmail: t.allowEmail } : { ...blank };
		queuePreview();
		setTimeout(() => document.getElementById('lt-name')?.focus(), 30);
	}
	function close() {
		editing = null;
		adding = false;
	}

	let timer: ReturnType<typeof setTimeout> | undefined;
	let seq = 0;
	function queuePreview() {
		clearTimeout(timer);
		timer = setTimeout(runPreview, 600);
	}
	async function runPreview() {
		if (fieldError(form.body)) return;
		const n = ++seq;
		try {
			const r = await call<{ pages: number; images: string[] }>('POST', '/api/v1/letters/preview', { sample: true, template: { ...form, name: form.name || 'Preview' }, templateId: editing?.id });
			if (n === seq) {
				preview = r;
				previewErr = '';
			}
		} catch (e) {
			if (n === seq) previewErr = (e as Error).message;
		}
	}

	function insert(text: string) {
		if (!area) return;
		const s = area.selectionStart ?? form.body.length;
		const e = area.selectionEnd ?? s;
		form.body = form.body.slice(0, s) + text + form.body.slice(e);
		queuePreview();
		queueMicrotask(() => {
			area?.focus();
			area?.setSelectionRange(s + text.length, s + text.length);
		});
	}
	function bold() {
		if (!area) return;
		const { selectionStart: s, selectionEnd: e } = area;
		form.body = form.body.slice(0, s) + '**' + form.body.slice(s, e) + '**' + form.body.slice(e);
		queuePreview();
		queueMicrotask(() => area?.setSelectionRange(s + 2, e + 2));
	}

	async function save(e: SubmitEvent) {
		e.preventDefault();
		if (bodyErr) return;
		err = '';
		busy = true;
		try {
			const t = editing ? await call<Tpl>('PATCH', `/api/v1/letters/templates/${editing.id}`, form) : await call<Tpl>('POST', '/api/v1/letters/templates', form);
			msg = `Saved "${t.name}".`;
			await invalidateAll();
			editing = data.templates.find((x) => x.id === t.id) ?? t;
			adding = false;
			history = null;
		} catch (x) {
			err = (x as Error).message;
		} finally {
			busy = false;
		}
	}
	async function remove() {
		if (!editing || !confirm(`Delete the template "${editing.name}"? Letters already sent keep their wording in the log.`)) return;
		err = '';
		try {
			await call('DELETE', `/api/v1/letters/templates/${editing.id}`);
			msg = `Deleted "${editing.name}".`;
			close();
			await invalidateAll();
		} catch (x) {
			err = (x as Error).message;
		}
	}
	async function upload(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const file = input.files?.[0];
		if (!file || !editing) return;
		err = '';
		const fd = new FormData();
		fd.set('file', file);
		try {
			const t = await call<Tpl>('POST', `/api/v1/letters/templates/${editing.id}/signature`, fd);
			editing = t;
			msg = 'The signature picture was saved.';
			await invalidateAll();
			queuePreview();
		} catch (x) {
			err = (x as Error).message;
		} finally {
			input.value = '';
		}
	}
	async function removeSignature() {
		if (!editing) return;
		try {
			editing = await call<Tpl>('DELETE', `/api/v1/letters/templates/${editing.id}/signature`);
			await invalidateAll();
			queuePreview();
		} catch (x) {
			err = (x as Error).message;
		}
	}
	async function showHistory() {
		if (!editing) return;
		history = await call('GET', `/api/v1/letters/templates/${editing.id}/history`);
	}
	async function setWindow(on: boolean) {
		err = '';
		try {
			await call('PUT', '/api/v1/letters/settings', { windowEnvelope: on });
			msg = on ? 'Addresses print for a #10 window envelope.' : 'Addresses print as an ordinary letter.';
			await invalidateAll();
			queuePreview();
		} catch (x) {
			err = (x as Error).message;
		}
	}
	const KIND_NOTE: Record<string, string> = { first_visit: 'Starting template', missed_you: 'Starting template', invited: 'Starting template', plain: 'Always there' };
</script>

<svelte:head><title>Letters · Settings · MannaScript</title></svelte:head>
<LeaveGuard />

{#if msg}<p class="alert ok" role="status">{msg}</p>{/if}
{#if err && !editing && !adding}<p class="alert error" role="alert">{err}</p>{/if}

<Section title="Envelopes" icon="mail" tint="nv">
	<label class="checkbox"><input type="checkbox" checked={data.settings.windowEnvelope} onchange={(e) => setWindow((e.currentTarget as HTMLInputElement).checked)} /> <span><strong>Print the address for a #10 window envelope</strong><br /><span class="small muted">Fold the letter in thirds and the name and address show through the window. Off, the address prints as in an ordinary letter (use labels for the envelopes).</span></span></label>
</Section>

<Section title="Templates" subtitle="Plain text with merge fields, printed on the church letterhead" icon="doc" tint="gn">
	{#snippet actions()}<button class="btn small primary" type="button" onclick={() => open(null)}>Add a template</button>{/snippet}
	<ul class="tpls">
		{#each data.templates as t (t.id)}
			<li>
				<button class="tplbtn" type="button" aria-pressed={editing?.id === t.id} onclick={() => open(t)}>
					<span class="nm">{t.name}</span>
					<span class="small muted">{KIND_NOTE[t.kind ?? ''] ?? 'The church’s own'}{t.allowEmail ? ' · can be emailed' : ''} · version {t.version}</span>
				</button>
			</li>
		{/each}
	</ul>
</Section>

{#if editing || adding}
	<section class="editor" aria-label="Edit template">
		<form onsubmit={save} data-guard class="left">
			<h2 class="h">{editing ? `Edit "${editing.name}"` : 'New template'}</h2>
			{#if err}<p class="alert error" role="alert">{err}</p>{/if}
			<div class="field"><label for="lt-name">Name</label><input id="lt-name" bind:value={form.name} required maxlength="80" /></div>
			<div class="field">
				<div class="spread toolbar">
					<label for="lt-body">Letter</label>
					<span class="row tools">
						<button class="btn small" type="button" onclick={bold}><strong>B</strong><span class="sr-only">old</span></button>
						<label class="sr-only" for="lt-field">Insert a field</label>
						<select id="lt-field" bind:value={fieldPick} onchange={() => { if (fieldPick) insert(`{${fieldPick}}`); fieldPick = ''; }}>
							<option value="">Insert a field…</option>
							{#each MERGE_FIELDS as f (f.key)}<option value={f.key}>{f.label}</option>{/each}
						</select>
					</span>
				</div>
				<textarea id="lt-body" bind:this={area} bind:value={form.body} rows="16" oninput={queuePreview} aria-invalid={bodyErr ? 'true' : undefined} aria-describedby="lt-body-h"></textarea>
				{#if bodyErr}<span class="err" id="lt-body-h" role="alert" data-testid="field-error">{bodyErr}</span>{:else}<span class="hint" id="lt-body-h">The greeting ("Dear Caleb and Martha,") comes first on its own. A blank line starts a new paragraph; **two asterisks** around words make them bold. {'{note}'} is the personal note typed when a letter is made.</span>{/if}
				{#if long}<span class="hint warnline">This is getting long for one page. The preview shows where it breaks.</span>{/if}
			</div>
			<div class="form-grid">
				<div class="field"><label for="lt-closing">Closing</label><input id="lt-closing" bind:value={form.closing} oninput={queuePreview} maxlength="80" /></div>
				<div class="field"><label for="lt-sname">Signed by</label><input id="lt-sname" bind:value={form.signatureName} oninput={queuePreview} placeholder={data.pastorName || 'Pastor’s name'} aria-describedby="lt-sname-h" /><span class="hint" id="lt-sname-h">Blank uses the pastor’s name from Church details.</span></div>
				<div class="field"><label for="lt-stitle">Title</label><input id="lt-stitle" bind:value={form.signatureTitle} oninput={queuePreview} placeholder="Pastor" /></div>
			</div>
			{#if editing}
				<div class="field">
					<span class="lbl">Signature picture</span>
					<div class="row">
						<label class="btn small" for="lt-sig">{editing.hasSignature ? 'Replace the picture' : 'Upload a PNG'}</label>
						<input id="lt-sig" class="sr-only" type="file" accept="image/png" onchange={upload} />
						{#if editing.hasSignature}<button class="btn small" type="button" onclick={removeSignature}>Remove the picture</button>{/if}
					</div>
					<span class="hint">A scan of the signature on white or a clear background. It is shown only on letters.</span>
				</div>
			{/if}
			<label class="checkbox"><input type="checkbox" bind:checked={form.allowEmail} /> <span>Can also be emailed (the letter goes as text, with the PDF attached)</span></label>
			<div class="row foot">
				{#if editing?.deletable}<button class="btn danger" type="button" onclick={remove}>Delete</button>{/if}
				{#if editing}<button class="btn" type="button" onclick={showHistory}>History</button>{/if}
				<button class="btn" type="button" onclick={close}>Close</button>
				<button class="btn primary" type="submit" disabled={busy || Boolean(bodyErr)}>Save</button>
			</div>
			{#if history}
				<div class="history">
					<p class="lbl">Versions</p>
					<ul>{#each history as h (h.version)}<li>Version {h.version}: "{h.name}", {fmtDateTime(h.createdAt)}{h.createdByName ? ` by ${h.createdByName}` : ''}</li>{/each}</ul>
					<p class="small muted">Each letter in the log keeps the version it was made with, so it can be printed again exactly.</p>
				</div>
			{/if}
		</form>
		<div class="right" aria-live="polite">
			<p class="lbl">Preview, with a sample family</p>
			{#if previewErr}<p class="small err">{previewErr}</p>{/if}
			{#if preview}
				{#if preview.pages > 1}<p class="alert warn" data-testid="template-pages">This runs to {preview.pages} pages with the sample note.</p>{/if}
				{#each preview.images as src, i (i)}<img class="page" {src} alt="Page {i + 1} of the sample letter" />{/each}
			{:else}<div class="page blank" aria-hidden="true"></div>{/if}
		</div>
	</section>
{/if}

<style>
	.tpls { list-style: none; margin: 0; padding: 0; display: grid; grid-template-columns: repeat(auto-fill, minmax(15rem, 1fr)); gap: .625rem; }
	.tplbtn { width: 100%; text-align: left; display: flex; flex-direction: column; gap: .25rem; padding: .875rem 1rem; border-radius: 1rem; border: 1.5px solid var(--fb); background: var(--sf); color: var(--tx); font: inherit; cursor: pointer; }
	.tplbtn[aria-pressed='true'], .tplbtn:hover { border-color: var(--pr); background: var(--nvb); }
	.nm { font-weight: 800; font-size: 1.0625rem; }
	.editor { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 1.5rem; margin-top: 1rem; }
	@media (max-width: 900px) { .editor { grid-template-columns: 1fr; } }
	.left { display: flex; flex-direction: column; gap: 1rem; background: var(--sf); border-radius: var(--r-card); padding: 1.25rem; }
	.h { margin: 0; font-size: 1.25rem; }
	.toolbar { align-items: flex-end; }
	.tools { gap: .5rem; }
	.tools select { min-height: 2.25rem; }
	textarea { font-family: inherit; }
	.err { color: var(--rk); font-weight: 600; }
	.warnline { color: var(--wn); }
	.right .page { width: 100%; background: #fff; border: 1px solid var(--ln); border-radius: .5rem; display: block; margin-bottom: .75rem; }
	.right .blank { aspect-ratio: 8.5 / 11; }
	.history ul { margin: .25rem 0; padding-left: 1.25rem; }
</style>
