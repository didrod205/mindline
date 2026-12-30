import { App, ItemView, MarkdownView, Menu, Modal, Notice, Plugin, PluginSettingTab, Setting, TFile, WorkspaceLeaf, normalizePath, setIcon } from "obsidian";
import { MAX_AI_CHARS, MapNode, ParseOptions, countNodes, exportName, findNode, indentIdeas, normalizeOutline, parseNote, pathTo } from "./core";
import { MindMap } from "./render";
import { AiResult, Auth, ProError, TRIAL_RUNS, activateLicense, aiExpand, aiMap, buyUrl, deactivateLicense, newTrialId, utcDay } from "./pro";

const VIEW_TYPE = "mindline-view";

interface MindlineSettings {
	headings: boolean;
	lists: boolean;
	maxDepth: number;
	direction: "right" | "both";
	colorful: boolean;
	exportFolder: string;
	licenseKey: string;
	instanceId: string;
	licenseEmail: string;
	licensePlan: string;
	trialId: string;
	trialDay: string;
	trialLeft: number;
}

const DEFAULT_SETTINGS: MindlineSettings = {
	headings: true,
	lists: true,
	maxDepth: 0,
	direction: "right",
	colorful: true,
	exportFolder: "",
	licenseKey: "",
	instanceId: "",
	licenseEmail: "",
	licensePlan: "",
	trialId: "",
	trialDay: "",
	trialLeft: TRIAL_RUNS,
};

export default class MindlinePlugin extends Plugin {
	settings: MindlineSettings = { ...DEFAULT_SETTINGS };
	/** folded branches per file, kept while Obsidian is open */
	folded = new Map<string, Set<string>>();

	async onload() {
		await this.loadSettings();
		if (!this.settings.trialId) {
			this.settings.trialId = newTrialId();
			await this.saveSettings();
		}
		this.registerView(VIEW_TYPE, (leaf) => new MindlineView(leaf, this));
		this.addRibbonIcon("network", "Open mind map", () => void this.openView());
		this.addCommand({ id: "open", name: "Open mind map of the current note", callback: () => void this.openView() });
		this.addCommand({ id: "open-tab", name: "Open mind map in a new tab", callback: () => void this.openView(true) });
		this.addCommand({
			id: "ai-map",
			name: "Map this note with AI (Pro)",
			checkCallback: (checking) => {
				const f = this.app.workspace.getActiveFile();
				if (!f || f.extension !== "md") return false;
				if (!checking) void this.aiMapFile(f);
				return true;
			},
		});
		this.addCommand({ id: "export-png", name: "Export mind map as PNG", callback: () => void this.withView((v) => v.export("png")) });
		this.addCommand({ id: "export-svg", name: "Export mind map as SVG", callback: () => void this.withView((v) => v.export("svg")) });

		this.registerMarkdownCodeBlockProcessor("mindline", (src, el, ctx) => {
			const title = ctx.sourcePath.split("/").pop()?.replace(/\.md$/, "") ?? "Map";
			const root = parseNote(src, title, { headings: true, lists: true, maxDepth: 0 });
			const host = el.createDiv({ cls: "mindline-embed" });
			const folded = new Set<string>();
			const map = new MindMap(host, { direction: this.settings.direction, colorful: this.settings.colorful, collapsed: folded, interactive: true });
			map.setOptions({
				onToggle: (n) => {
					if (folded.has(n.id)) folded.delete(n.id);
					else folded.add(n.id);
					map.render(root);
				},
			});
			// draw after the element is in the page so it can measure its width
			window.requestAnimationFrame(() => map.render(root, true));
		});

		this.addSettingTab(new MindlineSettingTab(this.app, this));
	}

	onunload() {}

	async loadSettings() {
		this.settings = Object.assign({}, DEFAULT_SETTINGS, (await this.loadData()) as Partial<MindlineSettings> | null);
	}
	async saveSettings() {
		await this.saveData(this.settings);
		this.app.workspace.getLeavesOfType(VIEW_TYPE).forEach((l) => {
			if (l.view instanceof MindlineView) void l.view.refresh(true);
		});
	}
	parseOptions(): ParseOptions {
		const s = this.settings;
		return { headings: s.headings, lists: s.lists, maxDepth: s.maxDepth };
	}
	foldedFor(path: string): Set<string> {
		let s = this.folded.get(path);
		if (!s) {
			s = new Set();
			this.folded.set(path, s);
		}
		return s;
	}

