import assert from "node:assert/strict";
import test from "node:test";

process.env.EMAIL_PROVIDER = "resend";
process.env.RESEND_API_KEY = "test-resend-key";

const { sendVerificationEmail } = await import("../src/lib/emailService.js");

test("resend adapter posts to the Resend API with the expected shape and defaults from to the sandbox domain", async () => {
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    calls.push({ url, options });
    return new Response("{}", { status: 200 });
  };
  try {
    await sendVerificationEmail({ to: "customer@example.com", verifyUrl: "https://app.example/verify?token=abc" });
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://api.resend.com/emails");
  assert.equal(calls[0].options.method, "POST");
  assert.equal(calls[0].options.headers.Authorization, "Bearer test-resend-key");
  const body = JSON.parse(calls[0].options.body);
  assert.deepEqual(body.to, ["customer@example.com"]);
  assert.equal(body.from, "onboarding@resend.dev");
  assert.equal(body.subject, "Verify your email");
  assert.match(body.text, /https:\/\/app\.example\/verify\?token=abc/);
});

test("resend adapter uses RESEND_FROM_EMAIL when a verified domain is configured", async () => {
  process.env.RESEND_FROM_EMAIL = "no-reply@showroom.example";
  const calls = [];
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    calls.push(options);
    return new Response("{}", { status: 200 });
  };
  try {
    await sendVerificationEmail({ to: "customer@example.com", verifyUrl: "https://app.example/verify" });
  } finally {
    globalThis.fetch = originalFetch;
    delete process.env.RESEND_FROM_EMAIL;
  }

  const body = JSON.parse(calls[0].body);
  assert.equal(body.from, "no-reply@showroom.example");
});

test("resend adapter throws a truncated, key-free error when the API call fails", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("x".repeat(1000), { status: 422 });
  try {
    await assert.rejects(
      sendVerificationEmail({ to: "customer@example.com", verifyUrl: "https://app.example/verify" }),
      (error) => {
        assert.match(error.message, /Resend API request failed \(422\)/);
        assert.ok(error.message.length < 400);
        assert.ok(!error.message.includes("test-resend-key"));
        return true;
      },
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("resend adapter requires RESEND_API_KEY", async () => {
  const original = process.env.RESEND_API_KEY;
  delete process.env.RESEND_API_KEY;
  try {
    await assert.rejects(
      sendVerificationEmail({ to: "customer@example.com", verifyUrl: "https://app.example/verify" }),
      /RESEND_API_KEY is required/,
    );
  } finally {
    process.env.RESEND_API_KEY = original;
  }
});
