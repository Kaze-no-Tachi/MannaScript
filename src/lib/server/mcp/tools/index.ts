/** Every MCP tool, in the order clients list them. Read tools (mannascript:read), then write tools. */
import type { ToolDef } from '../define';
import { WRITE_TOOLS } from './write';

export const TOOLS: ToolDef[] = [...WRITE_TOOLS];
