<script lang="ts">
	import SortTh from '#lib/components/SortTh.svelte';
	import SortBar from '#lib/components/SortBar.svelte';
	import { TableSort } from '#lib/tableSort.svelte';
	import { invalidateAll } from '$app/navigation';
	import Modal from '#lib/components/Modal.svelte';
	import { call } from '#lib/api';
	let { data } = $props();
	const sort = new TableSort<(typeof data.roles)[number]>(
		'roles',
		{
			name: { label: 'Role', type: 'text', get: (x) => x.name },
			can: { label: 'Can (number of permissions)', type: 'number', get: (x) => x.permissions.length },
			idle: { label: 'Idle sign-out', type: 'number', get: (x) => x.idleTimeoutMinutes },
			users: { label: 'Users', type: 'number', get: (x) => x.users }
		}
	);
	let open = $state(false);
	let editing = $state<(typeof data.roles)[number] | null>(null);
	let error = $state('');
	function start(r: (typeof data.roles)[number] | null) {
		editing = r;
		error = '';
		open = true;
	}
	async function save(e: SubmitEvent) {
		e.preventDefault();
		error = '';
		const fd = new FormData(e.currentTarget as HTMLFormElement);
		try {
			if (editing) await call('PATCH', `/api/v1/roles/${editing.id}`, { name: String(fd.get('name')), permissions: fd.getAll('perm').map(String), idleTimeoutMinutes: Number(fd.get('idle')) });
			else await call('POST', '/api/v1/roles', { name: String(fd.get('name')), cloneFrom: String(fd.get('clone')) });
			open = false;
			await invalidateAll();
		} catch (err) {
			error = (err as Error).message;
		}
	}
	async function remove(r: (typeof data.roles)[number]) {
		if (!confirm(`Delete the role ${r.name}?`)) return;
		try {
			await call('DELETE', `/api/v1/roles/${r.id}`);
			await invalidateAll();
		} catch (err) {
			alert((err as Error).message);
		}
	}
</script>

<svelte:head><title>Roles · MannaScript</title></svelte:head>
<div class="row" style="justify-content: space-between">
	<p class="muted">Built-in roles follow the access table in the product plan and cannot be changed. Copy one to make a custom role.</p>
	<button class="btn primary" type="button" onclick={() => start(null)}>New custom role</button>
</div>
<SortBar sort={sort} />
<div class="table-wrap">
	<table class="t">
		<thead><tr><SortTh sort={sort} key="name">Role</SortTh><SortTh sort={sort} key="can">Can</SortTh><SortTh sort={sort} key="idle">Idle sign-out</SortTh><SortTh sort={sort} key="users">Users</SortTh><th scope="col"><span class="sr-only">Actions</span></th></tr></thead>
		<tbody>
			{#each sort.rows(data.roles) as r (r.id)}
				<tr>
					<th scope="row">{r.name}{#if r.builtin} <span class="chip neutral">Built-in</span>{/if}<div class="sub">{r.description}</div></th>
					<td class="small">{r.permissions.join(', ')}</td>
					<td>{r.idleTimeoutMinutes} min</td>
					<td>{r.users}</td>
					<td>{#if !r.builtin}<div class="row" style="gap: 12px"><button class="linkbtn" type="button" onclick={() => start(r)}>Edit</button><button class="linkbtn" type="button" onclick={() => remove(r)}>Delete</button></div>{/if}</td>
				</tr>
			{/each}
		</tbody>
	</table>
</div>

<Modal icon="key" tint="gy" bind:open title={editing ? `Edit ${editing.name}` : 'New custom role'}>
	<form onsubmit={save}>
		{#if error}<p class="alert error" role="alert">{error}</p>{/if}
		<div class="field"><label for="rn">Name</label><input id="rn" name="name" required value={editing?.name ?? ''} /></div>
		{#if editing}
			<fieldset>
				<legend>Permissions</legend>
				<div class="stack" style="gap: 6px">
					{#each Object.entries(data.permissions) as [k, label]}<label class="checkbox"><input type="checkbox" name="perm" value={k} checked={editing.permissions.includes(k)} /> <span><strong>{k}</strong>: {label}</span></label>{/each}
				</div>
			</fieldset>
			<div class="field" style="max-width: 220px"><label for="idle">Idle sign-out (minutes)</label><input id="idle" name="idle" type="number" min="5" value={editing.idleTimeoutMinutes} /><span class="hint">Roles with giving are capped at 30.</span></div>
		{:else}
			<div class="field"><label for="clone">Start from</label><select id="clone" name="clone">{#each data.roles.filter((r) => r.builtin) as r}<option value={r.key}>{r.name}</option>{/each}</select></div>
		{/if}
		<button class="btn primary" type="submit">Save</button>
	</form>
</Modal>
