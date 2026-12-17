import { APIRequestContext } from '@playwright/test';
import { env } from '../config/env';
import {
  ViuSignupApiResponse,
  ViuSignupCallResult,
  ViuSignupRequest,
} from '../types/signup.types';

export class ViuSignupClient {
  constructor(private readonly request: APIRequestContext) {}

  buildSignupUrl(traceId: string, vendor = env.api.vendor): string {
    return `${env.api.baseUrl}/${encodeURIComponent(traceId)}/${encodeURIComponent(vendor)}`;
  }

  async postSignup(
    traceId: string,
    payload: ViuSignupRequest,
    options?: {
      vendor?: string;
      bearerToken?: string;
      extraHeaders?: Record<string, string>;
    }
  ): Promise<ViuSignupCallResult> {
    const vendor = options?.vendor ?? env.api.vendor;
    const token = options?.bearerToken ?? env.api.bearerToken;

    if (!token || token === 'YOUR_BEARER_TOKEN_HERE') {
      throw new Error(
        'API_BEARER_TOKEN is missing or still set to placeholder in .env. Please set a valid Bearer token.'
      );
    }

    const url = this.buildSignupUrl(traceId, vendor);
    const requestHeaders: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...options?.extraHeaders,
    };

    const start = Date.now();
    const response = await this.request.post(url, {
      headers: requestHeaders,
      data: payload,
      timeout: env.api.timeoutMs,
    });
    const durationMs = Date.now() - start;

    const rawResponseText = await response.text();
    let responseBody: ViuSignupApiResponse | null = null;
    try {
      responseBody = rawResponseText ? (JSON.parse(rawResponseText) as ViuSignupApiResponse) : null;
    } catch {
      responseBody = null;
    }

    return {
      url,
      method: 'POST',
      traceId,
      vendor,
      httpStatus: response.status(),
      httpStatusText: response.statusText(),
      durationMs,
      requestHeaders,
      requestBody: payload,
      responseHeaders: response.headers(),
      responseBody,
      rawResponseText,
    };
  }
}

/**
 * Extracts the Dialog MIFE business status/result code from common response shapes.
 */
export function extractApiResponseCode(body: ViuSignupApiResponse | null): string | undefined {
  if (!body || typeof body !== 'object') return undefined;

  const candidates = [
    body.code,
    body.responseCode,
    body.resultCode,
    body.statusCode,
    body.status,
    body.data && typeof body.data === 'object'
      ? (body.data as Record<string, unknown>).code ??
        (body.data as Record<string, unknown>).responseCode ??
        (body.data as Record<string, unknown>).status
      : undefined,
  ];

  for (const candidate of candidates) {
    if (candidate !== undefined && candidate !== null && String(candidate).trim() !== '') {
      return String(candidate).trim();
    }
  }
  return undefined;
}
