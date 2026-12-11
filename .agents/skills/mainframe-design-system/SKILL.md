---
name: mainframe-design-system
description: Use before writing Mainframe UI markup or classes and when reviewing design conformance.
---

# Mainframe UI

Read the relevant part of [DESIGN.md](../../../DESIGN.md) and the affected area's brief in [areas.json](../../../design/areas.json). The briefs describe interactions. Use [PRODUCT.md](../../../PRODUCT.md) for product context. The redesign log records history. Check shipped behaviour in code and keep proposals separate.

## Desktop conventions

Paths below start in `packages/ui/src`.

- Compose shadcn primitives from `components/ui/`. Extend their variants instead of importing raw Radix in features. Dialogs need a visible exit. Key repeated test IDs by domain ID.
- Look up utilities in `styles/theme-utilities.css` and `styles/domain-tokens.css`. Check values in `styles/globals.css`, domain tokens and applicable Graphite overrides. Unmapped `mf-*` utilities silently fail. Design names can differ from CSS names. For example, System Blue maps to `primary`, while `accent` is neutral.
- Use `live` for running status, `warning` for needs-you, `success` for healthy or done, `fail` for errors, `crit` for critical context and the panel Stop square, and `red` for diff deletions and gate rejection. Use the shared destructive variant for destructive buttons.
- Use `focus-visible:focus-line` on controls and `focus-visible:focus-line-inset` on fields, full-width rows and clipped controls.
- Shrinking flex children need `min-w-0`, scrolling children `min-h-0`. Use `overflow-auto` for app overlay scrollbars. No gutter or wrapper. Hide obstructing thumbs with `data-scrollbar="none"`.

## Checks

- Follow the [render and evidence rules](../../../docs/guides/agent-rules.md#evidence) and [board workflow](../../../design/README.md#a-pr-that-changes-ui). Check compact scale, narrow widths and long labels. Support both themes. Render light only unless changing dark colours.
- From the repo root, run `pnpm --filter @qlan-ro/mainframe-ui exec vitest run src/__tests__/design-token-audit.test.ts src/styles/__tests__` for token changes. Keep legacy exceptions from growing. Run `pnpm --filter @qlan-ro/mainframe-ui typecheck`.
- For colours mapped by `packages/mobile/scripts/generate-theme.cjs`, [regenerate both mobile palettes](../../../packages/mobile/README.md#theme-palette) and run `pnpm --filter @qlan-ro/mainframe-mobile exec vitest run theme/__tests__/tokens.test.ts`.