	async openView(newTab = false) {
		const { workspace } = this.app;
		let leaf: WorkspaceLeaf | null = newTab ? null : workspace.getLeavesOfType(VIEW_TYPE)[0] ?? null;
		if (!leaf) {
			leaf = newTab ? workspace.getLeaf("tab") : workspace.getRightLeaf(false);
			if (!leaf) return;
			await leaf.setViewState({ type: VIEW_TYPE, active: true });
		}
		await workspace.revealLeaf(leaf);
	}

	private async withView(fn: (v: MindlineView) => Promise<void>) {
		const leaf = this.app.workspace.getLeavesOfType(VIEW_TYPE)[0];
		if (!leaf) {
			await this.openView();
		}
		const v = this.app.workspace.getLeavesOfType(VIEW_TYPE)[0]?.view;
		if (v instanceof MindlineView) await fn(v);
	}

	/** Moves the editor of `file` to a line. */
	async goToLine(file: TFile, line: number) {
		if (line < 0) return;
		let leaf = this.app.workspace.getLeavesOfType("markdown").find((l) => (l.view as MarkdownView).file?.path === file.path);
		if (!leaf) {
			leaf = this.app.workspace.getLeaf(false);
			await leaf.openFile(file);
		}
		await this.app.workspace.revealLeaf(leaf);
		const view = leaf.view;
		if (!(view instanceof MarkdownView)) return;
		const pos = { line, ch: 0 };
		view.editor.setCursor(pos);
		view.editor.scrollIntoView({ from: pos, to: pos }, true);
		view.editor.focus();
	}

