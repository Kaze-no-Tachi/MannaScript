<script lang="ts">
	import { page } from '$app/state';
</script>

<svelte:head><title>{page.status} · MannaScript</title></svelte:head>
<div style="max-width: 560px; margin: 10vh auto; padding: 24px" class="card">
	<h1 style="font-size: 1.5rem">{page.status === 404 ? 'Not found' : page.status === 403 ? 'Not allowed' : 'Something went wrong'}</h1>
	<p style="margin-top: 10px" class="muted">{page.error?.message}</p>
	<p style="margin-top: 16px"><a href="/">Back to the dashboard</a></p>
</div>
