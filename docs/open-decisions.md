# Open decisions and what's next

## Decisions for the brand team

| Topic | Current placeholder | Decide |
|---|---|---|
| Brand tokens | Landing-redesign palette, Funnel Display / Inter / Kode Mono | Final rebrand values. Edit `brand/tokens.json` only |
| Help channel | `#brand-help` | Real channel name (`config/brand-brain.config.json`) |
| Messaging | Sample JSON, sample proof points | Where the messaging doc lives, who owns it, how often to sync |
| Review gates | Events block export; launches and pricing/legal watermark | Which moments are mandatory review vs self-serve; keyword lists |
| Overflow rules | Reject + rewrite; eyebrow truncates; headlines shrink 2 steps | Per-slot preferences (e.g. auto-truncate body copy?) |
| One-pager limits | 2–3 solution points, 0–3 stats, quote ≤140 chars | Confirm, or change in `schema.json` (then re-run visual tests) |
| Deck layouts | 10 layouts, paper/ink themes | Which layouts the rebrand needs; event deck rules |
| Brand checker | Score ≥80 and no errors = pass | Pass mark; what blocks export vs warns |
| Approval override | None. Gated assets stay DRAFT | How a reviewer marks an asset "approved" |
| Preview templates | Social card, ad set, flyer, web page: hub only, marked Preview | Approve, change or drop each one. Then set `"status": "available"` |
| Ad sizes | 1200×628, 300×250, 160×600, 728×90, 320×50 | Which sizes paid media actually buys |
| Gallery | Sample data: 8 fictional people, 24 assets, 7 collections | Who can see whose assets; what "approved" means; who picks "Brand team picks"; how long to keep them |
| Create | Rule-based composer, no model | Which model writes drafts (through the MCP server, or a hosted endpoint on AWS, GCP or Azure) and what it may read (call notes, CRM) |
| Hub theme | Studio (dark) by default; Paper and Grid as options | Pick a default, or keep all three |

## Built on purpose, ready to extend

- **Connectors:** `server/connectors/messaging.js` reads a local file today.
  A Google Doc reader (or a scheduled sync writing the same JSON) slots in there.
  CRM/Marketo flags already exist in config.
- **Exporters:** `server/exporters/` has PDF + preview. PPTX / Google Slides
  exporters can read the saved input JSON (`output/*.json`) and map layouts.
- **Templates:** one folder each; `comingSoon` in config powers the routing
  messages and hub tabs.
- **Audit:** `output/generation-log.jsonl` records who, when, template, purpose,
  score, gates and fit for every MCP generation. It's the seed for the gallery
  and monthly recap.

## Next steps, roughly in order

1. Swap in real messaging and proof points; replace placeholder images with real product screenshots.
2. PPTX / Google Slides export for decks (speaker notes included), then "brand cleanup" import.
3. Figma sync: Variables API → `tokens.json`, with a diff before it goes live.
4. Asana review requests from `request_brand_review`.
5. Social card + ad set templates (multi-size from one input).
6. Hosted MCP server (GCP/AWS/Azure) with SSO, which also unlocks ChatGPT.
7. Real gallery from the generation log (creator from SSO), then the monthly recap and an admin panel.
   The hub's gallery preview (`hub/gallery.js`) reads `gallery/sample-gallery.json`; point it at the log instead.
8. Web pages via the CMS (Sanity), as drafts only, with human checkpoints.
9. The in-chat card (see the hub's "In Claude and ChatGPT" page): add `compose_asset`, `export_asset`, `open_editor` and `find_assets` tools, and a `ui://` card resource linked with `_meta.ui.resourceUri` (MCP Apps; ChatGPT reads the same server).
10. Swap `hub/composer.js` for a model call that returns the same `{ format, templateId, input, sources }` drafts, so the hub and the chat apps share one writer.
