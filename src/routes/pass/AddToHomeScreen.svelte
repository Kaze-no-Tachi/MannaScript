<script lang="ts">
	/** Steps to put the pass on the home screen, for iPhone and Android. */
	let { open = false }: { open?: boolean } = $props();
</script>

<details class="home-steps" {open}>
	<summary>Add this page to your home screen</summary>
	<div class="steps">
		<div>
			<strong>iPhone or iPad (Safari)</strong>
			<ol><li>Tap the Share button (the square with an arrow).</li><li>Tap Add to Home Screen.</li><li>Tap Add.</li></ol>
		</div>
		<div>
			<strong>Android (Chrome)</strong>
			<ol><li>Tap the menu (three dots).</li><li>Tap Add to Home screen, or Install app.</li><li>Tap Add.</li></ol>
		</div>
		<p class="small muted">Then open your pass from the home screen. This phone stays set up until the church office stops it or it goes a year without use.</p>
	</div>
</details>

<style>
	.home-steps { margin-top: 1.25rem; border: 1px solid var(--ln); border-radius: .75rem; padding: .75rem 1rem; background: var(--sf); }
	summary { font-weight: 600; cursor: pointer; min-height: 32px; }
	.steps { display: grid; gap: .75rem; margin-top: .5rem; }
	ol { margin: .25rem 0 0; padding-left: 1.25rem; }
</style>
