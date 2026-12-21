// heic-decode ships no types: it turns a HEIC picture into RGBA pixels.
declare module 'heic-decode' {
	export default function decode(input: { buffer: Uint8Array | ArrayBuffer }): Promise<{ width: number; height: number; data: Uint8ClampedArray }>;
}
