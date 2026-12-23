// Pure logic for Mindline: note -> tree, tree -> layout. No Obsidian imports, so it can be unit tested.

export interface MapNode {
	text: string;
	/** 0-based line in the note, -1 for the root (note title) */
	line: number;
	/** "root" | "heading" | "item" */
	kind: "root" | "heading" | "item";
	level: number;
	children: MapNode[];
	/** last line that belongs to this node and its children */
	end: number;
	/** where AI ideas for this node should be inserted, and with which indent */
	insertAt: number;
	childIndent: string;
	id: string;
}

export interface ParseOptions {
	headings: boolean;
	lists: boolean;
	/** 0 means no limit */
	maxDepth: number;
}

const HEADING = /^(#{1,6})\s+(.+?)\s*#*\s*$/;
const ITEM = /^([ \t]*)(?:[-*+]|\d+[.)])\s+(?:\[.\]\s+)?(.*)$/;

/** Strips Markdown so labels read as plain text. */
export function plainLabel(s: string): string {
	return s
		.replace(/!\[\[[^\]]*\]\]/g, "")
		.replace(/!\[[^\]]*\]\([^)]*\)/g, "")
		.replace(/\[\[([^\]|#]*)(?:#[^\]|]*)?\|([^\]]*)\]\]/g, "$2")
		.replace(/\[\[([^\]|]*)\]\]/g, (_, l: string) => l.replace(/#\^?/g, " > "))
		.replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/`([^`]*)`/g, "$1")
		.replace(/(\*\*|__)(.*?)\1/g, "$2")
		.replace(/(\*|_)(.*?)\1/g, "$2")
		.replace(/~~(.*?)~~/g, "$1")
		.replace(/==(.*?)==/g, "$1")
		.replace(/\s\^[\w-]+$/, "")
		.replace(/<[^>]+>/g, "")
		.replace(/\s+/g, " ")
		.trim();
}

function indentWidth(s: string, tab: number): number {
	let w = 0;
	for (const c of s) w += c === "\t" ? tab : 1;
	return w;
}

/** Builds the branch tree of a note from its headings and list items. */
export function parseNote(text: string, title: string, opts: ParseOptions = { headings: true, lists: true, maxDepth: 0 }): MapNode {
	const lines = text.split(/\r?\n/);
	const root: MapNode = { text: title, line: -1, kind: "root", level: 0, children: [], end: lines.length - 1, insertAt: lines.length, childIndent: "", id: "r" };
	let start = 0;
	if (lines[0]?.trim() === "---") {
		const close = lines.findIndex((l, i) => i > 0 && /^(---|\.\.\.)\s*$/.test(l));
		if (close > 0) start = close + 1;
	}
	// A single H1 at the top is the note's own title: use it as the root.
	const h1s = lines.filter((l) => /^#\s/.test(l)).length;
	let rootFromH1 = false;

	const headStack: MapNode[] = [root];
	let itemStack: { node: MapNode; indent: number }[] = [];
	let fence: string | null = null;
	let indentUnit = "";
	const tab = 4;

	const headAt: number[] = Array.from({ length: lines.length }, () => 0);
	const close = (n: MapNode, line: number) => {
		n.end = Math.max(n.end, line);
	};

	for (let i = start; i < lines.length; i++) {
		const raw = lines[i];
		const f = raw.match(/^\s*(```|~~~)/);
		if (fence) {
			if (f && f[1] === fence) fence = null;
			continue;
		}
		if (f) {
			fence = f[1];
			continue;
		}
		const h = raw.match(HEADING);
		if (h) {
			itemStack = [];
			const level = h[1].length;
			headAt[i] = level;
			const label = plainLabel(h[2]);
			if (level === 1 && h1s === 1 && !rootFromH1 && root.children.length === 0) {
				root.text = label || title;
				root.line = i;
				rootFromH1 = true;
				continue;
			}
			while (headStack.length > 1 && headStack[headStack.length - 1].level >= level) headStack.pop();
			if (!opts.headings) continue;
			const parent = headStack[headStack.length - 1];
			const node: MapNode = { text: label, line: i, kind: "heading", level, children: [], end: i, insertAt: i + 1, childIndent: "", id: "" };
			parent.children.push(node);
			headStack.push(node);
			continue;
		}
		const m = raw.match(ITEM);
		if (m && opts.lists) {
			const ind = indentWidth(m[1], tab);
			if (ind > 0 && !indentUnit) indentUnit = m[1];
			while (itemStack.length && itemStack[itemStack.length - 1].indent >= ind) itemStack.pop();
			const parent = itemStack.length ? itemStack[itemStack.length - 1].node : headStack[headStack.length - 1];
			const label = plainLabel(m[2]);
			if (!label) continue;
			const node: MapNode = { text: label, line: i, kind: "item", level: ind, children: [], end: i, insertAt: i + 1, childIndent: m[1] + "\t", id: "" };
			parent.children.push(node);
			itemStack.push({ node, indent: ind });
			continue;
		}
		if (raw.trim() === "") continue;
		// Continuation text under a list item keeps the item open; any other paragraph closes the list.
		if (!/^[ \t]+/.test(raw)) itemStack = [];
	}

	// ends, insert points and ids
	const unit = indentUnit || "\t";
	const walk = (n: MapNode, id: string, depth: number) => {
		n.id = id;
		n.children.forEach((c, k) => walk(c, `${id}.${k}`, depth + 1));
		for (const c of n.children) close(n, c.end);
		if (n.kind === "item") {
			n.childIndent = n.childIndent.replace(/\t$/, unit);
			n.insertAt = n.end + 1;
		} else if (n.kind === "heading") {
			// below the heading's own list, before its first sub-heading
			const firstSub = n.children.find((c) => c.kind === "heading");
			const items = n.children.filter((c) => c.kind === "item" && (!firstSub || c.line < firstSub.line));
			n.insertAt = items.length ? items[items.length - 1].end + 1 : n.line + 1;
			n.childIndent = "";
		} else {
			const items = n.children.filter((c) => c.kind === "item");
			const firstHead = n.children.find((c) => c.kind === "heading");
			n.insertAt = items.length && (!firstHead || items[items.length - 1].line < firstHead.line) ? items[items.length - 1].end + 1 : firstHead ? firstHead.line : lines.length;
		}
		if (opts.maxDepth > 0 && depth >= opts.maxDepth) n.children = [];
	};
	walk(root, "r", 0);
	// heading ends: up to the line before the next heading of the same or higher level
	const heads: MapNode[] = [];
	const collect = (n: MapNode) => {
		if (n.kind === "heading") heads.push(n);
		n.children.forEach(collect);
	};
	collect(root);
	for (const hn of heads) {
		let e = lines.length - 1;
		for (let i = hn.line + 1; i < lines.length; i++) {
			if (headAt[i] && headAt[i] <= hn.level) {
				e = i - 1;
				break;
			}
		}
		hn.end = e;
	}
	// AI ideas go at the end of a heading's own text, before its first sub-heading
	const lastText = (from: number, to: number) => {
		let k = to;
		while (k > from && lines[k].trim() === "") k--;
		return k + 1;
	};
	for (const hn of heads) {
		let own = hn.end;
		for (let i = hn.line + 1; i <= hn.end; i++) if (headAt[i]) {
			own = i - 1;
			break;
		}
		hn.insertAt = lastText(hn.line, own);
	}
	if (root.children.length) {
		const firstHead = headAt.findIndex((lv, i) => i > Math.max(root.line, start - 1) && lv > 0);
		root.insertAt = lastText(Math.max(root.line, start - 1), firstHead === -1 ? lines.length - 1 : firstHead - 1);
	}
	return root;
}

