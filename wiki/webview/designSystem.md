# Webview Design System

Single source of truth for the look of all webviews: [src/webview/designSystem.ts](../../src/webview/designSystem.ts) (host-neutral, no `vscode`/`electron` import). VS Code host glue (settings + commands): [src/webview/themeCommands.ts](../../src/webview/themeCommands.ts).

Two built-in themes (**dark**, the original Replay blue-slate palette with its values unchanged, and **light**), plus user-defined custom themes. **Do not define `:root` CSS variables inside a view.** Include the shared block instead.

## Usage (mandatory for new/edited webviews)

```ts
import { designTokensCss, baseResetCss, chartThemeScript } from './designSystem';

`<style>
${designTokensCss()}   /* :root tokens, always first */
${baseResetCss()}      /* optional: universal reset + body base */
${navCss()}            /* nav system (navShared.ts) consumes the same tokens */
/* view-specific rules: var(--…) only, never raw hex/rgba */
</style>
<script nonce="${assets.nonce}" src="${assets.chartJsUri}"></script>
${chartThemeScript(assets.nonce)}   /* required right after Chart.js */`
```

| Need | Write |
| --- | --- |
| solid color | `var(--success)` |
| translucent color | `rgba(var(--success-rgb),0.12)` (every color token has a `-rgb` twin) |
| subtle overlay / hover / zebra | `rgba(var(--fg-rgb),0.05)` (white on dark, slate on light) |
| tint of a runtime color | `color-mix(in srgb, ${c} 9%, transparent)`, never `${hex}18` |
| Chart.js color | the same `var(…)` strings; `chartThemeScript` resolves them |
| canvas 2D / other non-CSS | `window.__aiColor('var(--x)')` (from `themeRuntimeJs()`) |
| light/dark branch in JS (e.g. Mermaid) | `window.__aiIsLight()` |
| server-side literal from core (e.g. health `gradeColor`) | `tokenForColor(hex)` |

For webviews with external CSS (`media/tokenCalculator.css`), inject `designTokensCss()` via a nonce'd `<style>` before the `<link>`.

## Settings

| Setting | Default | Meaning |
| --- | --- | --- |
| `aiInsights.theme.mode` | `auto` | `auto` / `dark` / `light` |
| `aiInsights.theme.darkTheme` | `dark` | theme used in dark mode: `dark` or a custom theme name |
| `aiInsights.theme.lightTheme` | `light` | theme used in light mode: `light` or a custom theme name |
| `aiInsights.theme.customThemes` | `{}` | `{ "<name>": { "extends": "dark"\|"light"\|"<custom>", "label"?: "…", "colors": { "<token>": "<color>" } } }` |

Electron: the same keys under `theme` in the standalone config ([src/standalone/config.ts](../../src/standalone/config.ts)); [src/electron/views.ts](../../src/electron/views.ts) calls `configureThemes()` on start and on save.

## Commands

| Command | Does |
| --- | --- |
| `AI Insights: Select Theme` | Quick pick: Auto, every built-in/custom theme, "Create custom theme…" |
| `AI Insights: Create Custom Theme` | Copies every token of a chosen base into `customThemes.<name>`, activates it, offers settings.json |
| `AI Insights: Export Design Tokens` | Opens the active dark + light themes as W3C DTCG JSON (`designTokensJson()`) |

## How `auto` works

VS Code puts `vscode-light` / `vscode-dark` / `vscode-high-contrast(-light)` on every webview `<body>` and updates it live. `designTokensCss()` in auto mode emits the dark block on `:root` and the light block under `:root:has(>body.vscode-light)` (and `vscode-high-contrast-light`). Hosts with no such class (Electron) fall back to `@media (prefers-color-scheme: light)`. Each block also sets `color-scheme`, so scrollbars and native form controls follow.

- **auto + VS Code theme switch** → live, no re-render. `chartThemeScript` watches the body class and re-resolves every chart.
- **explicit theme / custom theme change** → panels bake tokens in at render time, so the change applies the next time a panel renders. `notifyOpenPanelsOfThemeChange()` tells the user if any AI Insights panel is open.

### Chart bridge internals (`chartThemeScript`)

Subclasses `window.Chart`. On construct/update it walks `data` + `options` (plain and null-prototype objects), resolves `var(--…)` strings in place, and records **path → raw string**. Re-theme replays the paths against the *current* objects, because Chart.js re-merges `options.scales` into copies on every update. Three Chart.js behaviours need explicit handling (verified against the vendored `assets/vendor/chart.umd.min.js`):

