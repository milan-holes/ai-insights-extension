/**
 * Shared design system for all AI Insights webviews.
 *
 * Host-neutral: no `vscode` / `electron` imports. The extension host and the
 * Electron host each call `configureThemes()` with the user's theme settings;
 * every view then gets the right tokens from `designTokensCss()`.
 *
 * EVERY webview must include `designTokensCss()` inside its <style> block
 * instead of defining its own `:root` variables. See wiki/webview/designSystem.md.
 *
 * A view may override a token AFTER including this block when it has a
 * deliberate brand accent (e.g. Claude account view overrides --primary
 * with --claude) — overrides must be additive, never a forked :root.
 */

/** Every themable color token. Each one is emitted as `--<name>` and, when parseable, `--<name>-rgb`. */
export const COLOR_TOKENS = [
  // Surfaces
  'bg-base', 'bg-surface', 'bg-surface-high', 'border',
  // Overlay tint (rgba(var(--fg-rgb),.05) = subtle hover / zebra) and shadow base
  'fg', 'shadow',
  // Text
  'text-primary', 'text-secondary', 'text-label', 'text-muted', 'on-primary',
  // Accent
  'primary', 'primary-hover', 'primary-glow', 'primary-soft', 'info',
  // Severity / heat ramp (1 = worst … 4 = best)
  'stage-1', 'stage-2', 'stage-3', 'stage-4',
  // Palette
  'red', 'red-soft', 'rose', 'rose-soft', 'orange', 'amber', 'yellow',
  'mint', 'emerald', 'green-alt', 'pink', 'violet', 'claude',
] as const;

export type ColorToken = typeof COLOR_TOKENS[number];
export type ThemeColors = Record<ColorToken, string>;
export type ThemeKind = 'dark' | 'light';

export interface ThemeDefinition {
  name: string;
  label: string;
  kind: ThemeKind;
  colors: ThemeColors;
}

/** Shape of one entry in `aiInsights.theme.customThemes`. */
export interface CustomThemeSpec {
  /** Theme to inherit from: `dark`, `light` or another custom theme. Default `dark`. */
  extends?: string;
  label?: string;
  colors?: Partial<Record<ColorToken, string>>;
}

export type ThemeMode = 'auto' | 'dark' | 'light';

export interface ThemeSettings {
  mode: ThemeMode;
  /** Theme used when the resolved mode is dark. Built-in `dark` or a custom theme name. */
  darkTheme: string;
  /** Theme used when the resolved mode is light. Built-in `light` or a custom theme name. */
  lightTheme: string;
  customThemes: Record<string, CustomThemeSpec>;
}

/** The original blue-slate palette (Replay view). Values are unchanged from the pre-theme design system. */
export const DARK_THEME: ThemeDefinition = {
  name: 'dark', label: 'AI Insights Dark', kind: 'dark',
  colors: {
    'bg-base': '#0f1218',
    'bg-surface': '#161b22',
    'bg-surface-high': '#1c2230',
    'border': 'rgba(255,255,255,.08)',
    'fg': '#ffffff',
    'shadow': '#000000',
    'text-primary': '#e5e2e1',
    'text-secondary': 'rgba(193,198,215,.55)',
    'text-label': '#c1c6d7',
    'text-muted': '#8a8fa8',
    'on-primary': '#ffffff',
    'primary': '#007AFF',
    'primary-hover': '#005ecc',
    'primary-glow': 'rgba(0,122,255,.2)',
    'primary-soft': '#6db3ff',
    'info': '#60a5fa',
    'stage-1': '#f38ba8',
    'stage-2': '#fab387',
    'stage-3': '#f9e2af',
    'stage-4': '#39FF14',
    'red': '#ff3b30',
    'red-soft': '#ff4d4d',
    'rose': '#f87171',
    'rose-soft': '#ff8a8a',
    'orange': '#ff9f0a',
    'amber': '#fbbf24',
    'yellow': '#ffd60a',
    'mint': '#34d399',
    'emerald': '#00c864',
    'green-alt': '#34c759',
    'pink': '#f093fb',
    'violet': '#8b5cf6',
    'claude': '#e8621a',
  },
};