/** Counts nodes (handy for "is there anything to show?"). */
export function countNodes(n: MapNode): number {
	return 1 + n.children.reduce((a, c) => a + countNodes(c), 0);
}

export function findNode(n: MapNode, id: string): MapNode | null {
	if (n.id === id) return n;
	for (const c of n.children) {
		const f = findNode(c, id);
		if (f) return f;
	}
	return null;
}

export function pathTo(root: MapNode, id: string): MapNode[] {
	const out: MapNode[] = [];
	const go = (n: MapNode): boolean => {
		out.push(n);
		if (n.id === id) return true;
		for (const c of n.children) if (go(c)) return true;
		out.pop();
		return false;
	};
	go(root);
	return out;
}

/** The node whose line range holds `line` (deepest match). Used to highlight the branch at the cursor. */
export function nodeAtLine(root: MapNode, line: number): MapNode | null {
	let best: MapNode | null = null;
	const go = (n: MapNode) => {
		if (n.line >= 0 && n.line <= line && line <= n.end) best = n;
		n.children.forEach(go);
	};
	go(root);
	return best;
}

// ---------- layout ----------

export interface Box {
	node: MapNode;
	x: number;
	y: number;
	w: number;
	h: number;
	lines: string[];
	depth: number;
	branch: number;
	side: 1 | -1;
	parent: Box | null;
	collapsed: boolean;
	hidden: number;
}

