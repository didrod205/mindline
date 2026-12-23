// Minimal browser shim of the Obsidian API, used only for local UI screenshots.
import { createElement, Scan, ZoomIn, ZoomOut, ChevronsDownUp, ChevronsUpDown, Download, Sparkles, Network, ArrowRight, Copy, Image, FileCode, List } from "lucide";

type DomInfo = { cls?: string | string[]; text?: string; attr?: Record<string, string>; type?: string; value?: string; placeholder?: string };
function applyInfo(el: HTMLElement, o?: DomInfo) {
	if (!o) return;
	if (o.cls) el.className = Array.isArray(o.cls) ? o.cls.join(" ") : o.cls;
	if (o.text !== undefined) el.textContent = o.text;
	if (o.attr) for (const [k, v] of Object.entries(o.attr)) el.setAttribute(k, v);
	if (o.type) (el as HTMLInputElement).type = o.type;
	if (o.value !== undefined) (el as HTMLInputElement).value = o.value;
	if (o.placeholder) (el as HTMLInputElement).placeholder = o.placeholder;
}
const P = HTMLElement.prototype as any;
P.createEl = function (tag: string, o?: DomInfo) { const el = document.createElement(tag); applyInfo(el, o); this.appendChild(el); return el; };
P.createDiv = function (o?: DomInfo) { return this.createEl("div", o); };
P.createSpan = function (o?: DomInfo) { return this.createEl("span", o); };
P.empty = function () { this.innerHTML = ""; };
P.setText = function (t: string) { this.textContent = t; };
P.addClass = function (...c: string[]) { this.classList.add(...c); };
P.removeClass = function (...c: string[]) { this.classList.remove(...c); };
P.toggleClass = function (c: string, v: boolean) { this.classList.toggle(c, v); };
P.setAttr = function (k: string, v: string) { this.setAttribute(k, v); };
P.hide = function () { this.style.display = "none"; };
P.show = function () { this.style.display = ""; };
(window as any).createEl = (tag: string, o?: DomInfo) => { const el = document.createElement(tag); applyInfo(el, o); return el; };
P.setCssProps = function (o: Record<string, string>) { for (const [k, v] of Object.entries(o)) this.style.setProperty(k, v); };

const ICONS: Record<string, any> = { scan: Scan, "zoom-in": ZoomIn, "zoom-out": ZoomOut, "chevrons-down-up": ChevronsDownUp, "chevrons-up-down": ChevronsUpDown, download: Download, sparkles: Sparkles, network: Network, "arrow-right": ArrowRight, copy: Copy, image: Image, "file-code": FileCode, list: List };
(window as any).createSvg = (tag: string) => document.createElementNS("http://www.w3.org/2000/svg", tag);
(SVGElement.prototype as any).addClass = function (...c: string[]) { this.classList.add(...c); };
(SVGElement.prototype as any).removeClass = function (...c: string[]) { this.classList.remove(...c); };
export const moment = () => ({ format: () => "20261216131500" });
export function setIcon(el: HTMLElement, name: string) {
	el.innerHTML = "";
	const node = ICONS[name];
	if (node) { const svg = createElement(node); svg.setAttribute("class", "svg-icon"); el.appendChild(svg); }
}

export class Notice {
	constructor(msg: string, dur?: number) {
		let c = document.querySelector(".notice-container") as HTMLElement | null;
		if (!c) c = (document.body as any).createDiv({ cls: "notice-container" });
		const n = (c as any).createDiv({ cls: "notice", text: msg });
		(window as any).__notices = [...((window as any).__notices ?? []), msg];
		this.el = n;
		if (dur !== 0) setTimeout(() => n.remove(), 4000);
	}
	el: HTMLElement;
	hide() { this.el.remove(); }
}


export function normalizePath(p: string) { return p.replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\/|\/$/g, ""); }
export async function requestUrl(o: { url: string; method?: string; body?: string; headers?: Record<string, string>; contentType?: string }) {
	const r = await fetch(o.url, { method: o.method ?? "GET", body: o.body, headers: { ...(o.headers ?? {}), ...(o.contentType ? { "content-type": o.contentType } : {}) } });
	const text = await r.text();
	let json: any = null; try { json = JSON.parse(text); } catch { /* */ }
	return { status: r.status, text, json };
}

