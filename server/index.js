#!/usr/bin/env node
/**
 * Brand Brain MCP server (stdio).
 *
 * Connect it to Claude Desktop, Claude Code, Cursor or any MCP client; see
 * docs/connect.md. Tools:
 *
 *   list_available_templates   what the brand team supports (and what it doesn't)
 *   get_brand_guidelines       voice, writing rules, tokens, density, review gates
 *   get_messaging              approved messaging by product / persona / industry
 *   get_copy_brief             everything needed to write one template's slots
 *   generate_<template>        one per template folder (generate_one_pager, generate_deck, ...)
 *   check_copy                 brand-check copy without rendering
 *   request_brand_review       a ready-to-post review request
 *
 * In chat apps that support MCP Apps (Claude, ChatGPT), generate_* results
 * also show the in-chat card: the asset, Open (full-screen editor) and
 * Export PDF. The card has three tools of its own; see card.js.
 *
 * New template folder → new generate_* tool after the chat app restarts the server.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { loadBrand, loadTemplate, loadTemplates } from './load.js';
import { evaluate, generate, outOfScopeMessage } from './generate.js';
import { formatResult, formatValidationFailure } from './format.js';
import { cardToolMeta, registerCard } from './card.js';
import { remember } from './assets.js';
import { toolInputShape } from './zod-from-schema.js';
import { buildCopyBrief } from '../core/brief.js';
import { allProofPoints, lookupMessaging } from '../core/messaging.js';
import { summarizeCheck } from '../core/checker.js';
import { flattenTokens } from '../core/tokens.js';

const brandAtStart = await loadBrand();
const channel = brandAtStart.config.brandHelpChannel;

const server = new McpServer(
  { name: 'brand-brain', version: '0.1.0' },
  {
    instructions: [
      `Brand Brain is ${brandAtStart.config.company}'s approved way to make branded and customer-facing assets.`,
      'For ANY branded or customer-facing material (one-pagers, decks, social posts, ads, flyers, web pages):',
      '1. Call list_available_templates. If the asset type is not supported, do not improvise or hand-build it. Tell the user to ask the brand team in ' + channel + '.',
      '2. Call get_copy_brief for the template (it includes approved messaging, per-slot instructions, limits and writing rules).',
      '3. Write each slot separately, within its limits, using only approved messaging, proof points and images. Never invent statistics, customers or quotes.',
      '4. Call the generate_* tool. If it returns errors, rewrite exactly the named slots and call again.',
      '5. Share the preview link and any review-gate message with the user. Offer to fix brand-check issues.',
      '   If the chat shows the Brand Brain card, the user can open it full screen to edit and export the PDF from it; don\'t repeat what the card already shows.',
      'Never write HTML, CSS or layout yourself for branded assets: the brand team owns layout; you only fill text slots.',
    ].join('\n'),
  },
);

const text = (t) => ({ content: [{ type: 'text', text: t }] });
const fail = (t) => ({ content: [{ type: 'text', text: t }], isError: true });
async function safely(fn) {
  try {
    return await fn();
  } catch (error) {
    return fail(`Brand Brain error: ${error.message}`);
  }
}

// ---------------------------------------------------------------------------
server.registerTool('list_available_templates', {
  title: 'List brand templates',
  description: 'What branded assets Brand Brain can make, which tool makes each, and what is NOT supported (route those to the brand team). Call this first for any branded or customer-facing request.',
  inputSchema: {},
  annotations: { readOnlyHint: true },
}, () => safely(async () => {
  const brand = await loadBrand();
  const templates = (await loadTemplates()).filter((t) => t.schema.status === 'available');
  const lines = ['# Available templates', ''];
  for (const t of templates) {
    const s = t.schema;
    lines.push(`## ${s.name}: \`${s.tool.name}\``, s.summary, `Use for: ${s.useWhen}`, `Not for: ${s.notFor}`);
    if (s.kind === 'deck') lines.push(`Slide layouts: ${Object.keys(s.layouts).join(', ')}`);
    lines.push('');
  }
  lines.push('# Not supported yet', '');
  for (const c of brand.config.comingSoon ?? []) lines.push(`- ${c.name} (planned: \`${c.tool}\`)`);
  lines.push('', `For anything not listed above: ${outOfScopeMessage(brand.config)}`);
  return text(lines.join('\n'));
}));

// ---------------------------------------------------------------------------
server.registerTool('get_brand_guidelines', {
  title: 'Get brand guidelines',
  description: 'Current brand guidelines: voice and tone, writing rules (banned phrases, style checks, product names), design tokens, density rules and review gates. Always the latest version.',
  inputSchema: {
    section: z.enum(['all', 'voice', 'writing-rules', 'tokens', 'density', 'review-gates']).optional().describe('Which part to return. Default: all.'),
  },
  annotations: { readOnlyHint: true },
}, ({ section = 'all' }) => safely(async () => {
  const { voice, rules, tokensTree, config } = await loadBrand();
  const parts = [];
  const want = (s) => section === 'all' || section === s;
  if (want('voice')) parts.push(voice.trim());
  if (want('writing-rules')) {
    parts.push('# Writing rules', '',
      '## Never use', ...rules.bannedPhrases.map((b) => `- "${b.phrase}" → ${b.suggest}`), '',
      '## Style checks', ...rules.styleRules.map((r) => `- (${r.level}) ${r.message}`), '',
      '## Product names', ...Object.entries(rules.productNames).filter(([k]) => !k.startsWith('$')).map(([wrong, right]) => `- "${wrong}" → "${right}"`));
  }
  if (want('density')) {
    parts.push('# Density', '', `Documents: ideally ${rules.density.document.idealWords.join('–')} words per page, max ${rules.density.document.maxWords}; sentences under ${rules.density.document.maxSentenceWords} words.`,
      `Slides: ideally under ${rules.density.slide.idealWords[1]} words per slide, max ${rules.density.slide.maxWords}; max ${rules.density.slide.maxBullets} bullets; sentences under ${rules.density.slide.maxSentenceWords} words. Move detail into speaker notes or split the slide.`);
  }
  if (want('tokens')) {
    const tokens = flattenTokens(tokensTree).filter((t) => /^(color\.(core|gray)|font\.family)/.test(t.path));
    parts.push('# Design tokens (summary)', '', 'Templates handle all visual styling; these are for reference.', ...tokens.map((t) => `- ${t.path}: ${t.value}`));
  }
  if (want('review-gates')) {
    parts.push('# Review gates', '', ...config.reviewGates.gates.map((g) => `- ${g.label}${g.blockExport ? ' (export blocked)' : ' (DRAFT watermark)'}: ${g.keywords.join(', ')}`), '', `Request reviews in ${config.brandHelpChannel}.`);
  }
  return text(parts.join('\n'));
}));

// ---------------------------------------------------------------------------
server.registerTool('get_messaging', {
  title: 'Get approved messaging',
  description: 'Approved messaging for a product, persona and/or industry, plus every approved proof point (the only numbers allowed in assets). Always reads the latest source.',
  inputSchema: {
    product: z.string().optional().describe('e.g. "analytics", "experiment", "session replay"'),
    persona: z.string().optional().describe('e.g. "product manager", "marketer", "executive"'),
    industry: z.string().optional().describe('e.g. "financial services", "retail"'),
  },
  annotations: { readOnlyHint: true },
}, (args) => safely(async () => {
  const { messaging } = await loadBrand();
  const found = lookupMessaging(messaging, args);
  const result = {
    status: found.meta.status,
    lastUpdated: found.meta.lastUpdated,
    lastSynced: messaging.lastSynced,
    company: found.company,
    product: found.product,
    persona: found.persona,
    industry: found.industry,
    approvedProofPoints: allProofPoints(messaging),
    notFound: found.unmatched,
    available: found.available,
  };
  return text(JSON.stringify(result, null, 2));
}));

// ---------------------------------------------------------------------------
server.registerTool('get_copy_brief', {
  title: 'Get a copy brief',
  description: 'Everything needed to write copy for one template: per-slot instructions and limits, writing rules, approved messaging for the product/persona/industry, approved proof points and images, and an example call. Call before any generate_* tool.',
  inputSchema: {
    template: z.string().describe('Template id from list_available_templates, e.g. "one-pager" or "deck".'),
    target: z.string().optional().describe('The company or audience it\'s for.'),
    product: z.string().optional(),
    persona: z.string().optional(),
    industry: z.string().optional(),
  },
  annotations: { readOnlyHint: true },
}, ({ template: id, target, product, persona, industry }) => safely(async () => {
  const brand = await loadBrand();
  const template = await loadTemplate(id);
  if (!template || template.schema.status !== 'available') return text(outOfScopeMessage(brand.config, id));
  const brief = buildCopyBrief({
    template,
    messaging: lookupMessaging(brand.messaging, { product, persona, industry }),
    proofPoints: allProofPoints(brand.messaging),
    rules: brand.rules,
    voice: brand.voice,
    images: brand.images,
    config: brand.config,
    example: template.examples.typical?.input,
    target,
  });
  return text(brief);
}));

// ---------------------------------------------------------------------------
// One generate_* tool per template folder.
for (const template of (await loadTemplates()).filter((t) => t.schema.status === 'available')) {
  const { schema } = template;
  server.registerTool(schema.tool.name, {
    title: schema.tool.title ?? `Generate ${schema.name}`,
    description: schema.tool.description,
    inputSchema: toolInputShape(schema),
    _meta: cardToolMeta,
  }, (input) => safely(async () => {
    const out = await generate(template.id, input);
    if (!out.ok && out.stage === 'scope') return text(out.message);
    if (!out.ok) return fail(formatValidationFailure(out));
    const content = [{ type: 'text', text: formatResult(out) }];
    if (out.preview) content.push({ type: 'image', data: out.preview.toString('base64'), mimeType: 'image/jpeg' });
    return { content, structuredContent: { asset: remember(out) } };
  }));
}
registerCard(server);

// ---------------------------------------------------------------------------
server.registerTool('check_copy', {
  title: 'Brand-check copy',
  description: 'Check slot copy against brand rules, limits, approved claims, density and review gates WITHOUT rendering. Use it to coach the user or to pre-check before generating.',
  inputSchema: {
    template: z.string().describe('Template id, e.g. "one-pager" or "deck".'),
    purpose: z.string().optional(),
    slots: z.record(z.string(), z.any()).optional().describe('For document templates (one-pager).'),
    deck: z.record(z.string(), z.any()).optional().describe('For decks: { title, theme }.'),
    slides: z.array(z.object({ layout: z.string(), slots: z.record(z.string(), z.any()), notes: z.string().optional() })).optional().describe('For decks.'),
  },
  annotations: { readOnlyHint: true },
}, (input) => safely(async () => {
  const brand = await loadBrand();
  const template = await loadTemplate(input.template);
  if (!template || template.schema.status !== 'available') return text(outOfScopeMessage(brand.config, input.template));
  const result = await evaluate(template, input, brand);
  const lines = [summarizeCheck(result.check), ''];
  for (const i of result.check.issues) lines.push(`- ${i.level} · ${i.path}: ${i.message}${i.fix ? ` Fix: ${i.fix}` : ''}`);
  for (const g of result.gate.triggered) lines.push(`- review gate · ${g.label} (matched "${g.keyword}"): ${g.message}`);
  if (!result.check.issues.length && !result.gate.triggered.length) lines.push('No issues found.');
  return text(lines.join('\n'));
}));

// ---------------------------------------------------------------------------
server.registerTool('request_brand_review', {
  title: 'Request a brand review',
  description: `Draft a brand review request for the user to post in ${channel} (automatic project-management tickets are planned). Use when a review gate fires, a brand check fails, or the user asks for something Brand Brain doesn't support.`,
  inputSchema: {
    asset: z.string().describe('What it is, e.g. "One-pager for Northwind Bank" or "Booth handout for FinServ Summit".'),
    reason: z.string().describe('Why it needs review (gate fired, unsupported asset type, etc.).'),
    file: z.string().optional().describe('Path or link to the generated file, if any.'),
    needed_by: z.string().optional().describe('When the user needs it.'),
  },
}, ({ asset, reason, file, needed_by }) => safely(async () => {
  const message = [
    `Brand review request: ${asset}`,
    `Why: ${reason}`,
    file ? `File: ${file}` : null,
    needed_by ? `Needed by: ${needed_by}` : null,
    'Made with Brand Brain.',
  ].filter(Boolean).join('\n');
  return text(`Ask the user to post this in ${channel} (and attach the file):\n\n${message}`);
}));

await server.connect(new StdioServerTransport());
