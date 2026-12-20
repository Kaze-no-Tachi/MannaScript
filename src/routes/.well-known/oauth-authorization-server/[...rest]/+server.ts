import { guard, meta, preflight } from '#lib/server/mcp/http';
import { ALL_SCOPES, origin } from '#lib/server/mcp/tokens';
import type { RequestHandler } from './$types';

/** RFC 8414 authorization-server metadata: code flow with PKCE (S256), public clients, dynamic registration. */
export const GET: RequestHandler = async ({ url }) => {
	await guard(url);
	const o = origin();
	return meta({
		issuer: o,
		authorization_endpoint: `${o}/oauth/authorize`,
		token_endpoint: `${o}/oauth/token`,
		registration_endpoint: `${o}/oauth/register`,
		revocation_endpoint: `${o}/oauth/revoke`,
		scopes_supported: ALL_SCOPES,
		response_types_supported: ['code'],
		grant_types_supported: ['authorization_code', 'refresh_token'],
		code_challenge_methods_supported: ['S256'],
		token_endpoint_auth_methods_supported: ['none'],
		revocation_endpoint_auth_methods_supported: ['none'],
		authorization_response_iss_parameter_supported: true
	});
};
export const OPTIONS: RequestHandler = async () => preflight();