	/** Adds lines to a note at a 0-based line index. */
	async insertLines(file: TFile, at: number, block: string) {
		await this.app.vault.process(file, (text) => {
			const lines = text.split("\n");
			const prev = lines[at - 1] ?? "";
			const needsGap = prev.trim() !== "" && !/^\s*(?:[-*+]|\d+[.)])\s/.test(prev) && !/^#{1,6}\s/.test(prev);
			lines.splice(Math.min(at, lines.length), 0, ...(needsGap ? ["", ...block.split("\n")] : block.split("\n")));
			return lines.join("\n");
		});
	}

	// ---------- Pro ----------

	get isPro(): boolean {
		return !!(this.settings.licenseKey && this.settings.instanceId);
	}
	get trialLeft(): number {
		return this.settings.trialDay === utcDay() ? this.settings.trialLeft : TRIAL_RUNS;
	}
	trialText(): string {
		const n = this.trialLeft;
		return n > 0 ? `Free trial: ${n} AI map${n === 1 ? "" : "s"} left today` : "Free trial used up for today";
	}
	auth(): Auth {
		const s = this.settings;
		return this.isPro ? { key: s.licenseKey, instanceId: s.instanceId } : { trialId: s.trialId };
	}
	async setTrialLeft(n: number) {
		this.settings.trialDay = utcDay();
		this.settings.trialLeft = Math.max(0, n);
		await this.saveData(this.settings);
		this.app.workspace.getLeavesOfType(VIEW_TYPE).forEach((l) => {
			if (l.view instanceof MindlineView) l.view.updateFooter();
		});
	}
	openSettings() {
		const setting = (this.app as unknown as { setting?: { open(): void; openTabById(id: string): void } }).setting;
		setting?.open();
		setting?.openTabById(this.manifest.id);
	}
	upgrade(reason: string, from: string) {
		new UpgradeModal(this.app, this, reason, from).open();
	}
	private gate(from: string): boolean {
		if (this.isPro || this.trialLeft > 0) return true;
		this.upgrade(`You have used today's free trial (${TRIAL_RUNS} AI maps). It comes back tomorrow (midnight UTC). E:LAB Pro gives you up to 150 AI requests a day. The mind map itself stays free.`, from);
		return false;
	}
	private handleError(e: unknown) {
		if (e instanceof ProError && e.status === 429 && (e.limit === "trial" || e.limit === "trial_busy")) {
			if (e.limit === "trial") void this.setTrialLeft(e.trial?.remaining ?? 0);
			this.upgrade(e.message, "limit");
		} else if (e instanceof ProError && e.status === 429) new InfoModal(this.app, "Daily limit reached", e.message + " The mind map keeps working.").open();
		else if (e instanceof ProError && e.status === 401) new InfoModal(this.app, "E:LAB Pro needs attention", e.message, () => this.openSettings()).open();
		else new InfoModal(this.app, "Something went wrong", (e as Error).message || String(e)).open();
	}
	leftText(r: AiResult): string | undefined {
		if (r.trial) return `Free trial: ${r.trial.remaining} AI map${r.trial.remaining === 1 ? "" : "s"} left today.`;
		if (r.remaining !== undefined) return `${r.remaining} AI requests left today.`;
		return undefined;
	}

	private async runPro(label: string, from: string, job: () => Promise<AiResult>): Promise<AiResult | null> {
		if (!this.gate("limit")) return null;
		const working = new Notice(`${label}: working…`, 0);
		try {
			const r = await job();
			if (r.trial) await this.setTrialLeft(r.trial.remaining);
			return r;
		} catch (e) {
			this.handleError(e);
			return null;
		} finally {
			working.hide();
		}
	}

	async aiMapFile(file: TFile) {
		const text = await this.app.vault.cachedRead(file);
		if (!text.trim()) {
			new Notice("This note is empty.");
			return;
		}
		if (text.length > MAX_AI_CHARS) {
			new InfoModal(this.app, "That is a long note", `AI maps work on up to ${MAX_AI_CHARS.toLocaleString()} characters (this note has ${text.length.toLocaleString()}). Select a part, copy it into a new note, and map that.`).open();
			return;
		}
		const title = parseNote(text, file.basename).text;
		const r = await this.runPro("AI map", "ai-map", () => aiMap(this.auth(), title, text));
		if (!r) return;
		new AiMapModal(this.app, this, file, title, normalizeOutline(r.text), this.leftText(r), !!r.trial).open();
	}

	async aiExpandNode(file: TFile, node: MapNode, root: MapNode) {
		const path = pathTo(root, node.id);
		const parent = path[path.length - 2];
		const r = await this.runPro("Expand with AI", "expand", () =>
			aiExpand(this.auth(), {
				title: root.text,
				path: path.map((n) => n.text),
				children: node.children.map((c) => c.text),
				siblings: (parent?.children ?? []).filter((c) => c !== node).map((c) => c.text),
			}),
		);
		if (!r) return;
		const ideas = normalizeOutline(r.text)
			.split("\n")
			.filter((l) => /^- /.test(l))
			.map((l) => l.slice(2).trim())
			.filter(Boolean);
		if (!ideas.length) {
			new Notice("No new ideas came back. Try again.");
			return;
		}
		new IdeasModal(this.app, this, file, node, ideas, this.leftText(r), !!r.trial).open();
	}

	async exportBytes(base: string, ext: "png" | "svg", data: ArrayBuffer | string, near: TFile | null): Promise<string> {
		let folder = this.settings.exportFolder.trim();
		if (!folder) folder = near?.parent?.path ?? "";
		folder = normalizePath(folder || "/");
		if (folder !== "/" && !this.app.vault.getFolderByPath(folder)) await this.app.vault.createFolder(folder);
		const name = exportName(base, ext);
		const path = normalizePath(folder === "/" ? name : `${folder}/${name}`);
		if (typeof data === "string") await this.app.vault.create(path, data);
		else await this.app.vault.createBinary(path, data);
		return path;
	}
}

class MindlineView extends ItemView {
	private map!: MindMap;
	private file: TFile | null = null;
	private root: MapNode | null = null;
	private stage!: HTMLElement;
	private empty!: HTMLElement;
	private footer!: HTMLElement;
	private timer = 0;
	private lastText = "";

