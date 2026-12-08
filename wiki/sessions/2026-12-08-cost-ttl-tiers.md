# Session: cache-TTL, long-context tier and fast-mode pricing - 2026-12-08

## What was done

- **1-hour cache writes** priced at 2× input (`cacheWrite1hTokens`, read from `usage.cache_creation.ephemeral_1h_input_tokens`). They had been priced at the 5-minute 1.25× rate.
- **New `additive` billing shape** for Claude Code: `inputTokens` is the uncached remainder beside cache reads/writes (Anthropic semantics). Under `direct` it was subtracted from itself and billed as $0.
- **Per-request long-context tier**: `longContextThresholdTokens` on 16 base entries; a single request over it is priced at `<key>-long-context`. Applied only for `claudeCode` and `codex`, whose interactions are single requests.
- **Fast mode**: `usage.speed === 'fast'` → `Interaction.fastMode` → `<key>-fast` entry.
- Claude Code and Codex `session.estimatedCostUsd` = sum of per-interaction costs (tiers make pricing session totals wrong).
- Session Replay, budget runaway/long-session checks and Prompt History now go through `resolveInteractionCost()`, like the aggregator.
- Parse cache `CACHE_VERSION` 1 → 2 so cached sessions are re-read and pick up the new fields.

## Files changed

- `src/core/costEstimation.ts` - `additive` shape, `costOptionsFor()`, `selectPricingKey()`, `findModelPricingKey()`, TTL split, `CostBreakdown.uncachedInputTokens` / `pricingKey`.
- `src/types.ts` - `Interaction.cacheWrite1hTokens`, `Interaction.fastMode`.
- `src/providers/claudeCode.ts`, `src/providers/codex.ts` - read new fields (Claude), per-interaction session cost.
- `src/core/sessionAggregator.ts` - `costOptionsFor()`, uncached input from the breakdown.
- `src/core/budgetManager.ts`, `src/core/promptHistory.ts`, `src/webview/replayView.ts` - `resolveInteractionCost()`.
- `src/core/cacheManager.ts` - cache version bump.
- `src/data/modelPricing.json` - `longContextThresholdTokens`, `metadata.longContextNotes`.
- `test/costTiers.test.ts` - 10 new tests.
- `wiki/core/costEstimation.md`, `wiki/providers/claudeCode.md`, `CHANGELOG.md`.

## Decisions made

- **1h rate derived, not stored**: `cacheCreation1hCostPerMillion` is optional and defaults to 2× input, Anthropic's documented multiplier for every model, rather than adding a field to ~40 entries.
- **Tiering is opt-in per call (`singleRequest`)**: Copilot turns can fan out into several requests, and session totals always do. Tiering summed tokens would over-price them.
- **Fast mode wins over the long-context tier**: Anthropic prices fast mode at one rate across the full window.
- **`gemini-3.1-pro` left untiered**: neither current source publishes its threshold.
- **Cache-savings formula left as it was** (see gaps); only the new options were threaded through so both sides use the same rate variant.

## Measurements

Alternating old/new runs, twice, same data, sessions with activity in the last 20 min excluded:

| | old | new |
| --- | --- | --- |
| sessions / ids / totalTokens / workspace / interactions | 161 | **identical** (both rounds) |
| Claude Code (Opus 5.5) cost | $18.85 | **$20.91** (+10.9 %) |
| Codex, Copilot, Antigravity, JetBrains cost | unchanged | unchanged |
| Run-to-run stability | stable | stable |

No request on this machine crossed a long-context threshold or used fast mode, so those
paths are covered by unit tests only. `resolveInteractionCost()` costs ~3 µs per call
(`process.hrtime.bigint()`, 100k calls, 3 runs): ~30 ms per 10k turns, within the existing
per-20-files yield.

## Part 2: cache savings and Codex model

