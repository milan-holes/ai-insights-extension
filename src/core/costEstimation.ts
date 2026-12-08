/**
 * Cost estimation using per-model pricing data.
 */
import pricingData from '../data/modelPricing.json';
import { getCalibrationFactor, observeBilledRequest } from './copilotBillingCalibration';
import { modelHosting, normalizeModelName, stripModelVendor } from './modelNames';
import { BilledRequestSample, CostSource, Interaction, InteractionRequest, PricingSource, ProviderId } from '../types';

export interface ModelPricingEntry {
  inputCostPerMillion: number;
  outputCostPerMillion: number;
  cachedInputCostPerMillion?: number;
  cacheCreationCostPerMillion?: number;
  /** Maximum input context window, when published. See src/core/contextWindow.ts. */
  contextWindowTokens?: number;
  /**
   * A single request whose prompt exceeds this many tokens is billed at the
   * `<key>-long-context` entry instead. Only set where a vendor publishes the tier.
   */
  longContextThresholdTokens?: number;
  /** 1-hour cache write rate. Absent => 2x input, Anthropic's published multiplier. */
  cacheCreation1hCostPerMillion?: number;
}

const pricing = pricingData.pricing as Record<string, ModelPricingEntry>;

export { normalizeModelName };

export const USD_PER_AI_CREDIT = 0.01;
const FALLBACK_INPUT_COST_PER_MILLION = 2;
const FALLBACK_OUTPUT_COST_PER_MILLION = 8;

/**
 * Which billing rules apply.
 *
 * - `direct` - the provider's own published per-token rates, charged as listed, for logs
 *   where `inputTokens` is the whole prompt and cache reads/writes are subsets of it
 *   (OpenAI semantics: Codex).
 * - `additive` - the same list rates, for logs where `inputTokens` is only the uncached
 *   remainder and cache reads/writes are counted *beside* it (Anthropic Messages API
 *   semantics: Claude Code). Under `direct` that remainder was subtracted from itself and
 *   billed as $0.
 * - `copilot` - routed through GitHub Copilot, which bills differently in one verified
 *   way: Copilot always writes the uncached prefix to the prompt cache, so **every
 *   non-cached input token is billed at the cache-creation rate**, not the input rate.
 *   For Anthropic models (cache-creation = 1.25x input) that is a 25% difference on
 *   fresh tokens; we previously under-reported those by up to 20%. Copilot's local logs
 *   report no separate cache-write count, so the write is inferred from
 *   `inputTokens - cachedTokens` rather than measured.
 *
 * Verified against `copilotUsageNanoAiu` on 25 billed requests: the `copilot` shape plus
 * a per-model calibration factor reproduces GitHub's billing to 0.0009%. See
 * `wiki/copilot-billing-calibration.md`.
 */
export type BillingShape = 'direct' | 'additive' | 'copilot';

export interface CostOptions {
  /** Defaults to `direct`. */
  shape?: BillingShape;
  /**
   * Apply the per-model factor measured from this machine's billed requests. Only
   * meaningful with `shape: 'copilot'`; ignored otherwise. Defaults to true.
   */
  calibrate?: boolean;
  /**
   * The tokens describe exactly one API request, so the vendor's per-request prompt-size
   * tier (`longContextThresholdTokens`) can be applied. Never set this for session totals
   * or turns that fan out into several requests: their summed prompt would cross the
   * threshold when no single request did.
   */
  singleRequest?: boolean;
  /** The part of `cacheWriteTokens` written with a 1-hour TTL (billed at 2x input). */
  cacheWrite1hTokens?: number;
  /** The request ran in fast mode: priced at the `<key>-fast` entry when one exists. */
  fastMode?: boolean;
}

