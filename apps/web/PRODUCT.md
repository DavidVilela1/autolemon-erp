# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Warehouse operators** (primary, all day): receive deliveries, put away, pick, pack, dispatch,
  transfer and count stock, scanning barcodes and location labels. Hands are often busy; they
  need the next action and the current quantity at a glance.
- **Managers and administrators**: articles, families, suppliers, costs, margins and prices,
  reports, users, permissions, security and audit.

Counter/sales staff may look parts up, but are not the primary audience of this module.

## Product Purpose

AutoLemon ERP's warehouse module (WMS) for auto-parts businesses: multi-warehouse stock by
location and box, receiving to dispatch with barcode scanning, an article master built on Brand +
Reference with equivalences, and admin-only costs and prices. Success: an operator finds a part
and its quantity instantly and completes each movement without errors; a manager trusts the
numbers.

## Positioning

Built for auto parts: a reference typed in any form (spaces, dashes, dots) finds the article,
its equivalents across brands and its stock in every warehouse, in one screen.

## Operating Context

Desktop/laptop in the office and at the counter (1366–1920 px), and tablets carried around the
warehouse. Barcode scanners act as keyboards. Interface language: Portuguese (pt-PT).
Multi-warehouse: administrators switch the active warehouse; staff are confined to theirs.

## Capabilities and Constraints

- React + Vite + Tailwind CSS v4 single-page app (`apps/web`), served under a strict CSP
  (`style-src 'self'`, `font-src 'self'`): no inline styles, no third-party font or script hosts.
- End-to-end tests locate elements by accessible role and label; those names are part of the
  contract.
- Not in production yet (release gate `WMS_IN_PROGRESS`).

## Brand Commitments

- The AutoLemon logo (lemon mark + wordmark) and the lemon `#E9FF36` / black `#101218` colours stay
  (owner, 2026-12-03). Layout, components and type scale are open.
- Owner direction: modern, "techy", clean, fluid; compact rather than oversized.
- Standing visual preference (owner, 2026-12-03): the clean SaaS standard, at the craft level of
  Linear and the Stripe Dashboard.

## Evidence on Hand

Owner's interface template `product-interface-example.svg` (palette and logo). No customer
testimonials, metrics or screenshots of real data exist — do not fabricate them.

## Product Principles

1. The quantity and the next action are always the most visible things on screen.
2. One screen per job; search is the front door.
3. Numbers are trustworthy: never decorative, always labelled with their warehouse and status.
4. Fast for scanners and keyboards first, pointer second.

## Accessibility & Inclusion

WCAG 2.2 AA, checked with axe in the end-to-end tests; visible keyboard focus; reduced motion
respected; colour never the only signal.
