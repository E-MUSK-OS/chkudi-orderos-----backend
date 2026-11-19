import { describe, it } from "node:test";
import assert from "node:assert/strict";

// 1. Common modules
import { encryptToken, decryptToken, generateOAuthState, verifyOAuthState } from "../src/modules/amazon/common/crypto.js";
import { redactSensitive } from "../src/modules/amazon/common/logger.js";
import {
  SP_API_REGIONS,
  MARKETPLACE_IDS,
  AMAZON_TO_ORDEROS_STATUS_MAP,
  LWA_TOKEN_URL,
} from "../src/modules/amazon/common/constants.js";

// 2. Services
import { generateAmazonAuthUrl } from "../src/modules/amazon/auth/amazonAuth.service.js";
import { normalizeAmazonError } from "../src/modules/amazon/client/spApiClient.js";
import { processAmazonWebhookNotification } from "../src/modules/amazon/notifications/amazonNotifications.service.js";

describe("Amazon SP-API Backend Test Suite", () => {
  // Test 1 & 2: Token Encryption & Decryption
  describe("Security & Crypto: AES-256-GCM", () => {
    it("should encrypt and successfully decrypt an LWA refresh token", () => {
      const originalToken = "Atzr|IwEBIExampleRefreshToken1234567890abcdef";
      const encrypted = encryptToken(originalToken);

      assert.ok(encrypted);
      assert.notEqual(encrypted, originalToken);

      const decrypted = decryptToken(encrypted);
      assert.equal(decrypted, originalToken);
    });

    it("should return null when encrypting or decrypting null/undefined", () => {
      assert.equal(encryptToken(null), null);
      assert.equal(decryptToken(null), null);
    });

    it("should fail decryption on corrupted payload", () => {
      assert.throws(() => {
        decryptToken("InvalidShortBuffer");
      });
    });
  });

  // Test 3 & 4: OAuth State Generation & CSRF Validation
  describe("OAuth State Management & CSRF Prevention", () => {
    it("should generate a valid signed OAuth state token", () => {
      const state = generateOAuthState({
        userId: "user_12345",
        marketplaceAccountId: "acc_67890",
        region: "EU",
      });

      assert.ok(typeof state === "string");
      assert.ok(state.includes("."));

      const decoded = verifyOAuthState(state);
      assert.equal(decoded.userId, "user_12345");
      assert.equal(decoded.marketplaceAccountId, "acc_67890");
      assert.equal(decoded.region, "EU");
      assert.ok(decoded.exp > Date.now());
      assert.ok(decoded.nonce);
    });

    it("should reject tampered OAuth state tokens", () => {
      const state = generateOAuthState({ userId: "user_legit" });
      const [payload, sig] = state.split(".");
      const tamperedState = `${payload}TAMPERED.${sig}`;

      assert.throws(() => {
        verifyOAuthState(tamperedState);
      });
    });
  });

  // Test 5: Authorization URL Generation
  describe("OAuth Authorization URL Generation", () => {
    it("should generate proper Amazon Seller Central consent URL", () => {
      process.env.AMAZON_SP_API_APP_ID = "amzn1.sp.solution.test-app-id";

      const authData = generateAmazonAuthUrl({
        userId: "user_test",
        region: "EU",
      });

      assert.ok(authData.url.startsWith("https://sellercentral.amazon.in/apps/authorize/consent"));
      assert.ok(authData.url.includes("application_id=amzn1.sp.solution.test-app-id"));
      assert.ok(authData.url.includes("state="));
      assert.equal(authData.region, "EU");
    });

    it("should support North America regional host", () => {
      process.env.AMAZON_SP_API_APP_ID = "amzn1.sp.solution.test-app-id";

      const authData = generateAmazonAuthUrl({
        userId: "user_na",
        region: "NA",
      });

      assert.ok(authData.url.startsWith("https://sellercentral.amazon.com/apps/authorize/consent"));
    });
  });

  // Test 6: Sensitive Data Redaction
  describe("Logging Security: Redacting Sensitive Keys", () => {
    it("should mask refresh tokens, client secrets, and access tokens", () => {
      const sensitiveObj = {
        userId: "user_1",
        refresh_token: "secret_refresh_token_123",
        access_token: "secret_access_token_456",
        client_secret: "super_secret",
        normalData: "hello world",
      };

      const redacted = redactSensitive(sensitiveObj);
      assert.equal(redacted.userId, "user_1");
      assert.equal(redacted.normalData, "hello world");
      assert.equal(redacted.refresh_token, "[REDACTED]");
      assert.equal(redacted.access_token, "[REDACTED]");
      assert.equal(redacted.client_secret, "[REDACTED]");
    });
  });

  // Test 7: Status Mapping
  describe("Order Status Mapping", () => {
    it("should map Amazon order statuses into OrderOS enums correctly", () => {
      assert.deepEqual(AMAZON_TO_ORDEROS_STATUS_MAP.Pending, {
        status: "PENDING",
        paymentStatus: "PENDING",
      });
      assert.deepEqual(AMAZON_TO_ORDEROS_STATUS_MAP.Unshipped, {
        status: "PROCESSING",
        paymentStatus: "PAID",
      });
      assert.deepEqual(AMAZON_TO_ORDEROS_STATUS_MAP.Shipped, {
        status: "SHIPPED",
        paymentStatus: "PAID",
      });
      assert.deepEqual(AMAZON_TO_ORDEROS_STATUS_MAP.Canceled, {
        status: "CANCELLED",
        paymentStatus: "REFUNDED",
      });
    });
  });

  // Test 8: Error Normalization
  describe("SP-API Error Normalization", () => {
    it("should extract code and message from Amazon API error responses", () => {
      const mockAxiosError = {
        response: {
          status: 400,
          data: {
            errors: [
              {
                code: "InvalidInput",
                message: "The input provided was invalid.",
                details: "marketplaceIds parameter is required",
              },
            ],
          },
        },
      };

      const normalized = normalizeAmazonError(mockAxiosError, "[GetOrders]");
      assert.ok(normalized instanceof Error);
      assert.equal(normalized.status, 400);
      assert.ok(normalized.message.includes("InvalidInput"));
      assert.ok(normalized.message.includes("The input provided was invalid."));
    });
  });

  // Test 9: Webhook / SNS Subscription Confirmation
  describe("Notifications & Webhooks", () => {
    it("should recognize SNS SubscriptionConfirmation and confirm", async () => {
      let visitedUrl = null;
      const fakeSubscribeUrl = "https://sns.eu-west-1.amazonaws.com/?Action=ConfirmSubscription&Fake=1";

      const originalGet = (await import("axios")).default.get;
      (await import("axios")).default.get = async (url) => {
        visitedUrl = url;
        return { status: 200 };
      };

      try {
        const result = await processAmazonWebhookNotification({
          Type: "SubscriptionConfirmation",
          SubscribeURL: fakeSubscribeUrl,
        });

        assert.equal(result.status, "CONFIRMED");
        assert.equal(visitedUrl, fakeSubscribeUrl);
      } finally {
        (await import("axios")).default.get = originalGet;
      }
    });
  });

  // Test 10: Marketplace Constants
  describe("Regional & Marketplace Mappings", () => {
    it("should have correct India marketplace ID and currency", () => {
      const inConfig = MARKETPLACE_IDS.IN;
      assert.equal(inConfig.id, "A21TJRUUN4KGV");
      assert.equal(inConfig.currency, "INR");
      assert.equal(inConfig.domain, "amazon.in");
    });

    it("should have correct US marketplace ID and currency", () => {
      const usConfig = MARKETPLACE_IDS.US;
      assert.equal(usConfig.id, "ATVPDKIKX0DER");
      assert.equal(usConfig.currency, "USD");
      assert.equal(usConfig.domain, "amazon.com");
    });
  });
});
