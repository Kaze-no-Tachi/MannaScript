/**
 * The one icon set: Lucide (@lucide/svelte, ISC license), imported icon by icon so only these are bundled.
 * 20px, stroke 2, currentColor, always decoration next to a text label. The list is in brand/BRAND.md.
 */
import Ban from '@lucide/svelte/icons/ban';
import Check from '@lucide/svelte/icons/check';
import GraduationCap from '@lucide/svelte/icons/graduation-cap';
import ChevronRight from '@lucide/svelte/icons/chevron-right';
import Menu from '@lucide/svelte/icons/menu';
import Moon from '@lucide/svelte/icons/moon';
import Sun from '@lucide/svelte/icons/sun';
import BookOpen from '@lucide/svelte/icons/book-open';
import BookUser from '@lucide/svelte/icons/book-user';
import CalendarDays from '@lucide/svelte/icons/calendar-days';
import ChartColumn from '@lucide/svelte/icons/chart-column';
import Clock from '@lucide/svelte/icons/clock';
import Coins from '@lucide/svelte/icons/coins';
import Database from '@lucide/svelte/icons/database';
import Droplet from '@lucide/svelte/icons/droplet';
import FileText from '@lucide/svelte/icons/file-text';
import Gift from '@lucide/svelte/icons/gift';
import Handshake from '@lucide/svelte/icons/handshake';
import House from '@lucide/svelte/icons/house';
import IdCard from '@lucide/svelte/icons/id-card';
import Palette from '@lucide/svelte/icons/palette';
import KeyRound from '@lucide/svelte/icons/key-round';
import Landmark from '@lucide/svelte/icons/landmark';
import Layers from '@lucide/svelte/icons/layers';
import List from '@lucide/svelte/icons/list';
import Lock from '@lucide/svelte/icons/lock';
import Mail from '@lucide/svelte/icons/mail';
import MapPin from '@lucide/svelte/icons/map-pin';
import Pencil from '@lucide/svelte/icons/pencil';
import PiggyBank from '@lucide/svelte/icons/piggy-bank';
import Plus from '@lucide/svelte/icons/plus';
import Printer from '@lucide/svelte/icons/printer';
import ScrollText from '@lucide/svelte/icons/scroll-text';
import Search from '@lucide/svelte/icons/search';
import Settings from '@lucide/svelte/icons/settings';
import ShieldCheck from '@lucide/svelte/icons/shield-check';
import Tag from '@lucide/svelte/icons/tag';
import Trash2 from '@lucide/svelte/icons/trash-2';
import Upload from '@lucide/svelte/icons/upload';
import User from '@lucide/svelte/icons/user';
import UserCheck from '@lucide/svelte/icons/user-check';
import UserPlus from '@lucide/svelte/icons/user-plus';
import Users from '@lucide/svelte/icons/users';
import UsersRound from '@lucide/svelte/icons/users-round';

export const ICONS = {
	// content kinds (section tiles)
	mail: Mail,
	people: Users,
	person: User,
	home: House,
	book: BookOpen,
	water: Droplet,
	coins: Coins,
	gift: Gift,
	lock: Lock,
	clock: Clock,
	calendar: CalendarDays,
	doc: FileText,
	list: List,
	chart: ChartColumn,
	gear: Settings,
	shield: ShieldCheck,
	walk: MapPin,
	heart: Handshake,
	key: KeyRound,
	upload: Upload,
	pin: MapPin,
	// menu
	userCheck: UserCheck,
	userPlus: UserPlus,
	bookUser: BookUser,
	usersRound: UsersRound,
	layers: Layers,
	piggyBank: PiggyBank,
	landmark: Landmark,
	idCard: IdCard,
	palette: Palette,
	database: Database,
	scroll: ScrollText,
	tag: Tag,
	graduation: GraduationCap,
	// actions
	pencil: Pencil,
	plus: Plus,
	printer: Printer,
	ban: Ban,
	trash: Trash2,
	check: Check,
	// controls
	chevron: ChevronRight,
	menu: Menu,
	search: Search,
	moon: Moon,
	sun: Sun
} as const;
export type IconName = keyof typeof ICONS;
export type Tint = 'nv' | 'gn' | 'gd' | 'rk' | 'gy';