	constructor(leaf: WorkspaceLeaf, private plugin: MindlinePlugin) {
		super(leaf);
	}
	getViewType() {
		return VIEW_TYPE;
	}
	getDisplayText() {
		return this.file ? `Mind map: ${this.file.basename}` : "Mind map";
	}
	getIcon() {
		return "network";
	}

	async onOpen() {
		const c = this.contentEl;
		c.empty();
		c.addClass("mindline-view");
		const bar = c.createDiv({ cls: "mindline-toolbar" });
		const btn = (icon: string, label: string, fn: (e: MouseEvent) => void, cls = "") => {
			const b = bar.createEl("button", { cls: "clickable-icon mindline-btn " + cls, attr: { "aria-label": label } });
			setIcon(b, icon);
			b.addEventListener("click", fn);
			return b;
		};
		btn("scan", "Fit to view", () => this.map.fit());
		btn("zoom-in", "Zoom in", () => this.map.zoomBy(1.25));
		btn("zoom-out", "Zoom out", () => this.map.zoomBy(0.8));
		btn("chevrons-down-up", "Fold to main branches", () => this.foldAll(true));
		btn("chevrons-up-down", "Unfold all", () => this.foldAll(false));
		btn("download", "Export", (e) => {
			const m = new Menu();
			m.addItem((i) => i.setTitle("Export as PNG").setIcon("image").onClick(() => void this.export("png")));
			m.addItem((i) => i.setTitle("Export as SVG").setIcon("file-code").onClick(() => void this.export("svg")));
			m.addItem((i) => i.setTitle("Copy as outline").setIcon("list").onClick(() => void this.copyOutline()));
			m.showAtMouseEvent(e);
		});
		bar.createDiv({ cls: "mindline-spacer" });
		const ai = bar.createEl("button", { cls: "mindline-ai", attr: { "aria-label": "Build a mind map of this note with AI (Pro)" } });
		const aiIcon = ai.createSpan({ cls: "mindline-ai-icon" });
		setIcon(aiIcon, "sparkles");
		ai.createSpan({ text: "AI map" });
		ai.addEventListener("click", () => {
			if (this.file) void this.plugin.aiMapFile(this.file);
			else new Notice("Open a note first.");
		});

		this.stage = c.createDiv({ cls: "mindline-stage" });
		this.empty = c.createDiv({ cls: "mindline-empty" });
		this.footer = c.createDiv({ cls: "mindline-footer" });
		this.map = new MindMap(this.stage, {
			direction: this.plugin.settings.direction,
			colorful: this.plugin.settings.colorful,
			collapsed: new Set(),
			interactive: true,
			onClick: (n) => {
				this.map.select(n.id);
				if (this.file) void this.plugin.goToLine(this.file, n.line);
			},
			onToggle: (n) => this.toggle(n),
			onMenu: (n, e) => this.nodeMenu(n, e),
		});

		this.registerEvent(this.app.workspace.on("active-leaf-change", () => this.follow()));
		this.registerEvent(this.app.workspace.on("file-open", () => this.follow()));
		this.registerEvent(
			this.app.workspace.on("editor-change", (editor, info) => {
				if (info.file && this.file && info.file.path === this.file.path) this.schedule(() => this.draw(editor.getValue()));
			}),
		);
		this.registerEvent(
			this.app.vault.on("modify", (f) => {
				if (f instanceof TFile && this.file && f.path === this.file.path) this.schedule(() => void this.refresh());
			}),
		);
		this.registerEvent(
			this.app.vault.on("rename", (f) => {
				if (f instanceof TFile && this.file && f.path === this.file.path) void this.refresh(true);
			}),
		);
		this.register(() => window.clearTimeout(this.timer));
		this.updateFooter();
		this.follow();
	}

	private schedule(fn: () => void) {
		window.clearTimeout(this.timer);
		this.timer = window.setTimeout(fn, 350);
	}

	private follow() {
		const f = this.app.workspace.getActiveFile();
		if (f && f.extension === "md" && f !== this.file) {
			this.file = f;
			void this.refresh(true);
		} else if (!this.file) this.showEmpty("Open a note to see it as a mind map.");
	}

