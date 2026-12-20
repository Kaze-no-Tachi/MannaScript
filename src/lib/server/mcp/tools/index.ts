/** Every MCP tool, in the order clients list them. Read tools (mannascript:read), then write tools. */
import type { ToolDef } from '../define';
import { READ_TOOLS } from './read';
import { WRITE_TOOLS } from './write';
import { ATTENDANCE_TOOLS } from './attendance';

const [attendanceRead, attendanceWrite] = ATTENDANCE_TOOLS;
export const TOOLS: ToolDef[] = [...READ_TOOLS, attendanceRead, ...WRITE_TOOLS, attendanceWrite];