export interface CostBreakdown {
  inputCost: number;
  cachedInputCost: number;
  outputCost: number;
  cacheWriteCost: number;
  totalCost: number;
  inputCostPerMillion: number;
  cachedInputCostPerMillion: number;
  outputCostPerMillion: number;
  cacheCreationCostPerMillion: number;
  /** Fresh (neither read from nor written to cache) input tokens billed at `uncachedRate`. */
  uncachedInputTokens: number;
  /** The pricing-table key the rates came from (`claude-haiku-5.5-long-context`), if any. */
  pricingKey?: string;
  pricingSource: PricingSource;
  /** `calibrated` when a measured factor was applied, else `estimated`. Never `billed`. */
  costSource: Exclude<CostSource, 'billed'>;
  /** The calibration factor applied (1 when none was). */
  calibrationFactor: number;
  /** How many billed requests the factor came from. 0 => none measured for this model. */
  calibrationSamples: number;
}

/**
 * Calculate estimated cost for a model interaction.
 */
export function calculateCost(
  model: string,
  inputTokens: number,
  outputTokens: number,
  cacheReadTokens: number = 0,
  cacheWriteTokens: number = 0,
  options: CostOptions = {},
): number {
  return calculateCostBreakdown(model, inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, options).totalCost;
}

export function calculateCostBreakdown(
  model: string,
  inputTokens: number,
  outputTokens: number,
  cacheReadTokens: number = 0,
  cacheWriteTokens: number = 0,
  options: CostOptions = {},
): CostBreakdown {
  const hosting = modelHosting(model);
  if (hosting === 'local') { return zeroCostBreakdown('local'); }
  const shape: BillingShape = options.shape === 'copilot' && hosting !== 'provider' ? 'direct' : options.shape ?? 'direct';
  const promptTokens = promptTokensFor(shape, inputTokens, cacheReadTokens, cacheWriteTokens);
  const pricingKey = selectPricingKey(findModelPricingKey(model), options, promptTokens);
  const modelPricing = pricingKey === null ? null : pricing[pricingKey];
  if (hosting === 'byok' && !modelPricing) { return zeroCostBreakdown('unpriced'); }
  const pricingSource = modelPricing ? 'official' : 'fallback';
  const inputCostPerMillion = modelPricing?.inputCostPerMillion ?? FALLBACK_INPUT_COST_PER_MILLION;
  const outputCostPerMillion = modelPricing?.outputCostPerMillion ?? FALLBACK_OUTPUT_COST_PER_MILLION;
  const cachedInputCostPerMillion = modelPricing?.cachedInputCostPerMillion ?? inputCostPerMillion;
  const cacheCreationCostPerMillion = modelPricing?.cacheCreationCostPerMillion ?? inputCostPerMillion;
  const cacheCreation1hCostPerMillion = modelPricing?.cacheCreation1hCostPerMillion ?? 2 * inputCostPerMillion;

  // A model on the user's own key is billed by its vendor at list rates, not by GitHub.
  const copilotShape = shape === 'copilot';
  // Under Copilot the prefix is always written to cache, so fresh input bills at the
  // cache-creation rate. Its logs carry no separate write count, so everything not
  // served from cache is the write.
  const uncachedInput = copilotShape
    ? Math.max(0, inputTokens - cacheReadTokens)
    : shape === 'additive'
      ? inputTokens
      : Math.max(0, inputTokens - cacheReadTokens - cacheWriteTokens);
  const uncachedRate = copilotShape ? cacheCreationCostPerMillion : inputCostPerMillion;

  const inputCost = (uncachedInput * uncachedRate) / 1_000_000;
  const cachedInputCost = (cacheReadTokens * cachedInputCostPerMillion) / 1_000_000;
  const cacheWrite1h = Math.min(cacheWriteTokens, Math.max(0, options.cacheWrite1hTokens ?? 0));
  const cacheWriteCost = copilotShape
    ? 0
    : ((cacheWriteTokens - cacheWrite1h) * cacheCreationCostPerMillion + cacheWrite1h * cacheCreation1hCostPerMillion) / 1_000_000;
  const outputCost = (outputTokens * outputCostPerMillion) / 1_000_000;

  const listTotal = inputCost + cachedInputCost + outputCost + cacheWriteCost;

  // Calibration corrects a flat rate discrepancy, so it scales the whole figure. Only
  // Copilot has an oracle to calibrate against.
  const calibration = copilotShape && options.calibrate !== false
    ? getCalibrationFactor(model)
    : { factor: 1, samples: 0 };
  const scale = calibration.samples > 0 ? calibration.factor : 1;

  return {
    inputCost: inputCost * scale,
    cachedInputCost: cachedInputCost * scale,
    outputCost: outputCost * scale,
    cacheWriteCost: cacheWriteCost * scale,
    totalCost: listTotal * scale,
    inputCostPerMillion,
    cachedInputCostPerMillion,
    outputCostPerMillion,
    cacheCreationCostPerMillion,
    uncachedInputTokens: uncachedInput,
    pricingKey: pricingKey ?? undefined,
    pricingSource,
    costSource: calibration.samples > 0 ? 'calibrated' : 'estimated',
    calibrationFactor: scale,
    calibrationSamples: calibration.samples,
  };
}

