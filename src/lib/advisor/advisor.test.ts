import { describe, it, expect, vi } from 'vitest';
import { calculateAdvisorPositionSize } from './sizing';
import {
  callAdvisorModel,
  callOllama,
  callOpenRouter,
  fetchOllamaModels,
  fetchOpenRouterModels,
} from './openrouter-client';
import { fetchVerifiedTickerSnapshot, classifyMarketRegimeFromBenchmarks } from './market-context';
import { INTELLIGENT_INVESTING_SYSTEM_PROMPT, OPERATING_COMMANDS } from './system-prompt';
import { maskSecret } from './store';
import {
  extractTradeProposals,
  isExchangeOpenForBuy,
  validateProposalSafety,
} from './trade-proposal';
import { extractScorecards, stripStructuredBlocks } from './scorecard';
import {
  AutopilotConfigSchema,
  computeRolling24hAutopilotTotals,
  evaluateAutopilotPolicyGate,
  shouldSendAutopilotTelegram,
} from './autopilot';

describe('advisor sizing calculator (Section 10)', () => {
  it('matches the £212 reset example (1% risk, 5% stop -> £2.12 risk, £42.40 position, 20% exposure)', () => {
    const res = calculateAdvisorPositionSize({
      accountValueGbp: 212,
      riskPercent: 1.0,
      stopDistancePercent: 5.0,
      targetGainPercent: 10.0,
    });
    expect(res.plannedRiskGbp).toBe(2.12);
    expect(res.positionSizeGbp).toBe(42.4);
    expect(res.portfolioExposurePct).toBe(20);
    expect(res.rewardToRiskRatio).toBe(2);
    expect(res.cashCapped).toBe(false);
    expect(res.warnings).toEqual([]);
  });

  it('caps position size to available cash without leverage and flags risk/RR/FX breaches', () => {
    const res = calculateAdvisorPositionSize({
      accountValueGbp: 212,
      riskPercent: 2.5,
      stopDistancePercent: 2.0,
      availableCashGbp: 100,
      targetGainPercent: 2.5,
      existingTacticalRiskGbp: 8,
      isNonGbpInstrument: true,
    });
    expect(res.cashCapped).toBe(true);
    expect(res.positionSizeGbp).toBe(100);
    expect(res.estimatedRoundTripFxCostGbp).toBe(0.3);
    expect(res.warnings.some((w) => w.includes('2.0% hard tactical ceiling'))).toBe(true);
    expect(res.warnings.some((w) => w.includes('5.0% portfolio cap'))).toBe(true);
    expect(res.warnings.some((w) => w.includes('2:1 tactical threshold'))).toBe(true);
    expect(res.warnings.some((w) => w.includes('capped to available unleveraged GBP cash'))).toBe(true);
  });
});

describe('openrouter client', () => {
  it('fails closed when API key is missing', async () => {
    await expect(
      callOpenRouter({
        apiKey: '',
        model: 'anthropic/claude-sonnet-4',
        messages: [{ role: 'user', content: 'hi' }],
      })
    ).rejects.toThrow('OpenRouter API key is not configured');
  });

  it('parses a valid OpenRouter completion response', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        model: 'anthropic/claude-sonnet-4',
        choices: [{ message: { content: 'Decision: WAIT — insufficient edge.' } }],
        usage: { prompt_tokens: 120, completion_tokens: 18, total_tokens: 138 },
      }),
    });

    const result = await callOpenRouter(
      {
        apiKey: 'sk-or-v1-testkey1234567890',
        model: 'anthropic/claude-sonnet-4',
        messages: [{ role: 'user', content: 'Review portfolio' }],
      },
      mockFetch as unknown as typeof fetch
    );

    expect(result.content).toContain('Decision: WAIT');
    expect(result.usage.totalTokens).toBe(138);
    expect(mockFetch).toHaveBeenCalledTimes(1);
  });

  it('handles array content parts and reasoning-only fallback for thinking models', async () => {
    const arrayFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        model: 'google/gemini-4-neon',
        choices: [{ message: { content: [{ type: 'text', text: 'CONNECTED' }] } }],
      }),
    });
    const res1 = await callOpenRouter(
      {
        apiKey: 'sk-or-v1-testkey1234567890',
        model: 'google/gemini-4-neon',
        messages: [{ role: 'user', content: 'ping' }],
      },
      arrayFetch as unknown as typeof fetch
    );
    expect(res1.content).toBe('CONNECTED');

    const reasoningFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        model: 'openai/gpt-6.2-astra',
        choices: [{ finish_reason: 'length', message: { content: '', reasoning: 'CONNECTED via reasoning' } }],
      }),
    });
    const res2 = await callOpenRouter(
      {
        apiKey: 'sk-or-v1-testkey1234567890',
        model: 'openai/gpt-6.2-astra',
        messages: [{ role: 'user', content: 'ping' }],
      },
      reasoningFetch as unknown as typeof fetch
    );
    expect(res2.content).toContain('CONNECTED via reasoning');
  });

  it('propagates HTTP errors clearly without echoing the API key', async () => {
    const secret = 'sk-or-v1-supersecret999999';
    const mockFetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 401,
      json: async () => ({ error: { message: 'Invalid credentials' } }),
    });

    await expect(
      callOpenRouter(
        {
          apiKey: secret,
          model: 'anthropic/claude-sonnet-4',
          messages: [{ role: 'user', content: 'Test' }],
        },
        mockFetch as unknown as typeof fetch
      )
    ).rejects.toThrow('HTTP 401: Invalid credentials');
  });
});

