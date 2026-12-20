/**
 * The one sort every table uses. A page makes one TableSort per table shape (Follow-up's sections share
 * one), lists the sortable columns with how to read each row's value, and renders `sort.rows(list)`.
 * Headers are <SortTh>; <SortBar> above the table gives Reset (only when the sort is not the default)
 * and, on stacked lists at phone width, a "Sort by" select.
 *
 * The sort is in the URL (?sort=due&dir=desc, or another param for a second table on the page) so a
 * shared link or a printed page keeps it, and remembered per table per browser (localStorage, wrapped
 * in try/catch). The URL wins; with no sort in the URL the remembered one applies after the page loads.
 * The default is the table's order today (the server's order, or a named default column).
 */
import { page } from '$app/state';
import { goto, replaceState } from '$app/navigation';
import { untrack } from 'svelte';
import { sortRows, type SortDir, type SortType, type SortValue } from './sort';

export interface SortColumn<T> {
	label: string;
	type: SortType;
	get: (row: T) => SortValue;
}

export interface TableSortOptions {
	/** The column the default order already follows (its header shows the arrow), and its direction. */
	defaultKey?: string;
	defaultDir?: SortDir;
	/** The URL parameter: "sort" unless the page has more than one sortable table shape. */
	param?: string;
	/**
	 * The list is loaded in pages from the server: the sort goes to the server through the URL (the load
	 * function passes it to a whitelist) and the rows are shown as they come. Changing it starts again at
	 * the first page (`pageParams` are dropped).
	 */
	server?: boolean;
	pageParams?: string[];
}

const storeKey = (id: string) => `ms.sort.${id}`;

export class TableSort<T> {
	key = $state<string | null>(null);
	dir = $state<SortDir>('asc');
	readonly id: string;
	readonly columns: Record<string, SortColumn<T>>;
	readonly defaultKey: string | null;
	readonly defaultDir: SortDir;
	readonly param: string;
	readonly dirParam: string;
	readonly server: boolean;
	readonly pageParams: string[];

	constructor(id: string, columns: Record<string, SortColumn<T>>, opts: TableSortOptions = {}) {
		this.id = id;
		this.columns = columns;
		this.defaultKey = opts.defaultKey ?? null;
		this.defaultDir = opts.defaultDir ?? 'asc';
		this.param = opts.param ?? 'sort';
		this.dirParam = this.param === 'sort' ? 'dir' : `${this.param}-dir`;
		this.server = opts.server ?? false;
		this.pageParams = opts.pageParams ?? [];
		this.key = this.defaultKey;
		this.dir = this.defaultDir;
		// The URL is there on the server too, so the first render already matches it.
		const fromUrl = this.parse(page.url.searchParams.get(this.param), page.url.searchParams.get(this.dirParam));
		if (fromUrl) {
			this.key = fromUrl.key;
			this.dir = fromUrl.dir;
		}
		let first = true;
		$effect(() => {
			const k = page.url.searchParams.get(this.param);
			const d = page.url.searchParams.get(this.dirParam);
			untrack(() => {
				const url = this.parse(k, d);
				if (url) {
					// A link or Back that carries a sort: follow it.
					this.key = url.key;
					this.dir = url.dir;
				} else if (first) {
					// localStorage only after hydration, so the server and the browser render the same first.
					const saved = this.read();
					if (saved) {
						this.key = saved.key;
						this.dir = saved.dir;
						this.writeUrl();
					}
				} else if (!this.isDefault) {
					// A filter link dropped the sort from the URL: put it back.
					this.writeUrl();
				}
				first = false;
			});
		});
	}

	private parse(key: string | null, dir: string | null) {
		if (!key || !(key in this.columns)) return null;
		return { key, dir: (dir === 'desc' ? 'desc' : 'asc') as SortDir };
	}
	private read() {
		try {
			const raw = localStorage.getItem(storeKey(this.id));
			if (!raw) return null;
			const v = JSON.parse(raw) as { key?: string; dir?: string };
			return this.parse(v.key ?? null, v.dir ?? null);
		} catch {
			return null;
		}
	}

	get isDefault() {
		return this.key === this.defaultKey && (this.key === null || this.dir === this.defaultDir);
	}

	/** aria-sort for a header. */
	ariaSort(key: string): 'ascending' | 'descending' | 'none' {
		return this.key === key ? (this.dir === 'asc' ? 'ascending' : 'descending') : 'none';
	}

	/** Click on a header: ascending first, then descending, then ascending again. */
	toggle(key: string) {
		if (this.key === key) this.set(key, this.dir === 'asc' ? 'desc' : 'asc');
		else this.set(key, 'asc');
	}

	set(key: string | null, dir: SortDir = 'asc') {
		this.key = key && key in this.columns ? key : null;
		this.dir = dir;
		try {
			if (this.isDefault) localStorage.removeItem(storeKey(this.id));
			else localStorage.setItem(storeKey(this.id), JSON.stringify({ key: this.key, dir: this.dir }));
		} catch {
			/* private mode: the URL still carries it */
		}
		this.writeUrl();
	}

	reset() {
		this.set(this.defaultKey, this.defaultDir);
	}

	private writeUrl() {
		try {
			// page.url does not follow a shallow replaceState, so the browser's own address is the truth.
			const here = typeof location === 'undefined' ? page.url.href : location.href;
			const url = new URL(here);
			if (this.isDefault || !this.key) {
				url.searchParams.delete(this.param);
				url.searchParams.delete(this.dirParam);
			} else {
				url.searchParams.set(this.param, this.key);
				url.searchParams.set(this.dirParam, this.dir);
			}
			if (url.search === new URL(here).search) return;
			if (this.server) {
				for (const k of this.pageParams) url.searchParams.delete(k);
				goto(url, { replace: true, reset: false });
			} else replaceState(url, page.state);
		} catch {
			/* before the router starts: the next click writes it */
		}
	}

	/** The rows in the current order (the given order when the sort is the default). */
	rows<R extends T>(list: readonly R[]): R[] {
		const col = this.key ? this.columns[this.key] : null;
		// The default is the order the rows came in (the server's), even when a default column is named.
		if (!col || this.isDefault || this.server) return [...list];
		return sortRows(list, col.get as (r: R) => SortValue, col.type, this.dir);
	}
}
