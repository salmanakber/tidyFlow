import { getAiWorkforcePlanAllowance } from '@/lib/coowner/plan-access';

jest.mock('@/lib/subscription', () => ({
  getPlanLimits: jest.fn(),
}));

const { getPlanLimits } = jest.requireMock('@/lib/subscription') as {
  getPlanLimits: jest.Mock;
};

describe('AI Workforce plan allowance', () => {
  it('uses Standard and Premium defaults when plan rows still have the empty migration values', async () => {
    getPlanLimits.mockResolvedValue({
      aiWorkforceEnabled: false,
      maxAiAgents: 0,
      aiWorkforceCredits: 0,
    });
    await expect(getAiWorkforcePlanAllowance('PREMIUM')).resolves.toMatchObject({
      enabled: true,
      maxAgents: 5,
      creditsPerAgent: 25000,
    });
    await expect(getAiWorkforcePlanAllowance('STANDARD')).resolves.toMatchObject({
      enabled: true,
      maxAgents: 3,
      creditsPerAgent: 10000,
    });
  });

  it('keeps Startup off and honours an explicit Premium disable after limits were configured', async () => {
    getPlanLimits.mockResolvedValue({
      aiWorkforceEnabled: false,
      maxAiAgents: 0,
      aiWorkforceCredits: 0,
    });
    await expect(getAiWorkforcePlanAllowance('STARTUP')).resolves.toMatchObject({
      enabled: false,
      maxAgents: 0,
    });

    getPlanLimits.mockResolvedValue({
      aiWorkforceEnabled: false,
      maxAiAgents: 5,
      aiWorkforceCredits: 25000,
    });
    await expect(getAiWorkforcePlanAllowance('PREMIUM')).resolves.toMatchObject({
      enabled: false,
      maxAgents: 0,
    });
  });
});
