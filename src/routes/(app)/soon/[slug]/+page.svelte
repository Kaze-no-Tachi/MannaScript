<script lang="ts">
	/** A planned feature: its name, "Coming soon", and what it will do. Nothing to fill in. */
	import Icon from '#lib/components/Icon.svelte';
	let { data } = $props();
</script>

<svelte:head><title>{data.item.label} · MannaScript</title></svelte:head>
<div class="card soon" data-testid="soon-page">
	<span class="tile-icon tint-nv"><Icon name={data.item.icon} /></span>
	<div>
		<h1>{data.item.label}</h1>
		<p class="when">Coming soon</p>
		<p>{data.item.summary}</p>
		<p><a href="/">Back to the dashboard</a></p>
	</div>
</div>

<style>
	.soon { display: flex; gap: 1rem; align-items: flex-start; max-width: 44rem; }
	h1 { margin: 0; font-size: 1.75rem; }
	.when { margin: .25rem 0 1rem; color: var(--mu); font-weight: 700; }
</style>
