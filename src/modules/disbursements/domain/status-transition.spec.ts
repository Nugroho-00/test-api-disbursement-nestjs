import { DisbursementStatus } from '@prisma/client';
import { canTransition, isFinal } from './status-transition';

describe('status-transition', () => {
  describe('canTransition', () => {
    it('allows PENDING -> APPROVED and PENDING -> REJECTED', () => {
      expect(canTransition(DisbursementStatus.PENDING, DisbursementStatus.APPROVED)).toBe(true);
      expect(canTransition(DisbursementStatus.PENDING, DisbursementStatus.REJECTED)).toBe(true);
    });

    it('allows APPROVED -> PROCESSING and PROCESSING -> SUCCESS/FAILED', () => {
      expect(canTransition(DisbursementStatus.APPROVED, DisbursementStatus.PROCESSING)).toBe(true);
      expect(canTransition(DisbursementStatus.PROCESSING, DisbursementStatus.SUCCESS)).toBe(true);
      expect(canTransition(DisbursementStatus.PROCESSING, DisbursementStatus.FAILED)).toBe(true);
    });

    it('rejects skipping states', () => {
      expect(canTransition(DisbursementStatus.PENDING, DisbursementStatus.SUCCESS)).toBe(false);
      expect(canTransition(DisbursementStatus.PENDING, DisbursementStatus.PROCESSING)).toBe(false);
    });

    it('rejects any transition out of a terminal state', () => {
      for (const terminal of [
        DisbursementStatus.SUCCESS,
        DisbursementStatus.FAILED,
        DisbursementStatus.REJECTED,
      ]) {
        for (const target of Object.values(DisbursementStatus)) {
          expect(canTransition(terminal, target)).toBe(false);
        }
      }
    });
  });

  describe('isFinal', () => {
    it('marks SUCCESS, FAILED, REJECTED as final', () => {
      expect(isFinal(DisbursementStatus.SUCCESS)).toBe(true);
      expect(isFinal(DisbursementStatus.FAILED)).toBe(true);
      expect(isFinal(DisbursementStatus.REJECTED)).toBe(true);
    });

    it('marks PENDING, APPROVED, PROCESSING as non-final', () => {
      expect(isFinal(DisbursementStatus.PENDING)).toBe(false);
      expect(isFinal(DisbursementStatus.APPROVED)).toBe(false);
      expect(isFinal(DisbursementStatus.PROCESSING)).toBe(false);
    });
  });
});
