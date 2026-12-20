<script lang="ts">
	import SortTh from '#lib/components/SortTh.svelte';
	import SortBar from '#lib/components/SortBar.svelte';
	import { TableSort } from '#lib/tableSort.svelte';
	import { invalidateAll } from '$app/navigation';
	import Modal from '#lib/components/Modal.svelte';
	import { call } from '#lib/api';
	let { data } = $props();
	const sort = new TableSort<(typeof data.funds)[number]>(
		'funds',
		{
			name: { label: 'Fund', type: 'text', get: (x) => x.name },
			code: { label: 'Code', type: 'text', get: (x) => x.code },
			deductible: { label: 'Deductible', type: 'text', get: (x) => x.deductible ? 'Deductible' : 'Not deductible' },
			status: { label: 'Status', type: 'text', get: (x) => x.active ? 'Active' : 'Inactive' }
		}
	);
	let editing = $state<Record<string, any> | null>(null);
	let open = $state(false);
	let error = $state('');
	function edit(f: Record<string, any> | null) {
		editing = f;
		error = '';
		open = true;
	}
	async function save(e: SubmitEvent) {
		e.preventDefault();
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		const body = { name: String(fd.get('name')), code: String(fd.get('code') ?? ''), deductible: fd.get('deductible') === 'on', active: fd.get('active') === 'on', faithPromise: fd.get('faithPromise') === 'on', sortOrder: Number(fd.get('sort') || 0) };
		try {
			if (editing) await call('PATCH', `/api/v1/funds/${editing.id}`, body);
			else await call('POST', '/api/v1/funds', body);
			open = false;
			await invalidateAll();
		} catch (err) {
			error = (err as Error).message;
		}
	}
</script>

<svelte:head><title>Funds · MannaScript</title></svelte:head>
<div class="spread page-head">
	<div><h1>Funds</h1><p>Where gifts go. Non-deductible funds (a gift for a specific person, for example) stay off statements.</p></div>
	{#if data.canEdit}<button class="btn primary" type="button" onclick={() => edit(null)}>Add fund</button>{/if}
</div>
<SortBar sort={sort} />
<div class="table-wrap">
	<table class="t">
		<thead><tr><SortTh sort={sort} key="name">Fund</SortTh><SortTh sort={sort} key="code">Code</SortTh><SortTh sort={sort} key="deductible">Deductible</SortTh><SortTh sort={sort} key="status">Status</SortTh>{#if data.canEdit}<th scope="col"><span class="sr-only">Actions</span></th>{/if}</tr></thead>
		<tbody>
			{#each sort.rows(data.funds) as f (f.id)}
				<tr>
					<th scope="row">{f.name}</th><td>{f.code ?? ''}</td>
					<td>{#if f.deductible}<span class="chip good">Deductible</span>{:else}<span class="chip neutral">Not deductible</span>{/if}{#if f.faithPromise}{' '}<span class="chip">Faith promise</span>{/if}</td>
					<td>{f.active ? 'Active' : 'Inactive'}</td>
					{#if data.canEdit}<td><button class="linkbtn" type="button" onclick={() => edit(f)}>Edit</button></td>{/if}
				</tr>
			{:else}<tr><td colspan="5" class="muted">No funds yet.</td></tr>{/each}
		</tbody>
	</table>
</div>

<Modal icon="coins" tint="nv" bind:open title={editing ? 'Edit fund' : 'Add a fund'}>
	<form onsubmit={save}>
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<div class="form-grid">
			<div class="field"><label for="fn">Name</label><input id="fn" name="name" required value={editing?.name ?? ''} /></div>
			<div class="field"><label for="fc">Code (optional)</label><input id="fc" name="code" value={editing?.code ?? ''} /></div>
			<div class="field"><label for="fs">Sort order</label><input id="fs" name="sort" type="number" value={editing?.sortOrder ?? 0} /></div>
		</div>
		<label class="checkbox"><input type="checkbox" name="deductible" checked={editing ? editing.deductible : true} /> Tax deductible (appears on statements)</label>
		<label class="checkbox"><input type="checkbox" name="active" checked={editing ? editing.active : true} /> Active</label>
		<label class="checkbox"><input type="checkbox" name="faithPromise" checked={editing ? editing.faithPromise : false} /> Faith promise fund (missions commitments are measured against it; only one fund)</label>
		<button class="btn primary" type="submit">Save</button>
	</form>
</Modal>
