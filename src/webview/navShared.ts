import * as vscode from 'vscode';
import * as crypto from 'crypto';
import { providerIcon } from './providerIcons';
import { CostSource } from '../types';

export type NavTab =
  | 'overview'
  | 'usage'
  | 'pricing'
  | 'diagnostics'
  | 'sessions'
  | 'promptHistory'
  | 'tokenCalculator'
  | 'benchmark'
  | 'abTest'
  | 'claudeAccount'
  | 'repoAnalysis'
  | 'aiStructure'
  | 'replay'
  | 'none';

interface TabDef { id: NavTab; label: string; cmd: string; loadLabel: string; }

const NAV_TABS: TabDef[] = [
  { id: 'overview', label: 'Dashboard', cmd: 'showDashboard', loadLabel: 'Loading dashboard…' },
  { id: 'aiStructure', label: 'Repository', cmd: 'showAIStructure', loadLabel: 'Loading repository…' },
  { id: 'sessions', label: 'Sessions', cmd: 'showSessions', loadLabel: 'Loading sessions…' },
  { id: 'promptHistory', label: 'Prompts', cmd: 'showPromptHistory', loadLabel: 'Loading prompt history…' },
  { id: 'usage', label: 'Workspaces', cmd: 'showUsageAnalysis', loadLabel: 'Loading workspace analysis…' },
  { id: 'pricing', label: 'Copilot', cmd: 'showPricing', loadLabel: 'Loading GitHub Copilot…' },
  { id: 'tokenCalculator', label: 'Calculator', cmd: 'showTokenCalculator', loadLabel: 'Loading token calculator…' },
  { id: 'claudeAccount', label: 'Claude', cmd: 'showClaudeAccount', loadLabel: 'Loading Claude…' },
  { id: 'abTest', label: 'A/B Test', cmd: 'showAbTest', loadLabel: 'Loading A/B test…' },
  // { id: 'benchmark', label: 'Benchmark', cmd: 'showBenchmark', loadLabel: 'Loading benchmark…' },
  // { id: 'repoAnalysis', label: 'Repo Graph', cmd: 'showRepoAnalysis', loadLabel: 'Loading repo analysis…' },
  { id: 'diagnostics', label: 'Settings', cmd: 'showDiagnostics', loadLabel: 'Loading settings…' },
];

const RIGHT_NAV_TABS = new Set<NavTab>(['pricing', 'claudeAccount']);

