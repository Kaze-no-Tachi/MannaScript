import { guard, meta, preflight } from '#lib/server/mcp/http';
import { ALL_SCOPES, origin, resourceUrl } from '#lib/server/mcp/tokens';
import type { RequestHandler } from './$types';

/** RFC 9728 protected-resource metadata for /mcp (also at /.well-known/oauth-protected-resource/mcp). */
export const GET: RequestHandler = async ({ url }) => {
	await guard(url);
	return meta({ resource: resourceUrl(), authorization_servers: [origin()], scopes_supported: ALL_SCOPES, bearer_methods_supported: ['header'], resource_name: 'MannaScript' });
};
export const OPTIONS: RequestHandler = async () => preflight();
