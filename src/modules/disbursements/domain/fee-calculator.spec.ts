import { calculateAdminFee, ADMIN_FEE_RATE } from './fee-calculator';

describe('calculateAdminFee', () => {
  it('charges a flat 0.5% of the amount', () => {
    expect(calculateAdminFee(1_250_000n)).toBe(6_250n);
    expect(calculateAdminFee(500_000n)).toBe(2_500n);
  });

  it('matches the aggregate example from the spec (0.5%)', () => {
    // 142,500,000 * 0.5% = 712,500
    expect(calculateAdminFee(142_500_000n)).toBe(712_500n);
    expect(ADMIN_FEE_RATE).toBe(0.005);
  });

  it('rounds half-up to the nearest rupiah', () => {
    // 100 * 0.005 = 0.5 -> rounds up to 1
    expect(calculateAdminFee(100n)).toBe(1n);
    // 99 * 0.005 = 0.495 -> rounds down to 0
    expect(calculateAdminFee(99n)).toBe(0n);
  });

  it('respects a configured minimum fee floor', () => {
    expect(calculateAdminFee(100_000n, 0.005, 1_000n)).toBe(1_000n); // 500 < 1000 floor
    expect(calculateAdminFee(1_000_000n, 0.005, 1_000n)).toBe(5_000n); // above floor
  });

  it('supports a custom rate', () => {
    expect(calculateAdminFee(1_000_000n, 0.01)).toBe(10_000n);
  });

  it('throws for non-positive amounts', () => {
    expect(() => calculateAdminFee(0n)).toThrow();
    expect(() => calculateAdminFee(-100n)).toThrow();
  });

  it('handles large amounts without precision loss', () => {
    expect(calculateAdminFee(9_000_000_000n)).toBe(45_000_000n);
  });
});
