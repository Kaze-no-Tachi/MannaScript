<script lang="ts">
	/** The pass pages' frame: the church's logo and name, whose phone this is, and nothing else. */
	let { data, children } = $props();
</script>

<svelte:head>
	<meta name="robots" content="noindex, nofollow" />
	<meta name="referrer" content="no-referrer" />
	<meta name="apple-mobile-web-app-capable" content="yes" />
	<meta name="mobile-web-app-capable" content="yes" />
	<meta name="apple-mobile-web-app-title" content="Church pass" />
</svelte:head>

<div class="passapp">
	<header class="passhead">
		{#if data.church.logo}<img src={data.church.logo} alt="" width="40" height="40" />{/if}
		<div>
			<div class="church">{data.church.name}</div>
			{#if data.who}<div class="who" data-testid="pass-who">{data.who}. <span class="muted">Not you? Tell the church office.</span></div>{/if}
		</div>
	</header>
	<main>{@render children()}</main>
</div>

<style>
	.passapp { max-width: 40rem; margin: 0 auto; padding: 1rem 1rem 3rem; }
	.passhead { display: flex; align-items: center; gap: .75rem; padding-bottom: .875rem; margin-bottom: 1rem; border-bottom: 1px solid var(--ln); }
	.passhead img { width: 40px; height: 40px; object-fit: contain; }
	.church { font-weight: 700; font-size: 1.0625rem; }
	.who { font-size: .9375rem; }
	main :global(h1) { font-size: 1.5rem; margin: 0 0 .5rem; }
	main :global(.btn.big) { min-height: 56px; font-size: 1.125rem; width: 100%; justify-content: center; }
	main :global(.field input) { min-height: 48px; font-size: 1rem; }
</style>
