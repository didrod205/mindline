import { App, MarkdownView } from "obsidian";
import { EditorState, RangeSetBuilder } from "@codemirror/state";
import { EditorView, Decoration, ViewPlugin } from "@codemirror/view";
import Plugin from "../src/main";

const q = new URLSearchParams(location.search);
const NOTE = q.get("note") ?? `# Q1 launch plan

## Goals
- Ship v2 on **March 3**
	- Web first, iOS one week later
	- Payments QA: 14 bugs left
- 2,000 paying teams by end of Q1
- Cut onboarding to under 5 minutes

## Team
- Tom hires a contract QA by Jan 10 ($8k)
- Mei owns launch marketing
- Ana runs the weekly sync

## Marketing
- Waitlist page before Christmas
- Webinar in February
	- Invite the top 50 beta users
- Paid ads paused until launch

## Risks
- Stripe migration not finished
- iOS review can take 2 weeks
- Support load in launch week

## Next steps
- [ ] Freeze features on Feb 10
- [ ] Draft the launch email
- [ ] Book the webinar date
`;

const lineDeco = ViewPlugin.fromClass(class {
	decorations: any;
	constructor(v: EditorView) { this.decorations = this.build(v); }
	update(u: any) { if (u.docChanged) this.decorations = this.build(u.view); }
	build(v: EditorView) {
		const b = new RangeSetBuilder<Decoration>();
		for (let i = 1; i <= v.state.doc.lines; i++) {
			const l = v.state.doc.line(i);
			const m = l.text.match(/^(#{1,6}) /);
			if (m) b.add(l.from, l.from, Decoration.line({ class: `HyperMD-header HyperMD-header-${m[1].length}` }));
		}
		return b.finish();
	}
}, { decorations: (v) => v.decorations });

(async () => {
	const app = new App(document.getElementById("right")!);
	(window as any).app = app;
	const note = app.vault.addText("Work/Q1 launch plan.md", NOTE);
	app.workspace.active = note;
	const mv = new MarkdownView(note);
	app.workspace.md = mv;
	const plugin = new (Plugin as any)(app, { dir: ".obsidian/plugins/mindline", id: "mindline" });
	(window as any).plugin = plugin;
	await plugin.onload();
	if (q.get("key")) { plugin.settings.licenseKey = q.get("key"); plugin.settings.instanceId = q.get("inst") ?? "test"; plugin.settings.licenseEmail = "maya@example.com"; }
	if (q.get("dir")) plugin.settings.direction = q.get("dir");
	const view = new EditorView({
		parent: document.getElementById("editor")!,
		state: EditorState.create({ doc: NOTE, extensions: [EditorView.lineWrapping, lineDeco, EditorView.updateListener.of((u) => {
			if (u.docChanged) { app.vault.files.get(note.path)!.text = u.state.doc.toString(); app.workspace.trigger("editor-change", mv.editor, mv); }
		})] }),
	});
	mv.editor.cm = view;
	(window as any).view = view;
	await plugin.openView();
	(window as any).ready = true;
})();