describe('verified market context grounding', () => {
  it('normalizes GBp pence to pounds and drops zero-volume LSE NAV glitch prints', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        chart: {
          result: [
            {
              meta: { symbol: 'HMWO.L', longName: 'HSBC MSCI World', exchangeName: 'LSE', currency: 'GBp' },
              timestamp: [1761177600, 1761264000, 1761523200],
              indicators: {
                quote: [
                  {
                    close: [3270.0, 4392.82, 3324.0],
                    volume: [33314, 0, 83221],
                  },
                ],
              },
            },
          ],
        },
      }),
    });

    const snap = await fetchVerifiedTickerSnapshot('HMWO.L', mockFetch as unknown as typeof fetch);
    expect(snap).not.toBeNull();
    expect(snap?.currency).toBe('GBP');
    expect(snap?.price).toBeCloseTo(33.24, 2);
    expect(snap?.fxHazardWarning).toBeNull();
  });

  it('flags LSE listings that actually quote in USD as an FX fee hazard', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        chart: {
          result: [
            {
              meta: { symbol: 'CNDX.L', longName: 'iShares NASDAQ 100', exchangeName: 'LSE', currency: 'USD' },
              timestamp: [1761523200],
              indicators: { quote: [{ close: [1527.2], volume: [1200] }] },
            },
          ],
        },
      }),
    });

    const snap = await fetchVerifiedTickerSnapshot('CNDX.L', mockFetch as unknown as typeof fetch);
    expect(snap?.fxHazardWarning).toContain('0.15%/side FX fee');
  });

  it('classifies market regime cleanly from SPY and VWRL.L SMA200 flags', () => {
    const base = {
      name: '',
      exchange: '',
      currency: 'GBP',
      asOfDate: '2026-11-27',
      price: 100,
      priceDisplay: '£100.00',
      sma200: 95,
      atr14: 1.5,
      low10: 97,
      low20: 94,
      return1mPct: 1,
      return6mPct: 2,
      return12mPct: 10,
      fxHazardWarning: null,
    };
    expect(
      classifyMarketRegimeFromBenchmarks([
        { ...base, symbol: 'SPY', aboveSma200: true },
        { ...base, symbol: 'VWRL.L', aboveSma200: true },
      ])
    ).toBe('BULLISH');
    expect(
      classifyMarketRegimeFromBenchmarks([
        { ...base, symbol: 'SPY', aboveSma200: true },
        { ...base, symbol: 'VWRL.L', aboveSma200: false },
      ])
    ).toBe('NEUTRAL');
    expect(
      classifyMarketRegimeFromBenchmarks([
        { ...base, symbol: 'SPY', aboveSma200: false },
        { ...base, symbol: 'VWRL.L', aboveSma200: false },
      ])
    ).toBe('BEARISH');
  });
});

describe('system prompt, commands, and secret masking', () => {
  it('exposes all 9 operating commands and preserves user execution authority', () => {
    expect(OPERATING_COMMANDS).toHaveLength(9);
    expect(INTELLIGENT_INVESTING_SYSTEM_PROMPT).toContain('user retains final authority');
    expect(maskSecret('sk-or-v1-1234567890abcdef')).toBe('sk-or-...cdef');
    expect(maskSecret('short')).toBe('****');
    expect(maskSecret(null)).toBeNull();
  });
});