export interface LayoutOptions {
	/** (text, depth) -> width in px */
	measure: (text: string, depth: number) => number;
	lineHeight: (depth: number) => number;
	maxWidth: number;
	gapX: number;
	gapY: number;
	collapsed: Set<string>;
	/** "right": all branches to the right. "both": balanced left and right. */
	direction: "right" | "both";
}

export function wrapText(text: string, depth: number, measure: (t: string, d: number) => number, maxWidth: number): string[] {
	if (measure(text, depth) <= maxWidth) return [text];
	const words = text.split(" ");
	const out: string[] = [];
	let cur = "";
	for (const w of words) {
		const next = cur ? cur + " " + w : w;
		if (measure(next, depth) <= maxWidth || !cur) cur = next;
		else {
			out.push(cur);
			cur = w;
		}
	}
	if (cur) out.push(cur);
	// break very long single words (CJK text has no spaces)
	const fixed: string[] = [];
	for (const l of out) {
		if (measure(l, depth) <= maxWidth) {
			fixed.push(l);
			continue;
		}
		let part = "";
		for (const ch of Array.from(l)) {
			if (measure(part + ch, depth) > maxWidth && part) {
				fixed.push(part);
				part = ch;
			} else part += ch;
		}
		if (part) fixed.push(part);
	}
	return fixed.slice(0, 4).map((l, i, a) => (i === 3 && fixed.length > 4 ? l.replace(/.$/, "…") : l));
}

/**
 * Horizontal tree layout. Each subtree gets a vertical band as tall as its children;
 * a parent sits in the middle of its children. Returns boxes plus the total bounds.
 */
