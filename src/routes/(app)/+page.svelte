<script lang="ts">
	let { data } = $props();
</script>

<svelte:head><title>Dashboard · MannaScript</title></svelte:head>
<div class="page-head">
	<h1>Welcome, {data.me.name.split(' ')[0]}</h1>
	<p>{data.church.name}</p>
</div>
