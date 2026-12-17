import { expect, test } from '@playwright/test';
import { extractApiResponseCode, ViuSignupClient } from '../src/api/viuSignupClient';
import { env } from '../src/config/env';
import {
  extractCallbackSummary,
  extractClmOrderId,
  extractPsoPackageCodes,
  extractPsoParamsMap,
  MongoDoc,
  waitForClmOrder,
  waitForFulfilmentOrder,
  waitForProvisioningRequest,
  waitForPsoCallback,
} from '../src/db/clmRepository';
import { closeMongoClient, initMongoClient } from '../src/db/mongoClient';
import { closeOraclePool, initOraclePool } from '../src/db/oracleClient';
import {
  countOttCustomersByMsisdn,
  countOttSubscriptionsByCustomerSerial,
  isNormalizedStatusIn,
  waitForOttCustomerCreated,
  waitForOttCustomerProvisioned,
  waitForOttSubscriptionCreated,
  waitForOttSubscriptionProvisioned,
  waitForWelcomeSmsQueued,
} from '../src/db/ottRepository';
import { attachJson, redactHeaders, TimingTracker } from '../src/helpers/attachments';
import { buildNonDialogSignupPayload, generateTraceId } from '../src/helpers/testData';
import { OttCustomerRow, OttSubscriptionRow, ViuSignupCallResult } from '../src/types/signup.types';

