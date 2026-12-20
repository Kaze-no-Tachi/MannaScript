<script lang="ts">
	import MyClass from '#lib/components/MyClass.svelte';
	let { data } = $props();
</script>

<svelte:head><title>{data.cls.name}</title></svelte:head>

<p class="small"><a href="/pass">Your pass</a></p>
<h1>{data.cls.name}</h1>
{#if !data.window.open || !data.roll}
	<p class="alert info" role="status" data-testid="pass-window">{data.window.message}</p>
{:else}
	<p class="muted">Tap each one who is here, add any visitors, then send the report.</p>
	<MyClass classes={data.classes} roll={data.roll} api="/pass/class" minDate={data.minDate} maxDate={data.maxDate} canAssign={false} classUrl={(id) => `/pass/class/${id}`} />
{/if}
