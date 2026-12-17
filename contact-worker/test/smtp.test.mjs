import assert from "node:assert/strict";
import test from "node:test";
import { SmtpError, sendGmailMessage } from "../src/smtp.js";
import { createFakeSmtpServer, parseMimeMessage } from "./fake-smtp.mjs";

const USER = "nsongkien@gmail.com";
const PASSWORD = "abcdefghijklmnop";
const TO = "ada@example.com";
const SUBJECT = "nskien.com";
const TEXT = "Hi Ada,\n\nJust reply to this email.\n\n— Kien\nhttps://nskien.com";

function baseArgs(connectFn, overrides = {}) {
  return {
    connectFn,
    user: USER,
    password: PASSWORD,
    to: TO,
    subject: SUBJECT,
    text: TEXT,
    ...overrides,
  };
}

test("sends a message to Gmail over implicit TLS with AUTH LOGIN", async () => {
  const server = createFakeSmtpServer({ user: USER, password: PASSWORD });

  const result = await sendGmailMessage(baseArgs(server.connectFn));

  assert.deepEqual(result, { accepted: true });
  assert.deepEqual(server.state.connectArgs, {
    address: { hostname: "smtp.gmail.com", port: 465 },
    options: { secureTransport: "on" },
  });
  assert.equal(server.state.ehlo, "EHLO nskien.com");
  assert.deepEqual(server.state.auth, { username: USER, password: PASSWORD });
  assert.equal(server.state.mailFrom, USER);
  assert.deepEqual(server.state.rcptTo, [TO]);
  assert.equal(server.state.quit, true);
  assert.equal(server.state.closed, true);

  const message = parseMimeMessage(server.state.dataRaw);
  assert.equal(message.headers.from, "Kien Nguyen <nsongkien@gmail.com>");
  assert.equal(message.headers.to, "<ada@example.com>");
  assert.equal(message.headers["reply-to"], "nsongkien@gmail.com");
  assert.equal(message.headers.subject, "nskien.com");
  assert.equal(message.headers["mime-version"], "1.0");
  assert.equal(message.headers["content-type"], "text/plain; charset=UTF-8");
  assert.equal(message.headers["content-transfer-encoding"], "base64");
  assert.match(message.headers.date, /^\w{3}, \d{2} \w{3} \d{4} \d{2}:\d{2}:\d{2} \+0000$/);
  assert.match(message.headers["message-id"], /^<[0-9a-f-]{36}@nskien\.com>$/);
  assert.equal(message.body, TEXT.replace(/\n/g, "\r\n"));

  for (const line of message.rawBody.split("\r\n")) {
    assert.ok(line.length <= 76, `base64 line too long: ${line.length}`);
  }
});

test("handles fragmented server responses", async () => {
  const server = createFakeSmtpServer({ user: USER, password: PASSWORD, chunkSize: 5 });
  const result = await sendGmailMessage(baseArgs(server.connectFn));
  assert.deepEqual(result, { accepted: true });
  assert.equal(server.state.rcptTo[0], TO);
});

test("encodes non-ASCII names and text as UTF-8 base64", async () => {
  const server = createFakeSmtpServer({ user: USER, password: PASSWORD });
  const text = "Chào Nguyễn Văn Ánh,\n\nReply to me — I read every email.";
  await sendGmailMessage(baseArgs(server.connectFn, { text }));
  const message = parseMimeMessage(server.state.dataRaw);
  assert.equal(message.body, text.replace(/\n/g, "\r\n"));
});

test("rejects with SmtpError 535 when Gmail refuses the app password", async () => {
  const server = createFakeSmtpServer({ user: USER, password: PASSWORD });

  await assert.rejects(
    sendGmailMessage(baseArgs(server.connectFn, { password: "wrong-password" })),
    (error) => {
      assert.ok(error instanceof SmtpError);
      assert.equal(error.code, 535);
      assert.match(error.message, /AUTH password failed/);
      assert.equal(error.message.includes("wrong-password"), false);
      return true;
    },
  );

  assert.equal(server.state.dataRaw, null);
  assert.equal(server.state.quit, false);
  assert.equal(server.state.closed, true);
});

test("times out when the SMTP server never responds", async () => {
  const never = new ReadableStream({});
  const socket = {
    readable: never,
    writable: new WritableStream({ write() {} }),
    close() {
      return Promise.resolve();
    },
  };

  await assert.rejects(
    sendGmailMessage(baseArgs(() => socket, { timeoutMs: 40 })),
    (error) => {
      assert.ok(error instanceof SmtpError);
      assert.match(error.message, /timed out/);
      return true;
    },
  );
});

test("requires a connect function", async () => {
  await assert.rejects(
    sendGmailMessage(baseArgs(undefined)),
    /connectFn is required/,
  );
});
