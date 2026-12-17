import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_LIMITS,
  buildWelcomeText,
  cleanName,
  createContactApp,
  isValidEmail,
} from "../src/app.js";
import { SmtpError } from "../src/smtp.js";

const BASE_ENV = {
  GMAIL_USER: "nsongkien@gmail.com",
  GMAIL_APP_PASSWORD: "abcd efgh ijkl mnop",
};

const VALID = {
  name: "Ada Lovelace",
  email: "ada@example.com",
  lastname: "Nguyen",
  url: "",
};

function makeApp({ env = {}, failSend = null, appOptions = {}, passthroughResponse } = {}) {
  const sent = [];
  const passthroughCalls = [];
  const app = createContactApp({
    connectFn: () => {
      throw new Error("connectFn should not be called when sendMail is injected");
    },
    sendMail: async (args) => {
      sent.push(args);
      if (failSend) {
        throw failSend;
      }
      return { accepted: true };
    },
    passthrough: async (request, passthroughEnv) => {
      passthroughCalls.push({ request, env: passthroughEnv });
      return passthroughResponse ?? new Response("origin ok", { status: 200 });
    },
    ...appOptions,
  });
  return { app, env: { ...BASE_ENV, ...env }, sent, passthroughCalls };
}

function formRequest(fields, { headers = {}, url = "https://nskien.com/contact" } = {}) {
  return new Request(url, {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      "cf-connecting-ip": "203.0.113.10",
      ...headers,
    },
    body: new URLSearchParams(fields).toString(),
  });
}

test("GET and HEAD pass through to the origin", async () => {
  const { app, env, passthroughCalls } = makeApp({
    passthroughResponse: new Response("origin page", {
      status: 200,
      headers: { "x-nf-request-id": "origin-id" },
    }),
  });

  const getResponse = await app.fetch(new Request("https://nskien.com/contact/"), env);
  assert.equal(getResponse.status, 200);
  assert.equal(await getResponse.text(), "origin page");
  assert.equal(getResponse.headers.get("x-nf-request-id"), "origin-id");
  assert.equal(passthroughCalls.length, 1);
  assert.equal(passthroughCalls[0].request.method, "GET");

  const headResponse = await app.fetch(
    new Request("https://nskien.com/contact", { method: "HEAD" }),
    env,
  );
  assert.equal(headResponse.status, 200);
  assert.equal(passthroughCalls.length, 2);
  assert.equal(passthroughCalls[1].request.method, "HEAD");
});

test("valid POST sends the email and renders the personalised confirmation", async () => {
  const { app, env, sent } = makeApp();

  const response = await app.fetch(formRequest(VALID), env);
  const html = await response.text();

  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "text/html; charset=utf-8");
  assert.equal(response.headers.get("cache-control"), "no-store");

  for (const fragment of [
    '<h1 class="about"><a href="/">Kien Nguyen</a></h1>',
    '<link rel="stylesheet" href="/css/index.css">',
    '<link rel="stylesheet" href="/css/contact.css">',
    "<h1>reply to my email</h1>",
    "<p>Thanks Ada Lovelace.</p>",
    "<p>Please check your <strong>ada@example.com</strong> email now.</p>",
    '<p>You should have an email from me with the subject "<strong>nskien.com</strong>". Please reply to that email.</p>',
    '<p>You are in my contacts, "white-listed" in my system, so I will personally see it.</p>',
    "<p><strong>Please add me to your contacts too</strong>, so your inbox knows my emails are not spam.</p>",
  ]) {
    assert.ok(html.includes(fragment), `missing fragment: ${fragment}`);
  }

  assert.equal(sent.length, 1);
  const mail = sent[0];
  assert.equal(mail.to, "ada@example.com");
  assert.equal(mail.subject, "nskien.com");
  assert.equal(mail.fromName, "Kien Nguyen");
  assert.equal(mail.user, "nsongkien@gmail.com");
  assert.equal(mail.password, "abcdefghijklmnop");
  assert.equal(mail.host, "smtp.gmail.com");
  assert.equal(mail.port, 465);
  assert.equal(mail.secureTransport, "on");
  assert.equal(mail.timeoutMs, 15000);
  assert.equal(typeof mail.connectFn, "function");
  assert.equal(mail.text, buildWelcomeText("Ada Lovelace"));
  assert.match(mail.text, /^Hi Ada Lovelace,/);
  assert.match(mail.text, /reply to this email/i);
});

