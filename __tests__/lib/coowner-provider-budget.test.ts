import { workforceProviderOrder } from '@/lib/coowner/llm-adapter';
import { friendlyTurnLimits, turnOutputBudgetReached } from '@/lib/coowner/credit-guard';
import { DEFAULT_COOWNER_PLATFORM_SETTINGS } from '@/lib/coowner/platform-settings';

describe('AI Workforce provider selection and turn budget', () => {
  it('honors the selected text provider and falls back to the other one', () => {
    expect(
      workforceProviderOrder({ selected: 'google', groqReady: true, googleReady: true, purpose: 'voice' })
    ).toEqual(['google', 'groq']);
    expect(
      workforceProviderOrder({ selected: 'groq', groqReady: true, googleReady: true, purpose: 'chat' })
    ).toEqual(['groq', 'google']);
    expect(
      workforceProviderOrder({ selected: 'google', groqReady: true, googleReady: false, purpose: 'chat' })
    ).toEqual(['groq']);
  });

  it('uses Auto for latency on spoken turns and Gemini when tools or background work need it', () => {
    expect(
      workforceProviderOrder({ selected: 'auto', groqReady: true, googleReady: true, purpose: 'voice', needsTools: false })
    ).toEqual(['groq', 'google']);
    expect(
      workforceProviderOrder({ selected: 'auto', groqReady: true, googleReady: true, purpose: 'chat', needsTools: true })
    ).toEqual(['google', 'groq']);
    expect(
      workforceProviderOrder({ selected: 'auto', groqReady: true, googleReady: true, purpose: 'background' })
    ).toEqual(['google', 'groq']);
  });

  it('does not treat prompt tokens as the spoken-turn output cap', () => {
    const limits = friendlyTurnLimits({
      settings: DEFAULT_COOWNER_PLATFORM_SETTINGS,
      budget: { warning: false, exceeded: false, percent: 10 },
      voice: true,
    });
    expect(limits.maxTokens).toBeLessThanOrEqual(180);
    expect(limits.maxTokens).toBeGreaterThan(80);
    expect(turnOutputBudgetReached(120, limits.maxTokens, 1)).toBe(false);
    expect(turnOutputBudgetReached(limits.maxTokens, limits.maxTokens, 1)).toBe(true);
  });
});
