# Mindline

See any note as a mind map. Mindline reads the headings and lists you already have and draws them as branches in a side panel. Nothing to convert, no special syntax.

![Mindline next to a note](docs/overview.png)

## What it does

- **Live mind map of the open note.** Headings and bullet, numbered or task lists become branches. The map updates as you type and follows you when you switch notes.
- **Click a branch to jump to that line** in the editor.
- **Fold and unfold** branches with the small circle, or fold everything down to the main branches.
- **Zoom and pan** with the mouse wheel and drag, or the toolbar buttons. Fit to view in one click.
- **Export as PNG or SVG.** The file is saved next to the note (or in a folder you choose), ready to paste into slides or docs.
- **Copy a branch as an outline** from the right-click menu.
- **Mind maps inside notes.** Put a list in a `mindline` code block and it renders as a map:

  ````
  ```mindline
  - Trip
  	- Flights
  	- Hotel
  - Budget
  ```
  ````

- Settings for headings, lists, depth, colored branches and a two-sided layout.

All of the above is free and runs on your device. It makes no network requests.

## Pro: AI maps

![AI map of a meeting note](docs/ai-map.png)

- **AI map:** turn a note that is mostly paragraphs (meeting notes, an article, a transcript) into a structured map in one click. You can edit the outline, then save it as a new note or add it to the end of the note.
- **Expand with AI:** right-click any branch and get five new ideas for it. Pick the ones you like and they go into the note under that branch.

No API key needed. Without a key you get **3 free AI maps a day** to try it. Pro is part of **E:LAB Pro**: one key unlocks Pro in every E:LAB plugin (Vault Tidy, Tapescript, Tighten, Paste Kit and Mindline). $4/month or $29/year, up to 150 AI requests a day. [See plans](https://vault-tidy.elab-studio.com/pro?src=mindline&from=readme).

When the free trial runs out, Mindline shows what Pro adds and a button to get it:

![Upgrade dialog](docs/upgrade.png)

### What is sent, and when

Only when you use an AI feature (and never otherwise):

- **AI map** sends the text of the current note (up to 12,000 characters) to our server at `vault-tidy.elab-studio.com` (Cloudflare Workers AI).
- **Expand with AI** sends the note title, the labels of the branch, its children and its siblings.
- Licensed requests send your license key and a device id. Free trial requests send a random install id. The server keeps daily counters (a hash of the install id and of your IP address, deleted after two days) so the free trial stays fair. Text is not stored.
- Pro links go through `vault-tidy.elab-studio.com/pro`, which counts clicks per plugin (no personal data) and forwards you to the pricing page.

There is no telemetry and no ads.

## Install

Search for **Mindline** in Settings → Community plugins, or copy `main.js`, `manifest.json` and `styles.css` from the latest release into `.obsidian/plugins/mindline/`.

Open the map with the ribbon icon or the command **Mindline: Open mind map of the current note**.

## License

MIT. Made by [E:LAB](https://elab-studio.com). If you keep a tidy vault, try [Vault Tidy](https://vault-tidy.elab-studio.com) too.