/** Core nav system CSS - paste into any view's <style> block. */
export function navCss(): string {
  return `
  .ns-topbar { display: flex; align-items: center; justify-content: space-between; height: 52px; padding: 0 24px; border-bottom: 1px solid var(--border); background: var(--bg-base); position: sticky; top: 0; z-index: 20; flex-shrink: 0; }
  .ns-brand { display: flex; align-items: center; gap: 10px; }
  .ns-logo-img { width: 24px; height: 24px; object-fit: contain; flex-shrink: 0; border-radius: 4px; }
  .ns-brand-name { font-size: 13.5px; font-weight: 600; color: var(--text-primary); letter-spacing: -0.1px; }
  .ns-topbar-right { display: flex; align-items: center; gap: 10px; }
  #btnRefresh { display: inline-flex; align-items: center; gap: 5px; background: var(--bg-surface); border: 1px solid var(--border); border-radius: 7px; padding: 5px 10px; color: var(--text-secondary); cursor: pointer; font-size: 12px; font-weight: 500; font-family: var(--font-primary); height: 28px; white-space: nowrap; transition: all 0.15s ease; }
  #btnRefresh:hover { border-color: rgba(var(--fg-rgb),0.15); color: var(--text-primary); }
  #btnRefresh.is-loading { opacity: 0.7; pointer-events: none; color: var(--primary); border-color: rgba(var(--primary-rgb),0.25); }
  .ns-avatar { width: 26px; height: 26px; border-radius: 50%; background: linear-gradient(135deg, #3b82f6, var(--violet)); color: var(--on-primary); font-size: 10px; font-weight: 600; display: grid; place-items: center; letter-spacing: 0.3px; flex-shrink: 0; }
  .ns-pagebar { display: flex; align-items: flex-end; padding: 18px 24px 0; border-bottom: 1px solid var(--border); background: var(--bg-base); overflow-x: auto; scrollbar-width: none; }
  .ns-pagebar::-webkit-scrollbar { display: none; }
  .ns-pagebar-inner { width: 100%; min-width: max-content; }
  .ns-page-title { font-size: 18px; font-weight: 600; color: var(--text-primary); letter-spacing: -0.3px; margin: 0 0 12px; }
  .ns-tabs-row { display: flex; align-items: flex-end; justify-content: space-between; gap: 28px; }
  .ns-tabs { display: flex; }
  .ns-tabs-right { position: relative; padding-left: 20px; }
  .ns-tabs-right::before { content: ''; position: absolute; left: 0; top: 7px; bottom: 11px; width: 1px; background: rgba(var(--fg-rgb),0.12); }
  .ns-tab { position: relative; display: inline-flex; align-items: center; gap: 6px; padding: 7px 14px 11px; font-size: 12.5px; font-weight: 500; color: var(--text-secondary); background: transparent; border: none; cursor: pointer; font-family: var(--font-primary); white-space: nowrap; transition: color 0.15s ease; }
  .ns-tab:hover { color: var(--text-primary); }
  .ns-tab.ns-tab-active { color: var(--text-primary); font-weight: 600; }
  .ns-tab.ns-tab-active::after { content: ''; position: absolute; left: 8px; right: 8px; bottom: -1px; height: 2px; background: var(--stage-4, var(--success)); border-radius: 2px; box-shadow: 0 0 8px rgba(var(--success-rgb),0.45); }
  .ns-tab.is-loading, .btn-tab.is-loading { opacity: 0.7; pointer-events: none; color: var(--primary); }
  .ns-tab.is-loading::before { content: ''; width: 10px; height: 10px; border: 2px solid rgba(var(--primary-rgb),0.25); border-top-color: currentColor; border-radius: 50%; animation: ns-spin 0.7s linear infinite; flex-shrink: 0; }
  .btn-tab.is-loading::after { content: ''; display: inline-block; width: 10px; height: 10px; border: 2px solid rgba(var(--primary-rgb),0.25); border-top-color: currentColor; border-radius: 50%; animation: ns-spin 0.7s linear infinite; margin-left: 7px; vertical-align: -1px; }
  .ns-tab-icon { display: inline-flex; align-items: center; color: currentColor; flex-shrink: 0; }
  .gh-btn.is-loading { opacity: 0.7; pointer-events: none; }
  @keyframes ns-spin { to { transform: rotate(360deg); } }
  .ns-filterbar { display: flex; align-items: center; padding: 8px 24px; border-bottom: 1px solid var(--border); background: rgba(var(--bg-base-rgb),0.7); gap: 6px; flex-wrap: wrap; }
  .ns-filter-label { font-size: 9px; color: rgba(var(--text-label-rgb),0.38); letter-spacing: 1.8px; font-weight: 700; flex-shrink: 0; text-transform: uppercase; margin-right: 4px; }
  .ns-filter-group { display: inline-flex; align-items: center; gap: 5px; }
  .ns-filter-group-label { font-size: 9px; letter-spacing: 1.5px; color: rgba(var(--text-label-rgb),0.38); font-weight: 700; white-space: nowrap; flex-shrink: 0; text-transform: uppercase; }
  .ns-filter-sep { width: 1px; height: 18px; background: rgba(var(--fg-rgb),0.08); margin: 0 10px; flex-shrink: 0; }
  .ns-content { padding: 24px 32px; }
  .prov-switcher { display: flex; gap: 4px; flex-wrap: wrap; }
  .prov-btn { display: inline-flex; align-items: center; gap: 5px; background: transparent; border: 1px solid var(--border); border-radius: 7px; padding: 4px 9px; font-size: 11.5px; font-weight: 500; font-family: var(--font-primary); color: var(--text-secondary); cursor: pointer; transition: all 0.15s ease; white-space: nowrap; height: 28px; }
  .prov-btn:hover { border-color: rgba(var(--fg-rgb),0.15); color: var(--text-primary); background: var(--bg-surface-high); }
  .prov-btn.active { background: var(--bg-surface); border-color: rgba(var(--fg-rgb),0.18); color: var(--text-primary); }
  .mode-period-btn { background: transparent; border: 1px solid var(--border); border-radius: 7px; padding: 4px 9px; font-size: 11.5px; font-weight: 500; font-family: var(--font-primary); color: var(--text-secondary); cursor: pointer; transition: all 0.15s ease; white-space: nowrap; height: 28px; }
  .mode-period-btn:hover { border-color: rgba(var(--fg-rgb),0.15); color: var(--text-primary); background: var(--bg-surface-high); }
  .mode-period-btn.active { background: var(--bg-surface); border-color: rgba(var(--fg-rgb),0.18); color: var(--text-primary); }
  `;
}

/** Topbar HTML with logo image and refresh button. */
export function navTopbarHtml(logoUri: string, showRefresh = true, loading = false, extraRight = ''): string {
  const refreshBtn = showRefresh
    ? `<button id="btnRefresh"${loading ? ' class="is-loading"' : ''}>${loading ? '⟳ Loading…' : '↺ Refresh'}</button>`
    : '';
  return `  <div class="ns-topbar">
    <div class="ns-brand">
      <img class="ns-logo-img" src="${logoUri}" alt="">
      <span class="ns-brand-name">AI Insights</span>
    </div>
    <div class="ns-topbar-right">
      ${extraRight}
      ${refreshBtn}
    </div>
  </div>`;
}

