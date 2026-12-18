<script lang="ts">
	import { STATUS_LABEL, STATUS_TONE } from '$lib/churchbook';
	let { status }: { status: string } = $props();
</script>

<span class="chip {STATUS_TONE[status] ?? 'neutral'}">{STATUS_LABEL[status] ?? status}</span>