/** Light counterpart: same roles, colors darkened to keep >= 4.5:1 text contrast on white. */
export const LIGHT_THEME: ThemeDefinition = {
  name: 'light', label: 'AI Insights Light', kind: 'light',
  colors: {
    'bg-base': '#f5f7fa',
    'bg-surface': '#ffffff',
    'bg-surface-high': '#eef1f6',
    'border': 'rgba(15,23,42,.12)',
    'fg': '#0f172a',
    'shadow': '#64748b',
    'text-primary': '#1f2328',
    'text-secondary': 'rgba(31,35,40,.64)',
    'text-label': '#4b5563',
    'text-muted': '#6b7280',
    'on-primary': '#ffffff',
    'primary': '#0066d6',
    'primary-hover': '#0052ad',
    'primary-glow': 'rgba(0,102,214,.16)',
    'primary-soft': '#0058c4',
    'info': '#2563eb',
    'stage-1': '#c0264d',
    'stage-2': '#c2410c',
    'stage-3': '#9a6700',
    'stage-4': '#1a7f37',
    'red': '#d1242f',
    'red-soft': '#cf222e',
    'rose': '#c93c37',
    'rose-soft': '#b42318',
    'orange': '#bc4c00',
    'amber': '#9a6700',
    'yellow': '#8a6100',
    'mint': '#0f7b5a',
    'emerald': '#0b7a3e',
    'green-alt': '#1a7f37',
    'pink': '#a2269e',
    'violet': '#6d28d9',
    'claude': '#c4501a',
  },
};

export const BUILT_IN_THEMES: Record<string, ThemeDefinition> = { dark: DARK_THEME, light: LIGHT_THEME };

/** Semantic aliases. Emitted as `var()` references so they follow whatever theme is active. */
const ALIASES: Record<string, ColorToken> = {
  danger: 'stage-1',
  warning: 'stage-3',
  success: 'stage-4',
  green: 'stage-4',
};

/**
 * Raw dark-palette literals that views used before tokens existed, and the token each one now is.
 * Single source for the literal→token migration and for `tokenForColor()` at runtime.
 * Keys are lowercase hex (#rrggbb / #rgb) or `r,g,b` triplets (used inside rgba()).
 */
export const LITERAL_TOKEN_MAP: Record<string, ColorToken | keyof typeof ALIASES> = {
  '#0f1218': 'bg-base', '15,18,24': 'bg-base',
  '#161b22': 'bg-surface', '#1a1919': 'bg-surface',
  '#1c2230': 'bg-surface-high',
  '255,255,255': 'fg',
  '0,0,0': 'shadow', '14,14,14': 'shadow',
  '#e5e2e1': 'text-primary',
  '#c1c6d7': 'text-label', '193,198,215': 'text-label',
  '#8a8fa8': 'text-muted', '#888': 'text-muted', '#9a9691': 'text-muted', '#94a3b8': 'text-muted',
  '#fff': 'on-primary',
  '#007aff': 'primary', '0,122,255': 'primary', '0,100,255': 'primary',
  '#005ecc': 'primary-hover', '#005bc1': 'primary-hover',
  '#6db3ff': 'primary-soft',
  '#60a5fa': 'info', '#93c5fd': 'info', '96,165,250': 'info',
  '#f38ba8': 'danger',
  '#fab387': 'stage-2', '250,179,135': 'stage-2',
  '#f9e2af': 'warning', '249,226,175': 'warning',
  '#39ff14': 'success', '57,255,20': 'success',
  '#a6e3a1': 'green-alt', '#77dd77': 'green-alt',
  '#ff3b30': 'red', '255,59,48': 'red', '255,60,60': 'red',
  '#ff4d4d': 'red-soft', '255,77,77': 'red-soft',
  '#f87171': 'rose', '#ff6b6b': 'rose', '#fc8181': 'rose', '248,113,113': 'rose',
  '#ff8a8a': 'rose-soft', '#ff8c94': 'rose-soft',
  '#ff9f0a': 'orange', '#ff9500': 'orange', '255,159,10': 'orange', '255,163,0': 'orange',
  '#fbbf24': 'amber', '#ffaa00': 'amber', '251,191,36': 'amber', '255,170,0': 'amber', '255,193,7': 'amber',
  '#ffd60a': 'yellow', '#ffd700': 'yellow', '255,215,0': 'yellow',
  '#34d399': 'mint', '#4ade80': 'mint', '52,211,153': 'mint',
  '#00c864': 'emerald', '0,200,100': 'emerald',
  '#34c759': 'green-alt', '52,199,89': 'green-alt',
  '#f093fb': 'pink', '240,147,251': 'pink',
  '#8b5cf6': 'violet', '#a78bfa': 'violet', '#c084fc': 'violet', '139,92,246': 'violet',
  '#e8621a': 'claude', '232,98,26': 'claude',
};