	async refresh(fit = false) {
		if (!this.file) return;
		const text = await this.app.vault.cachedRead(this.file);
		this.draw(text, fit);
	}

	private draw(text: string, fit = false) {
		if (!this.file) return;
		if (!fit && text === this.lastText) return;
		this.lastText = text;
		const s = this.plugin.settings;
		this.root = parseNote(text, this.file.basename, this.plugin.parseOptions());
		this.map.setOptions({ direction: s.direction, colorful: s.colorful, collapsed: this.plugin.foldedFor(this.file.path) });
		if (countNodes(this.root) <= 1) {
			this.showEmpty("No headings or lists in this note yet. Add some and they show up here as branches, or press AI map to build a map from the text.");
		} else {
			this.empty.hide();
			this.stage.show();
		}
		this.map.render(this.root, fit);
		(this.leaf as unknown as { updateHeader?: () => void }).updateHeader?.();
	}

	private showEmpty(msg: string) {
		this.empty.setText(msg);
		this.empty.show();
		if (!this.root || countNodes(this.root) <= 1) this.stage.hide();
	}

	updateFooter() {
		this.footer.empty();
		if (this.plugin.isPro) {
			this.footer.hide();
			return;
		}
		this.footer.show();
		this.footer.createSpan({ text: this.plugin.trialText() + " · " });
		this.footer.createEl("a", { text: "Get 150 a day with Pro", href: buyUrl("panel") });
	}

	private toggle(n: MapNode) {
		if (!this.file || !this.root) return;
		const set = this.plugin.foldedFor(this.file.path);
		if (set.has(n.id)) set.delete(n.id);
		else set.add(n.id);
		this.map.render(this.root);
	}

	private foldAll(fold: boolean) {
		if (!this.file || !this.root) return;
		const set = this.plugin.foldedFor(this.file.path);
		set.clear();
		if (fold) this.root.children.forEach((c) => c.children.length && set.add(c.id));
		this.map.render(this.root, true);
	}

	private nodeMenu(n: MapNode, e: MouseEvent) {
		const file = this.file;
		const root = this.root;
		if (!file || !root) return;
		const m = new Menu();
		if (n.line >= 0) m.addItem((i) => i.setTitle("Go to line").setIcon("arrow-right").onClick(() => void this.plugin.goToLine(file, n.line)));
		if (n.children.length) m.addItem((i) => i.setTitle(this.plugin.foldedFor(file.path).has(n.id) ? "Show branch" : "Fold branch").setIcon("chevrons-down-up").onClick(() => this.toggle(n)));
		m.addItem((i) => i.setTitle("Copy branch as list").setIcon("copy").onClick(() => void this.copyOutline(n)));
		m.addSeparator();
		m.addItem((i) =>
			i
				.setTitle("Expand with AI (Pro)")
				.setIcon("sparkles")
				.onClick(() => void this.plugin.aiExpandNode(file, n, root)),
		);
		m.showAtMouseEvent(e);
	}

	private async copyOutline(n?: MapNode) {
		if (!this.root) return;
		const start = n ?? this.root;
		const out: string[] = [];
		const go = (x: MapNode, d: number) => {
			out.push("\t".repeat(d) + "- " + x.text);
			x.children.forEach((c) => go(c, d + 1));
		};
		go(start, 0);
		await navigator.clipboard.writeText(out.join("\n"));
		new Notice("Copied as an outline.");
	}

	async export(ext: "png" | "svg") {
		if (!this.root || countNodes(this.root) <= 1) {
			new Notice("Nothing to export yet.");
			return;
		}
		try {
			const data = ext === "png" ? await this.map.toPng() : this.map.toSvg(true).svg;
			const path = await this.plugin.exportBytes(this.root.text, ext, data, this.file);
			new Notice(`Saved ${path}`);
		} catch (e) {
			new Notice(`Export failed: ${(e as Error).message}`);
		}
	}
}

