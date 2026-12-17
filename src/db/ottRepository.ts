import { env } from '../config/env';
import { OttCustomerRow, OttSubscriptionRow } from '../types/signup.types';
import { qualifyTable, queryRows } from './oracleClient';

export interface PollOptions<T = unknown> {
  timeoutMs: number;
  intervalMs: number;
  description: string;
  failFastReason?: (value: T) => string | null;
}

async function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function pollUntil<T>(
  fetcher: () => Promise<T | null>,
  predicate: (value: T) => boolean,
  options: PollOptions<T>
): Promise<T> {
  const deadline = Date.now() + options.timeoutMs;
  let lastValue: T | null = null;
  let attempt = 0;

  while (Date.now() <= deadline) {
    attempt += 1;
    lastValue = await fetcher();
    if (lastValue !== null) {
      if (predicate(lastValue)) {
        return lastValue;
      }
      const abortReason = options.failFastReason?.(lastValue);
      if (abortReason) {
        throw new Error(
          `Provisioning aborted while waiting for ${options.description}: ${abortReason}. Row: ${JSON.stringify(
            lastValue
          )}`
        );
      }
    }
    if (Date.now() + options.intervalMs > deadline) {
      break;
    }
    await sleep(options.intervalMs);
  }

  throw new Error(
    `Timed out after ${options.timeoutMs}ms (${attempt} attempts) waiting for ${options.description}. Last observed value: ${JSON.stringify(
      lastValue
    )}`
  );
}

/**
 * Fetches the latest OTT_CUSTOMER record matching either REF_ACCOUNT (MSISDN) or TRACE_ID/LATEST_TRACE_ID.
 */
export async function findLatestOttCustomer(params: {
  mobileNumber: string;
  traceId: string;
}): Promise<OttCustomerRow | null> {
  const table = qualifyTable('OTT_CUSTOMER');
  const sql = `
    SELECT *
    FROM (
      SELECT *
      FROM ${table}
      WHERE REF_ACCOUNT = :mobileNumber
         OR TRACE_ID = :traceId
         OR LATEST_TRACE_ID = :traceId
      ORDER BY OTT_CX_RECORD_SERIAL_NO DESC
    )
    WHERE ROWNUM = 1
  `;

  const rows = await queryRows<OttCustomerRow>(sql, {
    mobileNumber: params.mobileNumber,
    traceId: params.traceId,
  });

  return rows[0] ?? null;
}

/**
 * Fetches all OTT_SUBSCRIPTIONS records linked to an OTT_CUSTOMER serial number (newest first).
 */
export async function findOttSubscriptionsByCustomerSerial(
  ottCxRecordSerialNo: number
): Promise<OttSubscriptionRow[]> {
  const table = qualifyTable('OTT_SUBSCRIPTIONS');
  const sql = `
    SELECT *
    FROM ${table}
    WHERE OTT_CX_RECORD_SERIAL_NO = :serialNo
    ORDER BY OTT_SUBS_RECORD_SERIAL_NO DESC
  `;

  return queryRows<OttSubscriptionRow>(sql, { serialNo: ottCxRecordSerialNo });
}

/**
 * Fetches the latest OTT_SUBSCRIPTIONS record linked to an OTT_CUSTOMER serial number.
 */
export async function findLatestOttSubscription(
  ottCxRecordSerialNo: number
): Promise<OttSubscriptionRow | null> {
  const rows = await findOttSubscriptionsByCustomerSerial(ottCxRecordSerialNo);
  return rows[0] ?? null;
}

export async function waitForOttCustomerCreated(params: {
  mobileNumber: string;
  traceId: string;
}): Promise<OttCustomerRow> {
  return pollUntil(
    () => findLatestOttCustomer(params),
    (row) => row.OTT_CX_RECORD_SERIAL_NO !== null && row.OTT_CX_RECORD_SERIAL_NO !== undefined,
    {
      timeoutMs: env.verification.initialPollTimeoutMs,
      intervalMs: env.verification.pollIntervalMs,
      description: `OTT_CUSTOMER creation for MSISDN=${params.mobileNumber} / TRACE_ID=${params.traceId}`,
    }
  );
}

export async function waitForOttSubscriptionCreated(
  ottCxRecordSerialNo: number
): Promise<OttSubscriptionRow> {
  return pollUntil(
    () => findLatestOttSubscription(ottCxRecordSerialNo),
    (row) => row.OTT_SUBS_RECORD_SERIAL_NO !== null && row.OTT_SUBS_RECORD_SERIAL_NO !== undefined,
    {
      timeoutMs: env.verification.initialPollTimeoutMs,
      intervalMs: env.verification.pollIntervalMs,
      description: `OTT_SUBSCRIPTIONS creation for OTT_CX_RECORD_SERIAL_NO=${ottCxRecordSerialNo}`,
    }
  );
}