/** Page bar with title and tab row. activeTab determines which tab gets the active underline. */
export function navPagebarHtml(activeTab: NavTab, title: string): string {
  const tabLabel = (t: TabDef) => {
    const icon = t.id === 'pricing'
      ? providerIcon('copilot')
      : t.id === 'claudeAccount'
        ? providerIcon('claudeCode')
        : '';
    return `${icon ? `<span class="ns-tab-icon">${icon}</span>` : ''}${t.label}`;
  };
  const renderTab = (t: TabDef) => {
    if (t.id === activeTab) {
      return `<button class="ns-tab ns-tab-active" data-nav="${t.cmd}" data-label="${t.loadLabel}">${tabLabel(t)}</button>`;
    }
    return `<button class="ns-tab" data-nav="${t.cmd}" data-label="${t.loadLabel}">${tabLabel(t)}</button>`;
  };
  const mainTabs = NAV_TABS.filter(t => !RIGHT_NAV_TABS.has(t.id)).map(renderTab).join('');
  const rightTabs = NAV_TABS.filter(t => RIGHT_NAV_TABS.has(t.id)).map(renderTab).join('');

  return `  <div class="ns-pagebar">
    <div class="ns-pagebar-inner">
      <h1 class="ns-page-title">${title}</h1>
      <div class="ns-tabs-row">
        <div class="ns-tabs">${mainTabs}</div>
        <div class="ns-tabs ns-tabs-right">${rightTabs}</div>
      </div>
    </div>
  </div>`;
}

/** Filter bar with provider chips and period chips (Dashboard only). */
export function navFilterbarHtml(): string {
  return `  <div class="ns-filterbar">
    <span class="ns-filter-label"></span>
    <div class="ns-filter-group">
      <span class="ns-filter-group-label">PROVIDER</span>
      <div class="prov-switcher" id="provSwitcher">
        <button class="prov-btn active" data-prov="overall">Overall</button>
        <button class="prov-btn" data-prov="copilot">${providerIcon('copilot')} Copilot</button>
        <button class="prov-btn" data-prov="claudeCode">${providerIcon('claudeCode')} Claude</button>
        <button class="prov-btn" data-prov="codex">${providerIcon('codex')} Codex</button>
        <button class="prov-btn" data-prov="antigravity">${providerIcon('antigravity')} Antigravity</button>
      </div>
    </div>
    <div class="ns-filter-sep"></div>
    <div class="ns-filter-group">
      <span class="ns-filter-group-label">PERIOD</span>
      <button class="mode-period-btn" data-period="today">Today</button>
      <button class="mode-period-btn" data-period="yesterday">Yesterday</button>
      <button class="mode-period-btn active" data-period="currentMonth">This Month</button>
      <button class="mode-period-btn" data-period="lastMonth">Last Month</button>
      <button class="mode-period-btn" data-period="thisYear">This Year</button>
      <button class="mode-period-btn" data-period="allTime">Overall</button>
    </div>
  </div>`;
}

/**
 * Nav JS for non-dashboard views.
 * Requires window.vscode to be set (acquireVsCodeApi result) before this runs.
 */
export function navJs(): string {
  return `
    (function() {
      document.querySelectorAll('[data-nav]').forEach(function(btn) {
        btn._origLabel = btn.innerHTML;
        btn.addEventListener('click', function() {
          var cmd = btn.getAttribute('data-nav');
          btn.classList.add('is-loading');
          if (window.vscode) { window.vscode.postMessage({ command: cmd }); }
          setTimeout(function() {
            btn.classList.remove('is-loading');
            if (btn._origLabel) { btn.innerHTML = btn._origLabel; }
          }, 2000);
        });
      });
    })();
  `;
}

/**
 * The Content-Security-Policy every panel ships.
 *
 * Webviews run with extension privileges, so anything that executes here can
 * post messages back to the host. `default-src 'none'` plus a per-render nonce
 * means session-derived content that slips past escaping still cannot run, and
 * nothing can be loaded from a remote origin — Chart.js and Mermaid are served
 * from `assets/vendor/` rather than a CDN precisely so this can hold.
 *
 * `style-src 'unsafe-inline'` is unavoidable: the views are built almost
 * entirely from inline `style=` attributes. Inline styles cannot execute script.
 * `img-src data:` covers the share QR code, which arrives as a data URI.
 */
