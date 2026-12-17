export interface ViuSignupRequest {
  mobileNumber: string;
  otpMobileNumber: string;
  deviceType: string;
  dtvAccount: string;
  dtvChargeTax: number;
  dtvChargeNoTax: number;
  paidMode: string;
  productUid: string;
  priceOptionUid: string;
  crmProductId: string;
  renewalPriceTax: number;
  renewalPrice: number;
  purchaseDuration: string;
  deviceOs: string;
  deviceClass: string;
  deviceUid: string;
  regAction: string;
}

export interface ViuSignupApiResponse {
  status?: string | number;
  code?: string | number;
  responseCode?: string | number;
  resultCode?: string | number;
  statusCode?: string | number;
  message?: string;
  description?: string;
  statusDescription?: string;
  traceId?: string;
  orderId?: string;
  data?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface ViuSignupCallResult {
  url: string;
  method: 'POST';
  traceId: string;
  vendor: string;
  httpStatus: number;
  httpStatusText: string;
  durationMs: number;
  requestHeaders: Record<string, string>;
  requestBody: ViuSignupRequest;
  responseHeaders: Record<string, string>;
  responseBody: ViuSignupApiResponse | null;
  rawResponseText: string;
}

/**
 * Exact Oracle schema for OTT_CUSTOMER (43 columns).
 */
export interface OttCustomerRow {
  AUTO_DISSOCIATE_DATE: Date | string | null;
  CREARED_DATE: Date | string | null;
  CREATED_BY_ORDER_ID: string | null;
  CREATED_USER: string | null;
  DEVICE_CLASS: string | null;
  DEVICE_OS: string | null;
  DEVICE_TYPE: string | null;
  DEVICE_UID: string | null;
  DISSOCIATED_DATE: Date | string | null;
  DISSOCIATED_USER: string | null;
  DISSOCIATE_REQUESTD_USER: string | null;
  DISSOCIATE_REQUESTED_CHANNEL: string | null;
  DISSOCIATE_REQUESTED_DATE: Date | string | null;
  DISSOCIATE_STATUS: string | null;
  DISSOCIATE_STATUS_DESCRIPTION: string | null;
  DTV_ACCOUNT: string | null;
  DTV_CONNECTION_ID: number | null;
  DTV_PACKAGE: string | null;
  GROUP_ID: number | null;
  INSERTED_USER: string | null;
  IS_WEB_USER: number;
  LAST_CRM_ORDER_ID: string | null;
  LAST_PROVISIONING_REMARKS: string | null;
  LAST_UPDATED_DATE: Date | string | null;
  LAST_UPDATED_USER: string | null;
  LATEST_TRACE_ID: string | null;
  OTP_VERIFIED_NUMBER: string | null;
  OTT_CX_RECORD_SERIAL_NO: number;
  OTT_INTEGRATION_STATUS: string | null;
  PENDING_STATUS: string | null;
  REF_ACCOUNT: string;
  REF_ACCOUNT_CONTRACT_ID: number | null;
  REGION: string | null;
  REQUESTED_CHANNEL: string;
  STATUS: string | null;
  SUBSCRIPTION_CHARGED_CRDR_STORED_REFERENCE: string | null;
  TAG_OTT: string;
  TRACE_ID: string | null;
  UPDATED_BY_ORDER_ID: string | null;
  UPDATED_DATE: Date | string | null;
  UPDATED_USER: string | null;
  USER_ID: string;
  VIU_EMAIL_ID: string | null;
  [key: string]: unknown;
}

/**
 * Exact Oracle schema for OTT_SUBSCRIPTIONS (31 columns).
 */
export interface OttSubscriptionRow {
  AUTO_DISCON_DATE: Date | string | null;
  CG_RETRY_COUNT: number;
  CREATED_BY_ORDER_ID: string | null;
  CRM_PRODUCT_ID: string;
  DEVICE_TYPE: string | null;
  INCEPTION_PACKAGE: string;
  INSERTED_DATE: Date | string;
  INSERTED_USER: string;
  LAST_CRM_ORDER_ID: string | null;
  LAST_PROVISIONING_REMARKS: string | null;
  LAST_SUB_RENEWAL_REMARKS: string | null;
  LAST_SUB_RENEWED_DATE: Date | string | null;
  LAST_TRACE_ID: string | null;
  MOBILE_NO: string | null;
  NEXT_SUBSCRIPTION_RENEWAL_DATE: Date | string | null;
  OTT_CX_RECORD_SERIAL_NO: number;
  OTT_PRODUCT_ID: string;
  OTT_SUBS_RECORD_SERIAL_NO: number;
  PAYMENT_METHOD: string | null;
  PENDING_STATUS: string | null;
  PGW_TRANSACTION_ID: string | null;
  PRICE_OPTION: string | null;
  PRICE_WITHOUT_TAX: number | null;
  PRICE_WITH_TAX: number | null;
  RENEWAL_ABANDONED: string;
  REQUESTED_CHANNEL: string;
  START_DATE: Date | string;
  STATUS: string;
  UNSUB_DEVICE_TYPE: string | null;
  UPDATED_DATE: Date | string | null;
  UPDATED_USER: string | null;
  [key: string]: unknown;
}
