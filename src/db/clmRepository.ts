import { Document, Filter } from 'mongodb';
import { env } from '../config/env';
import { getMongoCollection } from './mongoClient';
import { pollUntil } from './ottRepository';

export type MongoDoc = Document & Record<string, unknown>;

export interface CallbackSummary {
  orderId?: string;
  orderReference?: string;
  orderStatus?: string;
  eventName?: string;
  resultCode?: number | string;
  resultDescription?: string;
  provisioningResultLabel?: string;
}

async function findLatestDoc(
  dbName: string,
  collectionName: string,
  filter: Filter<Document>,
  fallbackPatterns: RegExp[] = []
): Promise<MongoDoc | null> {
  const col = await getMongoCollection<MongoDoc>(dbName, collectionName, fallbackPatterns);
  const docs = await col.find(filter).sort({ _id: -1 }).limit(1).toArray();
  return docs[0] ?? null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function getNested(obj: unknown, dotPath: string): unknown {
  let current: unknown = obj;
  for (const part of dotPath.split('.')) {
    const rec = asRecord(current);
    if (!rec || !(part in rec)) return undefined;
    current = rec[part];
  }
  return current;
}

function firstString(obj: unknown, paths: string[]): string | undefined {
  for (const p of paths) {
    const val = getNested(obj, p);
    if (val !== undefined && val !== null && String(val).trim() !== '') {
      return String(val).trim();
    }
  }
  return undefined;
}

/**
 * Step 3.1: Polls MongoDB `viuCLMOrder` collection for the created CLM order document.
 */
export async function waitForClmOrder(params: {
  traceId: string;
  mobileNumber: string;
}): Promise<MongoDoc> {
  const filter: Filter<Document> = {
    $or: [
      { traceId: params.traceId },
      { 'commonCLMRequest.traceId': params.traceId },
      { 'commonCLMRequest.accountId': params.mobileNumber },
      { 'commonCLMRequest.subscriptionId': params.mobileNumber },
    ],
  };

  return pollUntil(
    () =>
      findLatestDoc(env.mongo.clmDb, env.mongo.collections.clmOrder, filter, [
        /^viuclmorder$/i,
        /viu.*clm.*order$/i,
      ]),
    (doc) => Boolean(doc),
    {
      timeoutMs: env.mongo.pollTimeoutMs,
      intervalMs: env.mongo.pollIntervalMs,
      description: `MongoDB ${env.mongo.clmDb}.${env.mongo.collections.clmOrder} for MSISDN=${params.mobileNumber} / traceId=${params.traceId}`,
    }
  );
}

/**
 * Extracts orderId from a viuCLMOrder document.
 */
export function extractClmOrderId(clmOrderDoc: MongoDoc): string | undefined {
  return firstString(clmOrderDoc, ['orderId', 'viuCLMOrder.orderId', '_id']);
}

/**
 * Step 3.2a: Polls MongoDB `ViuCLMFulfilmentOrder` collection.
 */
export async function waitForFulfilmentOrder(params: {
  traceId: string;
  clmOrderId?: string;
  mobileNumber: string;
}): Promise<MongoDoc> {
  const orClauses: Filter<Document>[] = [
    { traceId: params.traceId },
    { 'viuCLMOrder.commonCLMRequest.accountId': params.mobileNumber },
    { 'viuCLMOrder.commonCLMRequest.subscriptionId': params.mobileNumber },
  ];
  if (params.clmOrderId) {
    orClauses.unshift({ 'viuCLMOrder.orderId': params.clmOrderId }, { orderId: params.clmOrderId });
  }

  return pollUntil(
    () =>
      findLatestDoc(
        env.mongo.fulfilmentDb,
        env.mongo.collections.fulfilmentOrder,
        { $or: orClauses },
        [/^viuclmfulfilmentorder$/i, /viu.*fulfilment.*order$/i]
      ),
    (doc) => Boolean(doc),
    {
      timeoutMs: env.mongo.pollTimeoutMs,
      intervalMs: env.mongo.pollIntervalMs,
      description: `MongoDB ${env.mongo.fulfilmentDb}.${env.mongo.collections.fulfilmentOrder} for orderId=${params.clmOrderId ?? 'N/A'} / traceId=${params.traceId}`,
    }
  );
}

/**
 * Step 3.2b: Polls MongoDB `ViuCLMProvisionRequest` / `provisioningRequest` collection (PSO 1.501 CREATE_VIU request).
 */
export async function waitForProvisioningRequest(params: {
  traceId: string;
  clmOrderId?: string;
  fulfilmentOrderId?: string;
  mobileNumber: string;
}): Promise<MongoDoc> {
  const orClauses: Filter<Document>[] = [
    { traceId: params.traceId },
    { 'params.values': { $elemMatch: { name: 'TRACE_ID', value: params.traceId } } },
    { 'request.params.values': { $elemMatch: { name: 'TRACE_ID', value: params.traceId } } },
    { 'params.values': { $elemMatch: { name: 'MSISDN', value: params.mobileNumber } } },
    { 'request.params.values': { $elemMatch: { name: 'MSISDN', value: params.mobileNumber } } },
  ];
  if (params.clmOrderId) {
    orClauses.unshift(
      { orderReference: params.clmOrderId },
      { orderId: params.clmOrderId },
      { clmOrderId: params.clmOrderId },
      { groupId: params.clmOrderId },
      { 'request.orderReference': params.clmOrderId }
    );
  }
  if (params.fulfilmentOrderId) {
    orClauses.unshift({ fulfilmentOrderId: params.fulfilmentOrderId });
  }

  return pollUntil(
    () =>
      findLatestDoc(
        env.mongo.psoDb,
        env.mongo.collections.provisioningRequest,
        { $or: orClauses },
        [/^viuclmprovision(ing)?request$/i, /^provisioningrequest$/i, /viu.*provision.*request$/i]
      ),
    (doc) => Boolean(doc),
    {
      timeoutMs: env.mongo.pollTimeoutMs,
      intervalMs: env.mongo.pollIntervalMs,
      description: `MongoDB ${env.mongo.psoDb}.${env.mongo.collections.provisioningRequest} for traceId=${params.traceId}`,
    }
  );
}

/**
 * Step 3.3: Polls MongoDB `viuCLMPostProvisionCallback` collection for PSO callback completion.
 */
export async function waitForPsoCallback(params: {
  traceId: string;
  clmOrderId?: string;
  mobileNumber: string;
}): Promise<MongoDoc> {
  const orClauses: Filter<Document>[] = [
    { traceId: params.traceId },
    { 'params.values': { $elemMatch: { name: 'TRACE_ID', value: params.traceId } } },
    { 'callback.params.values': { $elemMatch: { name: 'TRACE_ID', value: params.traceId } } },
    { 'payload.params.values': { $elemMatch: { name: 'TRACE_ID', value: params.traceId } } },
  ];
  if (params.clmOrderId) {
    orClauses.unshift(
      { orderId: params.clmOrderId },
      { orderReference: params.clmOrderId },
      { clmOrderId: params.clmOrderId },
      { 'callbackEventClosure.orderReference': params.clmOrderId },
      { 'callback.orderReference': params.clmOrderId },
      { 'payload.orderReference': params.clmOrderId }
    );
  }

  return pollUntil(
    () =>
      findLatestDoc(
        env.mongo.fulfilmentDb,
        env.mongo.collections.callback,
        { $or: orClauses },
        [/^viuclmpostprovisioncallback$/i, /viu.*postprovision.*callback$/i, /viu.*callback$/i]
      ),
    (doc) => Boolean(doc),
    {
      timeoutMs: env.mongo.pollTimeoutMs,
      intervalMs: env.mongo.pollIntervalMs,
      description: `MongoDB ${env.mongo.fulfilmentDb}.${env.mongo.collections.callback} for traceId=${params.traceId}`,
    }
  );
}

/**
 * Extracts PSO service parameters (from `provisioningRequest.services[].parameters` or `params.values`) into a lookup map.
 */
export function extractPsoParamsMap(doc: MongoDoc): Record<string, string> {
  const map: Record<string, string> = {};

  // 1. ViuClmProvisionRequest shape: provisioningRequest.services[].parameters
  const services = getNested(doc, 'provisioningRequest.services');
  if (Array.isArray(services)) {
    for (const svc of services) {
      const svcRec = asRecord(svc);
      const parameters = svcRec?.parameters;
      if (Array.isArray(parameters)) {
        for (const entry of parameters) {
          const item = asRecord(entry);
          if (item && typeof item.name === 'string') {
            map[item.name] =
              item.value === null || item.value === undefined ? '' : String(item.value);
          }
        }
      }
    }
    if (Object.keys(map).length > 0) {
      return map;
    }
  }

  // 2. Fallback shapes (params.values / request.params.values / commonCLMRequestAttribute)
  const candidateArrays = [
    getNested(doc, 'params.values'),
    getNested(doc, 'request.params.values'),
    getNested(doc, 'provisioningRequest.params.values'),
    getNested(doc, 'payload.params.values'),
    getNested(doc, 'psoRequest.params.values'),
    getNested(doc, 'commonCLMRequest.commonCLMRequestAttribute'),
  ];

  for (const arr of candidateArrays) {
    if (Array.isArray(arr)) {
      for (const entry of arr) {
        const item = asRecord(entry);
        if (item && typeof item.name === 'string') {
          map[item.name] = item.value === null || item.value === undefined ? '' : String(item.value);
        }
      }
      if (Object.keys(map).length > 0) {
        return map;
      }
    }
  }
  return map;
}

/**
 * Extracts package codes from `provisioningRequest.subscription.packages`.
 */
export function extractPsoPackageCodes(doc: MongoDoc): string[] {
  const packages = getNested(doc, 'provisioningRequest.subscription.packages');
  if (!Array.isArray(packages)) return [];
  return packages
    .map((pkg) => {
      const rec = asRecord(pkg);
      return rec && typeof rec.packageCode === 'string' ? rec.packageCode : undefined;
    })
    .filter((code): code is string => Boolean(code));
}

/**
 * Extracts normalized status/result/eventName fields from a PSO callback document.
 */
export function extractCallbackSummary(doc: MongoDoc): CallbackSummary {
  const orderId = firstString(doc, [
    'orderId',
    'callbackEventClosure.orderId',
    'callback.orderId',
    'payload.orderId',
  ]);
  const orderReference = firstString(doc, [
    'orderReference',
    'clmOrderId',
    'callbackEventClosure.orderReference',
    'callback.orderReference',
    'payload.orderReference',
  ]);
  const orderStatus = firstString(doc, [
    'orderStatus',
    'status',
    'callbackEventClosure.orderStatus',
    'callback.orderStatus',
    'payload.orderStatus',
  ]);
  const eventName =
    firstString(doc, [
      'eventName',
      'event',
      'callbackEventName',
      'callbackEvent.eventName',
      'callback.eventName',
      'payload.eventName',
    ]) ?? (getNested(doc, 'callbackEventClosure') ? 'EVENT_CLOSURE' : undefined);

  let resultCodeRaw =
    getNested(doc, 'Result.code') ??
    getNested(doc, 'result.code') ??
    getNested(doc, 'callbackEventClosure.result.code') ??
    getNested(doc, 'callbackEvent.result.code') ??
    getNested(doc, 'callback.Result.code') ??
    getNested(doc, 'callback.result.code') ??
    getNested(doc, 'payload.Result.code') ??
    getNested(doc, 'payload.result.code') ??
    getNested(doc, 'resultCode');

  let resultDescription = firstString(doc, [
    'Result.description',
    'result.description',
    'callbackEventClosure.result.description',
    'callbackEvent.result.description',
    'callback.Result.description',
    'callback.result.description',
    'payload.Result.description',
    'payload.result.description',
    'resultDescription',
  ]);

  // ViuCLMPostProvisionCallback stores result as an attribute entry like:
  // { name: "Order completed Successfully!", value: "2000" }
  const cbAttrs = getNested(doc, 'viuCLMPostProvisionCallbackAttributes');
  if (Array.isArray(cbAttrs) && (resultCodeRaw === undefined || !resultDescription)) {
    const knownMetaNames = new Set([
      'completeddatetime',
      'acceptdatetime',
      'orderid',
      'orderstatus',
      'orderreference',
    ]);
    for (const entry of cbAttrs) {
      const item = asRecord(entry);
      if (!item || typeof item.name !== 'string') continue;
      const keyLower = item.name.trim().toLowerCase();
      const valStr = item.value === undefined || item.value === null ? '' : String(item.value).trim();
      if (!knownMetaNames.has(keyLower) && /^\d+$/.test(valStr)) {
        resultCodeRaw = resultCodeRaw ?? valStr;
        resultDescription = resultDescription ?? item.name.trim();
        break;
      }
    }
  }

  const resultCode =
    resultCodeRaw !== undefined && resultCodeRaw !== null
      ? (resultCodeRaw as number | string)
      : undefined;

  const provisioningResultLabel =
    resultCode !== undefined && resultDescription
      ? `${resultCode} - ${resultDescription}`
      : resultDescription ?? (resultCode !== undefined ? String(resultCode) : undefined);

  return {
    orderId,
    orderReference,
    orderStatus,
    eventName,
    resultCode,
    resultDescription,
    provisioningResultLabel,
  };
}
