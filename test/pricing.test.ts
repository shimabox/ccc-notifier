import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { addToModel, builtinPriceTable, resolvePrice, computeCost, loadPriceTable } from '../src/pricing';
import type { UsageByModel, PriceTable } from '../src/types';

function fakeResponse(body: unknown, ok = true, status = 200): { ok: boolean; status: number; json: () => Promise<unknown> } {
  return { ok, status, json: async () => body };
}

const addedModelRates = [
  { model: 'claude-fable-5-2', input: 8, output: 40, cacheWrite5m: 10, cacheWrite1h: 16, cacheRead: 0.2, expectedUSD: 0.1836 },
  { model: 'claude-mythos-5-2', input: 8, output: 40, cacheWrite5m: 10, cacheWrite1h: 16, cacheRead: 0.2, expectedUSD: 0.1836 },
  { model: 'claude-fable-5-1', input: 10, output: 50, cacheWrite5m: 12.5, cacheWrite1h: 20, cacheRead: 0.25, expectedUSD: 0.2295 },
  { model: 'claude-mythos-5-1', input: 10, output: 50, cacheWrite5m: 12.5, cacheWrite1h: 20, cacheRead: 0.25, expectedUSD: 0.2295 },
  { model: 'claude-opus-5-6', input: 4, output: 20, cacheWrite5m: 5, cacheWrite1h: 8, cacheRead: 0.2, expectedUSD: 0.0926 },
  { model: 'claude-opus-5-5', input: 4, output: 20, cacheWrite5m: 5, cacheWrite1h: 8, cacheRead: 0.2, expectedUSD: 0.0926 },
  { model: 'claude-opus-5', input: 5, output: 25, cacheWrite5m: 6.25, cacheWrite1h: 10, cacheRead: 0.5, expectedUSD: 0.11775 },
  { model: 'claude-sonnet-5-6', input: 2, output: 10, cacheWrite5m: 2.5, cacheWrite1h: 4, cacheRead: 0.1, expectedUSD: 0.0463 },
  { model: 'claude-sonnet-5-5', input: 2, output: 10, cacheWrite5m: 2.5, cacheWrite1h: 4, cacheRead: 0.1, expectedUSD: 0.0463 },
  { model: 'claude-haiku-5-5', input: 0.1, output: 0.5, cacheWrite5m: 0.125, cacheWrite1h: 0.2, cacheRead: 0.01, expectedUSD: 0.002355 },
  { model: 'gpt-6.3-astra', input: 8, output: 40, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: 0.4, expectedUSD: 0.0912 },
  { model: 'gpt-6.2-astra', input: 8, output: 40, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: 0.4, expectedUSD: 0.0912 },
  { model: 'gpt-6.2-sol', input: 2, output: 10, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: 0.1, expectedUSD: 0.0228 },
  { model: 'gpt-6-astra', input: 10, output: 50, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: 1, expectedUSD: 0.118 },
  { model: 'gpt-6.1-sol', input: 2, output: 10, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: 0.1, expectedUSD: 0.0228 },
  { model: 'gpt-6-sol', input: 2, output: 10, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: 0.2, expectedUSD: 0.0236 },
  { model: 'gpt-6.1-terra', input: 1, output: 5, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: 0.05, expectedUSD: 0.0114 },
  { model: 'gpt-6-luna', input: 0.1, output: 0.5, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: 0.01, expectedUSD: 0.00118 },
  { model: 'gpt-5.6-sol', input: 5, output: 30, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: 0.5, expectedUSD: 0.069 },
  { model: 'gpt-5.3-codex', input: 1.75, output: 14, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: 0.175, expectedUSD: 0.03115 },
  { model: 'gpt-5.6-terra', input: 2, output: 12, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: 0.2, expectedUSD: 0.0276 },
  { model: 'gpt-5.4', input: 2.5, output: 15, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: 0.25, expectedUSD: 0.0345 },
  { model: 'gpt-5.6-luna', input: 0.2, output: 1.2, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: 0.02, expectedUSD: 0.00276 },
];

