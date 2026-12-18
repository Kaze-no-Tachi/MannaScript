<script lang="ts">
	/**
	 * Choose a picture, then pan and zoom it into a square, all in the browser.
	 * Only the cropped square is uploaded; the server makes the final sizes and strips metadata.
	 */
	let { onsave, saving = false }: { onsave: (blob: Blob) => void | Promise<void>; saving?: boolean } = $props();
	const VIEW = 280;
	let img: HTMLImageElement | null = $state(null);
	let zoom = $state(1);
	let x = $state(0);
	let y = $state(0);
	let canvas: HTMLCanvasElement | undefined = $state();
	let drag: { x: number; y: number; ox: number; oy: number } | null = null;
	let err = $state('');

	function base() {
		if (!img) return 1;
		return VIEW / Math.min(img.naturalWidth, img.naturalHeight);
	}
	function clamp() {
		if (!img) return;
		const s = base() * zoom;
		const w = img.naturalWidth * s;
		const h = img.naturalHeight * s;
		x = Math.min(0, Math.max(VIEW - w, x));
		y = Math.min(0, Math.max(VIEW - h, y));
	}
	function draw() {
		if (!canvas || !img) return;
		const ctx = canvas.getContext('2d')!;
		const s = base() * zoom;
		ctx.fillStyle = '#F7F8FA';
		ctx.fillRect(0, 0, VIEW, VIEW);
		ctx.drawImage(img, x, y, img.naturalWidth * s, img.naturalHeight * s);
	}
	$effect(() => {
		void zoom;
		void x;
		void y;
		void img;
		draw();
	});

	function pick(e: Event) {
		err = '';
		const file = (e.target as HTMLInputElement).files?.[0];
		if (!file) return;
		if (!file.type.startsWith('image/')) {
			err = 'That file is not a picture.';
			return;
		}
		const i = new Image();
		i.onload = () => {
			img = i;
			zoom = 1;
			const s = base();
			x = (VIEW - i.naturalWidth * s) / 2;
			y = (VIEW - i.naturalHeight * s) / 2;
		};
		i.onerror = () => (err = 'That picture could not be opened.');
		i.src = URL.createObjectURL(file);
	}
	function down(e: PointerEvent) {
		drag = { x: e.clientX, y: e.clientY, ox: x, oy: y };
		(e.target as HTMLElement).setPointerCapture(e.pointerId);
	}
	function move(e: PointerEvent) {
		if (!drag) return;
		x = drag.ox + e.clientX - drag.x;
		y = drag.oy + e.clientY - drag.y;
		clamp();
	}
	function key(e: KeyboardEvent) {
		const step = e.shiftKey ? 20 : 5;
		if (e.key === 'ArrowLeft') x += step;
		else if (e.key === 'ArrowRight') x -= step;
		else if (e.key === 'ArrowUp') y += step;
		else if (e.key === 'ArrowDown') y -= step;
		else return;
		e.preventDefault();
		clamp();
	}
	function setZoom(v: number) {
		const c = VIEW / 2;
		const ratio = v / zoom;
		x = c - (c - x) * ratio;
		y = c - (c - y) * ratio;
		zoom = v;
		clamp();
	}
	async function save() {
		if (!img) return;
		const out = document.createElement('canvas');
		out.width = out.height = 800;
		const k = 800 / VIEW;
		const s = base() * zoom * k;
		out.getContext('2d')!.drawImage(img, x * k, y * k, img.naturalWidth * s, img.naturalHeight * s);
		const blob = await new Promise<Blob | null>((r) => out.toBlob(r, 'image/jpeg', 0.9));
		if (blob) await onsave(blob);
	}
</script>

<div class="crop">
	<div class="field">
		<label for="photo-file">Choose a photo</label>
		<input id="photo-file" type="file" accept="image/*" onchange={pick} />
	</div>
	{#if err}<p class="alert error" role="alert">{err}</p>{/if}
	{#if img}
		<canvas
			bind:this={canvas}
			width={VIEW}
			height={VIEW}
			tabindex="0"
			aria-roledescription="photo crop area"
			aria-label="Crop preview. Drag, or use the arrow keys, to move the picture."
			onpointerdown={down}
			onpointermove={move}
			onpointerup={() => (drag = null)}
			onkeydown={key}
		></canvas>
		<div class="field">
			<label for="photo-zoom">Zoom</label>
			<input id="photo-zoom" type="range" min="1" max="4" step="0.05" value={zoom} oninput={(e) => setZoom(Number((e.target as HTMLInputElement).value))} />
		</div>
		<button class="btn primary" type="button" onclick={save} disabled={saving}>{saving ? 'Saving…' : 'Save photo'}</button>
	{/if}
</div>

<style>
	.crop { display: flex; flex-direction: column; gap: 12px; }
	canvas { width: 280px; height: 280px; border-radius: 12px; cursor: grab; touch-action: none; border: 1px solid var(--ms-line); }
	input[type='range'] { width: 280px; }
</style>
