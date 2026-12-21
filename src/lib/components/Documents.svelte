<script lang="ts">
	/**
	 * The Documents section on a person or household page (documents.md): the files kept here, newest
	 * first and sortable, each opened or downloaded through MannaScript (every open is audited), and Add
	 * a document (several files at once; the camera on a phone). Every rule is enforced on the server.
	 */
	import Section from './Section.svelte';
	import Modal from './Modal.svelte';
	import Icon from './Icon.svelte';
	import SortTh from './SortTh.svelte';
	import SortBar from './SortBar.svelte';
	import { TableSort } from '#lib/tableSort.svelte';
	import { call } from '#lib/api';
	import { fmtDate } from '#lib/format';
	import { ACCEPT, MAX_DOCUMENT_BYTES, SOURCE_LABEL, VISIBILITY_HINT, VISIBILITY_LABEL, fmtBytes, titleFromFileName, type Visibility } from '#lib/documents';

	export interface DocumentRow {
		id: string;
		personId: string | null;
		householdId: string | null;
		title: string;
		category: string;
		fileName: string;
		contentType: string;
		size: number;
		source: 'upload' | 'letter' | 'letter_of_transfer';
		visibility: Visibility;
		by: string | null;
		at: string | Date;
	}

	let {
		documents,
		personId = null,
		householdId = null,
		canEdit = false,
		categories = [],
		visibilities = [],
		onchange
	}: {
		documents: DocumentRow[];
		/** The page's person or household: where new documents go. */
		personId?: string | null;
		householdId?: string | null;
		canEdit?: boolean;
		categories?: string[];
		/** The visibilities this user may give (their own). */
		visibilities?: Visibility[];
		onchange?: () => void | Promise<void>;
	} = $props();

	const day = (d: string | Date) => (typeof d === 'string' ? d : d.toISOString()).slice(0, 10);
	const sort = new TableSort<DocumentRow>(
		'documents',
		{
			title: { label: 'Title', type: 'text', get: (d) => d.title },
			category: { label: 'Category', type: 'text', get: (d) => d.category },
			date: { label: 'Date', type: 'date', get: (d) => day(d.at) },
			size: { label: 'Size', type: 'number', get: (d) => d.size },
			by: { label: 'Added by', type: 'name', get: (d) => d.by ?? '' }
		},
		{ defaultKey: 'date', defaultDir: 'desc', param: 'docs' }
	);
	const fromHousehold = (d: DocumentRow) => Boolean(personId && d.householdId && !d.personId);

	// Add a document ---------------------------------------------------------
	let adding = $state(false);
	let picked = $state<{ file: File; title: string; error: string; done: boolean }[]>([]);
	let category = $state('');
	let visibility = $state<Visibility>('people');
	let error = $state('');
	let busy = $state(false);
	let over = $state(false);
	let fileInput: HTMLInputElement | undefined = $state();
	let cameraInput: HTMLInputElement | undefined = $state();

	function startAdd() {
		picked = [];
		category = categories[0] ?? 'Other';
		visibility = visibilities[0] ?? 'people';
		error = '';
		adding = true;
	}
	function addFiles(list: FileList | File[] | null | undefined) {
		for (const file of list ?? []) {
			const tooBig = file.size > MAX_DOCUMENT_BYTES;
			picked.push({ file, title: titleFromFileName(file.name), error: tooBig ? 'Too large: the limit is 20 MB a file.' : '', done: false });
		}
	}
	function drop(e: DragEvent) {
		e.preventDefault();
		over = false;
		addFiles(e.dataTransfer?.files);
	}
	async function save(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		const todo = picked.filter((p) => !p.done && !p.error.startsWith('Too large'));
		if (!todo.length) {
			error = 'Choose a file to add.';
			return;
		}
		busy = true;
		const url = personId ? `/api/v1/people/${personId}/documents` : `/api/v1/households/${householdId}/documents`;
		for (const p of todo) {
			const fd = new FormData();
			fd.set('file', p.file, p.file.name);
			fd.set('title', p.title);
			fd.set('category', category);
			fd.set('visibility', visibility);
			try {
				await call('POST', url, fd);
				p.done = true;
				p.error = '';
			} catch (err) {
				p.error = (err as Error).message;
			}
		}
		busy = false;
		await onchange?.();
		if (picked.every((p) => p.done)) adding = false;
		else error = 'Some files were not added. See the message beside each.';
	}

	// Delete -------------------------------------------------------------------
	let deleting = $state<DocumentRow | null>(null);
	let reason = $state('');
	async function remove(e: SubmitEvent) {
		e.preventDefault();
		if (!deleting) return;
		error = '';
		busy = true;
		try {
			await call('DELETE', `/api/v1/documents/${deleting.id}`, { reason });
			deleting = null;
			await onchange?.();
		} catch (err) {
			error = (err as Error).message;
		} finally {
			busy = false;
		}
	}