test("last name check is trimmed and case-insensitive", async () => {
  const { app, env, sent } = makeApp();
  const response = await app.fetch(
    formRequest({ ...VALID, lastname: "  nGuYeN  " }),
    env,
  );
  assert.equal(response.status, 200);
  assert.equal(sent.length, 1);
});

test("invalid submissions return the form with a short error and send nothing", async () => {
  const cases = [
    [{ ...VALID, name: "   " }, "Please enter your full name."],
    [{ ...VALID, email: "not-an-email" }, "Please enter a valid email address."],
    [{ ...VALID, email: "" }, "Please enter a valid email address."],
    [{ ...VALID, lastname: "Nguyenn" }, "That isn&#39;t my last name. Try again?"],
    [{ ...VALID, url: "https://spam.example" }, "Something went wrong. Please try again."],
  ];

  for (const [fields, errorText] of cases) {
    const { app, env, sent } = makeApp();
    const response = await app.fetch(formRequest(fields), env);
    const html = await response.text();

    assert.equal(response.status, 400, errorText);
    assert.equal(sent.length, 0, errorText);
    assert.ok(html.includes('class="contact-error"'), errorText);
    assert.ok(html.includes(errorText), `error missing for ${JSON.stringify(fields)}: ${errorText}`);
    assert.ok(html.includes("value=\"Ada Lovelace\"") || fields.name !== VALID.name);
    assert.ok(html.includes("value=\"ada@example.com\"") || fields.email !== VALID.email);
  }
});

test("invalid form re-render keeps the contact form fields and escapes input", async () => {
  const { app, env, sent } = makeApp();
  const response = await app.fetch(
    formRequest({ ...VALID, email: '"><script>alert(1)</script>@x.com' }),
    env,
  );
  const html = await response.text();

  assert.equal(response.status, 400);
  assert.equal(sent.length, 0);
  assert.ok(html.includes('<form action="/contact" method="post" id="contact">'));
  for (const field of ["name", "email", "lastname", "url"]) {
    assert.ok(html.includes(`name="${field}"`), `missing field ${field}`);
  }
  assert.ok(html.includes('value="email me"'));
  assert.equal(html.includes("<textarea"), false);
  assert.equal(html.includes("<script>alert(1)"), false);
  assert.ok(html.includes("&lt;script&gt;alert(1)&lt;/script&gt;@x.com"));
  assert.ok(html.includes('value="Ada Lovelace"'));
});

test("confirmation page escapes the visitor name", async () => {
  const { app, env, sent } = makeApp();
  const response = await app.fetch(
    formRequest({ ...VALID, name: `Ada "<b>&'` }),
    env,
  );
  const html = await response.text();

  assert.equal(response.status, 200);
  assert.equal(sent.length, 1);
  assert.ok(html.includes("Thanks Ada &quot;&lt;b&gt;&amp;&#39;."));
  assert.equal(html.includes("<b>"), false);
});

test("missing Gmail password returns a clear temporary error page without sending", async () => {
  for (const password of ["", "   ", undefined]) {
    const { app, env, sent } = makeApp({ env: { GMAIL_APP_PASSWORD: password } });
    const response = await app.fetch(formRequest(VALID), env);
    const html = await response.text();

    assert.equal(response.status, 503);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(sent.length, 0);
    assert.ok(html.includes("<h1>something went wrong</h1>"));
    assert.ok(html.includes("temporarily unavailable"));
    assert.ok(html.includes('<a href="/contact/">'));
  }
});

test("GMAIL_USER defaults to nsongkien@gmail.com", async () => {
  const { app, env, sent } = makeApp({ env: { GMAIL_USER: undefined } });
  const response = await app.fetch(formRequest(VALID), env);
  assert.equal(response.status, 200);
  assert.equal(sent[0].user, "nsongkien@gmail.com");
});

test("SMTP failures return the temporary error page and log without leaking details", async () => {
  const failure = new SmtpError("SMTP AUTH password failed (535): bad creds", {
    code: 535,
  });
  const { app, env, sent } = makeApp({ failSend: failure });
  const logged = [];
  const originalError = console.error;
  console.error = (...args) => logged.push(args);

  try {
    const response = await app.fetch(formRequest(VALID), env);
    const html = await response.text();

    assert.equal(response.status, 503);
    assert.equal(sent.length, 1);
    assert.ok(html.includes("temporarily unavailable"));
    assert.equal(html.includes("bad creds"), false);
    assert.equal(html.includes("535"), false);
  } finally {
    console.error = originalError;
  }

  assert.equal(logged.length, 1);
  assert.equal(logged[0][0], "contact form: sending email failed");
  assert.equal(logged[0][1].code, 535);
});