export function cspMeta(nonce: string, cspSource: string): string {
  return `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; `
    + `img-src ${cspSource} data:; font-src ${cspSource}; `
    + `style-src 'unsafe-inline' ${cspSource}; script-src 'nonce-${nonce}';">`;
}

/** A fresh per-render CSP nonce. */
export function cspNonce(): string {
  return crypto.randomBytes(16).toString('hex');
}

/** Minimal structural view of the parts of vscode.Webview these helpers need. */
interface WebviewLike {
  cspSource: string;
  asWebviewUri(uri: vscode.Uri): vscode.Uri;
}

/**
 * Per-render CSP nonce, the matching `<meta>` tag, and the local URIs for the
 * vendored webview libraries.
 *
 * Chart.js and Mermaid ship in `assets/vendor/` (see `scripts/vendor-assets.sh`)
 * instead of being pulled from cdn.jsdelivr.net at runtime, so no webview has to
 * allowlist a remote script origin.
 */
export interface WebviewAssets {
  nonce: string;
  csp: string;
  chartJsUri: string;
  mermaidUri: string;
}

export function webviewAssets(webview: WebviewLike, extensionUri: vscode.Uri): WebviewAssets {
  const nonce = cspNonce();
  const vendor = (file: string) =>
    webview.asWebviewUri(vscode.Uri.joinPath(extensionUri, 'assets', 'vendor', file)).toString();
  return {
    nonce,
    csp: cspMeta(nonce, webview.cspSource),
    chartJsUri: vendor('chart.umd.min.js'),
    mermaidUri: vendor('mermaid.min.js'),
  };
}

/**
 * Escapes a string for interpolation into webview HTML, in both text and
 * quoted-attribute contexts.
 *
 * Session-derived strings are NOT trustworthy: repository labels come from a
 * directory name on disk, MCP server and tool names come from parsed session
 * logs, and shell command strings come straight out of provider transcripts.
 * Any of those may contain markup or quotes, so every one of them must go
 * through this before reaching HTML.
 */
export function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c] as string));
}

/**
 * The same escaper as {@link escapeHtml}, as source text to embed in a webview's
 * inline script. Views that build rows client-side need an identical `esc()`.
 */
export function escJs(): string {
  return `function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return{'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}`;
}

/** All nav-related vscode commands that each panel's onDidReceiveMessage should handle. */
export const NAV_COMMANDS: Record<string, string> = {
  showDashboard: 'aiInsights.showDashboard',
  showUsageAnalysis: 'aiInsights.showUsageAnalysis',
  showPricing: 'aiInsights.showPricing',
  showDiagnostics: 'aiInsights.showDiagnostics',
  showSessions: 'aiInsights.showSessions',
  showSessionsView: 'aiInsights.showSessions',
  showPromptHistory: 'aiInsights.showPromptHistory',
  showTokenCalculator: 'aiInsights.showTokenCalculator',
  showBenchmark: 'aiInsights.showBenchmark',
  showAbTest: 'aiInsights.showAbTest',
  showClaudeAccount: 'aiInsights.showClaudeAccount',
  showRepoAnalysis: 'aiInsights.showRepoAnalysis',
  showAIStructure: 'aiInsights.showAIStructure',
  showSessionReplay: 'aiInsights.showSessionReplay',
};

/**
 * Provenance labels for a cost figure, so a screen never shows an estimate and a billed
 * total in the same typeface without saying which is which. Mirrors the existing
 * "(calc.)" convention used for Copilot cache tokens.
 *
 * See core/costEstimation.ts and wiki/copilot-billing-calibration.md.
 */
const COST_SOURCE_COPY: Record<CostSource, { badge: string; label: string; title: string }> = {
  billed: {
    badge: '✅',
    label: 'billed by GitHub',
    title: "Exact cost from GitHub's own billing record (copilotUsageNanoAiu) in Copilot's debug log - not an estimate.",
  },
  calibrated: {
    badge: '🎯',
    label: 'calibrated estimate',
    title: "Our token-rate estimate, scaled by a correction factor measured against this machine's own GitHub-billed requests.",
  },
  estimated: {
    badge: '🧮',
    label: 'estimated from token rates',
    title: 'Our token-rate estimate. No GitHub-billed request was available to check it against.',
  },
};

/** A small icon with a hover explanation of where a cost figure came from. */
export function costSourceBadge(source: CostSource | undefined): string {
  if (!source) { return ''; }
  const copy = COST_SOURCE_COPY[source];
  return `<span title="${escapeHtml(copy.title)}" style="font-size:0.8em;font-weight:normal;vertical-align:middle;">${copy.badge}</span>`;
}

/** Plain-language provenance, for a card subtitle or table caption. */
export function costSourceLabel(source: CostSource | undefined): string {
  return source ? COST_SOURCE_COPY[source].label : '';
}