function zeroCostBreakdown(pricingSource: 'local' | 'unpriced'): CostBreakdown {
  return {
    inputCost: 0,
    cachedInputCost: 0,
    outputCost: 0,
    cacheWriteCost: 0,
    totalCost: 0,
    inputCostPerMillion: 0,
    cachedInputCostPerMillion: 0,
    outputCostPerMillion: 0,
    cacheCreationCostPerMillion: 0,
    uncachedInputTokens: 0,
    pricingSource,
    costSource: 'estimated',
    calibrationFactor: 1,
    calibrationSamples: 0,
  };
}

/**
 * The billing rules that apply to a provider's own sessions.
 *
 * Only `copilot` gets the Copilot shape. The other two GitHub-Copilot-backed providers
 * (`jetbrainsAI`, `visualStudio`) are billed the same way by GitHub, but their logs carry
 * no cache counts at all - `cacheReadTokens` is 0 because nothing was reported, not
 * because nothing was cached. Charging their entire input at the cache-creation rate
 * would overstate them badly, so they stay on the direct shape until they have a cache
 * signal to work from.
 */
export function billingShapeFor(provider: ProviderId): BillingShape {
  if (provider === 'copilot') { return 'copilot'; }
  return provider === 'claudeCode' ? 'additive' : 'direct';
}

/**
 * Providers whose `Interaction` is always one API request. Claude Code logs one entry
 * per message id (deduplicated) and Codex one `last_token_usage` per request. Copilot
 * turns can fan out into several requests, and the rest report per-turn estimates, so
 * per-request prompt tiers are not applied to them.
 */
function interactionsAreSingleRequests(provider: ProviderId): boolean {
  return provider === 'claudeCode' || provider === 'codex';
}

/** The cost options that describe one interaction of `provider` faithfully. */
export function costOptionsFor(
  provider: ProviderId,
  interaction: Pick<Interaction, 'cacheWrite1hTokens' | 'fastMode' | 'singleRequest'>,
): CostOptions {
  return {
    shape: billingShapeFor(provider),
    singleRequest: interactionsAreSingleRequests(provider) || interaction.singleRequest === true,
    cacheWrite1hTokens: interaction.cacheWrite1hTokens,
    fastMode: interaction.fastMode,
  };
}

/**
 * The cost of one interaction and where that number came from. The single place that
 * decides between GitHub's billed figure and our own estimate, so the session parsers and
 * the aggregator cannot drift apart on it.
 */
export function resolveInteractionCost(
  provider: ProviderId,
  interaction: Pick<Interaction, 'model' | 'inputTokens' | 'outputTokens' | 'cacheReadTokens' | 'cacheWriteTokens' | 'billedCostUsd' | 'cacheWrite1hTokens' | 'fastMode' | 'singleRequest' | 'requests'>,
): { usd: number; source: CostSource; breakdown?: CostBreakdown } {
  if (interaction.billedCostUsd !== undefined) {
    return { usd: interaction.billedCostUsd, source: 'billed' };
  }
  // Nobody bills a local model, so its $0 is exact - reporting it as an estimate would
  // downgrade an otherwise fully billed session's cost provenance.
  if (modelHosting(interaction.model) === 'local') {
    return { usd: 0, source: 'billed', breakdown: zeroCostBreakdown('local') };
  }
  const options = costOptionsFor(provider, interaction);
  const breakdown = interaction.requests?.length
    ? sumBreakdowns(interaction.requests.map(r => perRequestBreakdown(interaction.model, r, options)))
    : calculateCostBreakdown(
      interaction.model,
      interaction.inputTokens,
      interaction.outputTokens,
      interaction.cacheReadTokens,
      interaction.cacheWriteTokens,
      options,
    );
  return { usd: breakdown.totalCost, source: breakdown.costSource, breakdown };
}

