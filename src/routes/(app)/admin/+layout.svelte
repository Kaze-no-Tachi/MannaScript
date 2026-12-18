<script lang="ts">
	import { page } from '$app/state';
	let { data, children } = $props();
	let tabs = $derived(
		[
			['/admin/users', 'Users', data.adminCan.users],
			['/admin/roles', 'Roles', data.adminCan.users],
			['/admin/church', 'Settings', data.adminCan.settings],
			['/admin/fields', 'Custom fields', data.adminCan.settings],
			['/admin/backups', 'Backups', data.adminCan.settings],
			['/admin/audit', 'Audit log', data.adminCan.audit]
		].filter((t) => t[2]) as [string, string, boolean][]
	);
</script>

<div class="page-head"><h1>Administration</h1></div>
<nav aria-label="Administration" class="row" style="gap: 8px">
	{#each tabs as [href, label]}<a class="pill" {href} aria-current={page.url.pathname.startsWith(href) ? 'true' : undefined}>{label}</a>{/each}
</nav>
{@render children()}
