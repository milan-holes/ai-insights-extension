import * as assert from 'node:assert/strict';
import * as fs from 'fs';
import * as path from 'path';
import { afterEach, describe, it } from 'node:test';
import { calculateCostBreakdown, calculateCostWithoutCache, observeBilledRequests, resolveInteractionCost } from '../src/core/costEstimation';
import { getCalibrationFactor, resetCalibration } from '../src/core/copilotBillingCalibration';
import { ClaudeCodeProvider } from '../src/providers/claudeCode';
import { CodexProvider } from '../src/providers/codex';
import { makeTempDir, writeJsonl } from './helpers';

const M = 1_000_000;
const close = (actual: number, expected: number) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `expected ${expected}, got ${actual}`);

const tempDirs: string[] = [];
afterEach(() => { for (const d of tempDirs.splice(0)) { fs.rmSync(d, { recursive: true, force: true }); } });

function turn(model: string, tokens: Partial<{ input: number; output: number; read: number; write: number; write1h: number }>, extra: object = {}) {
  return {
    model,
    inputTokens: tokens.input ?? 0,
    outputTokens: tokens.output ?? 0,
    cacheReadTokens: tokens.read ?? 0,
    cacheWriteTokens: tokens.write ?? 0,
    cacheWrite1hTokens: tokens.write1h,
    ...extra,
  };
}

describe('cache write TTL', () => {
  it('bills 1-hour cache writes at 2x input and 5-minute writes at 1.25x', () => {
    // Opus 5.5: input $4, 5m write $5, 1h write $8 per 1M.
    close(resolveInteractionCost('claudeCode', turn('claude-opus-5-5', { write: M, write1h: M })).usd, 8);
    close(resolveInteractionCost('claudeCode', turn('claude-opus-5-5', { write: M })).usd, 5);
    close(resolveInteractionCost('claudeCode', turn('claude-opus-5-5', { write: M, write1h: M / 4 })).usd, 0.75 * 5 + 0.25 * 8);
  });

  it('never bills more 1-hour tokens than were written', () => {
    close(resolveInteractionCost('claudeCode', turn('claude-opus-5-5', { write: 100, write1h: 1000 })).usd, 100 * 8 / M);
  });
});

describe('billing shapes', () => {
  it('bills Claude Code input as the uncached remainder beside cache reads and writes', () => {
    // Anthropic semantics: input_tokens excludes cache. Opus 5.5 input $4, read $0.20.
    const b = calculateCostBreakdown('claude-opus-5-5', 1000, 0, 5000, 0, { shape: 'additive' });
    assert.equal(b.uncachedInputTokens, 1000);
    close(b.totalCost, (1000 * 4 + 5000 * 0.2) / M);
  });

  it('keeps OpenAI semantics for Codex: cached tokens are a subset of input', () => {
    // GPT-6 Sol: input $2, cached $0.20.
    const b = calculateCostBreakdown('gpt-6-sol', 100_000, 0, 80_000, 0, { shape: 'direct' });
    assert.equal(b.uncachedInputTokens, 20_000);
    close(b.totalCost, (20_000 * 2 + 80_000 * 0.2) / M);
  });
});

describe('long-context tier', () => {
  it('prices a single Claude request over 100K prompt tokens at the Haiku 5.5 long-context rate', () => {
    // Cache reads count toward prompt length.
    const long = resolveInteractionCost('claudeCode', turn('claude-haiku-5-5', { input: 10, read: 150_000, output: 1000 }));
    assert.equal(long.breakdown?.pricingKey, 'claude-haiku-5.5-long-context');
    close(long.usd, (10 * 0.5 + 150_000 * 0.05 + 1000 * 2.5) / M);

    const short = resolveInteractionCost('claudeCode', turn('claude-haiku-5-5', { input: 10, read: 90_000, output: 1000 }));
    assert.equal(short.breakdown?.pricingKey, 'claude-haiku-5.5');
    close(short.usd, (10 * 0.1 + 90_000 * 0.01 + 1000 * 0.5) / M);
  });

  it('prices a single Codex request over 272K at the GPT-6.2 Sol long-context rate', () => {
    const r = resolveInteractionCost('codex', turn('gpt-6.2-sol', { input: 300_000 }));
    assert.equal(r.breakdown?.pricingKey, 'gpt-6.2-sol-long-context');
    close(r.usd, 300_000 * 4 / M);
  });

  it('never tiers summed tokens or providers whose turns can span several requests', () => {
    assert.equal(calculateCostBreakdown('claude-haiku-5-5', 0, 0, 500_000, 0, { shape: 'additive' }).pricingKey, 'claude-haiku-5.5');
    const copilot = resolveInteractionCost('copilot', turn('gpt-6.2-sol', { input: 300_000 }));
    assert.equal(copilot.breakdown?.pricingKey, 'gpt-6.2-sol');
  });
});

describe('fast mode', () => {
  it('prices a fast-mode request at the -fast entry, ignoring the prompt tier', () => {
    const r = resolveInteractionCost('claudeCode', turn('claude-opus-5-5', { input: 1000, output: 1000 }, { fastMode: true }));
    assert.equal(r.breakdown?.pricingKey, 'claude-opus-5.5-fast');
    close(r.usd, (1000 * 8 + 1000 * 40) / M);
  });

  it('falls back to the base entry for a model with no fast-mode price', () => {
    const r = resolveInteractionCost('claudeCode', turn('claude-sonnet-4-6', { input: 1000 }, { fastMode: true }));
    assert.equal(r.breakdown?.pricingKey, 'claude-sonnet-4.6');
  });
});

