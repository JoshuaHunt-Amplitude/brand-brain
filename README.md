# Brand Brain

The brand's single "living brain". It has two parts:

- **An MCP server.** Lets Claude, Cursor (and later ChatGPT) generate on-brand one-pagers and slide decks inside the conversation.
- **A brand hub.** A static website (runs on GitHub Pages) where anyone can build, check and export the same assets in the browser, and read the living guidelines.

**The core rule:** the brand team owns layout in code. The AI only writes text into defined slots and picks from approved images. Same template, any customer: structurally identical output.

> **Prototype status.** Tokens are seeded from the landing-redesign palette (placeholders until the rebrand locks). Messaging is **sample** copy, and every sample proof point is flagged by the checker. Don't share outputs externally yet.

---

## Quick start (5 minutes)

You need [Node.js](https://nodejs.org) 20 or newer and Google Chrome (for PDF export).

```bash
cd brand-brain
```

```bash
npm install
```

```bash
npm run dev
```

Open **http://localhost:4400**. That's the hub. It opens on **Create**: say what you're making, paste or drop your notes, and Brand Brain drafts it from approved messaging, checks it and asks about anything it can't source. Refine it by asking ("for their CFO", "shorter"), click any text to edit it, then export or send it on. The visual editors (every field, layouts, image swaps) are one click away. Press **⌘K** (Ctrl K on Windows) for every action.

To use it from Claude, run this and follow what it prints:

```bash
npm run connect
```

Then ask Claude: *"Make a one-pager for Northwind Bank (northwind.com) about Amplitude Analytics for their product managers."*

More detail: [docs/connect.md](docs/connect.md).

## What it does

| | |
|---|---|
| **One-pager** (`generate_one_pager`) | US Letter, tailored to one company. Fetches their logo from their website (falls back to a wordmark). |
| **Slide deck** (`generate_deck`) | 10 locked layouts (title, agenda, section, statement, stat, quote, bullets, comparison, media, closing), speaker notes, tokenized motion, present mode, overview grid. |
| **Copy brief** (`get_copy_brief`) | Hands the chat AI the copywriting rules, per-slot instructions and limits, and approved messaging before it writes anything. |
| **Brand checker** | Scores every asset 0–100: banned phrases, style rules, product names, sentence case, unapproved numbers, density. |
| **Density coaching** | Flags over-full pages and slides, long sentences, missing speaker notes and repetitive layouts. |
| **Review gates** | Event, launch and pricing/legal content gets a DRAFT watermark; event material can't be exported until reviewed. |
| **Fit check** | Headlines shrink through approved sizes. If text still doesn't fit, there's no PDF, and the AI is told exactly what to shorten. |
| **Edit after generating** | Every output is one HTML file: click Edit to change text (layout stays locked), drop in your own image, Save copy, Export PDF. |
| **Out-of-scope routing** | Asking for a social post, ad, etc. gets "no approved template yet, ask #brand-help", not an improvised asset. |

## Everyday changes (no engineering needed)

Every change below takes effect on the next generation. With `npm run dev` running, the hub reloads as you save.

| I want to… | Edit this |
|---|---|
| Change a brand color, font or size | `brand/tokens.json` (then `npm run build`, or keep `npm run dev` running) |
| Make the headline shorter or longer | `templates/one-pager/schema.json` → `slots.headline.maxChars` |
| Ban a phrase / add a writing rule | `brand/guidelines/writing-rules.json` |
| Update voice and tone | `brand/guidelines/voice-and-tone.md` |
| Update messaging or proof points | `brand/messaging/messaging.json` |
| Add an approved image | Drop the file in `brand/assets/images/` and add it to `images.json` |
| Change what needs brand review | `config/brand-brain.config.json` → `reviewGates` |
| Change the help channel | `config/brand-brain.config.json` → `brandHelpChannel` |
| Change a layout | `templates/<name>/template.html` + `styles.css` (tokens only) |
| Add a new output type | See [docs/adding-a-template.md](docs/adding-a-template.md) |

Easiest of all: ask an AI coding agent (Claude Code, Cursor) to make the change, e.g. *"make the one-pager headline max 8 words"*. [CLAUDE.md](CLAUDE.md) tells it how this repo works.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Hub + live-reload preview at http://localhost:4400 |
| `npm run connect` | Prints connection settings for Claude Desktop, Claude Code and Cursor |
| `npm run card` | Preview the in-chat card at http://localhost:4401, without restarting Claude |
| `npm run demo` | Generates the sample one-pager and deck into `output/` (`npm run demo -- all` for every sample) |
| `npm run build` | Regenerates `brand/tokens.css`, `templates/index.json` and placeholder images |
| `npm test` | Engine, template-contract and MCP tests |
| `npm run test:visual` | Renders every sample (typical, long, short…) in Chrome, checks nothing overflows, compares screenshots to baselines |
| `npm run test:visual:update` | Accept the current look as the new baseline (after an intended design change) |

## How it fits together

```
brand/                 FOUNDATIONS: everything visual or verbal starts here
  tokens.json          colors, type, spacing, motion (source of truth)
  tokens.css           generated from tokens.json
  assets/              logo, approved images (images.json)
  guidelines/          voice-and-tone.md, writing-rules.json
  messaging/           messaging.json (SAMPLE: by product, persona, industry)
templates/             ONE FOLDER PER OUTPUT TYPE
  one-pager/           schema.json (slots + limits), template.html, styles.css,
                       prompts/ (per-slot copy instructions), examples/, handler.js
  deck/                same, with layouts/ (one HTML file per slide layout)
core/                  the shared engine: runs in the server AND the browser
  validate.js          slot limits → fixable errors
  checker.js           brand score + density coaching
  gates.js             review gates
  render.js            slots + template → one self-contained HTML file
  brief.js             copy brief for the AI
  runtime/             inlined into every output: auto-fit, inline editor, deck player
server/                MCP server (index.js), loaders, logo + messaging connectors, PDF export
hub/                   static brand hub (GitHub Pages): app.js shell, create.js + composer.js (prompt-first Create),
                       anywhere.js (in Claude/ChatGPT concept), guidelines.js, gallery.js, generator.js editor,
                       ui.js menus + ⌘K, views.css + themes.css (Studio, Paper and Grid themes)
gallery/               SAMPLE gallery data: fictional people and assets
config/                help channel, review gates, connectors
scripts/               dev server, build, demo, visual test
tests/                 npm test
output/                generated files + generation-log.jsonl (not committed)
```

The flow for every asset: **brief → AI writes slots → validate → brand check → review gates → render → Chrome fit check → PDF**. If validation fails, nothing renders. The AI gets exact, fixable errors and retries.

## In this version vs later

**Built:** local MCP server, one-pager and deck tools, the in-chat card (an MCP App: the asset in the chat, full-screen editing, versions, PDF download), copy brief, messaging (local file), brand checker, density coaching, review gates (watermark + export block), fit/overflow handling, inline editing, PDF export, hub with guidelines, visual regression tests, local generation log.

**Preview (in the hub only):** social card, ad set (five sizes), flyer and landing page draft templates, marked `"status": "preview"`. You can try them in the hub, but the MCP server doesn't offer them to chat apps until the brand team approves them and the status changes to `"available"`. Also:

- **Create, prompt first.** A brief box that takes notes, transcripts and files, writes every format you ask for at once, shows its assumptions as chips you can change, asks before using an unapproved number, and keeps versions. The writer is rule-based (`hub/composer.js`), a stand-in for a model: it only uses approved messaging and the user's own words. "Send to" copies an instruction for Claude rather than sending anything.
- **In Claude and ChatGPT** (`#anywhere`): how the same brain works in the chat. The card is built and works in Claude Desktop today; ChatGPT needs the hosted server.
- **Gallery**: a showcase (brand team picks, fresh, most remixed), collections (kits per account or campaign, plus smart collections), a filterable library, and My assets (every draft from your briefs, what you're editing and what you saved, grouped by brief). Remix starts a new brief from any asset or kit. Sample data, plus what you make in this browser.
- **Guidelines**: Ask the brand, Check my copy, do/don't pairs, live contrast checks, logo misuse, and a copyable brief for any AI tool.
- **Three interface themes**: Studio (default), Paper and Grid. Pick one from the palette button, or link to `?theme=paper` / `?theme=grid`.

**Set aside for later** (see [docs/open-decisions.md](docs/open-decisions.md)): SSO and roles, admin panel, Salesforce/Marketo/Slack connectors, live Google Doc messaging sync, Figma token sync, Asana review tickets, PPTX/Google Slides export and import, per-size PNG export for ads, CMS publishing for web pages, hosted deployment and ChatGPT connector, a real gallery from the generation log, monthly reports.
