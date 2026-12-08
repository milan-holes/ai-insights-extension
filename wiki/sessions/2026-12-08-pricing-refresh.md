# Session: model pricing refresh (Fable 5.2 / Haiku 5.5 / GPT-6.2 / Gemini 4 / MAI Code 2) - 2026-12-08

## What was done

- Re-verified every [src/data/modelPricing.json](../../src/data/modelPricing.json) entry against GitHub Copilot's models & pricing page and Anthropic's pricing + models overview pages (fetched 2026-12-08).
- One existing rate changed: **Claude Sonnet 5.5** cache read $0.20 → **$0.10** per 1M (both sources agree; Anthropic documents 0.05× base input for Opus 5.5 / Sonnet 5.5).
- Added 20 entries (69 → 89):

| Provider | Keys | Input / output / cache read (/ write) |
| --- | --- | --- |
| openai | `gpt-6.1-terra`, `gpt-6.2-sol`, `gpt-6.2-astra` (+ `-long-context` each) | 1/5/0.05 · 2/10/0.10 · 8/40/0.40 (long: 2/7.5/0.10 · 4/15/0.20 · 16/60/0.80) |
| anthropic | `claude-fable-5.2`, `claude-mythos-5.2` | 8/40/0.20/10 |
| anthropic | `claude-fable-5.2-fast`, `claude-mythos-5.2-fast` | 16/80/0.40/20 |
| anthropic | `claude-haiku-5.5`, `claude-haiku-5.5-long-context` (>100K prompt) | 0.10/0.50/0.01/0.125 · 0.50/2.50/0.05/0.625 |
| anthropic | `claude-opus-4.1`, `claude-opus-4` (Legacy) | 15/75/1.50/18.75 |
| google | `gemini-4-argon`, `gemini-4-carbon`, `gemini-4-hydrogen`, `gemini-4-neon` | 4/20/0.20 · 4/20/0.20 · 1.5/7.5/0.075 · 3/15/0.15 |
| microsoft | `mai-code-2`, `mai-code-2-flash` | 0.50/2.50/0.025 · 0.05/0.25/0.005 (promotional, until 2027-05-17) |

- `copilotOfficial: false` for 11 entries no longer in Copilot's catalog (confirmed with a second targeted read of the page): `gpt-5-mini`, `gpt-5.4`, `gpt-5.4-mini`, `gpt-5.4-long-context`, `gpt-5.5` (+ long-context), `gpt-5.6-terra` (+ long-context), `claude-opus-5`, `claude-opus-4.8-fast`, `gemini-3.7-flash`. Rates kept.
- [src/webview/pricingView.ts](../../src/webview/pricingView.ts): `microsoft` and `github` added to `PROVIDER_LABELS` / `providerOrder`, so MAI Code and Raptor mini rows render.

## Files changed

- `src/data/modelPricing.json` - rates, 20 new entries, `copilotOfficial` flips, `lastUpdated`.
- `src/webview/pricingView.ts` - two providers rendered.
- `CHANGELOG.md` - 0.1.18 (unreleased) section.

## Decisions made

- **Lookup verified per id**: `claude-haiku-5-5`, `claude-fable-5-2`, `claude-opus-4-1-20250805`, `claude-opus-4-20250514`, `gpt-6.2-sol`, `gemini-4-neon`, `mai-code-2-flash` each resolve to their own row via `findModelPricingEntry()`. Opus 4 / 4.1 ids previously matched no row.
- **Edited through a formatter that round-trips the file byte-for-byte** (checked with a no-op run first), so the diff contains only real changes.
- **Gemini 4 and MAI Code 2 have no `contextWindowTokens`**: neither source publishes one; they fall back to `DEFAULT_CONTEXT_WINDOW_TOKENS`.
- **Image model (GPT Image 2.5 Flare) not added**: it has no text-output rate and does not fit the schema.
- **MAI Code 2 promotional rates used**: they apply until 2027-05-17, after which they double ($1.00/$5.00 and $0.10/$0.50). Must be updated then.

## Follow-up / known gaps

> The first three gaps below were resolved the same day - see [2026-12-08-cost-ttl-tiers.md](2026-12-08-cost-ttl-tiers.md).

- **Claude Code 1-hour cache writes are priced at the 5-minute rate.** Claude Code logs `usage.cache_creation.ephemeral_1h_input_tokens` / `ephemeral_5m_input_tokens`; the 1h write is billed at 2× input, but [src/providers/claudeCode.ts](../../src/providers/claudeCode.ts) only reads `cache_creation_input_tokens` and prices all of it at `cacheCreationCostPerMillion` (1.25×). On this machine (30 days, Opus 5.5, 239 requests) every cache write was 1h: computed $20.91 vs actual $23.42, **10.7 % under-reported**.
- **`*-long-context` rows are never selected per request.** `findModelPricingEntry()` matches on model name only, so a Haiku 5.5 prompt over 100K tokens is priced at the ≤100K rate (5× too low). The same applies to GPT-6.x above 272K and Grok above 200K. Needs a threshold field on the base entry.
- **Fast mode is not detected.** Claude Code writes `usage.speed`; the `*-fast` rows are reference-only until the parser reads it.
- **MAI Code 2 promo expiry** on 2027-05-17.