describe('ollama provider and model discovery', () => {
  it('calls local Ollama /api/chat and computes token usage', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        model: 'qwen2.5:14b',
        message: { content: 'Decision: HOLD — core thesis intact.' },
        prompt_eval_count: 200,
        eval_count: 45,
      }),
    });

    const result = await callOllama(
      {
        baseUrl: 'http://127.0.0.1:11434/',
        model: 'qwen2.5:14b',
        messages: [{ role: 'user', content: 'Review portfolio' }],
      },
      mockFetch as unknown as typeof fetch
    );

    expect(result.model).toBe('qwen2.5:14b');
    expect(result.content).toContain('Decision: HOLD');
    expect(result.usage.totalTokens).toBe(245);
    expect(mockFetch).toHaveBeenCalledWith(
      'http://127.0.0.1:11434/api/chat',
      expect.objectContaining({ method: 'POST' })
    );
  });

  it('lists local Ollama models from /api/tags and OpenRouter models from /api/v1/models', async () => {
    const ollamaFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ models: [{ name: 'qwen2.5:14b' }, { name: 'llama3.1:8b' }] }),
    });
    const ollamaModels = await fetchOllamaModels(
      'http://127.0.0.1:11434',
      ollamaFetch as unknown as typeof fetch
    );
    expect(ollamaModels.map((m) => m.id)).toEqual(['llama3.1:8b', 'qwen2.5:14b']);

    const orFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [
          { id: 'openai/gpt-6.2-astra', name: 'GPT-6.2 Astra', created: 1794938423 },
          { id: 'openai/gpt-6.2-astra:batch', name: 'GPT-6.2 Astra (batch)', created: 1794938423 },
          { id: 'google/gemini-4-neon', name: 'Gemini 4 Neon', created: 1795006977 },
        ],
      }),
    });
    const orModels = await fetchOpenRouterModels(null, orFetch as unknown as typeof fetch);
    expect(orModels.map((m) => m.id)).toEqual(['google/gemini-4-neon', 'openai/gpt-6.2-astra']);
    expect(orModels[0].label).toContain('Gemini 4 Neon');
  });

  it('routes callAdvisorModel cleanly to Ollama without requiring an OpenRouter key', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        model: 'llama3.1:8b',
        message: { content: 'CONNECTED' },
      }),
    });
    const res = await callAdvisorModel(
      {
        provider: 'ollama',
        apiKey: null,
        openRouterModel: 'anthropic/claude-sonnet-4',
        ollamaBaseUrl: 'http://127.0.0.1:11434',
        ollamaModel: 'llama3.1:8b',
        messages: [{ role: 'user', content: 'ping' }],
      },
      mockFetch as unknown as typeof fetch
    );
    expect(res.content).toBe('CONNECTED');
  });
});

describe('trade proposal parsing and safety gates', () => {
  it('extracts valid trade-proposal blocks from AI responses', () => {
    const reply = [
      'Recommend setting a protective stop on BAB.L.',
      '```trade-proposal',
      JSON.stringify({
        action: 'SET_STOP',
        ticker: 'BAB.L',
        t212Ticker: 'BABl_EQ',
        accountType: 'isa',
        classification: 'GROWTH',
        stopPrice: 1020,
        thesis: 'Protect downside below recent support.',
      }),
      '```',
    ].join('\n');

    const proposals = extractTradeProposals(reply);
    expect(proposals).toHaveLength(1);
    expect(proposals[0].action).toBe('SET_STOP');
    expect(proposals[0].ticker).toBe('BAB.L');
    expect(proposals[0].stopPrice).toBe(1020);
  });

  it('enforces explicit confirmation, cash cap, 2% risk cap, and monotonic stops', () => {
    const buy = {
      action: 'BUY' as const,
      ticker: 'BAB.L',
      accountType: 'isa' as const,
      classification: 'TACTICAL' as const,
      amountGbp: 50,
      stopPrice: 900,
      thesis: 'Test',
    };
    const blocked = validateProposalSafety({
      proposal: buy,
      confirmed: false,
      totalEquityGbp: 255,
      availableCashGbp: 6.72,
      currentPriceNative: 1100,
      priceScaleToGbp: 0.01,
      heldShares: 0,
      existingStopPrice: null,
    });
    expect(blocked.ok).toBe(false);
    expect(blocked.errors.some((e) => e.includes('Explicit user confirmation'))).toBe(true);
    expect(blocked.errors.some((e) => e.includes('exceeds available cash'))).toBe(true);
    expect(blocked.errors.some((e) => e.includes('2.0% hard maximum'))).toBe(true);

    // Monotonic stop check: refuses lowering an existing protective stop
    const lowerStop = validateProposalSafety({
      proposal: {
        action: 'SET_STOP',
        ticker: 'BAB.L',
        accountType: 'isa',
        classification: 'GROWTH',
        stopPrice: 1000,
        thesis: 'Widen stop',
      },
      confirmed: true,
      totalEquityGbp: 255,
      availableCashGbp: 6.72,
      currentPriceNative: 1096,
      priceScaleToGbp: 0.01,
      heldShares: 4.47,
      existingStopPrice: 1030,
    });
    expect(lowerStop.ok).toBe(false);
    expect(lowerStop.errors.some((e) => e.includes('never be widened downward'))).toBe(true);
  });
});

