import { TestInfo } from '@playwright/test';

/**
 * Attaches a formatted JSON payload to the Playwright & Allure test reports.
 */
export async function attachJson(
  testInfo: TestInfo,
  name: string,
  payload: unknown
): Promise<void> {
  const body = JSON.stringify(
    payload,
    (_key, value) => (typeof value === 'bigint' ? value.toString() : value),
    2
  );
  await testInfo.attach(name, {
    body: Buffer.from(body ?? 'null', 'utf-8'),
    contentType: 'application/json',
  });
}

/**
 * Tracks per-step execution durations (ms) so they can be attached as `timings-ms`.
 */
export class TimingTracker {
  private readonly timings: Record<string, number> = {};
  private readonly startedAt = Date.now();

  record(stepKey: string, durationMs: number): void {
    this.timings[stepKey] = Math.round(durationMs);
  }

  async measure<T>(stepKey: string, fn: () => Promise<T>): Promise<T> {
    const start = Date.now();
    try {
      return await fn();
    } finally {
      this.record(stepKey, Date.now() - start);
    }
  }

  summary(): Record<string, number> {
    return {
      ...this.timings,
      totalMs: Date.now() - this.startedAt,
    };
  }
}

export function redactHeaders(headers: Record<string, string>): Record<string, string> {
  const sanitized: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() === 'authorization') {
      sanitized[key] = value.startsWith('Bearer ')
        ? `Bearer ***${value.slice(-6)}`
        : '***REDACTED***';
    } else {
      sanitized[key] = value;
    }
  }
  return sanitized;
}