test("throttles repeated valid submissions per email and per IP", async () => {
  let clock = 1_000_000;
  const { app, env, sent } = makeApp({
    appOptions: {
      now: () => clock,
      throttleOptions: { windowMs: 60_000, maxPerIp: 3, maxPerEmail: 2 },
    },
  });

  assert.equal((await app.fetch(formRequest(VALID), env)).status, 200);
  assert.equal((await app.fetch(formRequest(VALID), env)).status, 200);

  const emailBlocked = await app.fetch(formRequest(VALID), env);
  assert.equal(emailBlocked.status, 429);
  assert.equal(emailBlocked.headers.get("retry-after"), "60");
  assert.ok((await emailBlocked.text()).includes("Too many attempts"));
  assert.equal(sent.length, 2);

  const grace = { ...VALID, name: "Grace Hopper", email: "grace@example.com" };
  assert.equal((await app.fetch(formRequest(grace), env)).status, 200);
  assert.equal(sent.length, 3);

  const ipBlocked = await app.fetch(
    formRequest({ ...VALID, name: "Alan Turing", email: "alan@example.com" }),
    env,
  );
  assert.equal(ipBlocked.status, 429);
  assert.equal(ipBlocked.headers.get("retry-after"), "60");
  assert.equal(sent.length, 3);

  clock += 61_000;
  assert.equal((await app.fetch(formRequest(VALID), env)).status, 200);
  assert.equal(sent.length, 4);
});

test("invalid attempts do not consume throttle allowance", async () => {
  const { app, env, sent } = makeApp({
    appOptions: {
      throttleOptions: { windowMs: 60_000, maxPerIp: 3, maxPerEmail: 2 },
    },
  });

  for (let i = 0; i < 4; i += 1) {
    const response = await app.fetch(formRequest({ ...VALID, lastname: "Nope" }), env);
    assert.equal(response.status, 400);
  }
  assert.equal(sent.length, 0);

  assert.equal((await app.fetch(formRequest(VALID), env)).status, 200);
  assert.equal(sent.length, 1);
});

test("uses the default modest limits", () => {
  assert.deepEqual(DEFAULT_LIMITS, {
    windowMs: 10 * 60 * 1000,
    maxPerIp: 5,
    maxPerEmail: 2,
  });
});

test("accepts multipart form data", async () => {
  const { app, env, sent } = makeApp();
  const body = new FormData();
  for (const [key, value] of Object.entries(VALID)) {
    body.set(key, value);
  }
  const request = new Request("https://nskien.com/contact", {
    method: "POST",
    headers: { "cf-connecting-ip": "203.0.113.11" },
    body,
  });
  const response = await app.fetch(request, env);
  assert.equal(response.status, 200);
  assert.equal(sent.length, 1);
});

test("rejects oversized and unsupported request bodies", async () => {
  const { app, env, sent } = makeApp();

  const oversized = await app.fetch(
    formRequest({ ...VALID, name: "A".repeat(9000) }),
    env,
  );
  assert.equal(oversized.status, 400);
  assert.ok((await oversized.text()).includes("Please submit the form again."));

  const unsupported = await app.fetch(
    new Request("https://nskien.com/contact", {
      method: "POST",
      headers: { "content-type": "application/json", "cf-connecting-ip": "203.0.113.10" },
      body: JSON.stringify(VALID),
    }),
    env,
  );
  assert.equal(unsupported.status, 400);
  assert.equal(sent.length, 0);
});

test("rejects unsupported methods and other paths", async () => {
  const { app, env } = makeApp();

  const put = await app.fetch(
    new Request("https://nskien.com/contact", { method: "PUT", body: "x" }),
    env,
  );
  assert.equal(put.status, 405);
  assert.equal(put.headers.get("allow"), "GET, HEAD, POST");

  const other = await app.fetch(
    new Request("https://nskien.com/contact/other", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(VALID).toString(),
    }),
    env,
  );
  assert.equal(other.status, 404);
});

test("validation helpers", () => {
  assert.equal(cleanName("  Ada\n\tLovelace  "), "Ada Lovelace");
  assert.equal(cleanName(undefined), "");
  assert.equal(isValidEmail("ada@example.com"), true);
  assert.equal(isValidEmail("ada+tag@sub.example.co.uk"), true);
  assert.equal(isValidEmail("not-an-email"), false);
  assert.equal(isValidEmail("ada@example"), false);
  assert.equal(isValidEmail("ada@example.com\r\nBcc: x@y.z"), false);
  assert.equal(isValidEmail("a".repeat(250) + "@example.com"), false);
});
