// SVG mind map renderer. Draws a laid-out tree, handles pan and zoom, and can export itself.
import { Box, MapNode, layout } from "./core";

export const PALETTE = ["#e0603a", "#3b82c4", "#3aa676", "#a65fd0", "#d4a020", "#d0507e", "#2aa5a5", "#7a7fd8", "#8aa13a", "#c47a3b"];

export interface RenderOptions {
	direction: "right" | "both";
	colorful: boolean;
	collapsed: Set<string>;
	onClick?: (n: MapNode, evt: MouseEvent) => void;
	onToggle?: (n: MapNode) => void;
	onMenu?: (n: MapNode, evt: MouseEvent) => void;
	/** fixed height for embedded maps; the side panel fills its parent */
	interactive: boolean;
}

const SIZE = [18, 15, 14, 13];
const WEIGHT = [700, 600, 500, 400];
const size = (d: number) => SIZE[Math.min(d, SIZE.length - 1)];
const lineH = (d: number) => Math.round(size(d) * 1.45);
const PAD = 6; // space between text and its underline

type SvgEl = SVGElement;

function svg<K extends keyof SVGElementTagNameMap>(parent: Element | null, tag: K, attrs: Record<string, string | number>): SVGElementTagNameMap[K] {
	const el = createSvg(tag);
	for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, String(v));
	if (parent) parent.appendChild(el);
	return el;
}

export class MindMap {
	svgEl: SVGSVGElement;
	private g: SVGGElement;
	private k = 1;
	private tx = 0;
	private ty = 0;
	private bounds = { minX: 0, minY: 0, maxX: 0, maxY: 0 };
	private boxes: Box[] = [];
	private font = "sans-serif";
	private text = "#222";
	private muted = "#888";
	private accent = "#7c5cff";
	private bg = "#fff";
	private canvas: HTMLCanvasElement;
	private selected: string | null = null;

	constructor(private host: HTMLElement, private opts: RenderOptions) {
		this.svgEl = svg(host, "svg", { class: "mindline-svg", width: "100%", height: "100%" });
		this.g = svg(this.svgEl, "g", {});
		this.canvas = createEl("canvas");
		if (opts.interactive) this.bindPanZoom();
	}

	private readColors() {
		const cs = getComputedStyle(this.host);
		this.font = cs.getPropertyValue("--font-interface").trim() || cs.fontFamily || "sans-serif";
		this.text = cs.getPropertyValue("--text-normal").trim() || cs.color || "#222";
		this.muted = cs.getPropertyValue("--text-faint").trim() || "#888";
		this.accent = cs.getPropertyValue("--interactive-accent").trim() || "#7c5cff";
		this.bg = cs.getPropertyValue("--background-primary").trim() || "#fff";
	}

	private measure = (t: string, d: number) => {
		const ctx = this.canvas.getContext("2d");
		if (!ctx) return t.length * size(d) * 0.6;
		ctx.font = `${WEIGHT[Math.min(d, 3)]} ${size(d)}px ${this.font}`;
		return ctx.measureText(t).width;
	};

	color(b: Box): string {
		if (b.depth === 0) return this.accent;
		return this.opts.colorful ? PALETTE[b.branch % PALETTE.length] : this.accent;
	}

	setOptions(o: Partial<RenderOptions>) {
		Object.assign(this.opts, o);
	}

	/** Draws the tree. Keeps the current pan/zoom unless `fit` is true. */
	render(root: MapNode, fit = false) {
		this.readColors();
		const L = layout(root, { measure: this.measure, lineHeight: lineH, maxWidth: 230, gapX: 46, gapY: 12, collapsed: this.opts.collapsed, direction: this.opts.direction });
		this.boxes = L.boxes;
		this.bounds = L;
		this.g.replaceChildren();
		const links = svg(this.g, "g", { class: "mindline-links" });
		const nodes = svg(this.g, "g", { class: "mindline-nodes" });
		for (const b of L.boxes) {
			const c = this.color(b);
			if (b.parent) this.drawLink(links, b.parent, b, c);
			this.drawNode(nodes, b, c);
		}
		if (fit) this.fit();
		else this.apply();
	}

	private anchor(b: Box, out: boolean): [number, number] {
		// links leave from the end of the underline and arrive at its start
		const y = b.depth === 0 ? b.y + b.h / 2 : b.y + b.h + PAD / 2;
		if (b.depth === 0) return [out ? (b.side === 1 ? b.x + b.w + 14 : b.x - 14) : b.x, y];
		const right = b.side === 1;
		const knob = b.node.children.length ? 12.5 : 0; // leave from the fold circle
		if (out) return [right ? b.x + b.w + knob : b.x - knob, y];
		return [right ? b.x : b.x + b.w, y];
	}