export class TAbstractFile { constructor(public path: string) {} get name() { return this.path.split("/").pop()!; } }
export class TFile extends TAbstractFile {
	stat = { mtime: 0, ctime: 0, size: 0 };
	get extension() { return this.name.split(".").pop()!; }
	get basename() { return this.name.replace(/\.[^.]+$/, ""); }
}
export class Menu {
	items: { title: string; fn?: () => any }[] = [];
	addItem(cb: (i: any) => any) { const it: any = { title: "", fn: undefined }; const api = { setTitle: (t: string) => { it.title = t; return api; }, setIcon: () => api, onClick: (f: any) => { it.fn = f; return api; } }; cb(api); this.items.push(it); return this; }
	addSeparator() { this.items.push({ title: "---" }); return this; }
	showAtMouseEvent(e: MouseEvent) {
		document.querySelectorAll(".menu").forEach((m) => m.remove());
		const m = (document.body as any).createDiv({ cls: "menu" });
		m.style.cssText = `position:fixed;left:${e.clientX}px;top:${e.clientY}px;z-index:60`;
		for (const it of this.items) {
			if (it.title === "---") { m.createDiv({ cls: "menu-separator" }); continue; }
			const r = m.createDiv({ cls: "menu-item" }); r.createDiv({ cls: "menu-item-title", text: it.title });
			r.onclick = () => { m.remove(); it.fn?.(); };
		}
		(window as any).__menu = this;
	}
}

type Listener = (...a: any[]) => void;
class Events {
	private l = new Map<string, Listener[]>();
	on(n: string, fn: Listener) { this.l.set(n, [...(this.l.get(n) ?? []), fn]); return { n, fn }; }
	trigger(n: string, ...a: any[]) { (this.l.get(n) ?? []).forEach((f) => f(...a)); }
}

export class Vault extends Events {
	files = new Map<string, { f: TFile; text?: string; bin?: ArrayBuffer; url?: string }>();
	folders = new Set<string>();
	getName() { return "Work"; }
	addUrlFile(path: string, url: string) { const f = new TFile(path); this.files.set(path, { f, url }); return f; }
	addText(path: string, text: string) { const f = new TFile(path); this.files.set(path, { f, text }); return f; }
	getFileByPath(p: string) { return this.files.get(p)?.f ?? null; }
	getFolderByPath(p: string) { return this.folders.has(p) ? { path: p } : null; }
	async createFolder(p: string) { this.folders.add(p); }
	async createBinary(p: string, b: ArrayBuffer) { const f = new TFile(p); this.files.set(p, { f, bin: b, url: URL.createObjectURL(new Blob([b])) }); this.trigger("create", f); return f; }
	async create(p: string, t: string) { return this.addText(p, t); }
	async modify(f: TFile, t: string) { this.files.get(f.path)!.text = t; }
	async read(f: TFile) { return this.files.get(f.path)!.text ?? ""; }
	async cachedRead(f: TFile) { return this.read(f); }
	getAbstractFileByPath(p: string) { return this.getFileByPath(p); }
	async process(f: TFile, fn: (s: string) => string) { const e = this.files.get(f.path)!; e.text = fn(e.text ?? ""); this.trigger("modify", f); return e.text; }
	async readBinary(f: TFile) { const e = this.files.get(f.path)!; if (e.bin) return e.bin; return await (await fetch(e.url!)).arrayBuffer(); }
	getResourcePath(f: TFile) { return this.files.get(f.path)!.url ?? ""; }
}

export class MetadataCache extends Events {
	embeds = new Map<string, { link: string }[]>();
	constructor(private app: App) { super(); }
	getFileCache(f: TFile) { return { embeds: this.embeds.get(f.path) }; }
	getFirstLinkpathDest(l: string) { return this.app.vault.getFileByPath(l); }
}

export class Editor {
	cm: any = null;
	private pos(o: number) { const l = this.cm.state.doc.lineAt(o); return { line: l.number - 1, ch: o - l.from }; }
	posToOffset(p: { line: number; ch: number }) { return this.cm.state.doc.line(p.line + 1).from + p.ch; }
	offsetToPos(o: number) { return this.pos(o); }
	getValue() { return this.cm.state.doc.toString(); }
	getSelection() { const r = this.cm.state.selection.main; return this.cm.state.sliceDoc(r.from, r.to); }
	getCursor(w?: string) { const r = this.cm.state.selection.main; return this.pos(w === "from" ? r.from : w === "to" ? r.to : r.head); }
	replaceRange(text: string, a: any, b?: any) { const from = this.posToOffset(a); const to = b ? this.posToOffset(b) : from; this.cm.dispatch({ changes: { from, to, insert: text } }); }
	setSelection(a: any, b: any) { this.cm.dispatch({ selection: { anchor: this.posToOffset(a), head: this.posToOffset(b) } }); }
	getLine(n: number) { return this.cm.state.doc.line(n + 1).text; }
	replaceSelection(t: string) { this.cm.dispatch(this.cm.state.replaceSelection(t)); }
	scrollIntoView() {}
	setCursor(p: any) { this.cm.dispatch({ selection: { anchor: this.posToOffset(p) }, scrollIntoView: true }); }
	focus() { this.cm.focus(); }
}
export class View extends Events {}
export class MarkdownView extends View { editor = new Editor(); constructor(public file: TFile) { super(); } }

