<script lang="ts">
	/**
	 * Leaving a page with unsaved typing in a form marked data-guard asks "Discard your changes?", with
	 * Keep editing as the default. Submitting the form clears it. Closing the tab or reloading gets the
	 * browser's own question.
	 */
	import { onMount } from 'svelte';
	import { beforeNavigate, goto } from '$app/navigation';
	let dirty = false;
	let leaving = false;
	let pending = $state<string | null>(null);
	let dlg: HTMLDialogElement | undefined = $state();
	let keepBtn: HTMLButtonElement | undefined = $state();

	onMount(() => {
		const inForm = (e: Event) => (e.target as HTMLElement | null)?.closest?.('form[data-guard]');
		const typed = (e: Event) => {
			if (inForm(e)) dirty = true;
		};
		const submitted = (e: Event) => {
			if (inForm(e)) dirty = false;
		};
		const unload = (e: BeforeUnloadEvent) => {
			if (dirty && !leaving) e.preventDefault();
		};
		document.addEventListener('input', typed, true);
		document.addEventListener('submit', submitted, true);
		window.addEventListener('beforeunload', unload);
		return () => {
			document.removeEventListener('input', typed, true);
			document.removeEventListener('submit', submitted, true);
			window.removeEventListener('beforeunload', unload);
		};
	});

	beforeNavigate((nav) => {
		if (!dirty || leaving || nav.willUnload || !nav.to) return;
		nav.cancel();
		pending = nav.to.url.pathname + nav.to.url.search + nav.to.url.hash;
		queueMicrotask(() => {
			dlg?.showModal();
			keepBtn?.focus();
		});
	});
	function keep() {
		pending = null;
		dlg?.close();
	}
	function discard() {
		const to = pending;
		leaving = true;
		dirty = false;
		dlg?.close();
		pending = null;
		if (to) goto(to).finally(() => (leaving = false));
	}
</script>

<dialog bind:this={dlg} class="leave" aria-labelledby="leave-h" onclose={() => (pending = null)}>
	<h2 id="leave-h">Discard your changes?</h2>
	<p>What you typed on this page has not been saved.</p>
	<div class="row foot"><button class="btn primary" type="button" bind:this={keepBtn} onclick={keep}>Keep editing</button><button class="btn danger" type="button" onclick={discard}>Discard</button></div>
</dialog>

<style>
	.leave { max-width: min(28rem, 94vw); padding: 1.375rem; }
	.leave h2 { margin: 0 0 .5rem; font-size: 1.25rem; }
	.leave p { margin: 0 0 1rem; }
	.foot { justify-content: flex-end; }
</style>
