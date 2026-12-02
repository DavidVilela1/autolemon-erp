# Design system — AutoLemon Armazém (pt-PT)

Owning module: web. Goal: a calm, legible, keyboard- and scanner-first tool for busy auto-parts
counters and warehouses — not a decorative SaaS dashboard.

## 1. Colour tokens (`apps/web/src/styles.css`)

v0.6.20 follows the owner's interface template (`product-interface-example.svg`, 2026-12-02).
Token names are kept from v0.6 so screens did not need rewriting: **"teal" is now the action
colour (ink)**, not a teal hue.

| Token                        | Hex                         | Use                                                                           |
| ---------------------------- | --------------------------- | ----------------------------------------------------------------------------- |
| paper                        | #F8F7F2                     | app background                                                                |
| surface                      | #FFFFFF                     | panels, search bar, inputs, dialogs                                           |
| ink                          | #101218                     | text, sidebar, table headers, title rule                                      |
| ink-soft                     | #5A606A                     | secondary text, breadcrumb                                                    |
| line                         | #D5D8D5                     | row dividers, panel borders (decorative)                                      |
| line-strong                  | #6B7774                     | input/select borders (component boundary)                                     |
| teal / teal-dark / teal-soft | #101218 / #2C313B / #ECEBE4 | primary buttons, links, focus ring on light surfaces                          |
| lemon / lemon-soft           | #E9FF36 / #F4FFB0           | logo mark, "ERP", active nav item, focus ring on dark; warn pill / scan field |
| danger / danger-soft         | #A3271F / #FBE9E7           | errors, destructive actions                                                   |
| ok / ok-soft                 | #1F6B3A / #E4F2E8           | confirmed results                                                             |

### Measured contrast (WCAG 2.x relative luminance)

| Pair                                          | Ratio           | Requirement                               |
| --------------------------------------------- | --------------- | ----------------------------------------- |
| ink on paper / surface                        | 17.45 / 18.72:1 | ≥ 4.5 ✔                                   |
| ink-soft on paper / surface                   | 5.90 / 6.33:1   | ≥ 4.5 ✔                                   |
| white on ink (sidebar, table header, buttons) | 18.72:1         | ≥ 4.5 ✔                                   |
| white 80 % on ink (sidebar labels)            | 12.15:1         | ≥ 4.5 ✔                                   |
| ink on lemon (active nav)                     | 16.78:1         | ≥ 4.5 ✔                                   |
| lemon on ink ("ERP", focus ring on sidebar)   | 16.78:1         | ≥ 3 (1.4.11) ✔                            |
| ink on lemon-soft (warn pill, scan field)     | 17.63:1         | ≥ 4.5 ✔                                   |
| white on teal-dark (button hover)             | 13.05:1         | ≥ 4.5 ✔                                   |
| danger on danger-soft                         | 6.25:1          | ≥ 4.5 ✔                                   |
| ok on ok-soft                                 | 5.64:1          | ≥ 4.5 ✔                                   |
| line-strong on surface (input borders)        | 4.65:1          | ≥ 3 (1.4.11) ✔                            |
| line on surface (dividers)                    | 1.44:1          | decorative only, not a component boundary |
| lemon on paper                                | 1.04:1          | never used on light backgrounds           |

Automated axe-core (WCAG 2.0/2.1/2.2 A+AA rules) checks pass on the login and stock screens
(e2e). Exceptions/unknowns: other screens are not yet axe-scanned (T-10); colour is never the only
carrier of status (pills always include text).

## 2. Typography, shape and layout

Arial (Liberation Sans fallback) for text; Liberation Mono (Consolas / Courier New fallback) for
references, the breadcrumb and the "ERP" label — system fonts only (CSP-friendly, no downloads).
Base 15 px; page title 48 px bold upper case with a 6 px ink rule whose right end is slanted;
tables 14 px with tabular numerals right-aligned (`.num`) and an ink header row with white bold
labels. **Square corners everywhere** (all Tailwind radius tokens are 0). Layout: 260 px ink
sidebar (logo, "ERP", navigation with the active item filled lemon, warehouse and user at the
bottom; sticky, navigation scrolls), content with the breadcrumb `AUTOLEMON ERP / ARMAZÉM / <SCREEN>` (module named, as under the logo: "ERP · ARMAZÉM") in
mono. The Stock screen uses the template's large white search bar with the octagonal search icon.

## 3. Components (`components/ui.tsx`)

`Page` (title + purpose + numbered workflow steps — every operational screen explains itself),
`Panel`, `Button` (primary/secondary/danger/ghost; disabled while busy), `Field`/`Select`
(visible label bound with `htmlFor`, required marker hidden from AT), `ScanInput`, `Notice`
(`role=alert` for errors, `role=status` for confirmations), `ErrorNotice` (shows validation details
and the request id for support), `Table` (scoped headers), `Pill` (text status), `Barcode`
(Code 128 as SVG rects).

## 4. Keyboard and scanner flows

- Keyboard-wedge scanners: `ScanInput` keeps focus, submits on **Enter**, strips CR/LF, clears
  after each read; lemon-soft background marks "scan here".
- Receiving: choose staging + qty per read → scan repeatedly. Picking: choose reservation → scan
  article to confirm (wrong article ⇒ error, nothing moves). Packing: scan article into a volume.
- All actions reachable by Tab; visible 3 px teal focus ring; "Saltar para o conteúdo" skip link;
  dialogs (step-up) use `role=dialog` + `aria-modal`.
- Never show success unless the API confirmed it; errors keep the user's input.

## 5. Language and tone

pt-PT throughout ("Receção", "Arrumação", "Saídas", "Contagens", "Devoluções"), short imperative
labels, explicit consequences on destructive/sensitive actions (confirmation + MFA step-up).

## 6. Print

`@media print` hides navigation; labels page prints Code 128 labels; dispatch note prints with the
explicit "not a transport document" disclaimer.