export class WorkspaceLeaf {
	view: any = null;
	constructor(public app: App, public container: HTMLElement) {}
	async setViewState(s: { type: string }) {
		const ctor = this.app.workspace.viewCreators.get(s.type)!;
		this.view = ctor(this);
		this.container.innerHTML = "";
		this.container.appendChild(this.view.containerEl);
		await this.view.onOpen();
	}
	async loadIfDeferred() {}
	async openFile(f: TFile) { this.app.workspace.active = f; this.app.workspace.trigger("file-open", f); }
	updateHeader() { const t = this.container.querySelector(".view-header-title"); if (t && this.view?.getDisplayText) t.textContent = this.view.getDisplayText(); }
}

export class Workspace extends Events {
	viewCreators = new Map<string, (l: WorkspaceLeaf) => any>();
	leaves: WorkspaceLeaf[] = [];
	active: TFile | null = null;
	md: MarkdownView | null = null;
	constructor(private app: App, private right: HTMLElement) { super(); }
	getLeavesOfType(t: string) { if (t === "markdown") return this.md ? [{ view: this.md }] as any : []; return this.leaves.filter((l) => l.view?.getViewType?.() === t); }
	updateOptions() { (window as any).__updateOptions?.(); }
	getRightLeaf(_?: boolean) { const l = new WorkspaceLeaf(this.app, this.right); this.leaves.push(l); return l; }
	getLeaf() { return new WorkspaceLeaf(this.app, document.createElement("div")); }
	async revealLeaf() {}
	getActiveFile() { return this.active; }
	getActiveViewOfType() { return this.md; }
	onLayoutReady(fn: () => void) { setTimeout(fn, 0); }
}

export class FileManager {
	async getAvailablePathForAttachment(n: string) { return "attachments/" + n; }
	generateMarkdownLink(f: TFile) { return `[[${f.name}]]`; }
}
export class App {
	vault: Vault; metadataCache: MetadataCache; workspace: Workspace; fileManager = new FileManager();
	constructor(right: HTMLElement) {
		this.vault = new Vault();
		this.metadataCache = new MetadataCache(this);
		this.workspace = new Workspace(this, right);
	}
}

export class Component {
	registerEvent() {} register() {} registerInterval(n: number) { return n; }
	registerDomEvent(el: HTMLElement, ev: string, fn: any) { el.addEventListener(ev, fn); }
}

export class ItemView extends Component {
	containerEl: HTMLElement; contentEl: HTMLElement; app: App;
	constructor(public leaf: WorkspaceLeaf) {
		super();
		this.app = leaf.app;
		this.containerEl = document.createElement("div");
		this.containerEl.className = "workspace-leaf-content";
		const h = (this.containerEl as any).createDiv({ cls: "view-header" });
		h.createDiv({ cls: "view-header-title", text: "Mind map" });
		this.contentEl = (this.containerEl as any).createDiv({ cls: "view-content" });
	}
	async onOpen() {}
}

export class Modal {
	containerEl: HTMLElement; modalEl: HTMLElement; titleEl: HTMLElement; contentEl: HTMLElement;
	constructor(public app: App) {
		this.containerEl = document.createElement("div"); this.containerEl.className = "modal-container mod-dim";
		(this.containerEl as any).createDiv({ cls: "modal-bg" });
		this.modalEl = (this.containerEl as any).createDiv({ cls: "modal" });
		(this.modalEl as any).createDiv({ cls: "modal-close-button" });
		const h = (this.modalEl as any).createDiv({ cls: "modal-header" });
		this.titleEl = h.createDiv({ cls: "modal-title" });
		this.contentEl = (this.modalEl as any).createDiv({ cls: "modal-content" });
	}
	open() { document.body.appendChild(this.containerEl); (this as any).onOpen?.(); }
	close() { this.containerEl.remove(); (this as any).onClose?.(); }
}

