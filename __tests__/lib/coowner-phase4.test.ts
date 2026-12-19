import { normalizePermissionMode, parsePalette, isHighRiskCapability } from '@/lib/coowner/capabilities';
import { canAccessAiWorkforce, isAiCoownerEnabled, planAllowsAiWorkforce } from '@/lib/coowner/flags';

describe('phase 4 owner UI helpers', () => {
  it('never lets high-risk capabilities become auto', () => {
    expect(isHighRiskCapability('invoicing.send')).toBe(true);
    expect(normalizePermissionMode('invoicing.send', 'auto')).toBe('ask');
    expect(normalizePermissionMode('payroll.write', 'auto')).toBe('ask');
    expect(normalizePermissionMode('scheduling.assign', 'auto')).toBe('auto');
    expect(normalizePermissionMode('scheduling.assign', 'nope')).toBe('ask');
  });

  it('falls back to the default agent palette when colours are invalid', () => {
    expect(parsePalette(['#0EA880', '#34D399', '#38BDF8'])).toEqual(['#0EA880', '#34D399', '#38BDF8']);
    expect(parsePalette(['red', 'blue'])).toEqual(['#0EA880', '#34D399', '#38BDF8']);
  });

  it('keeps AI Workforce hidden unless every flag is on', () => {
    expect(
      isAiCoownerEnabled({
        companyEnabled: true,
        platformEnabled: true,
        env: { NODE_ENV: 'test', AI_COOWNER_ENABLED: 'false' },
      })
    ).toBe(false);
    expect(canAccessAiWorkforce('MANAGER')).toBe(false);
    expect(canAccessAiWorkforce('OWNER')).toBe(true);
    expect(canAccessAiWorkforce('COMPANY_ADMIN')).toBe(true);
    expect(planAllowsAiWorkforce('STARTUP')).toBe(false);
    expect(
      isAiCoownerEnabled({
        companyEnabled: true,
        platformEnabled: true,
        env: { NODE_ENV: 'test' },
      })
    ).toBe(true);
  });
});