class AiMapModal extends Modal {
	private value: string;
	private map!: MindMap;
	private timer = 0;
	constructor(
		app: App,
		private plugin: MindlinePlugin,
		private file: TFile,
		private title: string,
		outline: string,
		private left: string | undefined,
		private trial: boolean,
	) {
		super(app);
		this.value = outline;
	}
	private root(): MapNode {
		return parseNote(this.value, this.title, { headings: false, lists: true, maxDepth: 0 });
	}
	onOpen() {
		const c = this.contentEl;
		this.modalEl.addClass("mindline-modal");
		this.titleEl.setText(`AI map: ${this.title}`);
		c.createEl("p", { cls: "mindline-muted", text: "Check the map, edit the outline if you like, then save it." });
		const host = c.createDiv({ cls: "mindline-preview" });
		const s = this.plugin.settings;
		this.map = new MindMap(host, { direction: s.direction, colorful: s.colorful, collapsed: new Set(), interactive: true });
		const ta = c.createEl("textarea", { cls: "mindline-text" });
		ta.value = this.value;
		ta.rows = 6;
		ta.addEventListener("input", () => {
			this.value = ta.value;
			window.clearTimeout(this.timer);
			this.timer = window.setTimeout(() => this.map.render(this.root(), true), 300);
		});
		if (this.left) {
			const r = c.createEl("p", { cls: "mindline-trial", text: this.left + " " });
			if (this.trial) r.createEl("a", { text: "Get 150 a day with Pro", href: buyUrl("result") });
		}
		new Setting(c)
			.addButton((b) =>
				b.setButtonText("Copy").onClick(() => {
					void navigator.clipboard.writeText(this.value).then(() => new Notice("Copied."));
				}),
			)
			.addButton((b) =>
				b.setButtonText("Add to end of note").onClick(() => {
					void this.addToNote();
				}),
			)
			.addButton((b) =>
				b
					.setButtonText("Save as new note")
					.setCta()
					.onClick(() => void this.saveNew()),
			);
		window.requestAnimationFrame(() => this.map.render(this.root(), true));
	}
	private async addToNote() {
		await this.app.vault.process(this.file, (t) => t.replace(/\s*$/, "") + "\n\n## Mind map\n\n" + this.value.trim() + "\n");
		new Notice("Added to the note.");
		this.close();
	}
	private async saveNew() {
		const folder = this.file.parent?.path ?? "";
		let name = `${this.file.basename} (map)`;
		let path = normalizePath(folder ? `${folder}/${name}.md` : `${name}.md`);
		for (let i = 2; this.app.vault.getAbstractFileByPath(path); i++) {
			name = `${this.file.basename} (map ${i})`;
			path = normalizePath(folder ? `${folder}/${name}.md` : `${name}.md`);
		}
		const f = await this.app.vault.create(path, `# ${this.title}\n\nMap of [[${this.file.basename}]].\n\n${this.value.trim()}\n`);
		await this.app.workspace.getLeaf("tab").openFile(f);
		this.close();
	}
	onClose() {
		window.clearTimeout(this.timer);
		this.contentEl.empty();
	}
}

class IdeasModal extends Modal {
	private picked: boolean[];
	constructor(
		app: App,
		private plugin: MindlinePlugin,
		private file: TFile,
		private node: MapNode,
		private ideas: string[],
		private left: string | undefined,
		private trial: boolean,
	) {
		super(app);
		this.picked = ideas.map(() => true);
	}
	onOpen() {
		const c = this.contentEl;
		this.titleEl.setText(`Ideas for "${this.node.text}"`);
		c.createEl("p", { cls: "mindline-muted", text: "Pick the ones to add. They go into the note under this branch." });
		const list = c.createDiv({ cls: "mindline-ideas" });
		this.ideas.forEach((t, i) => {
			const row = list.createEl("label", { cls: "mindline-idea" });
			const cb = row.createEl("input", { type: "checkbox" });
			cb.checked = true;
			cb.addEventListener("change", () => (this.picked[i] = cb.checked));
			row.createSpan({ text: t });
		});
		if (this.left) {
			const r = c.createEl("p", { cls: "mindline-trial", text: this.left + " " });
			if (this.trial) r.createEl("a", { text: "Get 150 a day with Pro", href: buyUrl("result") });
		}
		new Setting(c)
			.addButton((b) => b.setButtonText("Cancel").onClick(() => this.close()))
			.addButton((b) =>
				b
					.setButtonText("Add to note")
					.setCta()
					.onClick(() => void this.add()),
			);
	}
	private async add() {
		const chosen = this.ideas.filter((_, i) => this.picked[i]);
		if (!chosen.length) {
			this.close();
			return;
		}
		// re-read the note: it may have changed since the map was drawn
		const text = await this.app.vault.read(this.file);
		const root = parseNote(text, this.file.basename, this.plugin.parseOptions());
		const now = findNode(root, this.node.id);
		if (!now || now.text !== this.node.text) {
			new Notice("The note changed. Open the map again and retry.");
			return;
		}
		await this.plugin.insertLines(this.file, now.insertAt, indentIdeas(chosen, now.childIndent));
		new Notice(`Added ${chosen.length} idea${chosen.length === 1 ? "" : "s"}.`);
		this.close();
	}
	onClose() {
		this.contentEl.empty();
	}
}