export function isNormalizedStatusIn(
  status: string | null | undefined,
  allowedStatuses: readonly string[]
): boolean {
  if (!status) return false;
  return allowedStatuses.includes(status.trim().toUpperCase());
}

function checkProvisioningFailureRemarks(remarks: string | null | undefined): string | null {
  if (!remarks) return null;
  const upper = remarks.trim().toUpperCase();
  if (upper === 'FAILED' || upper.includes('FAIL') || upper.includes('ERROR')) {
    return `LAST_PROVISIONING_REMARKS="${remarks}"`;
  }
  return null;
}

export async function waitForOttCustomerProvisioned(params: {
  mobileNumber: string;
  traceId: string;
}): Promise<OttCustomerRow> {
  return pollUntil(
    () => findLatestOttCustomer(params),
    (row) => {
      const statusMatched = isNormalizedStatusIn(row.STATUS, env.verification.customerFinalStatuses);
      const noPending = !row.PENDING_STATUS || row.PENDING_STATUS.trim() === '';
      return statusMatched && noPending;
    },
    {
      timeoutMs: env.verification.finalPollTimeoutMs,
      intervalMs: env.verification.pollIntervalMs,
      description: `OTT_CUSTOMER terminal provisioned state (${env.verification.customerFinalStatuses.join('/')}) for MSISDN=${params.mobileNumber}`,
      failFastReason: (row) => checkProvisioningFailureRemarks(row.LAST_PROVISIONING_REMARKS),
    }
  );
}

export async function waitForOttSubscriptionProvisioned(
  ottCxRecordSerialNo: number
): Promise<OttSubscriptionRow> {
  return pollUntil(
    () => findLatestOttSubscription(ottCxRecordSerialNo),
    (row) => {
      const statusMatched = isNormalizedStatusIn(
        row.STATUS,
        env.verification.subscriptionFinalStatuses
      );
      const noPending = !row.PENDING_STATUS || row.PENDING_STATUS.trim() === '';
      return statusMatched && noPending;
    },
    {
      timeoutMs: env.verification.finalPollTimeoutMs,
      intervalMs: env.verification.pollIntervalMs,
      description: `OTT_SUBSCRIPTIONS terminal provisioned state (${env.verification.subscriptionFinalStatuses.join('/')}) for OTT_CX_RECORD_SERIAL_NO=${ottCxRecordSerialNo}`,
      failFastReason: (row) => checkProvisioningFailureRemarks(row.LAST_PROVISIONING_REMARKS),
    }
  );
}

export async function countOttCustomersByMsisdn(mobileNumber: string): Promise<number> {
  const table = qualifyTable('OTT_CUSTOMER');
  const rows = await queryRows<{ CNT: number }>(
    `SELECT COUNT(*) AS CNT FROM ${table} WHERE REF_ACCOUNT = :mobileNumber`,
    { mobileNumber }
  );
  return Number(rows[0]?.CNT ?? 0);
}

export async function countOttSubscriptionsByCustomerSerial(
  ottCxRecordSerialNo: number
): Promise<number> {
  const table = qualifyTable('OTT_SUBSCRIPTIONS');
  const rows = await queryRows<{ CNT: number }>(
    `SELECT COUNT(*) AS CNT FROM ${table} WHERE OTT_CX_RECORD_SERIAL_NO = :serialNo`,
    { serialNo: ottCxRecordSerialNo }
  );
  return Number(rows[0]?.CNT ?? 0);
}

export async function countWelcomeSmsRows(params: {
  mobileNumber: string;
  moduleId?: string;
  messageId?: string;
}): Promise<number> {
  const table = qualifyTable(env.sms.table);
  const moduleId = params.moduleId ?? env.sms.moduleId;
  const messageId = params.messageId ?? env.sms.messageId;

  const whereClauses = ['PHONE_NO = :mobileNumber'];
  const binds: Record<string, string> = { mobileNumber: params.mobileNumber };

  if (moduleId) {
    whereClauses.push('MODULE_ID = :moduleId');
    binds.moduleId = moduleId;
  }
  if (messageId) {
    whereClauses.push('MESSAGE_ID = :messageId');
    binds.messageId = messageId;
  }

  const sql = `SELECT COUNT(*) AS CNT FROM ${table} WHERE ${whereClauses.join(' AND ')}`;
  const rows = await queryRows<{ CNT: number }>(sql, binds);
  return Number(rows[0]?.CNT ?? 0);
}

export async function waitForWelcomeSmsQueued(params: {
  mobileNumber: string;
  moduleId?: string;
  messageId?: string;
}): Promise<number> {
  const table = qualifyTable(env.sms.table);
  return pollUntil(
    () => countWelcomeSmsRows(params),
    (count) => count >= 1,
    {
      timeoutMs: env.sms.pollTimeoutMs,
      intervalMs: env.verification.pollIntervalMs,
      description: `${table} welcome SMS row (PHONE_NO=${params.mobileNumber})`,
    }
  );
}
