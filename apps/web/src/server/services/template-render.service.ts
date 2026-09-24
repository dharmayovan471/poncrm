import {
  TEMPLATE_FIELD_LIBRARY,
  TEMPLATE_LINE_FIELD_LIBRARY,
  TEMPLATE_PAGE_DIMENSIONS,
  evaluateTemplateCondition,
  renderTemplateText,
  type TemplateAlignment,
  type TemplateContext,
  type TemplateDefinition,
  type TemplateSection,
  type TemplateSectionKind,
  type TemplateTableColumn,
} from '@pon/shared';

/**
 * Turns a saved template design plus one document's data into printable HTML
 * (spec §22).
 *
 * The output is a self-contained fragment plus its own <style>: it is dropped
 * straight into a print window, so it must carry everything it needs and must
 * not depend on the application's stylesheet.
 */

export interface TemplateRenderContext {
  /** Document-level tokens: CompanyName, GrandTotal, … */
  fields: TemplateContext;
  /** One bag of line tokens per item, in print order. */
  lines: TemplateContext[];
  /** Blocks that are lists rather than single values. */
  specialTerms: Array<{ label: string; value: string }>;
  standardTerms: string[];
  queryContacts: Array<{ name: string; phone?: string | null; email?: string | null }>;
}

// ---------------------------------------------------------------------------
// escaping
// ---------------------------------------------------------------------------

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/**
 * Everything that reaches the page goes through here.
 *
 * Both halves are untrusted: the template's labels and body text are typed by
 * an administrator, and the values come from customer records. Neither may
 * introduce markup.
 */