	private drawLink(parent: SvgEl, from: Box, to: Box, color: string) {
		const fromSide = from.depth === 0 ? to.side : from.side;
		const [x1, y1] = from.depth === 0 ? [fromSide === 1 ? from.x + from.w + 14 : from.x - 14, from.y + from.h / 2] : this.anchor(from, true);
		const [x2, y2] = this.anchor(to, false);
		const mx = (x1 + x2) / 2;
		svg(parent, "path", {
			d: `M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`,
			fill: "none",
			stroke: color,
			"stroke-width": Math.max(1.4, 3.2 - to.depth * 0.6),
			"stroke-linecap": "round",
			opacity: 0.85,
		});
	}

	private drawNode(parent: SvgEl, b: Box, color: string) {
		const g = svg(parent, "g", { class: "mindline-node" + (b.node.id === this.selected ? " is-selected" : ""), "data-id": b.node.id });
		const d = b.depth;
		if (d === 0) {
			svg(g, "rect", { x: b.x - 14, y: b.y - 8, width: b.w + 28, height: b.h + 16, rx: 12, fill: color, opacity: 0.16 });
			svg(g, "rect", { x: b.x - 14, y: b.y - 8, width: b.w + 28, height: b.h + 16, rx: 12, fill: "none", stroke: color, "stroke-width": 2 });
		} else {
			svg(g, "line", { x1: b.x, y1: b.y + b.h + PAD / 2, x2: b.x + b.w, y2: b.y + b.h + PAD / 2, stroke: color, "stroke-width": Math.max(1.4, 3.2 - d * 0.6), "stroke-linecap": "round" });
		}
		const t = svg(g, "text", { "font-size": size(d), "font-weight": WEIGHT[Math.min(d, 3)], fill: this.text, "font-family": this.font });
		b.lines.forEach((l, i) => {
			const ts = svg(t, "tspan", { x: b.x, y: b.y + (i + 1) * lineH(d) - lineH(d) * 0.28 });
			ts.textContent = l;
		});
		// hit area
		const hit = svg(g, "rect", { x: b.x - 4, y: b.y - 4, width: b.w + 8, height: b.h + PAD + 6, fill: "transparent", class: "mindline-hit" });
		if (b.node.line >= 0) hit.setAttribute("cursor", "pointer");
		const title = svg(hit, "title", {});
		title.textContent = b.node.text;
		hit.addEventListener("click", (e) => this.opts.onClick?.(b.node, e));
		hit.addEventListener("contextmenu", (e) => {
			e.preventDefault();
			this.opts.onMenu?.(b.node, e);
		});
		if (b.node.children.length && d > 0) {
			const right = b.side === 1;
			const cx = right ? b.x + b.w + 7 : b.x - 7;
			const cy = b.y + b.h + PAD / 2;
			const tg = svg(g, "g", { class: "mindline-toggle", cursor: "pointer" });
			svg(tg, "circle", { cx, cy, r: 5.5, fill: b.collapsed ? color : this.bg, stroke: color, "stroke-width": 1.6 });
			if (b.collapsed) {
				const n = svg(tg, "text", { x: right ? cx + 10 : cx - 10, y: cy + 4, "font-size": 11, fill: this.muted, "font-family": this.font, "text-anchor": right ? "start" : "end" });
				n.textContent = `+${b.hidden}`;
			}
			const tt = svg(tg, "title", {});
			tt.textContent = b.collapsed ? "Show branch" : "Fold branch";
			tg.addEventListener("click", (e) => {
				e.stopPropagation();
				this.opts.onToggle?.(b.node);
			});
		}
	}

	select(id: string | null) {
		this.selected = id;
		this.g.querySelectorAll(".mindline-node").forEach((n) => n.classList.toggle("is-selected", n.getAttribute("data-id") === id));
	}

	private apply() {
		this.g.setAttribute("transform", `translate(${this.tx},${this.ty}) scale(${this.k})`);
	}

	fit(maxScale = 1.1) {
		const w = this.host.clientWidth || 600;
		const h = this.host.clientHeight || 400;
		const bw = this.bounds.maxX - this.bounds.minX + 60;
		const bh = this.bounds.maxY - this.bounds.minY + 40;
		this.k = Math.max(0.15, Math.min(maxScale, w / bw, h / bh));
		this.tx = w / 2 - ((this.bounds.minX + this.bounds.maxX) / 2) * this.k;
		this.ty = h / 2 - ((this.bounds.minY + this.bounds.maxY) / 2) * this.k;
		this.apply();
	}

