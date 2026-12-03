# Design

AutoLemon ERP — Armazém. Built system as of v0.6.24 (owner-chosen direction: the clean SaaS
standard, Linear / Stripe Dashboard craft bar, in the AutoLemon brand). Measured values and
contrast: `docs/DESIGN_SYSTEM.md`. Product truth: `PRODUCT.md`.

## Rules

1. **Lemon means "current"** — active screen (icon + dot), selection, focus halo, chosen option.
   Never decoration, never text or a boundary on a light ground.
2. **Ink acts** — primary buttons, links, focus outlines. One primary action per form.
3. **Surfaces**: white panels with a 1 px `line` border, radius 10 px, `--shadow-card`. No nested
   cards; tables inside a panel are borderless with a `subtle` header row.
4. **Type**: Geist; 22 / 14 / 13 / 12 px steps; mono only for references, codes and key hints;
   numbers in tables are tabular and right-aligned.
5. **Controls**: native elements only (`<select>` styled with `appearance: base-select` where
   supported). 36 px controls, 28 px small, 44 px search and scan fields. Every icon sits next to
   a text label (`aria-hidden`).
6. **Status** always has text; colour (dot, tint) only reinforces it. States in pt-PT.
7. **Motion** says what changed, 150–300 ms, ease-out; nothing moves under reduced motion.
8. **Shell**: dark sidebar with grouped navigation, breadcrumb, title + purpose + steps, then the
   work. Overlays are portalled, trap focus, close on Esc, and return focus.
