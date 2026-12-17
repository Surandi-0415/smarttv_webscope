import fs from 'fs';
import path from 'path';
import type {
  FullConfig,
  FullResult,
  Reporter,
  Suite,
  TestCase,
  TestResult,
} from '@playwright/test/reporter';

interface RecordedStep {
  title: string;
  durationMs: number;
  error?: string;
}

interface RecordedTest {
  title: string;
  file: string;
  status: TestResult['status'];
  durationMs: number;
  annotations: Array<{ type: string; description?: string }>;
  attachments: string[];
  steps: RecordedStep[];
  error?: string;
}

class RunSummaryReporter implements Reporter {
  private startedAt = '';
  private readonly tests: RecordedTest[] = [];

  onBegin(_config: FullConfig, _suite: Suite): void {
    this.startedAt = new Date().toISOString();
  }

  onTestEnd(test: TestCase, result: TestResult): void {
    const steps: RecordedStep[] = result.steps
      .filter((s) => s.category === 'test.step')
      .map((s) => ({
        title: s.title,
        durationMs: s.duration,
        error: s.error?.message,
      }));

    this.tests.push({
      title: test.title,
      file: path.relative(process.cwd(), test.location.file),
      status: result.status,
      durationMs: result.duration,
      annotations: test.annotations.map((a) => ({
        type: a.type,
        description: a.description,
      })),
      attachments: result.attachments.map((a) => a.name),
      steps,
      error: result.error?.message,
    });
  }

  onEnd(result: FullResult): void {
    if (this.tests.length === 0) {
      return;
    }

    const runsDir = path.resolve(process.cwd(), 'runs');
    fs.mkdirSync(runsDir, { recursive: true });

    const safeTimestamp = this.startedAt.replace(/[:.]/g, '-');
    const summaryPath = path.join(runsDir, `run-${safeTimestamp}.json`);

    const summary = {
      startedAt: this.startedAt,
      finishedAt: new Date().toISOString(),
      status: result.status,
      durationMs: result.duration,
      tests: this.tests,
    };

    fs.writeFileSync(summaryPath, JSON.stringify(summary, null, 2), 'utf-8');

    console.log(`\nRun summary saved to: ${summaryPath}`);
    for (const recorded of this.tests) {
      const msisdn =
        recorded.annotations.find((a) => a.type === 'msisdn')?.description ?? 'N/A';
      const traceId =
        recorded.annotations.find((a) => a.type === 'traceId')?.description ?? 'N/A';
      console.log(
        `  [${recorded.status.toUpperCase()}] ${recorded.title} | msisdn=${msisdn} | traceId=${traceId} | ${recorded.durationMs}ms`
      );
    }
  }
}

export default RunSummaryReporter;