class UpgradeModal extends Modal {
	constructor(app: App, private plugin: MindlinePlugin, private reason: string, private from: string) {
		super(app);
	}
	onOpen() {
		const c = this.contentEl;
		this.titleEl.setText(this.from === "limit" ? "Free trial used up for today" : "This is an E:LAB Pro feature");
		c.addClass("mindline-upgrade");
		c.createEl("p", { text: this.reason });
		const ul = c.createEl("ul");
		[
			"Turn meeting notes, articles or transcripts into a clean mind map in one click",
			"Right-click any branch and let AI suggest new ideas under it",
			"No API key to set up, up to 150 AI requests a day",
			"The same key also unlocks Pro in Vault Tidy, Tapescript, Tighten and Paste Kit",
		].forEach((t) => ul.createEl("li", { text: t }));
		c.createEl("p", { cls: "mindline-muted", text: "$29/year ($2.42 a month) or $4/month. 30-day money-back guarantee, cancel anytime. Your key appears right after checkout." });
		new Setting(c)
			.addButton((b) =>
				b.setButtonText("I have a key").onClick(() => {
					this.close();
					this.plugin.openSettings();
				}),
			)
			.addButton((b) =>
				b
					.setButtonText("See plans")
					.setCta()
					.onClick(() => {
						window.open(buyUrl(this.from));
						this.close();
					}),
			);
	}
	onClose() {
		this.contentEl.empty();
	}
}

class InfoModal extends Modal {
	constructor(app: App, private heading: string, private body: string, private settings?: () => void) {
		super(app);
	}
	onOpen() {
		this.titleEl.setText(this.heading);
		this.contentEl.createEl("p", { text: this.body });
		const s = new Setting(this.contentEl);
		if (this.settings)
			s.addButton((b) =>
				b.setButtonText("Open settings").onClick(() => {
					this.close();
					this.settings?.();
				}),
			);
		s.addButton((b) => b.setButtonText("OK").setCta().onClick(() => this.close()));
	}
	onClose() {
		this.contentEl.empty();
	}
}

class MindlineSettingTab extends PluginSettingTab {
	constructor(app: App, private plugin: MindlinePlugin) {
		super(app, plugin);
	}

	private async deactivate() {
		const s = this.plugin.settings;
		await deactivateLicense(s.licenseKey, s.instanceId);
		s.licenseKey = s.instanceId = s.licenseEmail = s.licensePlan = "";
		await this.plugin.saveSettings();
		this.display();
	}

	private async activate(key: string, button: { setDisabled(d: boolean): unknown }) {
		const s = this.plugin.settings;
		if (!key) return;
		button.setDisabled(true);
		try {
			const r = await activateLicense(key, `Mindline on ${this.app.vault.getName()}`);
			s.licenseKey = key.toUpperCase();
			s.instanceId = r.instanceId;
			s.licenseEmail = r.email ?? "";
			s.licensePlan = r.plan ?? "";
			await this.plugin.saveSettings();
			new Notice("E:LAB Pro activated.");
			this.display();
		} catch (e) {
			new Notice((e as Error).message);
			button.setDisabled(false);
		}
	}