function perRequestBreakdown(model: string, request: InteractionRequest, options: CostOptions): CostBreakdown {
  return calculateCostBreakdown(model, request.inputTokens, request.outputTokens, request.cacheReadTokens, 0, {
    ...options,
    singleRequest: true,
  });
}

/**
 * Add up the breakdowns of a turn's requests. Costs and token counts sum; the rate columns
 * and `pricingKey` are the largest request's, which is the one a long-context tier hits.
 */
function sumBreakdowns(parts: CostBreakdown[]): CostBreakdown {
  const largest = parts.reduce((a, b) => (b.inputCost + b.cachedInputCost >= a.inputCost + a.cachedInputCost ? b : a));
  const sum = (pick: (b: CostBreakdown) => number) => parts.reduce((s, b) => s + pick(b), 0);
  return {
    ...largest,
    inputCost: sum(b => b.inputCost),
    cachedInputCost: sum(b => b.cachedInputCost),
    outputCost: sum(b => b.outputCost),
    cacheWriteCost: sum(b => b.cacheWriteCost),
    totalCost: sum(b => b.totalCost),
    uncachedInputTokens: sum(b => b.uncachedInputTokens),
    pricingSource: parts.some(b => b.pricingSource === 'fallback') ? 'fallback' : largest.pricingSource,
  };
}

/**
 * The whole prompt of one request, in tokens. Under `additive` the log counts cache reads
 * and writes beside `inputTokens`; under `direct` and `copilot` they are already part of it.
 */
function promptTokensFor(shape: BillingShape, inputTokens: number, cacheReadTokens: number, cacheWriteTokens: number): number {
  return shape === 'additive' ? inputTokens + cacheReadTokens + cacheWriteTokens : inputTokens;
}

/**
 * What an interaction would have cost with no prompt caching: the whole prompt billed as
 * fresh input, in the provider's billing shape and at the same rate variant (tier, fast
 * mode). The counterfactual for "cache savings".
 *
 * The prompt must be counted once. For `direct` and `copilot` `inputTokens` already
 * contains the cached tokens, so adding `cacheReadTokens` again (as this once did)
 * double-counted them and over-stated savings.
 */
export function calculateCostWithoutCache(
  provider: ProviderId,
  interaction: Pick<Interaction, 'model' | 'inputTokens' | 'outputTokens' | 'cacheReadTokens' | 'cacheWriteTokens' | 'fastMode' | 'singleRequest' | 'requests'>,
): number {
  const options = costOptionsFor(provider, interaction);
  if (interaction.requests?.length) {
    // Each request's whole prompt (cached tokens are part of it under these shapes).
    return interaction.requests.reduce((s, r) =>
      s + calculateCost(interaction.model, r.inputTokens, r.outputTokens, 0, 0, { ...options, singleRequest: true }), 0);
  }
  const prompt = promptTokensFor(options.shape ?? 'direct', interaction.inputTokens, interaction.cacheReadTokens, interaction.cacheWriteTokens);
  return calculateCost(interaction.model, prompt, interaction.outputTokens, 0, 0, options);
}

/**
 * Feed billed Copilot requests to the calibration: what we would predict at list rates,
 * in the Copilot shape, against what GitHub charged. Called while a debug log is parsed
 * and again for every session served from the parse cache or a snapshot - those never
 * re-read the log, so after a restart their calibration was otherwise lost. Repeats are
 * harmless: the calibration ignores a request it has already counted.
 */
