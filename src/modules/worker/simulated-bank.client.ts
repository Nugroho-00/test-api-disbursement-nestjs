import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'crypto';
import {
  BankClient,
  BankTransferRequest,
  BankTransferResult,
} from './bank-client.interface';

/**
 * Simulated bank: random 3-8s latency and a configurable failure rate.
 * Throwing vs. returning {success:false} is deliberate — a thrown error
 * represents a transport failure that the queue should retry.
 */
@Injectable()
export class SimulatedBankClient implements BankClient {
  constructor(private readonly config: ConfigService) {}

  async transfer(req: BankTransferRequest): Promise<BankTransferResult> {
    const min = this.config.get<number>('bank.minLatencyMs') ?? 3000;
    const max = this.config.get<number>('bank.maxLatencyMs') ?? 8000;
    const failureRate = this.config.get<number>('bank.failureRate') ?? 0.1;

    const latency = min + Math.floor(Math.random() * (max - min + 1));
    await new Promise((resolve) => setTimeout(resolve, latency));

    if (Math.random() < failureRate) {
      throw new Error(`Bank transfer failed for ${req.reference} (simulated)`);
    }

    return { success: true, providerRef: `BANK-${randomUUID()}` };
  }
}