test.describe('@signup Non-Dialog local signup, end to end', () => {
  test.beforeAll(async () => {
    if (env.oracle.enabled) {
      await initOraclePool();
    }
    if (env.mongo.enabled) {
      await initMongoClient();
    }
  });

  test.afterAll(async () => {
    await Promise.allSettled([closeOraclePool(), closeMongoClient()]);
  });

  test('TC-SGN-E2E-01 signup provisions a non-Dialog customer @signup', async ({
    request,
  }, testInfo) => {
    const timings = new TimingTracker();
    const client = new ViuSignupClient(request);
    const { traceId, payload } = buildNonDialogSignupPayload();

    testInfo.annotations.push(
      { type: 'msisdn', description: payload.mobileNumber },
      { type: 'traceId', description: traceId }
    );

    let signupResult!: ViuSignupCallResult;
    let initialCustomer!: OttCustomerRow;
    let initialSubscription!: OttSubscriptionRow;
    let clmOrderDoc: MongoDoc | undefined;
    let clmOrderId: string | undefined;
    let fulfilmentOrderDoc: MongoDoc | undefined;
    let provisioningRequestDoc: MongoDoc | undefined;
    let callbackDoc: MongoDoc | undefined;
    let finalCustomer!: OttCustomerRow;
    let finalSubscription!: OttSubscriptionRow;
    let hasProvisioningResultAnnotation = false;

    try {
      // =========================================================================
      // Step 1: POST Signup API
      // =========================================================================
      await test.step(
        `1. POST signup is accepted (code ${env.api.expectedSuccessCode})`,
        async () => {
          signupResult = await timings.measure('1-post-signup', () =>
            client.postSignup(traceId, payload)
          );

          await attachJson(testInfo, '1-request', {
            method: signupResult.method,
            url: signupResult.url,
            headers: redactHeaders(signupResult.requestHeaders),
            body: signupResult.requestBody,
          });

          await attachJson(testInfo, '1-response', {
            httpStatus: signupResult.httpStatus,
            httpStatusText: signupResult.httpStatusText,
            durationMs: signupResult.durationMs,
            headers: signupResult.responseHeaders,
            body: signupResult.responseBody ?? signupResult.rawResponseText,
          });

          expect(
            signupResult.httpStatus,
            `Expected HTTP 200 from signup API, got ${signupResult.httpStatus}: ${signupResult.rawResponseText}`
          ).toBe(200);

          expect(
            signupResult.responseBody,
            `Expected JSON response body, got raw text: ${signupResult.rawResponseText}`
          ).not.toBeNull();

          const apiCode = extractApiResponseCode(signupResult.responseBody);
          if (env.api.expectedSuccessCode) {
            expect(
              apiCode,
              `Expected API response code "${env.api.expectedSuccessCode}", got "${apiCode}". Full body: ${JSON.stringify(
                signupResult.responseBody
              )}`
            ).toBe(env.api.expectedSuccessCode);
          }
        }
      );

      if (!env.oracle.enabled) {
        testInfo.annotations.push({
          type: 'dbVerification',
          description: 'Skipped because DB_VERIFY_ENABLED=false',
        });
        return;
      }

      // =========================================================================
      // Step 2.1: Verify OTT_CUSTOMER initial row
      // =========================================================================
      await test.step('2.1 OTT_CUSTOMER row created with the expected initial state', async () => {
        initialCustomer = await timings.measure('2.1-ott_customer', () =>
          waitForOttCustomerCreated({
            mobileNumber: payload.mobileNumber,
            traceId,
          })
        );

        await attachJson(testInfo, '2.1-ott_customer', initialCustomer);

        expect(initialCustomer.OTT_CX_RECORD_SERIAL_NO).toBeTruthy();
        expect(initialCustomer.REF_ACCOUNT).toBe(payload.mobileNumber);
        expect(initialCustomer.USER_ID).toBe(payload.mobileNumber);
        expect(initialCustomer.TAG_OTT).toBeTruthy();
        expect(initialCustomer.REQUESTED_CHANNEL).toBeTruthy();

        expect([initialCustomer.TRACE_ID, initialCustomer.LATEST_TRACE_ID]).toContain(traceId);

        // Non-Dialog signup must not have a Dialog mobile contract or DTV account linked
        expect(
          initialCustomer.REF_ACCOUNT_CONTRACT_ID,
          'Non-Dialog MSISDN must have null REF_ACCOUNT_CONTRACT_ID'
        ).toBeNull();
        expect(
          initialCustomer.DTV_ACCOUNT,
          'Non-Dialog signup without DTV account must have null DTV_ACCOUNT'
        ).toBeNull();

        // Device metadata from request payload
        expect(initialCustomer.DEVICE_TYPE).toBe(payload.deviceType);
        expect(initialCustomer.DEVICE_OS).toBe(payload.deviceOs);
        expect(initialCustomer.DEVICE_CLASS).toBe(payload.deviceClass);
        expect(initialCustomer.DEVICE_UID).toBe(payload.deviceUid);

        if (initialCustomer.STATUS) {
          expect(
            isNormalizedStatusIn(initialCustomer.STATUS, env.verification.customerInitialStatuses),
            `Unexpected initial OTT_CUSTOMER.STATUS="${initialCustomer.STATUS}". Allowed: ${env.verification.customerInitialStatuses.join(', ')}`
          ).toBe(true);
        }

        if (env.verification.expectedRequestedChannel) {
          expect(initialCustomer.REQUESTED_CHANNEL).toBe(env.verification.expectedRequestedChannel);
        }
        if (env.verification.expectedCustomerRegion && initialCustomer.REGION) {
          expect(initialCustomer.REGION).toBe(env.verification.expectedCustomerRegion);
        }
        if (env.verification.expectedTagOtt) {
          expect(initialCustomer.TAG_OTT).toBe(env.verification.expectedTagOtt);
        }
      });

      // =========================================================================
      // Step 2.2: Verify OTT_SUBSCRIPTIONS initial row (free non-Dialog package)
      // =========================================================================
      await test.step(
        '2.2 OTT_SUBSCRIPTIONS row created on the free non-Dialog package',
        async () => {
          initialSubscription = await timings.measure('2.2-ott_subscriptions', () =>
            waitForOttSubscriptionCreated(initialCustomer.OTT_CX_RECORD_SERIAL_NO)
          );

          await attachJson(testInfo, '2.2-ott_subscriptions', initialSubscription);

          expect(initialSubscription.OTT_SUBS_RECORD_SERIAL_NO).toBeTruthy();
          expect(initialSubscription.OTT_CX_RECORD_SERIAL_NO).toBe(
            initialCustomer.OTT_CX_RECORD_SERIAL_NO
          );

          if (initialSubscription.MOBILE_NO) {
            expect(initialSubscription.MOBILE_NO).toBe(payload.mobileNumber);
          }

          expect(initialSubscription.OTT_PRODUCT_ID).toBeTruthy();
          expect(initialSubscription.CRM_PRODUCT_ID).toBeTruthy();
          expect(initialSubscription.REQUESTED_CHANNEL).toBeTruthy();
          expect(initialSubscription.INCEPTION_PACKAGE).toBeTruthy();
          expect(initialSubscription.START_DATE).toBeTruthy();

          if (initialSubscription.DEVICE_TYPE) {
            expect(initialSubscription.DEVICE_TYPE).toBe(payload.deviceType);
          }

          expect(
            isNormalizedStatusIn(
              initialSubscription.STATUS,
              env.verification.subscriptionInitialStatuses
            ),
            `Unexpected initial OTT_SUBSCRIPTIONS.STATUS="${initialSubscription.STATUS}". Allowed: ${env.verification.subscriptionInitialStatuses.join(', ')}`
          ).toBe(true);

          expect(
            initialSubscription.PRICE_WITH_TAX ?? 0,
            'Free non-Dialog package must have 0 or null PRICE_WITH_TAX'
          ).toBe(0);
          expect(
            initialSubscription.PRICE_WITHOUT_TAX ?? 0,
            'Free non-Dialog package must have 0 or null PRICE_WITHOUT_TAX'
          ).toBe(0);

          if (env.verification.expectedFreeOttProductId) {
            expect(initialSubscription.OTT_PRODUCT_ID).toBe(
              env.verification.expectedFreeOttProductId
            );
          }
          if (env.verification.expectedFreeCrmProductId) {
            expect(initialSubscription.CRM_PRODUCT_ID).toBe(
              env.verification.expectedFreeCrmProductId
            );
          }
        }
      );

      // =========================================================================
      // Step 2.3: Verify no payment-gateway artefacts were created
      // =========================================================================
      await test.step('2.3 no payment-gateway artefacts were created', async () => {
        await timings.measure('2.3-no-pgw', async () => {
          await test.step('a zero-price freebie must never touch the card rail', async () => {
            expect(
              initialSubscription.PGW_TRANSACTION_ID,
              'Zero-price signup must not have a PGW_TRANSACTION_ID'
            ).toBeNull();
            expect(
              initialSubscription.PAYMENT_METHOD,
              'Zero-price freebie signup must not record a card PAYMENT_METHOD'
            ).toBeNull();
            expect(
              initialCustomer.SUBSCRIPTION_CHARGED_CRDR_STORED_REFERENCE,
              'Zero-price signup must not store a Genie CR/DR card reference'
            ).toBeNull();
          });
        });
      });

      // =========================================================================
      // Steps 3.1 - 3.3: MongoDB CLM Order, Fulfilment, PSO Request & Callback
      // =========================================================================
      if (env.mongo.enabled) {
        await test.step('3.1 CLM order document is created', async () => {
          clmOrderDoc = await timings.measure('3.1-viuCLMOrder', () =>
            waitForClmOrder({
              traceId,
              mobileNumber: payload.mobileNumber,
            })
          );
          clmOrderId = extractClmOrderId(clmOrderDoc);

          await attachJson(testInfo, '3.1-viuCLMOrder', clmOrderDoc);

          expect(clmOrderDoc).toBeTruthy();
          expect(clmOrderId, 'viuCLMOrder must contain an orderId').toBeTruthy();
          if (clmOrderDoc.orderType) {
            expect(clmOrderDoc.orderType).toBe('CREATE_VIU');
          }
        });

        await test.step('3.2 fulfilment order + PSO request are persisted', async () => {
          fulfilmentOrderDoc = await timings.measure('3.2-ViuCLMFulfilmentOrder', () =>
            waitForFulfilmentOrder({
              traceId,
              clmOrderId,
              mobileNumber: payload.mobileNumber,
            })
          );
          await attachJson(testInfo, '3.2-ViuCLMFulfilmentOrder', fulfilmentOrderDoc);

          const fulfilmentOrderId =
            fulfilmentOrderDoc.fulfilmentOrderId !== undefined
              ? String(fulfilmentOrderDoc.fulfilmentOrderId)
              : fulfilmentOrderDoc._id !== undefined
                ? String(fulfilmentOrderDoc._id)
                : undefined;

          provisioningRequestDoc = await timings.measure('3.2-provisioningRequest', () =>
            waitForProvisioningRequest({
              traceId,
              clmOrderId,
              fulfilmentOrderId,
              mobileNumber: payload.mobileNumber,
            })
          );
          await attachJson(testInfo, '3.2-provisioningRequest', provisioningRequestDoc);

          expect(fulfilmentOrderDoc).toBeTruthy();
          expect(provisioningRequestDoc).toBeTruthy();
        });

        await test.step(
          '3.2b PSO request matches the 1.501 CREATE_VIU contract as implemented',
          async () => {
            await timings.measure('3.2b-pso-contract', async () => {
              expect(provisioningRequestDoc).toBeDefined();
              const doc = provisioningRequestDoc!;
              const params = extractPsoParamsMap(doc);
              const packageCodes = extractPsoPackageCodes(doc);

              const psoReq = (doc.provisioningRequest ?? {}) as Record<string, unknown>;
              const psoCommon = (psoReq.common ?? {}) as Record<string, unknown>;
              const psoCustomer = (psoReq.customer ?? {}) as Record<string, unknown>;
              const psoResp = (doc.provisioningResponse ?? {}) as Record<string, unknown>;
              const psoRespResult = (psoResp.result ?? {}) as Record<string, unknown>;

              // Common & Customer contract
              expect(psoCommon.subsidiary).toBe('DTV');
              expect(psoCommon.source).toBe('CDM_CLIENT');
              expect(psoCommon.namespace).toBe('OSS_CDM');
              if (clmOrderId) {
                expect(psoCommon.orderReference).toBe(clmOrderId);
              }
              expect(psoCustomer.paidType).toBe('PREPAID');

              // Subscription packages
              expect(packageCodes).toContain(
                env.verification.expectedFreeCrmProductId ?? 'FREEBIE_VIU'
              );

              // Service VIUAPP parameters
              expect(params.MSISDN).toBe(payload.mobileNumber);
              expect(params.CONTRACTID).toBe(payload.mobileNumber);
              expect(params.SOLUTION_TYPE).toBe('VIUAPP');
              expect(params.TAGS).toBe('NONDIALOG');
              expect(params.DEVICE_SERIAL).toBe(payload.deviceUid);
              expect(params.DEVICE_CLASS).toBe(payload.deviceClass);

              // Callback queue & synchronous PSO acceptance response
              if (typeof psoReq.callBackQueueId === 'string') {
                expect(psoReq.callBackQueueId).toContain('crmcore-viu-clm-callback');
              }
              if (psoResp.orderStatus) {
                expect(String(psoResp.orderStatus).toUpperCase()).toBe('ASSIGN');
              }
              if (psoRespResult.code !== undefined) {
                expect(String(psoRespResult.code)).toBe('2000');
              }
            });
          }
        );

        await test.step('3.3 PSO callback is received and successful', async () => {
          callbackDoc = await timings.measure('3.3-callback', () =>
            waitForPsoCallback({
              traceId,
              clmOrderId,
              mobileNumber: payload.mobileNumber,
            })
          );

          await attachJson(testInfo, '3.3-callback', callbackDoc);

          const summary = extractCallbackSummary(callbackDoc);

          if (summary.provisioningResultLabel) {
            testInfo.annotations.push({
              type: 'provisioningResult',
              description: summary.provisioningResultLabel,
            });
            hasProvisioningResultAnnotation = true;
          }
          if (summary.eventName) {
            testInfo.annotations.push({
              type: 'eventName',
              description: summary.eventName,
            });
          }

          if (summary.orderStatus) {
            expect(summary.orderStatus.toUpperCase()).toBe('SUCCESS');
          }
          if (summary.resultCode !== undefined) {
            expect(Number(summary.resultCode)).toBe(2000);
          }
        });
      }

      // =========================================================================
      // Steps 4.1 - 4.3: Provisioned Terminal States + Welcome SMS
      // =========================================================================
      if (env.verification.verifyAsyncProvisioning) {
        await test.step('4.1 OTT_CUSTOMER reaches the provisioned terminal state', async () => {
          finalCustomer = await timings.measure('4.1-ott_customer-final', () =>
            waitForOttCustomerProvisioned({
              mobileNumber: payload.mobileNumber,
              traceId,
            })
          );

          await attachJson(testInfo, '4.1-ott_customer-final', finalCustomer);

          expect(finalCustomer.OTT_CX_RECORD_SERIAL_NO).toBe(
            initialCustomer.OTT_CX_RECORD_SERIAL_NO
          );
          expect(
            isNormalizedStatusIn(finalCustomer.STATUS, env.verification.customerFinalStatuses),
            `Expected final OTT_CUSTOMER.STATUS in [${env.verification.customerFinalStatuses.join(', ')}], got "${finalCustomer.STATUS}"`
          ).toBe(true);
          expect(
            finalCustomer.PENDING_STATUS,
            'Final OTT_CUSTOMER.PENDING_STATUS should be cleared (null)'
          ).toBeNull();

          if (!hasProvisioningResultAnnotation && finalCustomer.LAST_PROVISIONING_REMARKS) {
            testInfo.annotations.push({
              type: 'provisioningResult',
              description: finalCustomer.LAST_PROVISIONING_REMARKS,
            });
            hasProvisioningResultAnnotation = true;
          }
        });

        await test.step(
          '4.2 OTT_SUBSCRIPTIONS reaches the provisioned terminal state',
          async () => {
            finalSubscription = await timings.measure('4.2-ott_subscriptions-final', () =>
              waitForOttSubscriptionProvisioned(initialCustomer.OTT_CX_RECORD_SERIAL_NO)
            );

            await attachJson(testInfo, '4.2-ott_subscriptions-final', finalSubscription);

            expect(finalSubscription.OTT_SUBS_RECORD_SERIAL_NO).toBe(
              initialSubscription.OTT_SUBS_RECORD_SERIAL_NO
            );
            expect(
              isNormalizedStatusIn(
                finalSubscription.STATUS,
                env.verification.subscriptionFinalStatuses
              ),
              `Expected final OTT_SUBSCRIPTIONS.STATUS in [${env.verification.subscriptionFinalStatuses.join(', ')}], got "${finalSubscription.STATUS}"`
            ).toBe(true);
            expect(
              finalSubscription.PENDING_STATUS,
              'Final OTT_SUBSCRIPTIONS.PENDING_STATUS should be cleared (null)'
            ).toBeNull();
          }
        );

        if (env.sms.verifyEnabled) {
          await test.step('4.3 welcome SMS row is queued', async () => {
            const smsCount = await timings.measure('4.3-welcome-sms', () =>
              waitForWelcomeSmsQueued({
                mobileNumber: payload.mobileNumber,
              })
            );
            expect(smsCount, 'Expected at least 1 queued welcome SMS row').toBeGreaterThanOrEqual(
              1
            );
          });
        }
      }

      // =========================================================================
      // Step 5: Repeat signup is rejected and writes nothing
      // =========================================================================
      if (env.verification.verifyDuplicateSignup) {
        await test.step('5. repeat signup is rejected and writes nothing', async () => {
          const customerCountBefore = await countOttCustomersByMsisdn(payload.mobileNumber);
          const subCountBefore = await countOttSubscriptionsByCustomerSerial(
            initialCustomer.OTT_CX_RECORD_SERIAL_NO
          );

          const dupTraceId = generateTraceId();
          const dupResult = await timings.measure('5-duplicate-signup', () =>
            client.postSignup(dupTraceId, payload)
          );

          await attachJson(testInfo, '5-duplicate-response', {
            traceId: dupTraceId,
            httpStatus: dupResult.httpStatus,
            durationMs: dupResult.durationMs,
            body: dupResult.responseBody ?? dupResult.rawResponseText,
          });

          const dupCode = extractApiResponseCode(dupResult.responseBody);
          expect(
            dupCode,
            `Expected repeat signup for ${payload.mobileNumber} to be rejected (not code "${env.api.expectedSuccessCode}"), got: ${JSON.stringify(
              dupResult.responseBody
            )}`
          ).not.toBe(env.api.expectedSuccessCode);

          const customerCountAfter = await countOttCustomersByMsisdn(payload.mobileNumber);
          const subCountAfter = await countOttSubscriptionsByCustomerSerial(
            initialCustomer.OTT_CX_RECORD_SERIAL_NO
          );

          expect(
            customerCountAfter,
            'Repeat signup must not insert another OTT_CUSTOMER row'
          ).toBe(customerCountBefore);
          expect(
            subCountAfter,
            'Repeat signup must not insert another OTT_SUBSCRIPTIONS row'
          ).toBe(subCountBefore);
        });
      }
    } finally {
      await attachJson(testInfo, 'timings-ms', timings.summary());
    }
  });
});
