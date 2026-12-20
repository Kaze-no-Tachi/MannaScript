/** How MCP tools, resources and prompts are declared (see server.ts for how they run). */
import type { z } from 'zod';
import type { Permission } from '#lib/permissions';
import type { Scope, TokenContext } from './tokens';

export interface ToolResult {
	/** One or two plain sentences for the model and the person. */
	summary: string;
	/** Compact JSON. */
	data: unknown;
	/** Record ids touched or returned, for the audit row. */
	ids?: string[];
	/** Links to the records changed (write tools). */
	links?: string[];
}

export interface ToolDef<S extends z.ZodRawShape = z.ZodRawShape> {
	name: string;
	title: string;
	description: string;
	scope: Scope;
	/** Listed only for users holding one of these (the service still checks on every call). */
	requires?: Permission[];
	/** Reads giving: its audit rows are hidden from people without giving permissions. */
	giving?: boolean;
	input: S;
	/** Write tools: shown to clients as not read-only and not destructive, so they ask the user first. */
	write?: { idempotent?: boolean };
	run: (ctx: TokenContext, args: z.infer<z.ZodObject<S>>) => Promise<ToolResult>;
}

export const defineTool = <S extends z.ZodRawShape>(t: ToolDef<S>) => t as unknown as ToolDef;

export const toolVisible = (t: ToolDef, ctx: TokenContext) => ctx.scopes.includes(t.scope) && (!t.requires || t.requires.some((p) => ctx.actor.perms.has(p)));

export interface ResourceDef {
	name: string;
	uri: string;
	title: string;
	description: string;
	requires?: Permission[];
	read: (ctx: TokenContext) => Promise<unknown>;
}

export interface PromptDef {
	name: string;
	title: string;
	description: string;
	requires?: Permission[];
	args?: Record<string, z.ZodType<string> | z.ZodOptional<z.ZodType<string>>>;
	text: (args: Record<string, string>) => string;
}
