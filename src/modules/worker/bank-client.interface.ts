/**
 * Abstraction over the downstream bank transfer call. The real implementation
 * would call the bank's API; here it is simulated. Business logic depends only
 * on this interface, so the simulation can be swapped for a real client.
 */
export interface BankTransferRequest {
  disbursementId: string;
  reference: string;
  accountNumber: string;
  bankCode: string;
  amount: bigint;
}

export interface BankTransferResult {
  success: boolean;
  providerRef?: string;
}

export const BANK_CLIENT = Symbol('BANK_CLIENT');

export interface BankClient {
  transfer(req: BankTransferRequest): Promise<BankTransferResult>;
}
