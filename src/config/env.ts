import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(__dirname, '../../.env'), override: true });

function toNumber(value: string | undefined, fallback: number): number {
  if (value === undefined || value.trim() === '') return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

function toBoolean(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value.trim() === '') return fallback;
  return value.trim().toLowerCase() === 'true';
}

function toList(value: string | undefined, fallback: string[]): string[] {
  if (value === undefined || value.trim() === '') return fallback;
  return value
    .split(',')
    .map((item) => item.trim().toUpperCase())
    .filter(Boolean);
}

function toOptionalString(value: string | undefined): string | undefined {
  if (!value) return undefined;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function extractDbNameFromMongoUri(uri: string | undefined): string | undefined {
  if (!uri) return undefined;
  const match = uri.match(/^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]+)/i);
  const dbName = match?.[1]?.trim();
  return dbName && dbName.length > 0 ? dbName : undefined;
}

const mongoDefaultDb =
  toOptionalString(process.env.MONGO_DB) ??
  extractDbNameFromMongoUri(process.env.MONGO_URI) ??
  'ccbs-core';
const mongoClmDb = toOptionalString(process.env.MONGO_CLM_DB) ?? mongoDefaultDb;
const mongoFulfilmentDb = toOptionalString(process.env.MONGO_FULFILMENT_DB) ?? mongoClmDb;
const mongoPsoDb = toOptionalString(process.env.MONGO_PSO_DB) ?? mongoFulfilmentDb;