- **`calculateCostWithoutCache()`** (`costEstimation.ts`): the no-cache counterfactual counts the prompt once per shape (`promptTokensFor()`); the aggregator uses it. `direct` tier prompt size is now `inputTokens` alone (writes are a subset there), with no effect on Codex, which reports no writes.
- **Codex model per turn**: `turn_context.payload.model` sets the model for following requests ([src/providers/codex.ts](../../src/providers/codex.ts)). `session_meta` carries none in current logs, so every request had been `codex` → fallback $2/$8, cached rate = input rate.
- 3 more tests (84 total).

Measured (same data, sessions active in the last 20 min excluded; parsed ids/tokens/workspace/interactions **identical**, 164 sessions):

| | before | after |
| --- | --- | --- |
| Codex cost | $132.92 (all `codex`) | **$50.65** (gpt-5.5 $44.84, gpt-6.1-sol $2.75, codex-auto-review $3.05) |
| Codex cache savings | $123.28 (double-counted) → $0 (fallback rate has no discount) | **$226.88** |
| Copilot cache savings | $3.71 | **$1.76** |
| Claude Code cache savings | $150.14 | **$152.44** (writes now on the no-cache side) |

## Follow-up / known gaps

- ~~**Copilot calibration is lost on parse-cache hits.**~~ Fixed in part 3 below.
- **`codex-auto-review`** has no published price; it stays on the fallback rate.
- ~~**Copilot is never tiered**~~ Fixed in part 4 (Copilot CLI segment totals remain untiered: no per-request data).
- **`ModelUsageMetrics` rate columns** show the rates of the first interaction seen for a model; a model whose requests span both tiers shows only one.
- **Claude Code `endTime`** can equal parse time (timestamp-less lines fall back to `Date.now()`).

## Part 3: Copilot calibration survives the parse cache

- `Session.billedRequests` (`BilledRequestSample[]`: model, raw tokens, billed USD) set by `CopilotProvider.parseSessionFile()` from the debug-log events it reads.
- `observeBilledRequests()` in `costEstimation.ts` (prediction + `observeBilledRequest()`), used by the provider during parse and by both hosts for cache hits and restored snapshots.
- `CACHE_VERSION` 2 → 3 so existing cache entries are re-parsed once and gain the field.
- Tests: provider attaches samples; replay rebuilds factor 0.9 and is idempotent. 85 unit + 7 Electron tests pass.

Measured, Copilot sessions only, separate processes alternating fresh / warm cache (fresh, warm-fill, warm-hit, fresh, warm-hit): all five runs **$3.7417** cost, **$1.7648** savings, 59 estimated / 5 billed / 9 calibrated turns, calibration `gpt-5.3-codex` 15 samples and `gpt-5.4` 7, both 0.9. Before the fix the warm-hit run gave $3.76 / $1.94.

## Part 4: long-context tier for Copilot

- `Interaction.singleRequest` / `Interaction.requests` (`InteractionRequest[]`) in [src/types.ts](../../src/types.ts).
- `CopilotProvider.attachRealCacheData()` marks chat-file turns with real `promptTokens` as single requests, then lets debug-log buckets override: one event → `singleRequest`, several and not fully billed → `requests`.
- `resolveInteractionCost()` / `calculateCostWithoutCache()` price `requests` one by one with `singleRequest: true` and sum them (`sumBreakdowns()`: rate columns and `pricingKey` from the largest request). `observeBilledRequests()` now tiers each sample.
- Evidence that chat-file tokens are one request: a turn with 11 `toolCallRounds` reports `promptTokens` 31,393 / `outputTokens` 120; the rounds carry no token counts (`tokens: 0`).
- 4 new tests (89 unit, 7 Electron pass).

Measured: parsed output identical (164 sessions, same cutoff). 17 Copilot turns marked single-request, 0 with per-request lists, largest single-request prompt 161,366 → no turn crosses a threshold locally; Copilot cost unchanged ($3.7417).

### New gap found

- **Chat-file Copilot turns undercount agent work.** Without a debug log, an agent turn's tokens and cost are those of its *last* request only; earlier tool-call rounds are missing (11 rounds → 1 counted). Applies to every Copilot session whose debug logging is off.

