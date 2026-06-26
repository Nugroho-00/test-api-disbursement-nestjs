import { ConfigService } from '@nestjs/config';
import { InMemoryQueueAdapter } from './in-memory-queue.adapter';
import { BankTransferService } from '../bank-transfer.service';

function makeConfig(overrides: Record<string, unknown> = {}): ConfigService {
  const values: Record<string, unknown> = {
    'bank.maxRetries': 3,
    'bank.backoffBaseMs': 1, // keep tests fast
    ...overrides,
  };
  return {
    get: (key: string) => values[key],
  } as unknown as ConfigService;
}

const logger = {
  setContext: jest.fn(),
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
} as any;

describe('InMemoryQueueAdapter retry mechanism', () => {
  afterEach(() => jest.clearAllMocks());

  it('succeeds on the first attempt without marking failure', async () => {
    const bankTransfer = {
      processAttempt: jest.fn().mockResolvedValue(undefined),
      markPermanentlyFailed: jest.fn(),
    } as unknown as BankTransferService;

    const adapter = new InMemoryQueueAdapter(makeConfig(), bankTransfer, logger);
    await (adapter as any).runWithRetries({ disbursementId: 'd1' });

    expect(bankTransfer.processAttempt).toHaveBeenCalledTimes(1);
    expect(bankTransfer.markPermanentlyFailed).not.toHaveBeenCalled();
  });

  it('retries on failure then succeeds (no permanent failure)', async () => {
    const processAttempt = jest
      .fn()
      .mockRejectedValueOnce(new Error('boom1'))
      .mockRejectedValueOnce(new Error('boom2'))
      .mockResolvedValueOnce(undefined);
    const bankTransfer = {
      processAttempt,
      markPermanentlyFailed: jest.fn(),
    } as unknown as BankTransferService;

    const adapter = new InMemoryQueueAdapter(makeConfig(), bankTransfer, logger);
    await (adapter as any).runWithRetries({ disbursementId: 'd2' });

    expect(processAttempt).toHaveBeenCalledTimes(3);
    expect(bankTransfer.markPermanentlyFailed).not.toHaveBeenCalled();
  });

  it('marks permanently failed after exhausting all retries (1 + 3)', async () => {
    const processAttempt = jest.fn().mockRejectedValue(new Error('always fails'));
    const markPermanentlyFailed = jest.fn().mockResolvedValue(undefined);
    const bankTransfer = {
      processAttempt,
      markPermanentlyFailed,
    } as unknown as BankTransferService;

    const adapter = new InMemoryQueueAdapter(makeConfig(), bankTransfer, logger);
    await (adapter as any).runWithRetries({ disbursementId: 'd3' });

    // 1 initial attempt + 3 retries = 4 total
    expect(processAttempt).toHaveBeenCalledTimes(4);
    expect(markPermanentlyFailed).toHaveBeenCalledTimes(1);
    expect(markPermanentlyFailed).toHaveBeenCalledWith('d3', 'always fails');
  });

  it('uses exponential backoff delays (base * 2^(n-1))', async () => {
    const delays: number[] = [];
    const realSetTimeout = global.setTimeout;
    // Capture requested delays and resolve immediately.
    jest
      .spyOn(global, 'setTimeout')
      .mockImplementation(((cb: () => void, ms?: number) => {
        delays.push(ms ?? 0);
        return realSetTimeout(cb, 0);
      }) as unknown as typeof setTimeout);

    const processAttempt = jest.fn().mockRejectedValue(new Error('fail'));
    const bankTransfer = {
      processAttempt,
      markPermanentlyFailed: jest.fn().mockResolvedValue(undefined),
    } as unknown as BankTransferService;

    const adapter = new InMemoryQueueAdapter(
      makeConfig({ 'bank.backoffBaseMs': 1000 }),
      bankTransfer,
      logger,
    );
    await (adapter as any).runWithRetries({ disbursementId: 'd4' });

    expect(delays).toEqual([1000, 2000, 4000]);
    (global.setTimeout as unknown as jest.SpyInstance).mockRestore();
  });
});