describe('100-point scorecard extraction and OpenRouter :online web search', () => {
  it('extracts 100-point scorecards, computes totals/bands, and strips JSON fences from prose', () => {
    const md = [
      '### WRB Analysis',
      'Strong franchise.',
      '```scorecard',
      JSON.stringify({
        ticker: 'WRB',
        name: 'W. R. Berkley',
        classification: 'GROWTH',
        decision: 'HOLD',
        categories: {
          businessQuality: 17,
          valuation: 12,
          earningsGrowth: 13,
          technicalStrength: 13,
          catalysts: 7,
          marketConditions: 7,
          riskReward: 12,
        },
        summary: 'Solid underwriting franchise.',
      }),
      '```',
    ].join('\n');

    const cards = extractScorecards(md);
    expect(cards).toHaveLength(1);
    expect(cards[0].computedTotal).toBe(81);
    expect(cards[0].band).toBe('POTENTIAL');

    const cleaned = stripStructuredBlocks(md);
    expect(cleaned).toContain('Strong franchise.');
    expect(cleaned).not.toContain('```scorecard');
  });

  it('appends :online when webSearch is true and parses OpenRouter url_citation annotations', async () => {
    const mockFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        model: 'google/gemini-4-hydrogen:online',
        choices: [
          {
            message: {
              content: 'Verified latest RNS filing.',
              annotations: [
                {
                  type: 'url_citation',
                  url_citation: { title: 'LSE RNS Filing', url: 'https://example.com/rns' },
                },
              ],
            },
          },
        ],
        usage: { prompt_tokens: 100, completion_tokens: 40, total_tokens: 140, cost: 0.0045 },
      }),
    });

    const res = await callOpenRouter(
      {
        apiKey: 'sk-or-v1-testkey1234567890',
        model: 'google/gemini-4-hydrogen',
        messages: [{ role: 'user', content: 'Check latest earnings' }],
        webSearch: true,
      },
      mockFetch as unknown as typeof fetch
    );

    const sentBody = JSON.parse(mockFetch.mock.calls[0][1].body as string);
    expect(sentBody.model).toBe('google/gemini-4-hydrogen:online');
    expect(res.citations).toEqual([{ title: 'LSE RNS Filing', url: 'https://example.com/rns' }]);
    expect(res.usage.costUsd).toBe(0.0045);
  });
});