	display() {
		const { containerEl } = this;
		containerEl.empty();
		const s = this.plugin.settings;
		const save = () => void this.plugin.saveSettings();

		new Setting(containerEl).setName("Map").setHeading();
		new Setting(containerEl)
			.setName("Headings")
			.setDesc("Headings become branches.")
			.addToggle((t) =>
				t.setValue(s.headings).onChange((v) => {
					s.headings = v;
					save();
				}),
			);
		new Setting(containerEl)
			.setName("Lists")
			.setDesc("Bullet, numbered and task list items become branches.")
			.addToggle((t) =>
				t.setValue(s.lists).onChange((v) => {
					s.lists = v;
					save();
				}),
			);
		new Setting(containerEl)
			.setName("Depth")
			.setDesc("How many levels to show. Deeper branches stay in the note.")
			.addDropdown((d) => {
				d.addOption("0", "All levels");
				for (const n of [2, 3, 4, 5]) d.addOption(String(n), `${n} levels`);
				d.setValue(String(s.maxDepth)).onChange((v) => {
					s.maxDepth = Number(v) || 0;
					save();
				});
			});
		new Setting(containerEl)
			.setName("Layout")
			.addDropdown((d) =>
				d
					.addOption("right", "Branches to the right")
					.addOption("both", "Branches on both sides")
					.setValue(s.direction)
					.onChange((v) => {
						s.direction = v === "both" ? "both" : "right";
						save();
					}),
			);
		new Setting(containerEl)
			.setName("Colored branches")
			.setDesc("Each main branch gets its own color. Off uses your accent color.")
			.addToggle((t) =>
				t.setValue(s.colorful).onChange((v) => {
					s.colorful = v;
					save();
				}),
			);
		new Setting(containerEl)
			.setName("Export folder")
			.setDesc("Where PNG and SVG exports go. Empty means next to the note.")
			.addText((t) =>
				t
					.setPlaceholder("Attachments/maps")
					.setValue(s.exportFolder)
					.onChange((v) => {
						s.exportFolder = v;
						void this.plugin.saveData(s);
					}),
			);

		new Setting(containerEl).setName("E:LAB Pro").setHeading();
		const box = containerEl.createDiv({ cls: "mindline-pro-box" });
		if (this.plugin.isPro) {
			box.createEl("p", { text: `Pro is active${s.licenseEmail ? ` for ${s.licenseEmail}` : ""}. Thanks for supporting E:LAB.` });
			new Setting(containerEl)
				.setName("License key")
				.setDesc(s.licenseKey.replace(/^(VT-\w{5})-.*$/, "$1-•••••-•••••-•••••"))
				.addButton((b) => b.setButtonText("Deactivate on this device").onClick(() => void this.deactivate()));
		} else {
			box.createEl("p", {
				text: "The mind map, folding, export and code blocks are free forever and run on your device. Pro adds AI maps (turn any note into a structured map) and AI idea expansion for a branch, which run on our server (Cloudflare). One E:LAB Pro key also unlocks Pro in Vault Tidy, Tapescript, Tighten and Paste Kit.",
			});
			box.createEl("p", { cls: "mindline-trial", text: `${this.plugin.trialText()} (no key needed, resets at midnight UTC).` });
			box.createEl("p", { cls: "mindline-muted", text: "$29/year ($2.42 a month) or $4/month · 30-day money-back guarantee · Already have a Vault Tidy Pro key? It works here too." });
			let key = "";
			new Setting(containerEl)
				.setName("License key")
				.setDesc("Paste your E:LAB Pro (Vault Tidy Pro) key.")
				.addText((t) => t.setPlaceholder("VT-XXXXX-XXXXX-XXXXX-XXXXX").onChange((v) => (key = v.trim())))
				.addButton((b) =>
					b
						.setButtonText("Activate")
						.setCta()
						.onClick(() => void this.activate(key, b)),
				);
			new Setting(containerEl).setName("Get E:LAB Pro").addButton((b) => b.setButtonText("See plans").onClick(() => window.open(buyUrl("settings"))));
		}
	}
}