/** `'#39FF14'` → `'var(--success)'`. Unknown values are returned unchanged. */
export function tokenForColor(color: string): string {
  const token = LITERAL_TOKEN_MAP[color.trim().toLowerCase()];
  return token ? `var(--${token})` : color;
}

export const DEFAULT_THEME_SETTINGS: ThemeSettings = {
  mode: 'auto', darkTheme: 'dark', lightTheme: 'light', customThemes: {},
};

let settings: ThemeSettings = DEFAULT_THEME_SETTINGS;

/** Called by each host on startup and whenever the user's theme settings change. */
export function configureThemes(next: Partial<ThemeSettings> | undefined): void {
  const mode = next?.mode;
  settings = {
    mode: mode === 'dark' || mode === 'light' ? mode : 'auto',
    darkTheme: (next?.darkTheme || 'dark').trim(),
    lightTheme: (next?.lightTheme || 'light').trim(),
    customThemes: next?.customThemes && typeof next.customThemes === 'object' ? next.customThemes : {},
  };
}

export function getThemeSettings(): ThemeSettings { return settings; }

/** Names of every theme the user can pick: built-ins first, then custom themes. */
export function listThemes(): ThemeDefinition[] {
  return [DARK_THEME, LIGHT_THEME, ...Object.keys(settings.customThemes).map(name => resolveTheme(name))];
}

