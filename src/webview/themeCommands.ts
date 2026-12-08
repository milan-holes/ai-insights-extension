/**
 * VS Code host side of webview theming: reads `aiInsights.theme.*` settings into
 * the host-neutral design system and registers the theme commands.
 */
import * as vscode from 'vscode';
import {
  configureThemes, CustomThemeSpec, designTokensJson, getThemeSettings, listThemes,
  resolveTheme, ThemeMode, ThemeSettings,
} from './designSystem';

export function readThemeSettings(): ThemeSettings {
  const config = vscode.workspace.getConfiguration('aiInsights.theme');
  return {
    mode: config.get<ThemeMode>('mode', 'auto'),
    darkTheme: config.get<string>('darkTheme', 'dark'),
    lightTheme: config.get<string>('lightTheme', 'light'),
    customThemes: config.get<Record<string, CustomThemeSpec>>('customThemes', {}),
  };
}

/** Applies the current settings. Call on activation and whenever `aiInsights.theme` changes. */
export function applyThemeSettings(): void {
  configureThemes(readThemeSettings());
}

/**
 * Panels bake their tokens into the HTML when they render. `auto` follows the
 * VS Code theme live through CSS, but an explicit theme change reaches a panel
 * only when it next renders, so say so if any are open.
 */
let notifyTimer: NodeJS.Timeout | undefined;
export function notifyOpenPanelsOfThemeChange(): void {
  if (notifyTimer) { clearTimeout(notifyTimer); }
  notifyTimer = setTimeout(showThemeChangeNotice, 300);
}

function showThemeChangeNotice(): void {
  notifyTimer = undefined;
  const open = vscode.window.tabGroups.all.some(g => g.tabs.some(t =>
    t.input instanceof vscode.TabInputWebview && t.input.viewType.includes('aiInsights.')));
  if (open) {
    void vscode.window.showInformationMessage('AI Insights: Theme updated. Reopen open AI Insights panels to apply it.');
  }
}

async function update(key: string, value: unknown): Promise<void> {
  await vscode.workspace.getConfiguration('aiInsights.theme').update(key, value, vscode.ConfigurationTarget.Global);
}

interface ThemePick extends vscode.QuickPickItem { apply: () => Promise<void>; }

async function selectTheme(): Promise<void> {
  const current = getThemeSettings();
  const items: ThemePick[] = [
    { label: 'Auto', description: 'follow the VS Code color theme', picked: current.mode === 'auto',
      apply: () => update('mode', 'auto') },
  ];
  for (const theme of listThemes()) {
    const slot = theme.kind === 'light' ? 'lightTheme' : 'darkTheme';
    const active = current.mode !== 'auto' && current.mode === theme.kind && current[slot] === theme.name;
    items.push({
      label: theme.label,
      description: `${theme.kind}${theme.name in { dark: 1, light: 1 } ? '' : ' · custom'}${active ? ' · current' : ''}`,
      apply: async () => { await update(slot, theme.name); await update('mode', theme.kind); },
    });
  }
  items.push({ label: '$(add) Create custom theme…', apply: createCustomTheme });
  const pick = await vscode.window.showQuickPick(items, { title: 'AI Insights: Select Theme', placeHolder: `Current: ${current.mode}` });
  await pick?.apply();
}

async function createCustomTheme(): Promise<void> {
  const settings = getThemeSettings();
  const base = await vscode.window.showQuickPick(
    listThemes().map(t => ({ label: t.label, description: t.kind, name: t.name })),
    { title: 'Create custom theme: start from', placeHolder: 'Every token is copied so you can edit any of them' },
  );
  if (!base) { return; }
  const name = await vscode.window.showInputBox({
    title: 'Create custom theme: name',
    prompt: 'Lowercase id used in settings, e.g. "solarized-light"',
    validateInput: v => !/^[a-z0-9][a-z0-9-]*$/.test(v) ? 'Use lowercase letters, digits and dashes'
      : v in { dark: 1, light: 1 } || settings.customThemes[v] ? 'A theme with this name already exists' : undefined,
  });
  if (!name) { return; }
  const source = resolveTheme(base.name);
  const spec: CustomThemeSpec = { extends: source.kind, label: name, colors: { ...source.colors } };
  await update('customThemes', { ...settings.customThemes, [name]: spec });
  await update(source.kind === 'light' ? 'lightTheme' : 'darkTheme', name);
  await update('mode', source.kind);
  const open = await vscode.window.showInformationMessage(
    `AI Insights: Theme "${name}" created and activated. Edit its colors under aiInsights.theme.customThemes.`,
    'Open settings.json',
  );
  if (open) { await vscode.commands.executeCommand('workbench.action.openSettingsJson'); }
}

async function exportDesignTokens(): Promise<void> {
  const settings = getThemeSettings();
  const themes = [...new Set([settings.darkTheme, settings.lightTheme])].map(n => resolveTheme(n));
  const content = JSON.stringify(Object.fromEntries(themes.map(t => [t.name, designTokensJson(t)])), null, 2);
  const doc = await vscode.workspace.openTextDocument({ language: 'json', content });
  await vscode.window.showTextDocument(doc);
}

export function registerThemeCommands(context: vscode.ExtensionContext): void {
  context.subscriptions.push(
    vscode.commands.registerCommand('aiInsights.selectTheme', selectTheme),
    vscode.commands.registerCommand('aiInsights.createCustomTheme', createCustomTheme),
    vscode.commands.registerCommand('aiInsights.exportDesignTokens', exportDesignTokens),
  );
}
