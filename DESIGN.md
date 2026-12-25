# Design rules

Read before any UI change. Tokens live in `src/index.css`; never hardcode colors. Product intent: `PRODUCT.md`.
When work shows a rule is missing or wrong, ask the owner before adding or changing it.

## Surfaces
- App: `--bg-primary` / `--bg-background`. Panes: `--bg-secondary`.
- Popups (menu, picker, preview, toast): `--bg-popup`, `--shadow-popup`, 1px `--pane-focus` border; hover rows `--bg-popup-hover`.
- Side panels (Links): `--bg-panel`.
- Tooltips: flat, no shadow.
- Hover and selected rows elsewhere: `--bg-active`.
- No colored bar on the left edge of a card.
- Shadow only on what can be pressed or floats above (popup). Status labels are flat: light tint of the status color, border drawn inside (`inset 0 0 0 1px`).

## Type and size
- Menus, pickers, toolbars, tooltips: 12px (`text-xs`).
- Secondary body text: 14px (`text-sm`).
- Menu widths about 240px; content previews large enough to read at the real window size.

## Motion
- Popups and fades: 120-180ms ease-out.
- Panels: about 340ms `cubic-bezier(0.32, 0.72, 0, 1)`, moving out from the thing that opened them.
- Animate transform and opacity only; respect `prefers-reduced-motion`.
- Delays: tooltip 450ms, hover preview 400ms. Loading text only after 400ms.

## Behavior
- No dead ends: after an action say what happened and offer the next step (toast with Open or Undo). Do not navigate on the user's behalf.
- Popups open next to where the user acted and never cover what they refer to.
- A create action is set apart from selectable items (separator, `--link-text`, verb).
- No icon that repeats on every row.
- Icon-only buttons use `common/Tooltip`, not `title=`.
- Every popup closes on Esc and works with the keyboard.

## Choices
- When two options both serve real users (minimal or full app style, sizes, fonts), ship both: the recommended one as the default, the other as a setting. Leave one out only when they conflict, confuse, or cost a lot to keep, and say why. The default is still a decision.

## Performance
- No polling; update on events, subscribe only to what a component shows.
- Heavy work (PDF open or render) is lazy, cached and bounded.
- Draw off screen, then swap; never blank visible content.

## Before showing UI to the owner
- Screenshot at the real window size, dark and light.
- Check empty, long text, narrow split and missing data.