| Behaviour | Handling |
| --- | --- |
| scale `init` bakes resolved `Chart.defaults.color` into scale options | swap by value: old resolved default → new |
| line points cache `_sharedOptions` / `_cachedDataOpts` | `controller.configure()` + clear `_sharedOptions`, then `update('none')` |
| scriptable (function) colors | wrapped once (`__aiThemedFn`) to resolve their return value; `ticks.callback` is skipped |

## Tokens

| Token | Dark | Light | Use |
| --- | --- | --- | --- |
| `--bg-base` | `#0f1218` | `#f5f7fa` | page background |
| `--bg-surface` | `#161b22` | `#ffffff` | cards, panels |
| `--bg-surface-high` | `#1c2230` | `#eef1f6` | inputs, buttons, nested surfaces |
| `--border` | `rgba(255,255,255,.08)` | `rgba(15,23,42,.12)` | all borders |
| `--fg` / `--shadow` | `#fff` / `#000` | `#0f172a` / `#64748b` | overlay tint / shadow base (use the `-rgb` twins) |
| `--text-primary` | `#e5e2e1` | `#1f2328` | headings, values |
| `--text-secondary` | `rgba(193,198,215,.55)` | `rgba(31,35,40,.64)` | captions |
| `--text-label` | `#c1c6d7` | `#4b5563` | labels, chart ticks |
| `--text-muted` | `#8a8fa8` | `#6b7280` | de-emphasized text |
| `--on-primary` | `#fff` | `#fff` | text on primary/colored buttons |
| `--primary` / `-hover` / `-glow` | `#007AFF` / `#005ecc` / `rgba(0,122,255,.2)` | `#0066d6` / `#0052ad` / `rgba(0,102,214,.16)` | accent |
| `--primary-soft`, `--info` | `#6db3ff`, `#60a5fa` | `#0058c4`, `#2563eb` | info text, banners |
| `--stage-1` … `--stage-4` | `#f38ba8` `#fab387` `#f9e2af` `#39FF14` | `#c0264d` `#c2410c` `#9a6700` `#1a7f37` | heat ramp, 1 = worst → 4 = best |
| `--red`, `--red-soft`, `--rose`, `--rose-soft` | `#ff3b30` `#ff4d4d` `#f87171` `#ff8a8a` | `#d1242f` `#cf222e` `#c93c37` `#b42318` | errors |
| `--orange`, `--amber`, `--yellow` | `#ff9f0a` `#fbbf24` `#ffd60a` | `#bc4c00` `#9a6700` `#8a6100` | warnings, badges |
| `--mint`, `--emerald`, `--green-alt` | `#34d399` `#00c864` `#34c759` | `#0f7b5a` `#0b7a3e` `#1a7f37` | positive accents, provider colors |
| `--pink`, `--violet`, `--claude` | `#f093fb` `#8b5cf6` `#e8621a` | `#a2269e` `#6d28d9` `#c4501a` | provider/brand accents |

Aliases, which follow the active theme: `--danger`→stage-1, `--warning`→stage-3, `--success`/`--green`→stage-4, each with a `-rgb` twin. Fonts: `--font-primary`, `--font-data` (alias `--font-mono`).

`LITERAL_TOKEN_MAP` records which pre-theme literal became which token. It drove the one-off migration (790 literals) and backs `tokenForColor()`. A few rare pastel shades were folded into the nearest token (e.g. `#a6e3a1`→`--green-alt`, `#c084fc`→`--violet`).

## Rules

1. New webviews include `designTokensCss()`, never a forked `:root`, and no raw palette hex/rgba.
2. Pages with Chart.js include `chartThemeScript(nonce)` right after the Chart.js `<script src>`.
3. Brand overrides are additive after the shared block. Claude account view: `--primary: var(--claude)`.
4. Context-pressure ramp (Replay, Token Calculator): `<50%` → `--primary`, `<75%` → `--stage-3`, `<90%` → `--stage-2`, else `--stage-1`.
5. Intentionally literal: health-score share card canvas (fixed dark PNG export), `SESSION_COLORS` in session compare (gets alpha suffixes appended), language brand colors in repo analysis.
6. Adding a token: add it to `COLOR_TOKENS`, `DARK_THEME`, `LIGHT_THEME` and the `customThemes.colors` schema in `package.json`. [test/designSystem.test.ts](../../test/designSystem.test.ts) fails if a built-in theme misses one.

## Consumers

All webviews: dashboard, charts, sessionsView, sessionCompareView, promptHistoryView, replayView, pricingView, usageAnalysis, benchmarkView, abTestView, aiStructureView, claudeAccountView, diagnostics, repoAnalysisView (Mermaid theme via `__aiIsLight()`), tokenCalculator (`media/tokenCalculator.css` + `.js`), [navShared.ts](../../src/webview/navShared.ts), Electron loading screen ([src/electron/renderer.ts](../../src/electron/renderer.ts)).
