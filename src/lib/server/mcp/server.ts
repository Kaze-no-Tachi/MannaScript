/**
 * The MCP server: built for one request, as the user behind the bearer token (stateless Streamable HTTP).
 *
 * Every tool goes through `wrap`: the token must carry the tool's scope; calls are rate limited per token
 * and per user; the tool runs the same service functions the pages use, with the user's own Actor, so a
 * tool never returns what a page would not show that user; the result is capped in size; and one audit row
 * is written per call (action "mcp", the tool name, the ids touched; never the response itself). Refusals
 * are audited and logged too.
 */
import { isHttpError } from '@sveltejs/kit';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { db } from '../db';
import { audit } from '../audit';
import type { TokenContext } from './tokens';
import { toolVisible, type ToolDef, type ToolResult } from './define';
export { defineTool, toolVisible, type ToolDef, type ToolResult } from './define';
import { TOOL_LIMITS, mcpLimited } from './limits';
import { TOOLS } from './tools';
import { RESOURCES, PROMPTS } from './help';

/** Results bigger than this are refused with a hint to narrow the question or page through it. */
export const MAX_RESULT_CHARS = 100_000;

const text = (s: string, isError = false) => ({ content: [{ type: 'text' as const, text: s }], ...(isError ? { isError: true } : {}) });

async function record(ctx: TokenContext, t: ToolDef, meta: Record<string, unknown>) {
	await audit(db, { ...ctx.actor, name: `${ctx.actor.name} (${ctx.appName})` }, { action: 'mcp', entity: t.giving ? 'mcp:giving' : 'mcp', entityId: t.name, meta: { source: 'mcp', tool: t.name, tokenId: ctx.tokenId, kind: ctx.kind, ...meta } });
}

/** Runs one tool call with every check around it. Exported for tests. */
export async function callTool(ctx: TokenContext, t: ToolDef, rawArgs: unknown) {
	const refuse = async (why: string) => {
		console.warn(`[mcp] ${t.name} refused for ${ctx.actor.userId}: ${why}`);
		await record(ctx, t, { refused: why });
		return text(why, true);
	};
	if (!ctx.scopes.includes(t.scope)) return refuse(`This app was not given ${t.scope}.`);
	if (mcpLimited(`tool:t:${ctx.tokenId}`, TOOL_LIMITS.perToken, TOOL_LIMITS.windowMs) || mcpLimited(`tool:u:${ctx.actor.userId}`, TOOL_LIMITS.perUser, TOOL_LIMITS.windowMs)) {
		return refuse('Too many requests. Wait a minute and try again.');
	}
	const parsed = z.object(t.input).safeParse(rawArgs ?? {});
	if (!parsed.success) return refuse(`Check the input: ${parsed.error.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ')}`);
	let r: ToolResult;
	try {
		r = await t.run(ctx, parsed.data);
	} catch (e) {
		if (isHttpError(e)) return refuse(e.status === 403 ? `Your account does not have access to this. (${e.body.message})` : e.body.message);
		if (e instanceof z.ZodError) return refuse(`Check the input: ${e.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ')}`);
		console.error('[mcp]', t.name, e);
		await record(ctx, t, { failed: true });
		return text('Something went wrong on the server.', true);
	}
	const json = JSON.stringify(r.data);
	if (json.length > MAX_RESULT_CHARS) return refuse('That is more than one answer can carry. Narrow the question, or ask for the next page.');
	await record(ctx, t, { ids: (r.ids ?? []).slice(0, 500) });
	const links = r.links?.length ? `\n${r.links.join('\n')}` : '';
	return text(`${r.summary}${links}\n\n${json}`);
}

export function buildServer(ctx: TokenContext) {
	const server = new McpServer(
		{ name: 'MannaScript', version: '1.0.0' },
		{ instructions: 'MannaScript is a church management book for an independent Baptist church. You act as the signed-in user, with only their permissions. Read the church_overview resource first to see what this user may ask. Church book terms ("received by experience and baptism", "by letter", "by statement", "restored") are used as written.' }
	);
	let listed = 0;
	for (const t of TOOLS) {
		if (!toolVisible(t, ctx)) continue;
		listed++;
		server.registerTool(
			t.name,
			{
				title: t.title,
				description: t.description,
				inputSchema: t.input,
				annotations: t.write ? { title: t.title, readOnlyHint: false, destructiveHint: false, idempotentHint: Boolean(t.write.idempotent), openWorldHint: false } : { title: t.title, readOnlyHint: true, openWorldHint: false }
			},
			(async (args: unknown) => callTool(ctx, t, args)) as never
		);
	}
	// Someone with no tool for this token (an usher with a read-only token) still gets an empty list, not "method not found".
	if (!listed) {
		server.server.registerCapabilities({ tools: {} });
		server.server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: [] }));
	}
	for (const r of RESOURCES) if (!r.requires || r.requires.some((p) => ctx.actor.perms.has(p))) server.registerResource(r.name, r.uri, { title: r.title, description: r.description, mimeType: 'application/json' }, async (uri) => ({ contents: [{ uri: uri.href, mimeType: 'application/json', text: JSON.stringify(await r.read(ctx)) }] }));
	for (const p of PROMPTS) if (!p.requires || p.requires.some((x) => ctx.actor.perms.has(x))) server.registerPrompt(p.name, { title: p.title, description: p.description, argsSchema: p.args }, ((args: Record<string, string>) => ({ messages: [{ role: 'user' as const, content: { type: 'text' as const, text: p.text(args ?? {}) } }] })) as never);
	return server;
}