describe('builtin model coverage', () => {
  it.each(addedModelRates)('$model resolves by its exact ID at standard rates', ({ model, expectedUSD, ...rates }) => {
    const tier = model === 'claude-haiku-5-5' ? {
      longPrompt: {
        above: 100000,
        rates: { input: 0.5, output: 2.5, cacheWrite5m: 0.625, cacheWrite1h: 1, cacheRead: 0.05 },
      },
    } : {};
    expect(resolvePrice(model, builtinPriceTable())).toEqual({ ...rates, ...tier, source: 'builtin' });
  });

  it.each(['fable', 'mythos'])('%s 5.1 uses its own cache read rate and rejects unregistered variants', (family) => {
    const table = builtinPriceTable();
    expect(resolvePrice(`claude-${family}-5`, table)?.cacheRead).toBe(1);
    expect(resolvePrice(`anthropic/claude-${family}-5-1-20260901`, table)?.cacheRead).toBe(0.25);
    expect(resolvePrice(`claude-${family}-5-1-preview`, table)).toBeNull();
  });
});

describe('computeCost against GOLDEN.md bucket values', () => {
  it('fable-5 main / haiku-4-5 sidechain add up to 0.267 USD', () => {
    const table = builtinPriceTable();
    const main: UsageByModel = {
      'claude-fable-5': { input: 100, output: 200, cacheWrite5m: 0, cacheWrite1h: 10000, cacheRead: 50000 },
    };
    const sidechain: UsageByModel = {
      'claude-haiku-4-5': { input: 1000, output: 500, cacheWrite5m: 2000, cacheWrite1h: 0, cacheRead: 0 },
    };

    const result = computeCost(main, sidechain, table);

    expect(result.byModel['claude-fable-5']).toBeCloseTo(0.261, 10);
    expect(result.byModel['claude-haiku-4-5']).toBeCloseTo(0.006, 10);
    expect(result.usd).toBeCloseTo(0.267, 10);
    expect(result.unknownModels).toEqual([]);
  });
});

describe('resolvePrice: normalization', () => {
  const table = builtinPriceTable();

  it('resolves a date-suffixed model id', () => {
    const p = resolvePrice('claude-sonnet-4-5-20250929', table);
    expect(p).toEqual(table['claude-sonnet-4-5']);
  });

  it('resolves a [1m] suffixed model id', () => {
    const p = resolvePrice('claude-fable-5[1m]', table);
    expect(p).toEqual(table['claude-fable-5']);
  });

  it('resolves an anthropic/-prefixed model id', () => {
    const p = resolvePrice('anthropic/claude-3-5-sonnet-20241022', table);
    expect(p).toEqual(table['claude-3-5-sonnet']);
  });
});

describe('resolvePrice: normalized exact match specificity', () => {
  const table = builtinPriceTable();

  it('claude-opus-4-8-20260101 resolves to claude-opus-4-8 (5/25), not claude-opus-4 (15/75)', () => {
    const p = resolvePrice('claude-opus-4-8-20260101', table);
    expect(p?.input).toBe(5);
    expect(p?.output).toBe(25);
  });

  it('claude-opus-4-20250514 resolves to claude-opus-4 (15/75)', () => {
    const p = resolvePrice('claude-opus-4-20250514', table);
    expect(p?.input).toBe(15);
    expect(p?.output).toBe(75);
  });
});

describe('builtin Claude Sonnet 5 pricing', () => {
  it('uses $2 / $10 as the standard price', () => {
    expect(builtinPriceTable()['claude-sonnet-5']).toEqual({
      input: 2,
      output: 10,
      cacheWrite5m: 2.5,
      cacheWrite1h: 4,
      cacheRead: 0.2,
      source: 'builtin',
    });
  });
});

describe('unknown models', () => {
  const table = builtinPriceTable();

  // OpenAI 対応で gpt-* は既知モデルになったため、フィクスチャを架空 ID に変更(2026-07-10)

  it('resolvePrice returns null for an unknown model id', () => {
    expect(resolvePrice('unknown-model-xyz', table)).toBeNull();
  });

  it('computeCost puts unknown models in unknownModels at 0 cost, without duplicates', () => {
    const main: UsageByModel = {
      'unknown-model-xyz': { input: 100, output: 100, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: 0 },
    };
    const sidechain: UsageByModel = {
      'unknown-model-xyz': { input: 50, output: 50, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: 0 },
    };

    const result = computeCost(main, sidechain, table);

    expect(result.usd).toBe(0);
    expect(result.unknownModels).toEqual(['unknown-model-xyz']);
  });

  it('prototype-like model IDs remain own zero-cost keys without changing built-ins', () => {
    const main = Object.create(null) as UsageByModel;
    main['__proto__'] = { input: 1, output: 0, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: 0 };
    main['constructor'] = { input: 1, output: 0, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: 0 };
    const result = computeCost(main, {}, table);
    expect(Object.hasOwn(result.byModel, '__proto__')).toBe(true);
    expect(Object.hasOwn(result.byModel, 'constructor')).toBe(true);
    expect(result.byModel['__proto__']).toBe(0);
    expect(result.byModel['constructor']).toBe(0);
    expect(Object.prototype).not.toHaveProperty('input');
  });
});