export function layout(root: MapNode, o: LayoutOptions): { boxes: Box[]; minX: number; minY: number; maxX: number; maxY: number } {
	const boxes: Box[] = [];
	const mk = (n: MapNode, depth: number, branch: number, side: 1 | -1, parent: Box | null): Box => {
		const lines = wrapText(n.text || " ", depth, o.measure, depth === 0 ? o.maxWidth * 1.2 : o.maxWidth);
		const w = Math.max(...lines.map((l) => o.measure(l, depth)), 8);
		const collapsed = o.collapsed.has(n.id) && n.children.length > 0;
		const b: Box = { node: n, x: 0, y: 0, w, h: lines.length * o.lineHeight(depth), lines, depth, branch, side, parent, collapsed, hidden: collapsed ? countNodes(n) - 1 : 0 };
		boxes.push(b);
		return b;
	};
	const kids = new Map<Box, Box[]>();
	const build = (b: Box) => {
		if (b.collapsed) return;
		const list = b.node.children.map((c, k) => mk(c, b.depth + 1, b.depth === 0 ? k : b.branch, b.side, b));
		kids.set(b, list);
		list.forEach(build);
	};
	const rootBox = mk(root, 0, -1, 1, null);
	// split top-level branches across sides
	const top = rootBox.collapsed ? [] : root.children;
	const rightKids: Box[] = [];
	const leftKids: Box[] = [];
	const sizes = top.map((c) => countNodes(c));
	const total = sizes.reduce((a, b) => a + b, 0);
	let acc = 0;
	top.forEach((c, k) => {
		const side: 1 | -1 = o.direction === "both" && top.length > 1 && acc >= total / 2 ? -1 : 1;
		acc += sizes[k];
		const b = mk(c, 1, k, side, rootBox);
		(side === 1 ? rightKids : leftKids).push(b);
		build(b);
	});

	const bandH = (b: Box): number => {
		const list = kids.get(b) ?? [];
		if (!list.length) return b.h + o.gapY;
		return Math.max(b.h + o.gapY, list.reduce((a, c) => a + bandH(c), 0));
	};
	const place = (b: Box, top: number, x: number) => {
		const list = kids.get(b) ?? [];
		const h = bandH(b);
		b.y = top + h / 2 - b.h / 2;
		b.x = b.side === 1 ? x : x - b.w;
		let t = top + (h - list.reduce((a, c) => a + bandH(c), 0)) / 2;
		const nextX = b.side === 1 ? x + b.w + o.gapX : x - b.w - o.gapX;
		for (const c of list) {
			place(c, t, nextX);
			t += bandH(c);
		}
	};
	const sideH = (list: Box[]) => list.reduce((a, c) => a + bandH(c), 0);
	rootBox.x = -rootBox.w / 2;
	rootBox.y = -rootBox.h / 2;
	for (const [list, side] of [
		[rightKids, 1],
		[leftKids, -1],
	] as const) {
		let t = -sideH(list) / 2;
		const x = side === 1 ? rootBox.w / 2 + o.gapX : -rootBox.w / 2 - o.gapX;
		for (const c of list) {
			place(c, t, x);
			t += bandH(c);
		}
	}
	let minX = Infinity,
		minY = Infinity,
		maxX = -Infinity,
		maxY = -Infinity;
	for (const b of boxes) {
		minX = Math.min(minX, b.x);
		minY = Math.min(minY, b.y);
		maxX = Math.max(maxX, b.x + b.w);
		maxY = Math.max(maxY, b.y + b.h);
	}
	return { boxes, minX, minY, maxX, maxY };
}

// ---------- AI results ----------

/** Cleans an AI outline into a plain nested "- " list. */
export function normalizeOutline(s: string): string {
	const rows: { w: number; text: string; head: number }[] = [];
	for (const raw of s.replace(/\r/g, "").split("\n")) {
		if (!raw.trim() || /^\s*```/.test(raw)) continue;
		const h = raw.match(/^(#{1,6})\s+(.*)$/);
		if (h) {
			rows.push({ w: -1, text: h[2].trim(), head: h[1].length });
			continue;
		}
		const m = raw.match(/^(\s*)(?:[-*+]|\d+[.)])\s+(.*)$/);
		if (!m || !m[2].trim()) continue;
		rows.push({ w: m[1].replace(/\t/g, "    ").length, text: m[2].trim(), head: 0 });
	}
	// the smallest indent used is one level (models use 2 or 4 spaces, or tabs)
	const unit = Math.min(...rows.filter((r) => r.w > 0).map((r) => r.w), Infinity);
	let prev = -1;
	return rows
		.map((r) => {
			const lvl = r.head ? r.head - 1 : r.w <= 0 || unit === Infinity ? 0 : Math.round(r.w / unit);
			const fixed = Math.min(lvl, prev + 1, 6);
			prev = fixed;
			return "\t".repeat(fixed) + "- " + r.text;
		})
		.join("\n");
}

/** Re-indents a "- " list so it can sit under a node with the given child indent. */
export function indentIdeas(ideas: string[], childIndent: string): string {
	return ideas.map((t) => `${childIndent}- ${t}`).join("\n");
}

/** Text of a note trimmed for the AI map request. */
export const MAX_AI_CHARS = 12000;

export function exportName(base: string, ext: string, stamp: Date = new Date()): string {
	const p = (n: number) => String(n).padStart(2, "0");
	const s = `${stamp.getFullYear()}${p(stamp.getMonth() + 1)}${p(stamp.getDate())}-${p(stamp.getHours())}${p(stamp.getMinutes())}`;
	return `${base.replace(/[\\/:*?"<>|#^[\]]/g, " ").trim() || "Mind map"} ${s}.${ext}`;
}
