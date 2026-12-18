<script lang="ts">
	/** Administrators on a public install where each account decides on two-factor: explain the risk, offer the switch. */
	import { invalidateAll } from '$app/navigation';
	import { call } from '$lib/api';
	import Icon from './Icon.svelte';
	let busy = $state(false);
	let err = $state('');
	async function switchPolicy() {
		busy = true;
		err = '';
		try {
			await call('PATCH', '/api/v1/settings/security', { twoFactorPolicy: 'giving_roles' });
			await invalidateAll();
		} catch (e) {
			err = (e as Error).message;
		} finally {
			busy = false;
		}
	}
</script>

<div class="alert warn risk" role="region" aria-label="Two-factor sign-in warning">
	<div class="row" style="gap: .6rem; align-items: flex-start">
		<Icon name="shield" size={22} />
		<div>
			<strong>This church book is on the open internet, and two-factor sign-in is optional for everyone.</strong>
			<p>Anyone in the world can reach the sign-in page. A stolen or guessed password would open giving records, addresses and the church book. Requiring a 6-digit code from a phone app for everyone who can see giving stops that.</p>
			{#if err}<p role="alert">{err}</p>{/if}
			<button class="btn primary" type="button" onclick={switchPolicy} disabled={busy}>Require two-factor for giving roles</button>
		</div>
	</div>
</div>

<style>
	.risk { margin-bottom: 1.25rem; }
	.risk p { margin: .35rem 0 .75rem; }
</style>
