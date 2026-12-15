import test from "node:test";
import assert from "node:assert/strict";
import { OtpPurpose } from "@prisma/client";
import { login, verifyLoginOtp, resendLoginOtp } from "../../src/controllers/auth.controller.js";
import { loginSchema, verifyLoginOtpSchema, resendLoginOtpSchema } from "../../src/validations/auth.validation.js";

test("generated Prisma client supports the login OTP purpose", () => {
  assert.equal(OtpPurpose.LOGIN_VERIFICATION, "LOGIN_VERIFICATION", "Run npm run prisma:generate");
});

test("login, verification and resend keep internal errors private", async t => {
  for (const [handler, schema] of [[login, loginSchema], [verifyLoginOtp, verifyLoginOtpSchema], [resendLoginOtp, resendLoginOtpSchema]]) {
    const res = { status(code) { this.code = code; return this; }, json(data) { return data; } };
    const stub = t.mock.method(schema, "parse", () => { throw new Error("Invalid prisma.emailOtp.count invocation with private data"); });
    const response = await handler({ body: {} }, res);
    assert.equal(res.code, 500);
    assert.equal(response.success, false);
    assert.doesNotMatch(response.message, /prisma|private data/i);
    stub.mock.restore();
    await handler({ body: {} }, res);
    assert.equal(res.code, 400);
  }
});
