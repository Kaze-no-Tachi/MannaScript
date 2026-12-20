<script lang="ts">
	import MyClass from '#lib/components/MyClass.svelte';
	let { data } = $props();
</script>

<svelte:head><title>{data.roll ? `${data.roll.class.name} · ` : ''}My class · MannaScript</title></svelte:head>
<div class="page-head">
	<h1>{data.roll ? data.roll.class.name : 'My class'}</h1>
	<p>Tap each one who is here, add any visitors, then send the report.</p>
</div>
{#if data.roll}
	<MyClass classes={data.classes} roll={data.roll} minDate={data.minDate} maxDate={data.maxDate} />
{:else}
	<p class="alert info">You are not a teacher or helper of a Sunday school class yet. The Sunday school superintendent adds teachers on the class's page.</p>
{/if}
