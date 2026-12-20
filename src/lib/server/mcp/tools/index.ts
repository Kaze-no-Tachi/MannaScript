/** Every MCP tool, in the order clients list them. Read tools (mannascript:read), then write tools. */
import type { ToolDef } from '../define';
import { READ_TOOLS } from './read';
import { WRITE_TOOLS } from './write';
import { SUNDAY_SCHOOL_TOOLS } from './sundaySchool';

export const TOOLS: ToolDef[] = [...READ_TOOLS, ...SUNDAY_SCHOOL_TOOLS, ...WRITE_TOOLS];
