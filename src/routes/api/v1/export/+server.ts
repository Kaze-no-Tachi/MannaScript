import { api } from '$lib/server/http';
import { exportZip } from '$lib/server/services/export';

export const GET = api(async ({ locals }) => {
	const { stream, fileName } = await exportZip(locals.actor);
	return new Response(stream, {
		headers: { 'content-type': 'application/zip', 'content-disposition': `attachment; filename="${fileName}"`, 'cache-control': 'no-store' }
	});
});