function esc(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).replace(/[&<>"']/g, (c) => ESCAPES[c] ?? c);
}

/** Free text keeps its line breaks, since that is how addresses and notes are typed. */
function escMultiline(value: unknown): string {
  return esc(value).replace(/\r?\n/g, '<br />');
}

const ALIGN_CSS: Record<TemplateAlignment, string> = { LEFT: 'left', CENTER: 'center', RIGHT: 'right' };

/**
 * Section kinds that render as a compact label:value box (the `default:`
 * case of `renderSectionBody`, i.e. `renderFieldGrid`) rather than a
 * full-width table or text block — these are the only ones that make sense
 * side by side, the way a Company Header sits beside Document Details.
 */
const FLOATABLE_KINDS = new Set<TemplateSectionKind>([
  'COMPANY_HEADER',
  'DOCUMENT_META',
  'CUSTOMER_INFO',
  'BILLING_ADDRESS',
  'SHIPPING_ADDRESS',
  'COMMERCIAL_SUMMARY',
  'DELIVERY_TERMS',
  'BANK_DETAILS',
  'TAX_INFORMATION',
]);

function labelFor(token: string, override?: string): string {
  if (override) return override;
  return (
    TEMPLATE_FIELD_LIBRARY.find((f) => f.token === token)?.label ??
    TEMPLATE_LINE_FIELD_LIBRARY.find((f) => f.token === token)?.label ??
    token
  );
}

function isMoneyToken(token: string): boolean {
  const meta =
    TEMPLATE_FIELD_LIBRARY.find((f) => f.token === token) ?? TEMPLATE_LINE_FIELD_LIBRARY.find((f) => f.token === token);
  return meta?.type === 'MONEY';
}

// ---------------------------------------------------------------------------
// sections
// ---------------------------------------------------------------------------

/** These print as their own identity line, with no "Label:" prefix. */
const COMPANY_HEADER_NO_PREFIX = new Set(['CompanyName', 'CompanyTagline', 'CompanyLegalName', 'CompanyAddress']);

/** The exact prefixes a printed letterhead conventionally uses — shorter than the designer's own field-library labels. */
function companyHeaderLinePrefix(token: string, label: string): string {
  switch (token) {
    case 'CompanyGstin':
      return 'GST No';
    case 'CompanyHsnCode':
      return 'HSN Code';
    case 'CompanyGemSellerId':
      return 'GEM SELLER ID';
    case 'CompanyPan':
      return 'PAN';
    case 'CompanyPhone':
      return 'Phone';
    case 'CompanyLandline':
      return 'Landline';
    case 'CompanyEmail':
      return 'Email';
    default:
      return label;
  }
}

/**
 * A letterhead, not a label:value table: the company name (and tagline, if
 * set) print as a heading in the template's accent colour, with the logo
 * beside them when one is configured; everything else — address, phone,
 * GSTIN, HSN, GEM Seller ID — prints as plain lines in a shaded box below,
 * matching how a business actually prints its own letterhead.
 */
function renderCompanyHeader(section: TemplateSection, ctx: TemplateRenderContext, branding: TemplateDefinition['branding']): string {
  const fields = (section.fields ?? []).filter((f) => evaluateTemplateCondition(f.visibleWhen, ctx.fields) && ctx.fields[f.token]);
  if (fields.length === 0) return '';

  const nameField = fields.find((f) => f.token === 'CompanyName');
  const taglineField = fields.find((f) => f.token === 'CompanyTagline');
  const boxFields = fields.filter((f) => f !== nameField && f !== taglineField);

  let heading = '';
  if (nameField || taglineField) {
    let text = '';
    if (nameField) text += `<div class="letterhead-name">${esc(ctx.fields['CompanyName'])}</div>`;
    if (taglineField) text += `<div class="letterhead-tagline">${esc(ctx.fields['CompanyTagline'])}</div>`;
    const logoUrl = branding.showLogo ? ctx.fields['CompanyLogoUrl'] : '';
    heading = logoUrl
      ? `<div class="letterhead-row"><img class="logo" src="${esc(logoUrl)}" alt="" /><div>${text}</div></div>`
      : text;
  }

  let box = '';
  if (boxFields.length > 0) {
    const lines = boxFields
      .map((f) => {
        const value = ctx.fields[f.token];
        const label = labelFor(f.token, f.label);
        const prefix = COMPANY_HEADER_NO_PREFIX.has(f.token) ? '' : `<strong>${esc(companyHeaderLinePrefix(f.token, label))}: </strong>`;
        const cssClass = f.token === 'CompanyLegalName' ? ' class="strong"' : '';
        return `<div${cssClass}>${prefix}${escMultiline(value)}</div>`;
      })
      .join('');
    box = `<div class="letterhead-box">${lines}</div>`;
  }

  return heading + box;
}

function renderFieldGrid(section: TemplateSection, ctx: TemplateRenderContext): string {
  const fields = (section.fields ?? []).filter((f) => evaluateTemplateCondition(f.visibleWhen, ctx.fields));
  if (fields.length === 0) return '';

  const rows = fields
    .map((f) => {
      const value = ctx.fields[f.token];
      // A label may itself carry a placeholder — "GST {{TaxPercent}}%" — resolved
      // the same way body text is, so the printed rate is never hand-typed stale.
      const label = renderTemplateText(labelFor(f.token, f.label), ctx.fields);
      return `<tr><th>${esc(label)}</th><td${isMoneyToken(f.token) ? ' class="num"' : ''}>${escMultiline(value)}</td></tr>`;
    })
    .join('');

  return `<table class="field-grid">${rows}</table>`;
}

function renderTable(section: TemplateSection, ctx: TemplateRenderContext): string {
  const columns = (section.columns ?? []).filter((c) => {
    if (!c.visibleWhen) return true;
    // A column rule is judged against the document, or — when the token is a
    // line field — against whether ANY line satisfies it. Hiding a column
    // per-row is not possible in a table, so the whole column goes or stays.
    const isLineToken = TEMPLATE_LINE_FIELD_LIBRARY.some((f) => f.token === c.visibleWhen!.field);
    if (!isLineToken) return evaluateTemplateCondition(c.visibleWhen, ctx.fields);
    return ctx.lines.some((line) => evaluateTemplateCondition(c.visibleWhen, line));
  });
  if (columns.length === 0) return '';

  const total = columns.reduce((sum, c) => sum + (c.width ?? 0), 0);
  // Widths are a guide, not a contract — normalise so they always fill the page.
  const widthOf = (c: TemplateTableColumn) =>
    total > 0 ? `${(((c.width ?? 0) / total) * 100).toFixed(2)}%` : `${(100 / columns.length).toFixed(2)}%`;

  const head = columns
    .map((c) => `<th style="width:${widthOf(c)};text-align:${ALIGN_CSS[c.align ?? 'LEFT']}">${esc(labelFor(c.token, c.label))}</th>`)
    .join('');

  const body = ctx.lines
    .map((line, i) => {
      const cells = columns
        .map((c) => {
          // Sl. No. is positional rather than stored, so it is filled here.
          const raw = c.token === 'SlNo' ? i + 1 : line[c.token];
          return `<td style="text-align:${ALIGN_CSS[c.align ?? 'LEFT']}"${isMoneyToken(c.token) ? ' class="num"' : ''}>${escMultiline(raw)}</td>`;
        })
        .join('');
      return `<tr>${cells}</tr>`;
    })
    .join('');

  return `<table class="items"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

function renderSpecialTerms(ctx: TemplateRenderContext): string {
  if (ctx.specialTerms.length === 0) return '';
  const rows = ctx.specialTerms
    .map((t) => `<tr><td class="tk">${esc(t.label)}</td><td class="tc">:</td><td>${escMultiline(t.value)}</td></tr>`)
    .join('');
  return `<table class="terms">${rows}</table>`;
}

function renderStandardTerms(ctx: TemplateRenderContext): string {
  if (ctx.standardTerms.length === 0) return '';
  const items = ctx.standardTerms.map((c) => `<li>${escMultiline(c)}</li>`).join('');
  return `<ol class="clauses">${items}</ol>`;
}

function renderQueryContacts(ctx: TemplateRenderContext): string {
  if (ctx.queryContacts.length === 0) return '';
  const rows = ctx.queryContacts
    .map((c) => {
      const parts = [esc(c.name)];
      if (c.phone) parts.push(`Mob: ${esc(c.phone)}`);
      if (c.email) parts.push(`Email: ${esc(c.email)}`);
      return `<div class="contact">${parts.join(' &nbsp;|&nbsp; ')}</div>`;
    })
    .join('');
  return `<div class="contacts">${rows}</div>`;
}

function renderSignature(section: TemplateSection): string {
  const fields = section.fields ?? [];
  if (fields.length === 0) return '';
  const cells = fields
    .map((f) => `<td class="sig">${esc(labelFor(f.token, f.label))}</td>`)
    .join('');
  return `<table class="signature"><tr>${cells}</tr></table>`;
}

function renderSectionBody(section: TemplateSection, ctx: TemplateRenderContext, branding: TemplateDefinition['branding']): string {
  switch (section.kind) {
    case 'COMPANY_HEADER':
      return renderCompanyHeader(section, ctx, branding);
    case 'PRODUCT_TABLE':
      return renderTable(section, ctx);
    case 'SPECIAL_TERMS':
      return renderSpecialTerms(ctx);
    case 'STANDARD_TERMS':
      return renderStandardTerms(ctx);
    case 'QUERY_CONTACTS':
      return renderQueryContacts(ctx);
    case 'SIGNATURE':
      return renderSignature(section);
    case 'AMOUNT_IN_WORDS': {
      // The section's own configured field wins — a payslip spells out
      // `NetPayInWords`, a quotation `AmountInWords`; falling back to the
      // latter keeps templates saved before this section carried its own
      // field list working unchanged.
      const token = section.fields?.[0]?.token ?? 'AmountInWords';
      const words = ctx.fields[token];
      return words ? `<div class="words"><strong>Amount in words:</strong> ${esc(words)}</div>` : '';
    }
    case 'INTRO_NOTE':
    case 'FOOTER_NOTE':
    case 'CUSTOM_TEXT':
      return section.body ? `<div class="text">${escMultiline(renderTemplateText(section.body, ctx.fields))}</div>` : '';
    default:
      return renderFieldGrid(section, ctx);
  }
}

// ---------------------------------------------------------------------------
// document
// ---------------------------------------------------------------------------

function styles(def: TemplateDefinition): string {
  const page = TEMPLATE_PAGE_DIMENSIONS[def.page.size];
  const landscape = def.page.orientation === 'LANDSCAPE';
  const width = landscape ? page.height : page.width;
  const m = def.page.margins;

  return `
    @page { size: ${def.page.size} ${landscape ? 'landscape' : 'portrait'}; margin: ${m.top}mm ${m.right}mm ${m.bottom}mm ${m.left}mm; }
    .tpl { width: ${width - m.left - m.right}mm; margin: 0 auto; font-family: ${esc(def.styles.fontFamily)}, Arial, sans-serif;
           font-size: ${def.styles.baseFontSize}pt; color: #111; line-height: 1.45; position: relative; }
    .tpl h2.sec { font-size: ${(def.styles.baseFontSize + 1.5).toFixed(1)}pt; font-weight: 700; margin: 0 0 1.5mm;
                  color: ${esc(def.styles.accentColor)}; text-transform: uppercase; letter-spacing: .02em; }
    .tpl .block { break-inside: avoid; }
    .tpl .block-clear { clear: both; }
    .tpl .block-float-left { clear: both; float: left; width: 48%; }
    .tpl .block-float-right { clear: both; float: right; width: 48%; }
    .tpl .block-float-right-paired { float: right; width: 48%; }
    .tpl table { width: 100%; border-collapse: collapse; }
    .tpl table.items th, .tpl table.items td {
      ${def.styles.tableBorders ? 'border: 0.4pt solid #666;' : 'border-bottom: 0.4pt solid #ccc;'}
      padding: 1.4mm 1.6mm; vertical-align: top;
    }
    .tpl table.items thead th { background: #f1f1f1; font-weight: 700; }
    .tpl table.items thead { display: table-header-group; }
    .tpl table.items tr { break-inside: avoid; }
    ${def.styles.zebraRows ? '.tpl table.items tbody tr:nth-child(even) { background: #fafafa; }' : ''}
    .tpl table.field-grid th, .tpl table.field-grid td { padding: 0.7mm 1.4mm; vertical-align: top; text-align: left; }
    .tpl table.field-grid th { font-weight: 600; width: 38%; white-space: nowrap; }
    .tpl .letterhead-row { display: flex; align-items: flex-start; gap: 3mm; }
    .tpl .letterhead-name { font-size: ${(def.styles.baseFontSize + 7).toFixed(1)}pt; font-weight: 800;
                             color: ${esc(def.styles.accentColor)}; line-height: 1.15; }
    .tpl .letterhead-tagline { font-size: ${(def.styles.baseFontSize - 0.5).toFixed(1)}pt; font-weight: 600;
                                color: ${esc(def.styles.accentColor)}; margin-top: 0.5mm; }
    .tpl .letterhead-box { margin-top: 1.5mm; background: #eeeeee; border-radius: 1mm; padding: 1.5mm 2.5mm; }
    .tpl .letterhead-box > div { margin-bottom: 0.3mm; }
    .tpl .letterhead-box .strong { font-weight: 700; }
    .tpl table.terms td { padding: 0.5mm 1mm; vertical-align: top; }
    .tpl table.terms td.tk { width: 32%; }
    .tpl table.terms td.tc { width: 3mm; }
    .tpl ol.clauses { margin: 0; padding-left: 5mm; }
    .tpl ol.clauses li { margin-bottom: 0.8mm; }
    .tpl .contacts .contact { margin-bottom: 0.6mm; }
    .tpl .words { margin-top: 1mm; }
    .tpl .num { text-align: right; font-variant-numeric: tabular-nums; white-space: nowrap; }
    .tpl table.signature { margin-top: 12mm; }
    .tpl table.signature td.sig { border-top: 0.4pt solid #666; padding-top: 1mm; font-size: ${(def.styles.baseFontSize - 0.5).toFixed(1)}pt; }
    .tpl .band { font-size: ${(def.styles.baseFontSize - 1.5).toFixed(1)}pt; color: #444; }
    .tpl .band.header { border-bottom: 0.4pt solid #999; padding-bottom: 1.5mm; margin-bottom: 3mm; }
    .tpl .band.footer { clear: both; border-top: 0.4pt solid #999; padding-top: 1.5mm; margin-top: 5mm;
                        display: flex; justify-content: space-between; }
    .tpl .logo { max-height: 18mm; max-width: 50mm; }
    .tpl .watermark { position: fixed; inset: 0; display: flex; align-items: center; justify-content: center;
                      pointer-events: none; z-index: 0; }
    .tpl .watermark span { font-size: 60pt; font-weight: 800; transform: rotate(-30deg);
                           color: ${esc(def.styles.accentColor)}; opacity: ${def.branding.watermarkOpacity}; }
    .tpl .content { position: relative; z-index: 1; }
  `;
}

/** The complete printable fragment: a `<style>` block plus the document body. */
export function renderTemplateHtml(def: TemplateDefinition, ctx: TemplateRenderContext): string {
  const parts: string[] = [];

  if (def.branding.watermarkText) {
    parts.push(`<div class="watermark"><span>${esc(def.branding.watermarkText)}</span></div>`);
  }

  const body: string[] = [];

  if (def.header.enabled && def.header.body) {
    body.push(`<div class="band header">${escMultiline(renderTemplateText(def.header.body, ctx.fields))}</div>`);
  }

  // The logo prints inline with the company name inside COMPANY_HEADER's own
  // letterhead rendering (see renderCompanyHeader) rather than as a separate
  // block here, so it sits beside the name instead of floating above it.

  /**
   * `text-align` on the wrapper has no effect on a `<table>` — tables are
   * block boxes, not inline content, so it never actually moved a field-grid
   * sideways (the bug: "Document Details" set to RIGHT still printed on the
   * left, stacked under the Company Header instead of beside it). Floating
   * is what genuinely puts two boxes side by side: a LEFT section always
   * starts a fresh row; a RIGHT section joins the row of the LEFT section
   * immediately before it (mirroring Company Header + Document Details in
   * the reference layout) or, with nothing to its left, sits alone at the
   * right margin (a totals box under a product table, say).
   */
  let previousWasUnclearedLeftFloat = false;

  for (const section of def.sections) {
    if (!section.enabled) continue;
    if (!evaluateTemplateCondition(section.visibleWhen, ctx.fields)) continue;

    const inner = renderSectionBody(section, ctx, def.branding);
    // A section whose content resolved to nothing prints nothing at all —
    // including its heading, so a template never shows an empty titled box.
    if (!inner) continue;

    const canFloat = FLOATABLE_KINDS.has(section.kind) && section.align !== 'CENTER';
    let layoutClass: string;
    if (canFloat && section.align === 'LEFT') {
      layoutClass = 'block-float-left';
    } else if (canFloat && section.align === 'RIGHT' && previousWasUnclearedLeftFloat) {
      layoutClass = 'block-float-right-paired';
    } else if (canFloat && section.align === 'RIGHT') {
      layoutClass = 'block-float-right';
    } else {
      layoutClass = 'block-clear';
    }
    previousWasUnclearedLeftFloat = canFloat && section.align === 'LEFT';

    const heading = section.title ? `<h2 class="sec">${esc(section.title)}</h2>` : '';
    body.push(
      `<div class="block ${layoutClass}" style="text-align:${ALIGN_CSS[section.align]};margin-bottom:${section.spacing}mm">${heading}${inner}</div>`,
    );
  }
  // Nothing after the last section may ride up beside a still-open float.
  body.push('<div class="block-clear"></div>');

  if (def.footer.enabled && def.footer.body) {
    body.push(
      `<div class="band footer"><span>${escMultiline(renderTemplateText(def.footer.body, ctx.fields))}</span>` +
        `${def.footer.showPageNumbers ? '<span class="page-no"></span>' : ''}</div>`,
    );
  }

  parts.push(`<div class="content">${body.join('')}</div>`);

  return `<style>${styles(def)}</style><div class="tpl">${parts.join('')}</div>`;
}