export const env = {
  api: {
    baseUrl: (
      process.env.API_BASE_URL ||
      'https://mife-stg.dialog.lk/apicall/crm/lob/dtv/accountmgt/dtvaccount/viusignup/v1.0/signup'
    ).replace(/\/+$/, ''),
    vendor: (process.env.API_VENDOR || 'UNIQCAST').trim(),
    bearerToken: (process.env.API_BEARER_TOKEN || '').trim(),
    timeoutMs: toNumber(process.env.API_TIMEOUT_MS, 30_000),
    ignoreHttpsErrors: toBoolean(process.env.API_IGNORE_HTTPS_ERRORS, true),
    expectedSuccessCode: (process.env.EXPECTED_API_SUCCESS_CODE || '00').trim(),
  },
  testData: {
    mobileNumber: toOptionalString(process.env.TEST_MOBILE_NUMBER),
    mobilePrefix: (process.env.TEST_MOBILE_PREFIX || '71').trim(),
    traceId: toOptionalString(process.env.TEST_TRACE_ID),
    tracePrefix: (process.env.TEST_TRACE_PREFIX || 'QNU').trim(),
    payload: {
      otpMobileNumber: process.env.PAYLOAD_OTP_MOBILE_NUMBER ?? '',
      deviceType: process.env.PAYLOAD_DEVICE_TYPE ?? 'DESKTOP',
      dtvAccount: process.env.PAYLOAD_DTV_ACCOUNT ?? '',
      dtvChargeTax: toNumber(process.env.PAYLOAD_DTV_CHARGE_TAX, 0),
      dtvChargeNoTax: toNumber(process.env.PAYLOAD_DTV_CHARGE_NO_TAX, 0),
      paidMode: process.env.PAYLOAD_PAID_MODE ?? '',
      productUid: process.env.PAYLOAD_PRODUCT_UID ?? '',
      priceOptionUid: process.env.PAYLOAD_PRICE_OPTION_UID ?? '',
      crmProductId: process.env.PAYLOAD_CRM_PRODUCT_ID ?? '',
      renewalPriceTax: toNumber(process.env.PAYLOAD_RENEWAL_PRICE_TAX, 0),
      renewalPrice: toNumber(process.env.PAYLOAD_RENEWAL_PRICE, 0),
      purchaseDuration: process.env.PAYLOAD_PURCHASE_DURATION ?? '',
      deviceOs: process.env.PAYLOAD_DEVICE_OS ?? 'Android',
      deviceClass: process.env.PAYLOAD_DEVICE_CLASS ?? 'DESKTOP',
      deviceUid: toOptionalString(process.env.PAYLOAD_DEVICE_UID),
      regAction: process.env.PAYLOAD_REG_ACTION ?? 'NEW',
    },
  },
  oracle: {
    enabled: toBoolean(process.env.DB_VERIFY_ENABLED, true),
    user: (process.env.ORACLE_USER || '').trim(),
    password: process.env.ORACLE_PASSWORD || '',
    connectString: (process.env.ORACLE_CONNECT_STRING || '').trim(),
    schema: toOptionalString(process.env.ORACLE_SCHEMA),
    clientLibDir: toOptionalString(process.env.ORACLE_CLIENT_LIB_DIR),
  },
  mongo: {
    enabled: toBoolean(process.env.MONGO_VERIFY_ENABLED, false),
    uri: (process.env.MONGO_URI || '').trim(),
    tls: toBoolean(process.env.MONGO_TLS, true),
    tlsInsecure: toBoolean(process.env.MONGO_TLS_INSECURE, true),
    directConnection: toBoolean(process.env.MONGO_DIRECT_CONNECTION, true),
    clmDb: mongoClmDb,
    fulfilmentDb: mongoFulfilmentDb,
    psoDb: mongoPsoDb,
    collections: {
      clmOrder: (process.env.MONGO_COLLECTION_CLM_ORDER || 'viuCLMOrder').trim(),
      fulfilmentOrder: (
        process.env.MONGO_COLLECTION_FULFILMENT_ORDER || 'ViuCLMFulfilmentOrder'
      ).trim(),
      provisioningRequest: (
        process.env.MONGO_COLLECTION_PROVISIONING_REQUEST || 'ViuCLMProvisionRequest'
      ).trim(),
      callback: (process.env.MONGO_COLLECTION_CALLBACK || 'viuCLMPostProvisionCallback').trim(),
    },
    pollTimeoutMs: toNumber(process.env.MONGO_POLL_TIMEOUT_MS, 45_000),
    pollIntervalMs: toNumber(process.env.MONGO_POLL_INTERVAL_MS, 1_500),
  },
  sms: {
    verifyEnabled: toBoolean(process.env.SMS_VERIFY_ENABLED, true),
    table: (process.env.SMS_TABLE || 'API.SMS_MESSAGE_DATA').trim(),
    moduleId: toOptionalString(process.env.SMS_EXPECTED_MODULE_ID),
    messageId: toOptionalString(process.env.SMS_EXPECTED_MESSAGE_ID),
    pollTimeoutMs: toNumber(process.env.SMS_POLL_TIMEOUT_MS, 20_000),
  },
  verification: {
    initialPollTimeoutMs: toNumber(process.env.DB_INITIAL_POLL_TIMEOUT_MS, 15_000),
    finalPollTimeoutMs: toNumber(process.env.DB_FINAL_POLL_TIMEOUT_MS, 45_000),
    pollIntervalMs: toNumber(process.env.DB_POLL_INTERVAL_MS, 1_500),
    verifyAsyncProvisioning: toBoolean(process.env.VERIFY_ASYNC_PROVISIONING, true),
    verifyDuplicateSignup: toBoolean(process.env.VERIFY_DUPLICATE_SIGNUP, true),
    customerInitialStatuses: toList(process.env.EXPECTED_CUSTOMER_INITIAL_STATUSES, [
      'NC',
      'PENDING',
      'P',
      'INIT',
      'INITIATED',
      'NEW',
      'IN_PROGRESS',
      'ACTIVE',
      'CONNECTED',
      'C',
      'SUCCESS',
      'PROVISIONED',
    ]),
    customerFinalStatuses: toList(process.env.EXPECTED_CUSTOMER_FINAL_STATUSES, [
      'C',
      'ACTIVE',
      'CONNECTED',
      'SUCCESS',
      'PROVISIONED',
    ]),
    subscriptionInitialStatuses: toList(process.env.EXPECTED_SUBSCRIPTION_INITIAL_STATUSES, [
      'NC',
      'PENDING',
      'P',
      'INIT',
      'INITIATED',
      'NEW',
      'IN_PROGRESS',
      'ACTIVE',
      'CONNECTED',
      'C',
      'SUCCESS',
      'PROVISIONED',
    ]),
    subscriptionFinalStatuses: toList(process.env.EXPECTED_SUBSCRIPTION_FINAL_STATUSES, [
      'C',
      'ACTIVE',
      'CONNECTED',
      'SUCCESS',
      'PROVISIONED',
    ]),
    expectedRequestedChannel: toOptionalString(process.env.EXPECTED_REQUESTED_CHANNEL),
    expectedCustomerRegion: toOptionalString(process.env.EXPECTED_CUSTOMER_REGION),
    expectedFreeOttProductId: toOptionalString(process.env.EXPECTED_FREE_OTT_PRODUCT_ID),
    expectedFreeCrmProductId: toOptionalString(process.env.EXPECTED_FREE_CRM_PRODUCT_ID),
    expectedTagOtt: toOptionalString(process.env.EXPECTED_TAG_OTT),
  },
} as const;