describe('rule-bound AI Autopilot policy gates', () => {
  const baseCfg = AutopilotConfigSchema.parse({
    mode: 'FULL_AUTOPILOT',
    maxOrdersPerCycle: 2,
    maxBuyGbpPerCycle: 60,
    minBuyScore: 75,
    blockBuysInBearishRegime: true,
  });

  it('blocks everything in ADVISORY mode and blocks BUY/SELL in STOPS_ONLY mode', () => {
    const buyProp = {
      action: 'BUY' as const,
      ticker: 'WRB',
      accountType: 'isa' as const,
      classification: 'GROWTH' as const,
      amountGbp: 40,
      score: 82,
      thesis: 'Strong franchise',
    };
    expect(
      evaluateAutopilotPolicyGate({
        config: { ...baseCfg, mode: 'ADVISORY' },
        proposal: buyProp,
        marketRegime: 'BULLISH',
        ordersExecutedThisCycle: 0,
        buyGbpSpentThisCycle: 0,
        scoreFromCard: 82,
      }).allowed
    ).toBe(false);

    expect(
      evaluateAutopilotPolicyGate({
        config: { ...baseCfg, mode: 'STOPS_ONLY' },
        proposal: buyProp,
        marketRegime: 'BULLISH',
        ordersExecutedThisCycle: 0,
        buyGbpSpentThisCycle: 0,
        scoreFromCard: 82,
      }).allowed
    ).toBe(false);

    expect(
      evaluateAutopilotPolicyGate({
        config: { ...baseCfg, mode: 'STOPS_ONLY' },
        proposal: {
          action: 'SET_STOP',
          ticker: 'WRB',
          accountType: 'isa',
          classification: 'GROWTH',
          stopPrice: 74.5,
          thesis: 'Protect downside',
        },
        marketRegime: 'NEUTRAL',
        ordersExecutedThisCycle: 0,
        buyGbpSpentThisCycle: 0,
        scoreFromCard: null,
      }).allowed
    ).toBe(true);
  });

  it('enforces CORE stop-free policy, BEARISH buy block, min score, and cycle £ budget', () => {
    // CORE ETF stays stop-free
    const coreStop = evaluateAutopilotPolicyGate({
      config: baseCfg,
      proposal: {
        action: 'SET_STOP',
        ticker: 'VWRP.L',
        accountType: 'isa',
        classification: 'CORE',
        stopPrice: 132,
        thesis: 'Test',
      },
      marketRegime: 'NEUTRAL',
      ordersExecutedThisCycle: 0,
      buyGbpSpentThisCycle: 0,
      scoreFromCard: null,
    });
    expect(coreStop.allowed).toBe(false);
    expect(coreStop.reason).toContain('CORE');

    // BEARISH regime blocks autonomous BUYs
    const bearishBuy = evaluateAutopilotPolicyGate({
      config: baseCfg,
      proposal: {
        action: 'BUY',
        ticker: 'WRB',
        accountType: 'isa',
        classification: 'GROWTH',
        amountGbp: 40,
        score: 85,
        thesis: 'Test',
      },
      marketRegime: 'BEARISH',
      ordersExecutedThisCycle: 0,
      buyGbpSpentThisCycle: 0,
      scoreFromCard: 85,
    });
    expect(bearishBuy.allowed).toBe(false);
    expect(bearishBuy.reason).toContain('BEARISH');

    // Low score (<75) blocked
    const lowScore = evaluateAutopilotPolicyGate({
      config: baseCfg,
      proposal: {
        action: 'BUY',
        ticker: 'WRB',
        accountType: 'isa',
        classification: 'GROWTH',
        amountGbp: 40,
        score: 68,
        thesis: 'Test',
      },
      marketRegime: 'BULLISH',
      ordersExecutedThisCycle: 0,
      buyGbpSpentThisCycle: 0,
      scoreFromCard: 68,
    });
    expect(lowScore.allowed).toBe(false);
    expect(lowScore.reason).toContain('75/100');

    // Budget cap enforced
    const overBudget = evaluateAutopilotPolicyGate({
      config: baseCfg,
      proposal: {
        action: 'BUY',
        ticker: 'WRB',
        accountType: 'isa',
        classification: 'GROWTH',
        amountGbp: 45,
        score: 85,
        thesis: 'Test',
      },
      marketRegime: 'BULLISH',
      ordersExecutedThisCycle: 1,
      buyGbpSpentThisCycle: 30,
      scoreFromCard: 85,
    });
    expect(overBudget.allowed).toBe(false);
    expect(overBudget.reason).toContain('cycle budget');
  });

  it('rejects anti-whipsaw stops tighter than 1.5% and enforces exchange regular hours for autonomous BUYs', () => {
    const tightStop = validateProposalSafety({
      proposal: {
        action: 'SET_STOP',
        ticker: 'WRB',
        accountType: 'isa',
        classification: 'GROWTH',
        stopPrice: 76.5, // only 0.45% below 76.85
        thesis: 'Too tight',
      },
      confirmed: true,
      totalEquityGbp: 255,
      availableCashGbp: 6.72,
      currentPriceNative: 76.85,
      priceScaleToGbp: 0.79,
      heldShares: 1.63,
      existingStopPrice: 75.5,
    });
    expect(tightStop.ok).toBe(false);
    expect(tightStop.errors.some((e) => e.includes('anti-whipsaw minimum'))).toBe(true);

    // Wednesday 15:30 UTC: both LSE (15:30 London) and US (10:30 NY) are open
    const overlapWed = new Date('2026-12-02T15:30:00Z');
    expect(isExchangeOpenForBuy('BAB.L', 'BABl_EQ', overlapWed).open).toBe(true);
    expect(isExchangeOpenForBuy('WRB', 'WRB_US_EQ', overlapWed).open).toBe(true);

    // Wednesday 22:00 UTC: both LSE and US regular sessions are closed
    const lateWed = new Date('2026-12-02T22:00:00Z');
    expect(isExchangeOpenForBuy('BAB.L', 'BABl_EQ', lateWed).open).toBe(false);
    expect(isExchangeOpenForBuy('WRB', 'WRB_US_EQ', lateWed).open).toBe(false);

    // Saturday 15:30 UTC: closed
    const sat = new Date('2026-12-05T15:30:00Z');
    expect(isExchangeOpenForBuy('WRB', 'WRB_US_EQ', sat).open).toBe(false);
  });

  it('computes rolling 24h executed order and GBP spend totals while ignoring dry runs and stale runs', () => {
    const now = Date.parse('2026-12-02T17:00:00Z');
    const totals = computeRolling24hAutopilotTotals(
      [
        {
          id: 'r1',
          ranAtUtc: '2026-12-02T15:30:00Z',
          mode: 'FULL_AUTOPILOT',
          dryRun: false,
          marketRegime: 'BULLISH',
          equityGbp: 255,
          analystModel: 'm',
          criticModel: null,
          summary: '',
          outcomes: [
            {
              proposal: {
                action: 'BUY',
                ticker: 'WRB',
                accountType: 'isa',
                classification: 'GROWTH',
                amountGbp: 35,
                thesis: 't',
              },
              status: 'EXECUTED',
              reason: 'ok',
            },
          ],
        },
        {
          id: 'r2_dry',
          ranAtUtc: '2026-12-02T16:00:00Z',
          mode: 'FULL_AUTOPILOT',
          dryRun: true,
          marketRegime: 'BULLISH',
          equityGbp: 255,
          analystModel: 'm',
          criticModel: null,
          summary: '',
          outcomes: [
            {
              proposal: {
                action: 'BUY',
                ticker: 'BAB.L',
                accountType: 'isa',
                classification: 'GROWTH',
                amountGbp: 50,
                thesis: 't',
              },
              status: 'DRY_RUN_WOULD_EXECUTE',
              reason: 'dry',
            },
          ],
        },
        {
          id: 'r3_old',
          ranAtUtc: '2026-11-30T15:30:00Z',
          mode: 'FULL_AUTOPILOT',
          dryRun: false,
          marketRegime: 'BULLISH',
          equityGbp: 255,
          analystModel: 'm',
          criticModel: null,
          summary: '',
          outcomes: [
            {
              proposal: {
                action: 'BUY',
                ticker: 'VWRP.L',
                accountType: 'isa',
                classification: 'CORE',
                amountGbp: 50,
                thesis: 't',
              },
              status: 'EXECUTED',
              reason: 'old',
            },
          ],
        },
      ],
      now
    );
    expect(totals).toEqual({ ordersLast24h: 1, buyGbpLast24h: 35 });

    // Quiet mode: suppresses midday no-op ping, allows evening summary & any action outcome
    const middayUtc = new Date('2026-12-03T15:30:00Z');
    const eveningUtc = new Date('2026-12-03T20:15:00Z');
    expect(shouldSendAutopilotTelegram([], false, middayUtc)).toBe(false);
    expect(shouldSendAutopilotTelegram([], false, eveningUtc)).toBe(true);
    expect(shouldSendAutopilotTelegram([], true, middayUtc)).toBe(true);
    expect(
      shouldSendAutopilotTelegram(
        [
          {
            proposal: {
              action: 'SET_STOP',
              ticker: 'WRB',
              accountType: 'isa',
              classification: 'GROWTH',
              stopPrice: 75.5,
              thesis: 'Protect',
            },
            status: 'EXECUTED',
            reason: 'Placed',
          },
        ],
        false,
        middayUtc
      )
    ).toBe(true);
  });
});
