# Design system — AutoLemon Armazém (pt-PT)

Owning module: web. Goal: a calm, legible, keyboard- and scanner-first tool for busy auto-parts
counters and warehouses — not a decorative SaaS dashboard.

## 1. Direction (v0.6.24 makeover)

Owner's choice (2026-12-03): **the clean SaaS standard** — Linear / Stripe Dashboard craft level
— in the AutoLemon brand. Binding: the logo and the lemon `#E9FF36` / black `#101218` colours
(`apps/web/PRODUCT.md`). Everything reads as a working product first: cool neutral ground, white
surfaces with hairline borders and layered soft shadows, ink for actions, **lemon only for
"current"** (active screen dot and icon, text selection, focus halo, chosen dropdown option).
`apps/web/DESIGN.md` is the compact rulebook; this file keeps the measured values.

## 2. Tokens (`apps/web/src/styles.css`)

Token names are kept from v0.6 so screens did not need rewriting: "teal" is the action colour
(ink), not a teal hue.

| Token                        | Hex                         | Use                                                                                                                               |
| ---------------------------- | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| paper                        | #F6F7F8                     | app background                                                                                                                    |
| surface / subtle             | #FFFFFF / #F9FAFB           | panels, inputs, dialogs / table headers, hovered rows                                                                             |
| ink / ink-soft               | #101218 / #5B636E           | text, sidebar, primary buttons / secondary text, labels                                                                           |
| line / line-strong           | #E4E7EB / #8B929C           | hairlines, dividers / control borders                                                                                             |
| teal / teal-dark / teal-soft | #101218 / #2A2F38 / #F1F2F4 | primary action, its hover, neutral tint                                                                                           |
| lemon / lemon-soft           | #E9FF36 / #F6FFC7           | "current" markers, selection, focus halo / scan field                                                                             |
| danger / danger-soft         | #B42318 / #FEF3F2           | errors, destructive actions                                                                                                       |
| ok / ok-soft                 | #067647 / #ECFDF3           | confirmed results                                                                                                                 |
| series-1 / series-2          | #257DE0 / #F47230           | dashboard charts only (data-viz palette slots 1–2; slot 2 < 3:1 on white → every chart also has a legend and a "Ver tabela" view) |

Measured contrast (WCAG 2.x): ink on paper 17.45:1; ink-soft on paper / surface / subtle 5.67 /
6.08 / 5.82:1; white 55 % / 70 % on ink (sidebar labels / items) 6.17 / 9.43:1; danger on
danger-soft 6.05:1; ok on ok-soft 5.40:1; ink on lemon-soft 17.87:1; line-strong on surface
3.14:1 (control boundary, ≥ 3:1). Lemon is never used as text or a boundary on light grounds.

**Type**: Geist / Geist Mono variable (self-hosted). Base 14 px / 1.5; page title 22 px semibold
(−0.02 em); panel titles 14 px semibold; table headers 12 px medium on `subtle`; numbers
`tabular-nums`; mono only for references, codes and keyboard hints. **Shape**: radii 3 / 5 / 7 /
10 / 14 px; controls 36 px high (small 28 px), search 44 px, scan field 44 px. **Shadows**:
`--shadow-xs`, `--shadow-card`, `--shadow-pop` (two layers, ink-tinted).

**Motion** (150–300 ms, ease-out-quint, all off under reduced motion): screens and notices rise
4–6 px; the product window pops over a 3 px-blurred backdrop; dropdown lists slide in; buttons
press (scale 0.98); clickable rows tint and their reference underline draws in; menu icons grow
on hover. **Browser surfaces**: lemon text selection, ink caret, thin scroll bars, `theme-color`,
`color-scheme: light`, `touch-action: manipulation`.

**Layout**: 228 px ink sidebar (112 px logo, "ERP · ARMAZÉM", four labelled sections, active item
= white 10 % tint + lemon icon and dot; warehouse switcher and user at the bottom). Content:
breadcrumb (`nav` "Localização"), title, purpose and steps, a hairline, then the work. The Stock
search has a `/` shortcut. The product window traps Tab, closes on Esc or a click outside, and
returns focus to the row that opened it. The browser tab title follows the screen.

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