</script>

<Section title="Documents" subtitle={documents.length ? `${documents.length} kept here` : undefined} icon="doc" tint="nv" id="documents" data-panel="documents">
	{#snippet actions()}{#if canEdit && visibilities.length}<button class="btn small" type="button" onclick={startAdd}><Icon name="upload" size={18} />Add a document</button>{/if}{/snippet}
	{#if documents.length}
		<SortBar {sort} stacked />
		<table class="t compact docs" aria-label="Documents">
			<thead><tr><SortTh {sort} key="title">Title</SortTh><SortTh {sort} key="category">Category</SortTh><SortTh {sort} key="date">Date</SortTh><SortTh {sort} key="size" class="num">Size</SortTh><SortTh {sort} key="by">Added by</SortTh><th><span class="sr-only">Actions</span></th></tr></thead>
			<tbody>
				{#each sort.rows(documents) as d (d.id)}
					<tr data-testid="document-row">
						<td data-label="Title">
							<a href="/api/v1/documents/{d.id}/file" target="_blank" rel="noopener">{d.title}</a>
							<div class="sub">
								{#if d.visibility !== 'people'}<span class="chip neutral">{VISIBILITY_LABEL[d.visibility]}</span>{/if}
								{#if d.source !== 'upload'}<span class="chip neutral">{SOURCE_LABEL[d.source]}</span>{/if}
								{#if fromHousehold(d)}<span class="chip neutral">Household</span>{/if}
							</div>
						</td>
						<td data-label="Category">{d.category}</td>
						<td data-label="Date">{fmtDate(day(d.at))}</td>
						<td data-label="Size" class="num">{fmtBytes(d.size)}</td>
						<td data-label="Added by">{d.by ?? ''}</td>
						<td class="acts">
							<a class="btn small" href="/api/v1/documents/{d.id}/file?download=1" aria-label="Download {d.title}">Download</a>
							{#if canEdit && visibilities.includes(d.visibility)}<button class="btn small" type="button" aria-label="Delete {d.title}" onclick={() => { deleting = d; reason = ''; error = ''; }}><Icon name="trash" size={16} /></button>{/if}
						</td>
					</tr>
				{/each}
			</tbody>
		</table>
	{:else}
		<p class="muted">No documents yet.</p>
	{/if}
</Section>

<Modal bind:open={adding} icon="upload" tint="nv" title="Add a document" subtitle="PDF, JPEG, PNG or HEIC, up to 20 MB each">
	<form class="stack" onsubmit={save}>
		<div
			class="drop"
			class:over
			role="region"
			aria-label="Drop files here"
			ondragover={(e) => { e.preventDefault(); over = true; }}
			ondragleave={() => (over = false)}
			ondrop={drop}
		>
			<p>Drop files here, or</p>
			<div class="row" style="gap: .5rem; justify-content: center; flex-wrap: wrap">
				<button class="btn" type="button" onclick={() => fileInput?.click()}>Choose a file</button>
				<button class="btn camera" type="button" onclick={() => cameraInput?.click()}>Take a photo</button>
			</div>
			<input bind:this={fileInput} class="sr-only" type="file" multiple accept={ACCEPT} aria-label="Choose files" data-testid="document-file" onchange={(e) => { addFiles(e.currentTarget.files); e.currentTarget.value = ''; }} />
			<input bind:this={cameraInput} class="sr-only" type="file" accept="image/*" capture="environment" aria-label="Take a photo" tabindex="-1" onchange={(e) => { addFiles(e.currentTarget.files); e.currentTarget.value = ''; }} />
			<p class="small muted warn">Don't upload ID cards, Social Security numbers or bank details.</p>
		</div>

		{#each picked as p, i (i)}
			<div class="field picked" data-testid="picked-file">
				<label for="doc-title-{i}">Title <span class="small muted">({p.file.name}, {fmtBytes(p.file.size)})</span></label>
				<div class="row" style="gap: .5rem">
					<input id="doc-title-{i}" bind:value={p.title} maxlength="200" required disabled={p.done} />
					<button class="btn small" type="button" aria-label="Remove {p.file.name}" onclick={() => picked.splice(i, 1)} disabled={busy}>Remove</button>
				</div>
				{#if p.done}<p class="small ok">Added.</p>{/if}
				{#if p.error}<p class="small error" role="alert">{p.error}</p>{/if}
			</div>
		{/each}

		<div class="field">
			<label for="doc-category">Category</label>
			<select id="doc-category" bind:value={category}>
				{#each categories as c (c)}<option value={c}>{c}</option>{/each}
			</select>
		</div>
		{#if visibilities.length > 1}
			<fieldset class="field">
				<legend>Who can open it</legend>
				{#each visibilities as v (v)}
					<label class="radio"><input type="radio" name="visibility" value={v} bind:group={visibility} /> {VISIBILITY_LABEL[v]} <span class="small muted">{VISIBILITY_HINT[v]}</span></label>
				{/each}
			</fieldset>
		{/if}
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<div class="row end">
			<button class="btn" type="button" data-close>Cancel</button>
			<button class="btn primary" type="submit" disabled={busy || !picked.length}>{busy ? 'Adding…' : picked.length > 1 ? `Add ${picked.length} documents` : 'Add the document'}</button>
		</div>
	</form>
</Modal>

<Modal open={deleting !== null} onclose={() => (deleting = null)} icon="trash" tint="rk" title="Delete this document?" subtitle={deleting?.title ?? ''}>
	<form class="stack" onsubmit={remove}>
		<p>It leaves this page now. The file is kept for 30 days, then removed for good.</p>
		<div class="field">
			<label for="doc-reason">Why is it being deleted?</label>
			<input id="doc-reason" bind:value={reason} required maxlength="500" />
		</div>
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<div class="row end">
			<button class="btn" type="button" data-close>Cancel</button>
			<button class="btn danger" type="submit" disabled={busy}>Delete</button>
		</div>
	</form>
</Modal>

<style>
	.docs .acts { white-space: nowrap; text-align: right; }
	.docs .sub { display: flex; gap: 4px; flex-wrap: wrap; margin-top: 2px; }
	.docs .sub:empty { display: none; }
	.drop { border: 2px dashed var(--ln); border-radius: 12px; padding: 1.25rem; text-align: center; }
	.drop.over { border-color: var(--nv, currentColor); background: var(--sf2, transparent); }
	.drop p { margin: 0 0 .5rem; }
	.drop .warn { margin: .75rem 0 0; }
	/* The camera button only on a phone or tablet. */
	.camera { display: none; }
	@media (pointer: coarse) { .camera { display: inline-flex; } }
	.radio { display: flex; gap: .5rem; align-items: baseline; font-weight: normal; }
	.ok { color: var(--gn, inherit); margin: 4px 0 0; }
	.error { margin: 4px 0 0; }
</style>
