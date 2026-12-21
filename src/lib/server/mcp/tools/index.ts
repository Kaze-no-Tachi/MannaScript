/** Every MCP tool, in the order clients list them. Read tools (mannascript:read), then write tools. */
import type { ToolDef } from '../define';
import { READ_TOOLS } from './read';
import { WRITE_TOOLS } from './write';
import { ATTENDANCE_TOOLS } from './attendance';
import { SUNDAY_SCHOOL_TOOLS } from './sundaySchool';
import { REPORT_TOOLS } from './reports';
import { LETTER_TOOLS } from './letters';

const [attendanceRead, attendanceWrite] = ATTENDANCE_TOOLS;
export const TOOLS: ToolDef[] = [...READ_TOOLS, ...SUNDAY_SCHOOL_TOOLS, attendanceRead, ...REPORT_TOOLS, ...LETTER_TOOLS, ...WRITE_TOOLS, attendanceWrite];