	zoomBy(f: number, cx?: number, cy?: number) {
		const w = this.host.clientWidth;
		const h = this.host.clientHeight;
		const px = cx ?? w / 2;
		const py = cy ?? h / 2;
		const k = Math.max(0.1, Math.min(4, this.k * f));
		this.tx = px - ((px - this.tx) * k) / this.k;
		this.ty = py - ((py - this.ty) * k) / this.k;
		this.k = k;
		this.apply();
	}

	/** Scrolls so that a node is visible. */
	reveal(id: string) {
		const b = this.boxes.find((x) => x.node.id === id);
		if (!b) return;
		const w = this.host.clientWidth;
		const h = this.host.clientHeight;
		const sx = (b.x + b.w / 2) * this.k + this.tx;
		const sy = (b.y + b.h / 2) * this.k + this.ty;
		if (sx < 20 || sx > w - 20 || sy < 20 || sy > h - 20) {
			this.tx += w / 2 - sx;
			this.ty += h / 2 - sy;
			this.apply();
		}
	}

	private bindPanZoom() {
		let drag: { x: number; y: number; tx: number; ty: number } | null = null;
		this.svgEl.addEventListener("pointerdown", (e) => {
			if ((e.target as Element).closest(".mindline-hit, .mindline-toggle")) return;
			drag = { x: e.clientX, y: e.clientY, tx: this.tx, ty: this.ty };
			this.svgEl.setPointerCapture(e.pointerId);
			this.svgEl.addClass("is-panning");
		});
		this.svgEl.addEventListener("pointermove", (e) => {
			if (!drag) return;
			this.tx = drag.tx + e.clientX - drag.x;
			this.ty = drag.ty + e.clientY - drag.y;
			this.apply();
		});
		const end = () => {
			drag = null;
			this.svgEl.removeClass("is-panning");
		};
		this.svgEl.addEventListener("pointerup", end);
		this.svgEl.addEventListener("pointercancel", end);
		this.svgEl.addEventListener(
			"wheel",
			(e) => {
				e.preventDefault();
				const r = this.svgEl.getBoundingClientRect();
				if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) > Math.abs(e.deltaX)) this.zoomBy(Math.exp(-e.deltaY * 0.0015), e.clientX - r.left, e.clientY - r.top);
				else {
					this.tx -= e.deltaX;
					this.apply();
				}
			},
			{ passive: false },
		);
	}

	/** A standalone SVG of the whole map (all colors inline), for export. */
	toSvg(background: boolean): { svg: string; width: number; height: number } {
		const pad = 32;
		const x = this.bounds.minX - pad - 14;
		const y = this.bounds.minY - pad - 8;
		const w = Math.ceil(this.bounds.maxX - this.bounds.minX + pad * 2 + 28);
		const h = Math.ceil(this.bounds.maxY - this.bounds.minY + pad * 2 + 16);
		const out = this.svgEl.cloneNode(true) as SVGSVGElement;
		out.setAttribute("xmlns", "http://www.w3.org/2000/svg");
		out.setAttribute("viewBox", `${x} ${y} ${w} ${h}`);
		out.setAttribute("width", String(w));
		out.setAttribute("height", String(h));
		out.removeAttribute("class");
		const g = out.querySelector("g");
		g?.removeAttribute("transform");
		out.querySelectorAll(".mindline-hit, title").forEach((n) => n.remove());
		if (background) {
			const r = createSvg("rect");
			for (const [k, v] of Object.entries({ x, y, width: w, height: h, fill: this.bg })) r.setAttribute(k, String(v));
			out.insertBefore(r, out.firstChild);
		}
		return { svg: new XMLSerializer().serializeToString(out), width: w, height: h };
	}

	/** PNG bytes of the whole map at 2x. */
	async toPng(): Promise<ArrayBuffer> {
		const { svg: s, width, height } = this.toSvg(true);
		const scale = Math.min(2, 8000 / Math.max(width, height));
		const img = new Image();
		const url = URL.createObjectURL(new Blob([s], { type: "image/svg+xml" }));
		try {
			await new Promise<void>((res, rej) => {
				img.onload = () => res();
				img.onerror = () => rej(new Error("Could not draw the map."));
				img.src = url;
			});
			const c = createEl("canvas");
			c.width = Math.round(width * scale);
			c.height = Math.round(height * scale);
			const ctx = c.getContext("2d");
			if (!ctx) throw new Error("Canvas is not available.");
			ctx.scale(scale, scale);
			ctx.drawImage(img, 0, 0, width, height);
			const blob = await new Promise<Blob | null>((res) => c.toBlob(res, "image/png"));
			if (!blob) throw new Error("Could not make the PNG.");
			return await blob.arrayBuffer();
		} finally {
			URL.revokeObjectURL(url);
		}
	}
}