export function observeBilledRequests(samples: readonly BilledRequestSample[] | undefined): void {
  if (!samples) { return; }
  for (const s of samples) {
    // Each sample is one request, so its prompt tier applies: comparing a long-context
    // charge with a base-rate prediction would skew the factor.
    const predicted = calculateCost(s.model, s.inputTokens, s.outputTokens, s.cachedTokens, 0, {
      shape: 'copilot',
      calibrate: false,
      singleRequest: true,
    });
    observeBilledRequest(s.model, predicted, s.billedUsd);
  }
}

/** The weakest source among several - what a rolled-up figure can honestly claim. */
export function weakestCostSource(sources: Iterable<CostSource>): CostSource {
  let sawCalibrated = false;
  let sawAny = false;
  for (const source of sources) {
    sawAny = true;
    if (source === 'estimated') { return 'estimated'; }
    if (source === 'calibrated') { sawCalibrated = true; }
  }
  if (!sawAny) { return 'estimated'; }
  return sawCalibrated ? 'calibrated' : 'billed';
}

/**
 * Convert token-priced USD spend to GitHub AI Credits.
 * GitHub defines 1 AI credit as $0.01 USD.
 */
export function calculateAICredits(
  model: string,
  inputTokens: number,
  outputTokens: number,
  cacheReadTokens: number = 0,
  cacheWriteTokens: number = 0,
  options: CostOptions = {},
): number {
  return calculateCost(model, inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens, options) / USD_PER_AI_CREDIT;
}

/**
 * Find the pricing-table entry for a model: exact match, else the longest table key that
 * appears in the id as a whole name. Exported so context-window resolution matches model
 * names identically.
 *
 * Local models never match: a local build named after a hosted model (a `kimi-k3` GGUF
 * under Ollama) costs nothing, and its context window is whatever the server was started
 * with, not the hosted model's.
 */
export function findModelPricingEntry(model: string): ModelPricingEntry | null {
  const key = findModelPricingKey(model);
  return key === null ? null : pricing[key];
}

function findModelPricingKey(model: string): string | null {
  if (modelHosting(model) === 'local') { return null; }
  const normalized = normalizeModelName(stripModelVendor(model));

  if (pricing[normalized]) { return normalized; }

  let best: string | null = null;
  for (const key of Object.keys(pricing)) {
    if ((best === null || key.length > best.length) && containsModelKey(normalized, key)) {
      best = key;
    }
  }
  return best;
}

/**
 * Move from the model's base entry to the variant the request was actually billed at:
 * `<key>-fast` for a fast-mode request (one rate across the whole window), else
 * `<key>-long-context` when this single request's prompt crossed the published threshold.
 */
function selectPricingKey(key: string | null, options: CostOptions, promptTokens: number): string | null {
  if (key === null) { return null; }
  if (options.fastMode && pricing[`${key}-fast`]) { return `${key}-fast`; }
  const threshold = pricing[key].longContextThresholdTokens;
  if (options.singleRequest && threshold !== undefined && promptTokens > threshold && pricing[`${key}-long-context`]) {
    return `${key}-long-context`;
  }
  return key;
}

/**
 * True when `key` appears in `id` as a whole name: at the start or after a namespace
 * separator (`us.anthropic.claude-...`, `models/gemini-...`), and followed by the end or a
 * suffix separator (`gpt-4o-2024-05-13`, `claude-sonnet-4.7`, `...-v1:0`). A plain
 * substring test priced `qwen-gpt-4o-distill` as gpt-4o, and `gpt-5.4-mini-preview` as
 * gpt-5.4 because that key came first in the table.
 */
function containsModelKey(id: string, key: string): boolean {
  for (let at = id.indexOf(key); at !== -1; at = id.indexOf(key, at + 1)) {
    const before = at === 0 ? '' : id[at - 1];
    const after = id[at + key.length] ?? '';
    if ((before === '' || './:'.includes(before)) && (after === '' || '-.:@'.includes(after))) {
      return true;
    }
  }
  return false;
}