class Comp { constructor(public el: HTMLElement) {} }
class TextComponent extends Comp {
	inputEl: HTMLInputElement;
	constructor(p: HTMLElement, tag = "input") { super(p); this.inputEl = (p as any).createEl(tag, tag === "input" ? { type: "text" } : {}); }
	setValue(v: string) { this.inputEl.value = v; return this; }
	setPlaceholder(v: string) { this.inputEl.placeholder = v; return this; }
	onChange(fn: (v: string) => any) { this.inputEl.addEventListener("input", () => fn(this.inputEl.value)); return this; }
}
class ToggleComponent extends Comp {
	toggleEl: HTMLElement; private v = false; private fn?: (v: boolean) => any;
	constructor(p: HTMLElement) { super(p); this.toggleEl = (p as any).createDiv({ cls: "checkbox-container" }); this.toggleEl.createEl("input", { type: "checkbox" } as any); this.toggleEl.onclick = () => this.setValue(!this.v, true); }
	setValue(v: boolean, fire = false) { this.v = v; this.toggleEl.classList.toggle("is-enabled", v); if (fire) this.fn?.(v); return this; }
	onChange(fn: (v: boolean) => any) { this.fn = fn; return this; }
}
class DropdownComponent extends Comp {
	selectEl: HTMLSelectElement;
	constructor(p: HTMLElement) { super(p); this.selectEl = (p as any).createEl("select", { cls: "dropdown" }); }
	addOption(v: string, t: string) { const o = document.createElement("option"); o.value = v; o.textContent = t; this.selectEl.appendChild(o); return this; }
	setValue(v: string) { this.selectEl.value = v; return this; }
	onChange(fn: (v: string) => any) { this.selectEl.addEventListener("change", () => fn(this.selectEl.value)); return this; }
}
class ButtonComponent extends Comp {
	buttonEl: HTMLButtonElement;
	constructor(p: HTMLElement) { super(p); this.buttonEl = (p as any).createEl("button"); }
	setButtonText(t: string) { this.buttonEl.textContent = t; return this; }
	setCta() { this.buttonEl.classList.add("mod-cta"); return this; }
	setDisabled(d: boolean) { this.buttonEl.disabled = d; return this; }
	onClick(fn: () => any) { this.buttonEl.addEventListener("click", fn); return this; }
}

export class Setting {
	settingEl: HTMLElement; private nameEl: HTMLElement; private descEl: HTMLElement; private controlEl: HTMLElement;
	constructor(parent: HTMLElement) {
		this.settingEl = (parent as any).createDiv({ cls: "setting-item" });
		const info = (this.settingEl as any).createDiv({ cls: "setting-item-info" });
		this.nameEl = info.createDiv({ cls: "setting-item-name" });
		this.descEl = info.createDiv({ cls: "setting-item-description" });
		this.controlEl = (this.settingEl as any).createDiv({ cls: "setting-item-control" });
	}
	setName(n: string) { this.nameEl.textContent = n; return this; }
	setDesc(d: string) { this.descEl.textContent = d; return this; }
	setHeading() { this.settingEl.classList.add("setting-item-heading"); return this; }
	addText(cb: (t: TextComponent) => any) { cb(new TextComponent(this.controlEl)); return this; }
	addTextArea(cb: (t: TextComponent) => any) { cb(new TextComponent(this.controlEl, "textarea")); return this; }
	addToggle(cb: (t: ToggleComponent) => any) { cb(new ToggleComponent(this.controlEl)); return this; }
	addDropdown(cb: (t: DropdownComponent) => any) { cb(new DropdownComponent(this.controlEl)); return this; }
	addButton(cb: (t: ButtonComponent) => any) { cb(new ButtonComponent(this.controlEl)); return this; }
}

export class Plugin extends Component {
	app: App; manifest: any; private data: any = null;
	constructor(app: App, manifest: any) { super(); this.app = app; this.manifest = manifest; }
	registerView(t: string, fn: (l: WorkspaceLeaf) => any) { this.app.workspace.viewCreators.set(t, fn); }
	registerObsidianProtocolHandler(a: string, fn: any) { (window as any).__protocol = fn; }
	addRibbonIcon() {}
	addCommand(c: { id: string; callback?: () => any; checkCallback?: (c: boolean) => any; editorCallback?: (e: any) => any; editorCheckCallback?: (c: boolean, e: any, v: any) => any }) { const md = () => this.app.workspace.md!; ((window as any).__commands ??= {})[c.id] = c.callback ?? (c.editorCallback ? () => c.editorCallback!(md().editor) : c.editorCheckCallback ? () => c.editorCheckCallback!(false, md().editor, md()) : () => c.checkCallback!(false)); }
	registerEditorExtension(e: any) { (window as any).__ext = e; }
	registerMarkdownCodeBlockProcessor(lang: string, fn: any) { (window as any).__codeblock = fn; }
	addSettingTab(t: any) { (window as any).__settingTab = t; }
	addStatusBarItem() { return (document.getElementById("statusbar") as any).createDiv({ cls: "status-bar-item" }); }
	async loadData() { return this.data; }
	async saveData(d: any) { this.data = JSON.parse(JSON.stringify(d)); }
}

export class PluginSettingTab {
	containerEl: HTMLElement;
	constructor(public app: App, public plugin: Plugin) { this.containerEl = document.createElement("div"); this.containerEl.className = "vertical-tab-content"; }
}
