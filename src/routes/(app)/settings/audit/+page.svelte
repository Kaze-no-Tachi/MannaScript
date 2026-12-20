<script lang="ts">
	import { goto } from '$app/navigation';
	import AuditTable from '#lib/components/AuditTable.svelte';
	import { page } from '$app/state';
	let { data } = $props();
	/** The next page of a sorted log: by offset, keeping the sort. */
	function more() {
		const u = new URL(page.url.href);
		u.searchParams.set('offset', String(data.offset + 100));
		return u.pathname + u.search;
	}
	const kinds = ['', 'session', 'person', 'household', 'membership_event', 'spiritual_record', 'relationship', 'user', 'role', 'import:people', 'import:giving', 'export', 'backup', 'pdf', 'setting'];
</script>

<svelte:head><title>Audit log · MannaScript</title></svelte:head>
<p class="muted">Every change, sign-in, export, import and backup. Nobody can edit or delete these rows. Giving and pastoral entries show only to roles with those permissions.</p>
<div class="row">
	<label for="ent" style="font-weight: 600">Show</label>
	<select id="ent" style="max-width: 240px" value={data.entity} onchange={(e) => goto('/settings/audit' + ((e.target as HTMLSelectElement).value ? '?entity=' + (e.target as HTMLSelectElement).value : ''))}>
		{#each kinds as k}<option value={k}>{k ? k.replaceAll('_', ' ') : 'Everything'}</option>{/each}
	</select>
</div>
<AuditTable rows={data.rows} showEntity server />
{#if data.rows.length === 100}
	{#if data.sorted}<a class="btn" href={more()}>More entries</a>
	{:else}<a class="btn" href="/settings/audit?before={data.rows.at(-1)?.id}{data.entity ? '&entity=' + data.entity : ''}">Older entries</a>{/if}
{/if}
