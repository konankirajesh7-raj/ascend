# Theme: colours, light and dark

ASCEND is light by default with a dark option. Every colour comes from a token;
no component names a colour itself.

## Where things live

| What | Where |
|---|---|
| Token values (light on `:root`, dark on `.dark`) and the Tailwind mapping | `src/app/globals.css` |
| The same values for code that cannot use a class (Three.js, canvas) | `src/styles/theme.ts` → `useThemeColors()` |
| The switch (Light / Dark / System) | `src/components/theme/` — `next-themes`, class on `<html>` |
| Readable text in a goal's or level's own colour | `src/lib/utils/tint.ts` |
| A test that keeps the CSS and the TypeScript palette equal, and checks contrast | `test/theme-tokens.test.mjs` |

## Tokens

Surfaces and text:

| Utility | Use |
|---|---|
| `bg-bg` | The page |
| `bg-surface` | Cards, menus, dialogs, inputs |
| `bg-surface-2`, `bg-surface-3` | Quiet fills and hover states. Translucent, so they work on the page and on a card |
| `border-border`, `border-border-strong` | Hairlines; the strong one for controls |
| `bg-overlay` | The scrim behind a dialog |
| `text-fg`, `text-fg-soft`, `text-muted`, `text-subtle` | Text, from strongest to faintest. `subtle` is for placeholders and hints only |

Each brand colour — `primary`, `accent` (deadlines), `success`, `warning`,
`danger`, `info`, `gold` — is a family:

| Utility | Use |
|---|---|
| `bg-primary` | Fills: buttons, dots, bars. White text sits on it in both themes |
| `text-primary-ink` | The same hue for text, icons and thin strokes. This is the one that passes contrast |
| `bg-primary-soft` | A pale tinted background |
| `hover:bg-primary-hover` | Hover for a fill (`primary`, `accent`, `danger`) |

So: **`bg-*` takes the base name, `text-*` takes `-ink`.** `text-success` on a
white card is too pale to read; `text-success-ink` is not.

Opacity modifiers work on all of them (`bg-danger/10`, `border-primary/30`).

## Rules

- **No literal colours** in components: no `#hex`, no `rgba()`, no `white/10`,
  no `gray-400`. If a token is missing, add it to `globals.css` (both themes)
  and to the test.
- **Data colours** (a goal's colour, a level's, a timetable block's) are
  mid-tone hexes from `src/styles/theme.ts`. Draw text in them with
  `inkOf(color)` and chips with `tintStyle(color)`, never the raw colour.
  Goals saved in the old neon palette are translated by `resolveGoalColor()`.
- **No `backdrop-blur` on cards.** `backdrop-filter`, `transform` and `filter`
  start a stacking context, and a later card then paints over an open menu.
- **Anything that floats goes in a portal.** Menus and panels use
  `components/ui/Popover` (z-50). Dialogs and full-screen effects use
  `components/ui/Portal` (dialogs z-60). Toasts sit above both.
- **The theme is only known in the browser.** Read it with `useTheme()` /
  `useThemeColors()` and render the light value until mounted, as the server
  does. React context does not cross into a Three.js canvas — read the colours
  outside and pass them in as props.

## Layers

| Layer | z-index |
|---|---|
| Sidebar, mobile navigation | 20 |
| Floating add button, sticky action bars | 30 |
| Menus and panels (`Popover`) | 50 |
| Dialogs (`Modal`) | 60 |
| Level-up overlay | 100 |
| Toasts (sonner) | above everything |

## Checking a page

Open it in both themes at 375 px and 1280 px. Text must stay readable on every
surface; nothing dark may be left in the light theme. The landing page and the
sign-in pages have no switch, so they follow the saved choice (light for a new
visitor).