describe('loadPriceTable', () => {
  let cacheDir: string;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    cacheDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cccn-pricing-test-'));
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    await fs.rm(cacheDir, { recursive: true, force: true });
  });

  it('(a) converts $/token to $/MTok and applies fallback factors for missing cache prices', async () => {
    fetchMock.mockResolvedValue(
      fakeResponse({
        'claude-test-model': {
          input_cost_per_token: 0.000003,
          output_cost_per_token: 0.000015,
          litellm_provider: 'anthropic',
          // no cache_* fields -> exercise fallback factors (x0.1 / x1.25 / x2)
        },
        'anthropic/claude-test-model-2': {
          input_cost_per_token: 0.00001,
          output_cost_per_token: 0.00002,
          cache_read_input_token_cost: 0.000002,
          cache_creation_input_token_cost: 0.0000125,
          cache_creation_input_token_cost_above_1hr: 0.00002,
        },
        // OpenAI 対応で gpt-* は既知になったため架空 ID に変更(2026-07-10)
        'unknown-model-xyz': {
          input_cost_per_token: 0.00001,
          output_cost_per_token: 0.00003,
          litellm_provider: 'openai',
        },
        'claude-zero-cost': {
          input_cost_per_token: 0,
          output_cost_per_token: 0.00001,
        },
      }),
    );

    const table = await loadPriceTable(cacheDir);

    expect(fetchMock).toHaveBeenCalledTimes(1);

    const testModel = table['claude-test-model'];
    expect(testModel.source).toBe('litellm');
    expect(testModel.input).toBeCloseTo(3, 10);
    expect(testModel.output).toBeCloseTo(15, 10);
    expect(testModel.cacheRead).toBeCloseTo(0.3, 10); // fallback input x 0.1
    expect(testModel.cacheWrite5m).toBeCloseTo(3.75, 10); // fallback input x 1.25
    expect(testModel.cacheWrite1h).toBeCloseTo(6, 10); // fallback input x 2

    const testModel2 = table['claude-test-model-2'];
    expect(testModel2.source).toBe('litellm');
    expect(testModel2.input).toBeCloseTo(10, 10);
    expect(testModel2.output).toBeCloseTo(20, 10);
    expect(testModel2.cacheRead).toBeCloseTo(2, 10);
    expect(testModel2.cacheWrite5m).toBeCloseTo(12.5, 10);
    expect(testModel2.cacheWrite1h).toBeCloseTo(20, 10);

    expect(table['unknown-model-xyz']).toBeUndefined();
    expect(table['claude-zero-cost']).toBeUndefined();

    // builtin entries survive the merge
    expect(table['claude-fable-5']).toEqual(builtinPriceTable()['claude-fable-5']);

    // cache file persisted with litellm-only entries (not merged with builtin)
    const cacheRaw = await fs.readFile(path.join(cacheDir, 'pricing.json'), 'utf8');
    const cached = JSON.parse(cacheRaw) as { fetchedAt: string; table: PriceTable };
    expect(typeof cached.fetchedAt).toBe('string');
    expect(Number.isNaN(Date.parse(cached.fetchedAt))).toBe(false);
    expect(cached.table['claude-test-model']).toBeDefined();
    expect(cached.table['claude-fable-5']).toBeUndefined();
  });

  it('(b) litellm entries override builtin entries for the same key', async () => {
    fetchMock.mockResolvedValue(
      fakeResponse({
        'claude-sonnet-4-5': {
          input_cost_per_token: 0.000999,
          output_cost_per_token: 0.001999,
          litellm_provider: 'anthropic',
        },
      }),
    );

    const table = await loadPriceTable(cacheDir);

    expect(table['claude-sonnet-4-5'].source).toBe('litellm');
    expect(table['claude-sonnet-4-5'].input).toBeCloseTo(999, 10);
    expect(table['claude-sonnet-4-5'].output).toBeCloseTo(1999, 10);
  });

  it('(c) falls back to an expired cache when fetch fails', async () => {
    const staleFetchedAt = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
    const staleTable: PriceTable = {
      'claude-stale-model': {
        input: 42,
        output: 84,
        cacheWrite5m: 1,
        cacheWrite1h: 2,
        cacheRead: 3,
        source: 'litellm',
      },
    };
    await fs.writeFile(
      path.join(cacheDir, 'pricing.json'),
      JSON.stringify({ fetchedAt: staleFetchedAt, table: staleTable }),
      'utf8',
    );

    fetchMock.mockRejectedValue(new Error('network down'));

    const table = await loadPriceTable(cacheDir);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(table['claude-stale-model']).toEqual(staleTable['claude-stale-model']);
    expect(table['claude-fable-5']).toEqual(builtinPriceTable()['claude-fable-5']);
  });

  it('(d) offline:true never calls fetch and merges a stale cache when present', async () => {
    const staleFetchedAt = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
    const staleTable: PriceTable = {
      'claude-offline-model': {
        input: 7,
        output: 8,
        cacheWrite5m: 9,
        cacheWrite1h: 10,
        cacheRead: 11,
        source: 'litellm',
      },
    };
    await fs.writeFile(
      path.join(cacheDir, 'pricing.json'),
      JSON.stringify({ fetchedAt: staleFetchedAt, table: staleTable }),
      'utf8',
    );

    const table = await loadPriceTable(cacheDir, { offline: true });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(table['claude-offline-model']).toEqual(staleTable['claude-offline-model']);
    expect(table['claude-fable-5']).toEqual(builtinPriceTable()['claude-fable-5']);
  });

  it('(d1) stale cache cannot keep overriding a known builtin model', async () => {
    const staleFetchedAt = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
    const staleSonnet = {
      input: 999,
      output: 999,
      cacheWrite5m: 999,
      cacheWrite1h: 999,
      cacheRead: 999,
      source: 'litellm' as const,
    };
    await fs.writeFile(
      path.join(cacheDir, 'pricing.json'),
      JSON.stringify({ fetchedAt: staleFetchedAt, table: { 'anthropic/claude-sonnet-4-6-20260101': staleSonnet } }),
      'utf8',
    );

    const table = await loadPriceTable(cacheDir, { offline: true });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(table['claude-sonnet-4-6']).toEqual(builtinPriceTable()['claude-sonnet-4-6']);
    expect(resolvePrice('claude-sonnet-4-6-20260101', table)).toEqual(
      builtinPriceTable()['claude-sonnet-4-6'],
    );
    expect(table['anthropic/claude-sonnet-4-6-20260101']).toBeUndefined();
  });

  it.each([true, false])('requires both LiteLLM rate sets (complete: %s)', async (complete) => {
    const model = 'claude-haiku-5-5';
    fetchMock.mockResolvedValue(fakeResponse({
      [model]: {
        litellm_provider: 'anthropic',
        input_cost_per_token: 1e-6, output_cost_per_token: 2e-6,
        cache_creation_input_token_cost: 3e-6, cache_creation_input_token_cost_above_1hr: 4e-6,
        cache_read_input_token_cost: 5e-6,
        input_cost_per_token_above_100k_tokens: 6e-6, output_cost_per_token_above_100k_tokens: 7e-6,
        cache_creation_input_token_cost_above_100k_tokens: 8e-6,
        cache_creation_input_token_cost_above_1hr_above_100k_tokens: complete ? 9e-6 : undefined,
        cache_read_input_token_cost_above_100k_tokens: 10e-6,
        output_cost_per_token_above_100k_tokens_batches: 1e-6,
      },
    }));
    const table = await loadPriceTable(cacheDir);
    const expected = complete ? {
      input: 1, output: 2, cacheWrite5m: 3, cacheWrite1h: 4, cacheRead: 5, source: 'litellm',
      longPrompt: { above: 100000, rates: { input: 6, output: 7, cacheWrite5m: 8, cacheWrite1h: 9, cacheRead: 10 } },
    } : builtinPriceTable()[model];
    expect(table[model]).toEqual(expected);
    expect((await loadPriceTable(cacheDir, { offline: true }))[model]).toEqual(expected);
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it('keeps both builtin Haiku tiers when a fresh cache alias only has a flat price', async () => {
    const alias = 'anthropic/claude-haiku-5-5-20261001';
    const flat = { input: 7, output: 8, cacheWrite5m: 9, cacheWrite1h: 10, cacheRead: 11, source: 'litellm' };
    await fs.writeFile(path.join(cacheDir, 'pricing.json'), JSON.stringify({
      fetchedAt: new Date().toISOString(), table: { [alias]: flat },
    }));
    const table = await loadPriceTable(cacheDir, { offline: true });
    expect(resolvePrice(alias, table)).toEqual(builtinPriceTable()['claude-haiku-5-5']);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('(d1a) fresh cache alias overrides the matching builtin canonical model', async () => {
    const freshFetchedAt = new Date().toISOString();
    const freshAlias = {
      input: 101,
      output: 202,
      cacheWrite5m: 303,
      cacheWrite1h: 404,
      cacheRead: 505,
      source: 'litellm' as const,
    };
    await fs.writeFile(
      path.join(cacheDir, 'pricing.json'),
      JSON.stringify({ fetchedAt: freshFetchedAt, table: { 'anthropic/claude-sonnet-4-6-20260101': freshAlias } }),
      'utf8',
    );

    const table = await loadPriceTable(cacheDir, { offline: true });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(table['claude-sonnet-4-6']).toEqual(freshAlias);
    expect(table['anthropic/claude-sonnet-4-6-20260101']).toBeUndefined();
    expect(resolvePrice('anthropic.claude-sonnet-4-6[1m]', table)).toEqual(freshAlias);
  });

  it('(d1c) fresh unknown model remains exact-match only', async () => {
    const freshFetchedAt = new Date().toISOString();
    const exactUnknown = {
      input: 7,
      output: 8,
      cacheWrite5m: 0,
      cacheWrite1h: 0,
      cacheRead: 1,
      source: 'litellm' as const,
    };
    await fs.writeFile(
      path.join(cacheDir, 'pricing.json'),
      JSON.stringify({ fetchedAt: freshFetchedAt, table: { 'gpt-unregistered-model': exactUnknown } }),
      'utf8',
    );

    const table = await loadPriceTable(cacheDir, { offline: true });

    expect(resolvePrice('gpt-unregistered-model', table)).toEqual(exactUnknown);
    expect(resolvePrice('gpt-unregistered-model-preview', table)).toBeNull();
  });

  it('(d2) offline:true with no cache present returns builtin only', async () => {
    const table = await loadPriceTable(cacheDir, { offline: true });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(table).toEqual(builtinPriceTable());
  });

  it.each(addedModelRates)('$model has nonzero cost offline without a cache', async ({ model, expectedUSD }) => {
    const table = await loadPriceTable(cacheDir, { offline: true });
    const isClaude = model.startsWith('claude-');
    const result = computeCost({
      [model]: {
        input: 1000, output: 2000, cacheRead: 8000,
        cacheWrite5m: isClaude ? 3000 : 0,
        cacheWrite1h: isClaude ? 4000 : 0,
      },
    }, {}, table);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.unknownModels).toEqual([]);
    expect(result.usd).toBeCloseTo(expectedUSD, 10);
    expect(result.byModel[model]).toBeCloseTo(expectedUSD, 10);
  });

  it('(e) a cache within 24h is used without calling fetch', async () => {
    const freshFetchedAt = new Date().toISOString();
    const freshTable: PriceTable = {
      'claude-fresh-model': {
        input: 1,
        output: 2,
        cacheWrite5m: 3,
        cacheWrite1h: 4,
        cacheRead: 5,
        source: 'litellm',
      },
    };
    await fs.writeFile(
      path.join(cacheDir, 'pricing.json'),
      JSON.stringify({ fetchedAt: freshFetchedAt, table: freshTable }),
      'utf8',
    );

    const table = await loadPriceTable(cacheDir);

    expect(fetchMock).not.toHaveBeenCalled();
    expect(table['claude-fresh-model']).toEqual(freshTable['claude-fresh-model']);
  });
});

// OpenAI Codex CLI 対応(2026-07-10 契約追加分)

describe('builtin OpenAI (Codex CLI) pricing', () => {
  const table = builtinPriceTable();

  it('gpt-5.5 / gpt-5.1 / gpt-5 / gpt-5-codex / gpt-5.1-codex / o3 have the contracted USD/1M rates', () => {
    expect(table['gpt-5.5']).toEqual({
      input: 5,
      output: 30,
      cacheWrite5m: 0,
      cacheWrite1h: 0,
      cacheRead: 0.5,
      source: 'builtin',
    });
    expect(table['gpt-5.1']).toEqual({
      input: 1.25,
      output: 10,
      cacheWrite5m: 0,
      cacheWrite1h: 0,
      cacheRead: 0.125,
      source: 'builtin',
    });
    expect(table['gpt-5']).toEqual({
      input: 1.25,
      output: 10,
      cacheWrite5m: 0,
      cacheWrite1h: 0,
      cacheRead: 0.125,
      source: 'builtin',
    });
    expect(table['gpt-5-codex']).toEqual({
      input: 1.25,
      output: 10,
      cacheWrite5m: 0,
      cacheWrite1h: 0,
      cacheRead: 0.125,
      source: 'builtin',
    });
    expect(table['gpt-5.1-codex']).toEqual({
      input: 1.25,
      output: 10,
      cacheWrite5m: 0,
      cacheWrite1h: 0,
      cacheRead: 0.125,
      source: 'builtin',
    });
    expect(table['o3']).toEqual({
      input: 2,
      output: 8,
      cacheWrite5m: 0,
      cacheWrite1h: 0,
      cacheRead: 0.5,
      source: 'builtin',
    });
  });
});

describe('resolvePrice: OpenAI (Codex) safe exact match', () => {
  const table = builtinPriceTable();

  it('does not price a newer or arbitrary-suffixed model as an older gpt-5 model', () => {
    expect(resolvePrice('gpt-unregistered-model', table)).toBeNull();
    expect(resolvePrice('gpt-5.5-codex-mini', table)).toBeNull();
    expect(resolvePrice('gpt-5.5-xyz', table)).toBeNull();
  });

  it('keeps exact registered OpenAI models and rejects an unregistered o3 variant', () => {
    expect(resolvePrice('gpt-5', table)).toEqual(table['gpt-5']);
    expect(resolvePrice('gpt-5.1', table)).toEqual(table['gpt-5.1']);
    expect(resolvePrice('gpt-5-codex', table)).toEqual(table['gpt-5-codex']);
    expect(resolvePrice('o3-mini', table)).toBeNull();
  });

  it('resolves a new model only when the table contains that exact model', () => {
    const exact = { ...table, 'gpt-unregistered-model': table['gpt-5.5'] };
    expect(resolvePrice('gpt-unregistered-model', exact)).toEqual(table['gpt-5.5']);
  });

  it('does not accept arbitrary Claude suffixes after preserving known normalization', () => {
    expect(resolvePrice('anthropic/claude-sonnet-5-20260617', table)).toEqual(
      table['claude-sonnet-5'],
    );
    expect(resolvePrice('anthropic.claude-sonnet-5[1m]', table)).toEqual(
      table['claude-sonnet-5'],
    );
    expect(resolvePrice('claude-sonnet-5evil', table)).toBeNull();
  });
});

describe('loadPriceTable: litellm OpenAI (Codex CLI) entries', () => {
  let cacheDir: string;
  let fetchMock: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    cacheDir = await fs.mkdtemp(path.join(os.tmpdir(), 'cccn-pricing-openai-'));
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(async () => {
    vi.unstubAllGlobals();
    await fs.rm(cacheDir, { recursive: true, force: true });
  });

  it('(c) adopts openai gpt-/codex- entries, keeps anthropic claude, and excludes keys not matching the regex', async () => {
    fetchMock.mockResolvedValue(
      fakeResponse({
        'claude-test-model': {
          input_cost_per_token: 0.000003,
          output_cost_per_token: 0.000015,
          litellm_provider: 'anthropic',
        },
        'gpt-5.5': {
          input_cost_per_token: 0.000005,
          output_cost_per_token: 0.00003,
          cache_read_input_token_cost: 0.0000005,
          litellm_provider: 'openai',
        },
        'gpt-5.1-codex': {
          // cache_read_input_token_cost 無し → cacheRead は 0(claude 系の x0.1 フォールバックは適用しない)
          input_cost_per_token: 0.00000125,
          output_cost_per_token: 0.00001,
          litellm_provider: 'openai',
        },
        'codex-mini-latest': {
          input_cost_per_token: 0.0000015,
          output_cost_per_token: 0.000006,
          litellm_provider: 'openai',
        },
        'text-embedding-3-small': {
          input_cost_per_token: 0.00000002,
          output_cost_per_token: 0.00000001,
          litellm_provider: 'openai',
        },
        'gpt-no-output': {
          input_cost_per_token: 0.000001,
          litellm_provider: 'openai',
        },
      }),
    );

    const table = await loadPriceTable(cacheDir);

    // openai エントリが USD/MTok 換算で採用される(write 系は 0)
    const gpt55 = table['gpt-5.5'];
    expect(gpt55.source).toBe('litellm');
    expect(gpt55.input).toBeCloseTo(5, 10);
    expect(gpt55.output).toBeCloseTo(30, 10);
    expect(gpt55.cacheRead).toBeCloseTo(0.5, 10);
    expect(gpt55.cacheWrite5m).toBe(0);
    expect(gpt55.cacheWrite1h).toBe(0);

    // cache_read_input_token_cost 欠損 → cacheRead 0
    const codex51 = table['gpt-5.1-codex'];
    expect(codex51.source).toBe('litellm');
    expect(codex51.input).toBeCloseTo(1.25, 10);
    expect(codex51.output).toBeCloseTo(10, 10);
    expect(codex51.cacheRead).toBe(0);
    expect(codex51.cacheWrite5m).toBe(0);
    expect(codex51.cacheWrite1h).toBe(0);

    // codex- プレフィックスも採用対象
    expect(table['codex-mini-latest'].source).toBe('litellm');

    // anthropic の claude 系は従来どおり採用される
    const claude = table['claude-test-model'];
    expect(claude.source).toBe('litellm');
    expect(claude.input).toBeCloseTo(3, 10);
    expect(claude.output).toBeCloseTo(15, 10);

    // 正規表現に合わない openai キー・output 欠損のエントリは除外される
    expect(table['text-embedding-3-small']).toBeUndefined();
    expect(table['gpt-no-output']).toBeUndefined();
  });

  it('(d) adopts openai o3 (overriding builtin) without applying it to o3-mini', async () => {
    fetchMock.mockResolvedValue(
      fakeResponse({
        'o3': {
          input_cost_per_token: 0.000004,
          output_cost_per_token: 0.000016,
          cache_read_input_token_cost: 0.000001,
          litellm_provider: 'openai',
        },
      }),
    );

    const table = await loadPriceTable(cacheDir);

    const o3 = table['o3'];
    expect(o3.source).toBe('litellm');
    expect(o3.input).toBeCloseTo(4, 10);
    expect(o3.output).toBeCloseTo(16, 10);
    expect(o3.cacheRead).toBeCloseTo(1, 10);
    expect(o3.cacheWrite5m).toBe(0);
    expect(o3.cacheWrite1h).toBe(0);

    expect(resolvePrice('o3-mini', table)).toBeNull();
  });
});

describe('Haiku 5.5 prompt length', () => {
  it('does not reclassify two short prompts when merging subagent totals', () => {
    const model = 'claude-haiku-5-5';
    const part: UsageByModel = {};
    const combined: UsageByModel = {};
    const short = { input: 60000, output: 0, cacheWrite5m: 0, cacheWrite1h: 0, cacheRead: 0 };
    addToModel(part, model, short);
    addToModel(part, model, short);
    addToModel(combined, model, part[model]);
    expect(computeCost(combined, {}, builtinPriceTable()).usd).toBeCloseTo(0.012, 12);
  });

  it.each([99999, 100000, 100001])('uses all inputs but not output at %i tokens', (length) => {
    const model = 'anthropic/claude-haiku-5-5-20261001[1m]';
    const input = length - 90000;
    const usage = { input, output: 400, cacheWrite5m: 20000, cacheWrite1h: 30000, cacheRead: 40000 };
    const expected = length > 100000
      ? input * 0.5 + 400 * 2.5 + 20000 * 0.625 + 30000 + 40000 * 0.05
      : input * 0.1 + 400 * 0.5 + 20000 * 0.125 + 30000 * 0.2 + 40000 * 0.01;
    expect(computeCost({}, { [model]: usage }, builtinPriceTable()).usd).toBeCloseTo(expected / 1e6, 12);
  });
});
