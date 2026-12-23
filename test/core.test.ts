import { test } from "node:test";
import assert from "node:assert/strict";
import { countNodes, exportName, findNode, indentIdeas, layout, nodeAtLine, normalizeOutline, parseNote, plainLabel, wrapText } from "../src/core";

const NOTE = `---
tags: [work]
---
# Launch plan

Intro paragraph.

## Goals
- Ship v2 by **March**
	- Beta in Feb
- Hire [[People/Ana|Ana]]

## Risks
Some text.

\`\`\`
- not an item
## not a heading
\`\`\`

### Budget
1. Ads
2. Events
`;

test("title comes from the single H1, frontmatter and code are skipped", () => {
	const r = parseNote(NOTE, "file");
	assert.equal(r.text, "Launch plan");
	assert.deepEqual(r.children.map((c) => c.text), ["Goals", "Risks"]);
	const goals = r.children[0];
	assert.deepEqual(goals.children.map((c) => c.text), ["Ship v2 by March", "Hire Ana"]);
	assert.equal(goals.children[0].children[0].text, "Beta in Feb");
	const risks = r.children[1];
	assert.deepEqual(risks.children.map((c) => c.text), ["Budget"]);
	assert.deepEqual(risks.children[0].children.map((c) => c.text), ["Ads", "Events"]);
	assert.equal(countNodes(r), 9);
});

test("no H1 or several H1s: the file name is the root", () => {
	assert.equal(parseNote("- a\n- b", "Ideas").text, "Ideas");
	const r = parseNote("# A\n# B\n- x", "Doc");
	assert.equal(r.text, "Doc");
	assert.deepEqual(r.children.map((c) => c.text), ["A", "B"]);
	assert.equal(r.children[1].children[0].text, "x");
});

test("line ranges and insert points", () => {
	const lines = NOTE.split("\n");
	const r = parseNote(NOTE, "file");
	const goals = r.children[0];
	assert.equal(lines[goals.line], "## Goals");
	// ideas for "Goals" go after its last list line
	assert.equal(lines[goals.insertAt - 1], "- Hire [[People/Ana|Ana]]");
	const ship = goals.children[0];
	assert.equal(lines[ship.insertAt - 1], "\t- Beta in Feb");
	assert.equal(ship.childIndent, "\t");
	// Risks has text and a sub-heading: insert after "Some text." / the code block, before ### Budget
	const risks = r.children[1];
	assert.equal(lines[risks.insertAt - 1], "```");
	assert.equal(nodeAtLine(r, lines.indexOf("\t- Beta in Feb"))?.text, "Beta in Feb");
	assert.equal(nodeAtLine(r, lines.indexOf("Some text."))?.text, "Risks");
	assert.equal(findNode(r, ship.id)?.text, "Ship v2 by March");
});

test("options: lists only, headings only, depth", () => {
	const lists = parseNote(NOTE, "f", { headings: false, lists: true, maxDepth: 0 });
	assert.deepEqual(lists.children.map((c) => c.text), ["Ship v2 by March", "Hire Ana", "Ads", "Events"]);
	const heads = parseNote(NOTE, "f", { headings: true, lists: false, maxDepth: 0 });
	assert.equal(countNodes(heads), 4);
	const shallow = parseNote(NOTE, "f", { headings: true, lists: true, maxDepth: 1 });
	assert.equal(countNodes(shallow), 3);
});

test("plain labels", () => {
	assert.equal(plainLabel("**Bold** and `code` [link](http://x) ==hi== ^abc12"), "Bold and code link hi");
	assert.equal(plainLabel("[[Note#Part]] ![[img.png]]"), "Note > Part");
	assert.equal(plainLabel("[ ] task"), "[ ] task");
});

const measure = (t: string) => t.length * 7;
test("wrapping long and CJK labels", () => {
	assert.deepEqual(wrapText("short", 1, measure, 100), ["short"]);
	const w = wrapText("one two three four five six seven", 1, measure, 70);
	assert.ok(w.length > 1 && w.every((l) => measure(l) <= 70));
	const k = wrapText("가나다라마바사아자차카타파하", 1, measure, 35);
	assert.ok(k.length >= 2 && k.every((l) => measure(l) <= 35));
});

test("layout: parents centered on children, no overlaps, collapse, both sides", () => {
	const r = parseNote(NOTE, "f");
	const o = { measure, lineHeight: () => 20, maxWidth: 200, gapX: 40, gapY: 10, collapsed: new Set<string>(), direction: "right" as const };
	const L = layout(r, o);
	assert.equal(L.boxes.length, 9);
	const goals = L.boxes.find((b) => b.node.text === "Goals")!;
	const kids = L.boxes.filter((b) => b.parent === goals);
	const mid = (kids[0].y + kids[kids.length - 1].y + kids[kids.length - 1].h) / 2;
	assert.ok(Math.abs(goals.y + goals.h / 2 - mid) < 25);
	assert.ok(kids.every((k) => k.x > goals.x + goals.w));
	// same column boxes never overlap vertically
	const byX = new Map<number, typeof L.boxes>();
	for (const b of L.boxes) byX.set(b.depth, [...(byX.get(b.depth) ?? []), b]);
	for (const col of byX.values()) {
		const s = [...col].sort((a, b) => a.y - b.y);
		for (let i = 1; i < s.length; i++) assert.ok(s[i].y >= s[i - 1].y + s[i - 1].h - 0.01);
	}
	const c = layout(r, { ...o, collapsed: new Set([r.children[0].id]) });
	assert.equal(c.boxes.length, 6);
	assert.equal(c.boxes.find((b) => b.node.text === "Goals")!.hidden, 3);
	const both = layout(r, { ...o, direction: "both" });
	assert.ok(both.boxes.some((b) => b.side === -1 && b.x < 0));
});

test("AI outline clean-up and idea indent", () => {
	const raw = "```markdown\n# Topic\n## Part A\n* one\n    * deep\n1. two\nnoise\n```";
	assert.equal(normalizeOutline(raw), "- Topic\n\t- Part A\n- one\n\t- deep\n- two");
	assert.equal(normalizeOutline("- A\n    - a1\n    - a2\n        - deep\n- B\n    - b1"), "- A\n\t- a1\n\t- a2\n\t\t- deep\n- B\n\t- b1");
	assert.equal(normalizeOutline("- A\n\t- a1\n- B"), "- A\n\t- a1\n- B");
	assert.equal(indentIdeas(["a", "b"], "\t"), "\t- a\n\t- b");
	assert.equal(exportName("Plan: Q1", "png", new Date(2026, 11, 23, 9, 5)), "Plan  Q1 20261223-0905.png");
});