describe('Claude Code parser', () => {
  it('reads the cache TTL split and fast mode, and prices the session per request', async () => {
    const root = makeTempDir('claude-tiers');
    tempDirs.push(root);
    const file = path.join(root, 'projects', 'repo', 's.jsonl');
    const usage = (extra: object) => ({ input_tokens: 2, output_tokens: 100, cache_read_input_tokens: 0, cache_creation_input_tokens: 1000, ...extra });
    writeJsonl(file, [
      { timestamp: '2026-12-08T09:00:00.000Z', type: 'assistant', message: { id: 'a', model: 'claude-opus-5-5',
        usage: usage({ cache_creation: { ephemeral_1h_input_tokens: 1000, ephemeral_5m_input_tokens: 0 }, speed: 'standard' }) } },
      { timestamp: '2026-12-08T09:01:00.000Z', type: 'assistant', message: { id: 'b', model: 'claude-opus-5-5',
        usage: usage({ speed: 'fast' }) } },
    ]);

    const session = await new ClaudeCodeProvider([path.join(root, 'projects')]).parseSessionFile(file);

    assert.ok(session);
    assert.equal(session.interactions[0].cacheWrite1hTokens, 1000);
    assert.equal(session.interactions[0].fastMode, undefined);
    assert.equal(session.interactions[1].cacheWrite1hTokens, undefined);
    assert.equal(session.interactions[1].fastMode, true);
    const first = (2 * 4 + 1000 * 8 + 100 * 20) / M;   // standard, 1h write
    const second = (2 * 8 + 1000 * 10 + 100 * 40) / M; // fast: $8 / $40, 5m write 1.25x
    close(session.estimatedCostUsd ?? NaN, first + second);
  });
});

describe('cache savings counterfactual', () => {
  it('counts a Codex prompt once: cached tokens are already part of input', () => {
    // GPT-6 Sol $2 input. 100K prompt, 80K of it cached => no-cache cost is 100K fresh.
    close(calculateCostWithoutCache('codex', turn('gpt-6-sol', { input: 100_000, read: 80_000 })), 100_000 * 2 / M);
  });

  it('adds Claude Code cache reads and writes to the uncached input', () => {
    // Opus 5.5 $4 input: 10 fresh + 50K read + 2K written => 52,010 fresh without caching.
    close(calculateCostWithoutCache('claudeCode', turn('claude-opus-5-5', { input: 10, read: 50_000, write: 2000 })), 52_010 * 4 / M);
  });
});

describe('Codex parser', () => {
  it('takes the model from each turn_context, not session_meta', async () => {
    const root = makeTempDir('codex-model');
    tempDirs.push(root);
    const file = path.join(root, 'sessions', '2026', '12', '08', 'rollout-m.jsonl');
    const tokens = (ts: string) => ({ timestamp: ts, type: 'event_msg', payload: { type: 'token_count',
      info: { last_token_usage: { input_tokens: 1000, cached_input_tokens: 800, output_tokens: 10, total_tokens: 1010 } } } });
    writeJsonl(file, [
      { timestamp: '2026-12-08T10:00:00.000Z', type: 'session_meta', payload: { id: 'm-1', cwd: '/repo' } },
      { timestamp: '2026-12-08T10:00:01.000Z', type: 'turn_context', payload: { model: 'gpt-5.5', cwd: '/repo' } },
      tokens('2026-12-08T10:00:02.000Z'),
      { timestamp: '2026-12-08T10:00:03.000Z', type: 'turn_context', payload: { model: 'gpt-6.1-sol', cwd: '/repo' } },
      tokens('2026-12-08T10:00:04.000Z'),
    ]);

    const session = await new CodexProvider([path.join(root, 'sessions')]).parseSessionFile(file);

    assert.ok(session);
    assert.deepEqual(session.interactions.map(i => i.model), ['gpt-5.5', 'gpt-6.1-sol']);
  });
});

describe('Copilot long-context tier', () => {
  it('tiers a Copilot turn only when its tokens are known to be one request', () => {
    const tokens = { input: 300_000 };
    assert.equal(resolveInteractionCost('copilot', turn('gpt-6.2-sol', tokens, { singleRequest: true })).breakdown?.pricingKey, 'gpt-6.2-sol-long-context');
    assert.equal(resolveInteractionCost('copilot', turn('gpt-6.2-sol', tokens)).breakdown?.pricingKey, 'gpt-6.2-sol');
  });

  it('prices a turn with per-request tokens request by request', () => {
    const r = resolveInteractionCost('copilot', turn('gpt-6.2-sol', { input: 500_000 }, {
      requests: [
        { inputTokens: 200_000, outputTokens: 0, cacheReadTokens: 0 },
        { inputTokens: 300_000, outputTokens: 0, cacheReadTokens: 0 },
      ],
    }));
    close(r.usd, (200_000 * 2 + 300_000 * 4) / M);
    assert.equal(r.breakdown?.pricingKey, 'gpt-6.2-sol-long-context');
    assert.equal(r.breakdown?.uncachedInputTokens, 500_000);
  });

  it('calibrates a billed long-context request against the long-context prediction', () => {
    resetCalibration();
    // Billed at 0.9x the long-context rate ($4): 300K => $1.08. A base-rate prediction
    // ($0.60) would have produced a bogus 1.8x factor.
    observeBilledRequests([{ model: 'gpt-6.2-sol', inputTokens: 300_000, outputTokens: 0, cachedTokens: 0, billedUsd: 1.08 }]);
    close(getCalibrationFactor('gpt-6.2-sol').factor, 0.9);
    resetCalibration();
  });
});
