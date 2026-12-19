import { isPrismaUniqueConflict } from '@/lib/coowner/company-settings';

describe('AI Workforce company settings', () => {
  it('recognises a concurrent company settings insert', () => {
    expect(isPrismaUniqueConflict({ code: 'P2002', meta: { target: ['company_id'] } })).toBe(true);
    expect(isPrismaUniqueConflict({ code: 'P2025' })).toBe(false);
    expect(isPrismaUniqueConflict(new Error('nope'))).toBe(false);
  });
});
