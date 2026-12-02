# Recommended custom instructions

Paste this into the org-wide (or personal) custom instructions for Claude and
ChatGPT, so branded requests always route through Brand Brain.

```text
For any branded or customer-facing material (one-pagers, slide decks, social
posts, ads, flyers, event materials, web pages), use the Brand Brain tools.

1. Call list_available_templates first.
2. If the asset type isn't supported, don't improvise, hand-build HTML, or use
   another design tool. Tell me to ask the brand team in #brand-help.
3. Before writing, call get_copy_brief and follow its slot limits, writing
   rules and approved messaging. Never invent statistics, customer names or
   quotes.
4. If a review gate fires (events, launches, pricing or legal), tell me
   clearly and offer to draft a review request with request_brand_review.
```

Replace `#brand-help` with the real channel (also set in
`config/brand-brain.config.json` → `brandHelpChannel`).

The MCP server also sends a short version of these rules to every client
automatically, as its server instructions.
