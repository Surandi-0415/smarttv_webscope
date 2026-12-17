import { env } from '../config/env';
import { ViuSignupRequest } from '../types/signup.types';

/**
 * Generates a 9-digit Sri Lankan non-Dialog MSISDN (e.g., 71xxxxxxx).
 */
export function generateNonDialogMsisdn(prefix = env.testData.mobilePrefix): string {
  const remainingDigits = Math.max(1, 9 - prefix.length);
  const min = Math.pow(10, remainingDigits - 1);
  const max = Math.pow(10, remainingDigits) - 1;
  const randomPart = Math.floor(min + Math.random() * (max - min + 1));
  return `${prefix}${randomPart}`;
}

/**
 * Generates a unique Trace ID fitting Oracle OTT_CUSTOMER.TRACE_ID VARCHAR2(20 BYTE).
 */
export function generateTraceId(prefix = env.testData.tracePrefix): string {
  const ts = Date.now().toString().slice(-10);
  const rand = Math.floor(10 + Math.random() * 90).toString();
  return `${prefix}${ts}${rand}`.slice(0, 20);
}

/**
 * Generates a unique device UID per run so UniqCast does not reject duplicate DEVICE_SERIALs.
 */
export function generateDeviceUid(prefix = 'PWDEV'): string {
  const ts = Date.now().toString(36).toUpperCase();
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `${prefix}${ts}${rand}`;
}

/**
 * Builds the happy-path Smart TV / Desktop Non-Dialog signup request payload.
 */
export function buildNonDialogSignupPayload(overrides?: Partial<ViuSignupRequest>): {
  traceId: string;
  payload: ViuSignupRequest;
} {
  const mobileNumber =
    overrides?.mobileNumber ?? env.testData.mobileNumber ?? generateNonDialogMsisdn();
  const traceId = env.testData.traceId ?? generateTraceId();
  const deviceUid =
    overrides?.deviceUid ?? env.testData.payload.deviceUid ?? generateDeviceUid();

  const payload: ViuSignupRequest = {
    mobileNumber,
    otpMobileNumber: env.testData.payload.otpMobileNumber,
    deviceType: env.testData.payload.deviceType,
    dtvAccount: env.testData.payload.dtvAccount,
    dtvChargeTax: env.testData.payload.dtvChargeTax,
    dtvChargeNoTax: env.testData.payload.dtvChargeNoTax,
    paidMode: env.testData.payload.paidMode,
    productUid: env.testData.payload.productUid,
    priceOptionUid: env.testData.payload.priceOptionUid,
    crmProductId: env.testData.payload.crmProductId,
    renewalPriceTax: env.testData.payload.renewalPriceTax,
    renewalPrice: env.testData.payload.renewalPrice,
    purchaseDuration: env.testData.payload.purchaseDuration,
    deviceOs: env.testData.payload.deviceOs,
    deviceClass: env.testData.payload.deviceClass,
    deviceUid,
    regAction: env.testData.payload.regAction,
    ...overrides,
  };

  return { traceId, payload };
}
