import * as assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import {
  COLOR_TOKENS, DARK_THEME, LIGHT_THEME, LITERAL_TOKEN_MAP, configureThemes, designTokensCss,
  designTokensJson, listThemes, resolveTheme, toRgbTriplet, tokenForColor,
} from '../src/webview/designSystem';

afterEach(() => configureThemes(undefined));

describe('design system themes', () => {
  it('built-in themes define every token', () => {
    for (const theme of [DARK_THEME, LIGHT_THEME]) {
      for (const token of COLOR_TOKENS) { assert.ok(theme.colors[token], `${theme.name} lacks ${token}`); }
    }
  });

  it('every migrated literal maps to a defined token or alias', () => {
    const aliases = ['danger', 'warning', 'success', 'green'];
    for (const token of Object.values(LITERAL_TOKEN_MAP)) {
      assert.ok((COLOR_TOKENS as readonly string[]).includes(token) || aliases.includes(token), token);
    }
  });

  it('dark mode keeps the original palette values', () => {
    configureThemes({ mode: 'dark' });
    const css = designTokensCss();
    assert.match(css, /--bg-base:#0f1218;/);
    assert.match(css, /--stage-4:#39FF14;--stage-4-rgb:57,255,20;/);
    assert.match(css, /color-scheme:dark/);
    assert.doesNotMatch(css, /vscode-light/);
  });

  it('auto mode follows the VS Code body class and prefers-color-scheme', () => {
    const css = designTokensCss();
    assert.match(css, /:root:has\(>body\.vscode-light\)/);
    assert.match(css, /prefers-color-scheme:light/);
    assert.ok(css.includes(`--bg-base:${LIGHT_THEME.colors['bg-base']};`));
  });

  it('custom themes extend a base, override tokens and drop invalid values', () => {
    configureThemes({
      mode: 'light', lightTheme: 'paper',
      customThemes: { paper: { extends: 'light', colors: { primary: '#ff0000', 'bg-base': 'url(evil)', bogus: '#000' } as never } },
    });
    const paper = resolveTheme('paper');
    assert.equal(paper.kind, 'light');
    assert.equal(paper.colors.primary, '#ff0000');
    assert.equal(paper.colors['bg-base'], LIGHT_THEME.colors['bg-base']);
    assert.ok(designTokensCss().includes('--primary:#ff0000;--primary-rgb:255,0,0;'));
    assert.deepEqual(listThemes().map(t => t.name), ['dark', 'light', 'paper']);
  });

  it('extends chains resolve and cycles fall back to dark', () => {
    configureThemes({ customThemes: { a: { extends: 'b' }, b: { extends: 'a' }, c: { extends: 'light', colors: { red: '#111' } }, d: { extends: 'c' } } });
    assert.equal(resolveTheme('a').kind, 'dark');
    assert.equal(resolveTheme('d').kind, 'light');
    assert.equal(resolveTheme('d').colors.red, '#111');
    assert.equal(resolveTheme('missing'), DARK_THEME);
  });

  it('helpers', () => {
    assert.equal(toRgbTriplet('#abc'), '170,187,204');
    assert.equal(toRgbTriplet('rgba(1, 2, 3, .5)'), '1,2,3');
    assert.equal(toRgbTriplet('red'), undefined);
    assert.equal(tokenForColor('#39FF14'), 'var(--success)');
    assert.equal(tokenForColor('#123456'), '#123456');
    const json = designTokensJson(DARK_THEME) as { color: Record<string, { $value: string }> };
    assert.equal(json.color['bg-base'].$value, '#0f1218');
  });
});