const COLOR_RE = /^(#[0-9a-f]{3,8}|rgba?\([^)]*\)|hsla?\([^)]*\)|[a-z]+)$/i;

/**
 * Resolves a built-in or custom theme by name, following `extends` chains.
 * Unknown names, cycles and invalid color values fall back to the built-in base.
 */
export function resolveTheme(name: string, seen: Set<string> = new Set()): ThemeDefinition {
  const builtIn = BUILT_IN_THEMES[name];
  if (builtIn) { return builtIn; }
  const spec = settings.customThemes[name];
  if (!spec || seen.has(name)) { return DARK_THEME; }
  seen.add(name);
  const base = resolveTheme(spec.extends || 'dark', seen);
  const colors: ThemeColors = { ...base.colors };
  for (const [token, value] of Object.entries(spec.colors ?? {})) {
    if ((COLOR_TOKENS as readonly string[]).includes(token) && typeof value === 'string' && COLOR_RE.test(value.trim())) {
      colors[token as ColorToken] = value.trim();
    }
  }
  return { name, label: spec.label || name, kind: base.kind, colors };
}

/** `#rgb`, `#rrggbb(aa)`, `rgb()/rgba()` → `"r,g,b"`; anything else → undefined. */
export function toRgbTriplet(color: string): string | undefined {
  const c = color.trim();
  const hex = /^#([0-9a-f]{3,8})$/i.exec(c);
  if (hex) {
    let h = hex[1];
    if (h.length === 3 || h.length === 4) { h = h.split('').map(ch => ch + ch).join(''); }
    if (h.length !== 6 && h.length !== 8) { return undefined; }
    return [0, 2, 4].map(i => parseInt(h.slice(i, i + 2), 16)).join(',');
  }
  const rgb = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i.exec(c);
  return rgb ? `${rgb[1]},${rgb[2]},${rgb[3]}` : undefined;
}

function themeDeclarations(theme: ThemeDefinition): string {
  const lines = [`color-scheme:${theme.kind};`];
  for (const token of COLOR_TOKENS) {
    const value = theme.colors[token];
    lines.push(`--${token}:${value};`);
    const rgb = toRgbTriplet(value);
    if (rgb) { lines.push(`--${token}-rgb:${rgb};`); }
  }
  return lines.join('');
}

const STATIC_TOKENS = `:root{
${Object.entries(ALIASES).map(([alias, token]) => `--${alias}:var(--${token});--${alias}-rgb:var(--${token}-rgb);`).join('')}
  --font-primary:-apple-system,BlinkMacSystemFont,'Segoe UI','Helvetica Neue',sans-serif;
  --font-data:'SF Mono','Fira Code','Consolas',monospace;
  --font-mono:var(--font-data);
}`;

/**
 * Design tokens: colors, fonts. Paste first inside every view's <style>.
 *
 * `auto` follows the host: VS Code puts `vscode-light` / `vscode-dark` /
 * `vscode-high-contrast(-light)` on the webview <body> and updates it live when
 * the color theme changes, so CSS alone switches the palette without a re-render.
 * Hosts without those classes (Electron) fall back to `prefers-color-scheme`.
 */
export function designTokensCss(): string {
  const dark = resolveTheme(settings.darkTheme);
  const light = resolveTheme(settings.lightTheme);
  if (settings.mode === 'dark') { return `:root{${themeDeclarations(dark)}}${STATIC_TOKENS}`; }
  if (settings.mode === 'light') { return `:root{${themeDeclarations(light)}}${STATIC_TOKENS}`; }
  const lightDecl = themeDeclarations(light);
  return `:root{${themeDeclarations(dark)}}`
    + `:root:has(>body.vscode-light),:root:has(>body.vscode-high-contrast-light){${lightDecl}}`
    + `@media (prefers-color-scheme:light){:root:not(:has(>body[class*="vscode-"])){${lightDecl}}}`
    + STATIC_TOKENS;
}

/** Universal reset + body base shared by all views. Views add layout-specific body rules separately. */
export function baseResetCss(): string {
  return `*,*::before,*::after{box-sizing:border-box;margin:0;padding:0;}
body{background:var(--bg-base);color:var(--text-primary);font-family:var(--font-primary);font-size:13px;}`;
}

/**
 * Design tokens for a theme in the W3C Design Tokens (DTCG) format, for export
 * and as a starting point for custom themes.
 */
export function designTokensJson(theme: ThemeDefinition): Record<string, unknown> {
  const color: Record<string, { $type: 'color'; $value: string }> = {};
  for (const token of COLOR_TOKENS) { color[token] = { $type: 'color', $value: theme.colors[token] }; }
  return {
    $description: `${theme.label} (${theme.kind}) — AI Insights design tokens`,
    color,
    alias: Object.fromEntries(Object.entries(ALIASES).map(([a, t]) => [a, { $type: 'color', $value: `{color.${t}}` }])),
    font: {
      primary: { $type: 'fontFamily', $value: ['-apple-system', 'BlinkMacSystemFont', 'Segoe UI', 'Helvetica Neue', 'sans-serif'] },
      data: { $type: 'fontFamily', $value: ['SF Mono', 'Fira Code', 'Consolas', 'monospace'] },
    },
  };
}

/**
 * In-page helpers (no <script> tag): `__aiColor(str)` resolves every `var(--x)`
 * in a string to its computed value (canvas and Chart.js cannot read CSS
 * variables), `__aiIsLight()` reports whether the active palette is light.
 */
export function themeRuntimeJs(): string {
  return `(function(){
if(window.__aiColor)return;
function cssVar(n){return getComputedStyle(document.documentElement).getPropertyValue(n).trim();}
window.__aiColor=function(s){if(typeof s!=='string'||s.indexOf('var(--')<0)return s;for(var i=0;i<4&&s.indexOf('var(--')>=0;i++){s=s.replace(/var\\((--[\\w-]+)\\)/g,function(_,n){return cssVar(n)||'#888';});}return s;};
window.__aiIsLight=function(){return (getComputedStyle(document.documentElement).colorScheme||'').indexOf('light')===0;};
})();`;
}

/**
 * Inline <script> to place right AFTER the Chart.js <script src>. Lets chart
 * configs use `var(--token)` / `rgba(var(--token-rgb),a)` strings: they are
 * resolved when a chart is created or updated, and re-resolved live when the
 * VS Code color theme flips in `auto` mode.
 */
export function chartThemeScript(nonce: string): string {
  return `<script nonce="${nonce}">${themeRuntimeJs()}
(function(){
var Base=window.Chart;if(!Base||Base.__aiThemed)return;
var res=window.__aiColor,charts=[],FN='__aiThemedFn';
function walkable(v){if(!v||typeof v!=='object')return false;var p=Object.getPrototypeOf(v);return Array.isArray(v)||p===Object.prototype||p===null;}
// Records path -> raw 'var(--x)' string, so a re-theme can find the value even
// after Chart.js copies option objects (it re-merges options.scales on every update).
function walk(o,path,log,seen){if(!walkable(o)||seen.has(o))return;seen.add(o);
for(var k in o){if(!Object.prototype.hasOwnProperty.call(o,k))continue;var v=o[k],p=path.concat(k);
if(typeof v==='string'&&v.indexOf('var(--')>=0){log[JSON.stringify(p)]=v;o[k]=res(v);}
else if(typeof v==='function'&&!v[FN]&&k!=='callback'){var w=(function(f){return function(){var r=f.apply(this,arguments);return typeof r==='string'?res(r):r;};})(v);w[FN]=1;o[k]=w;}
else if(walkable(v))walk(v,p,log,seen);}}
function apply(root,log){Object.keys(log).forEach(function(key){var p=JSON.parse(key),o=root;for(var i=0;i<p.length-1&&o;i++)o=o[p[i]];if(o&&typeof o==='object')o[p[p.length-1]]=res(log[key]);});}
var defLog={};
function themeDefaults(){var d=Base.defaults;['color','borderColor','backgroundColor'].forEach(function(k){var v=d[k];if(typeof v==='string'&&v.indexOf('var(--')>=0){defLog[JSON.stringify([k])]=v;d[k]=res(v);}});if(d.scale)walk(d.scale,['scale'],defLog,new Set());}
function themeChart(c,cfg){var log=c.__aiLog||(c.__aiLog={});walk(cfg.data,['data'],log,new Set());walk(cfg.options,['options'],log,new Set());}
class Themed extends Base{
constructor(item,config){themeDefaults();var log={};if(config){walk(config.data,['data'],log,new Set());walk(config.options,['options'],log,new Set());}super(item,config);this.__aiLog=log;charts.push(this);}
update(mode){if(this.__aiLog)themeChart(this,{data:this.data,options:this.config.options});return super.update(mode);}
destroy(){var i=charts.indexOf(this);if(i>=0)charts.splice(i,1);return super.destroy();}
}
Themed.__aiThemed=true;window.Chart=Themed;
// Scales copy the resolved Chart.defaults colors into their own options, so
// those are swapped by value; dataset controllers cache resolved element
// options (_cachedDataOpts via configure(), _sharedOptions), so reset them.
function swap(o,map,seen){if(!walkable(o)||seen.has(o))return;seen.add(o);for(var k in o){if(!Object.prototype.hasOwnProperty.call(o,k))continue;var v=o[k];if(typeof v==='string'&&Object.prototype.hasOwnProperty.call(map,v))o[k]=res(map[v]);else if(walkable(v))swap(v,map,seen);}}
function rethemeAll(){var prev={};Object.keys(defLog).forEach(function(k){var cur=Base.defaults[JSON.parse(k)[0]];if(typeof cur==='string')prev[cur]=defLog[k];});
apply(Base.defaults,defLog);
charts.forEach(function(c){apply({data:c.data,options:c.config.options},c.__aiLog||{});swap(c.config.options&&c.config.options.scales,prev,new Set());
(c.data.datasets||[]).forEach(function(_,i){var ctl=c.getDatasetMeta(i).controller;if(ctl){if(ctl.configure)ctl.configure();ctl._sharedOptions=undefined;}});
try{c.update('none');}catch(_){}});}
function observe(){new MutationObserver(rethemeAll).observe(document.body,{attributes:true,attributeFilter:['class']});}
if(document.body)observe();else document.addEventListener('DOMContentLoaded',observe);
if(window.matchMedia){var mq=window.matchMedia('(prefers-color-scheme: light)');if(mq.addEventListener)mq.addEventListener('change',rethemeAll);}
})();</script>`;
}
