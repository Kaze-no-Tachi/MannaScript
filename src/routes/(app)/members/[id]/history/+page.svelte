<script lang="ts">
	import AuditTable from '$lib/components/AuditTable.svelte';
	let { data } = $props();
</script>

<svelte:head><title>History · {data.person.firstName} {data.person.lastName}</title></svelte:head>
<a class="back" href="/members/{data.person.id}">Back to {data.person.firstName} {data.person.lastName}</a>
<div class="page-head"><h1>History</h1><p>Every change to {data.person.firstName}'s record, newest first. Church book entries are listed on their page.</p></div>
<AuditTable rows={data.rows} />
