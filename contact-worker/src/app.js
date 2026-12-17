import { sendGmailMessage } from "./smtp.js";
import {
  EMAIL_SUBJECT,
  renderConfirmationPage,
  renderContactPage,
  renderTemporaryErrorPage,
} from "./templates.js";

export const DEFAULT_LIMITS = {
  windowMs: 10 * 60 * 1000,
  maxPerIp: 5,
  maxPerEmail: 2,
};

export function createThrottle({
  now = () => Date.now(),
  windowMs = DEFAULT_LIMITS.windowMs,
  maxPerIp = DEFAULT_LIMITS.maxPerIp,
  maxPerEmail = DEFAULT_LIMITS.maxPerEmail,
} = {}) {
  const hitsByIp = new Map();
  const hitsByEmail = new Map();

  function recentHits(map, key, cutoff) {
    const hits = map.get(key) || [];
    const recent = hits.filter((timestamp) => timestamp > cutoff);
    if (recent.length === 0) {
      map.delete(key);
    } else {
      map.set(key, recent);
    }
    return recent;
  }

  function retryAfter(hits, currentTime) {
    return Math.max(1, Math.ceil((hits[0] + windowMs - currentTime) / 1000));
  }

  return {
    check({ ip, email }) {
      const currentTime = now();
      const cutoff = currentTime - windowMs;
      const ipHits = recentHits(hitsByIp, ip, cutoff);
      const emailHits = recentHits(hitsByEmail, email, cutoff);

      if (ipHits.length >= maxPerIp) {
        return { allowed: false, retryAfter: retryAfter(ipHits, currentTime) };
      }
      if (emailHits.length >= maxPerEmail) {
        return { allowed: false, retryAfter: retryAfter(emailHits, currentTime) };
      }

      return { allowed: true, retryAfter: 0 };
    },

    record({ ip, email }) {
      const currentTime = now();
      const cutoff = currentTime - windowMs;

      if (hitsByIp.size > 500) {
        for (const key of hitsByIp.keys()) {
          recentHits(hitsByIp, key, cutoff);
        }
      }
      if (hitsByEmail.size > 500) {
        for (const key of hitsByEmail.keys()) {
          recentHits(hitsByEmail, key, cutoff);
        }
      }

      hitsByIp.set(ip, [...(hitsByIp.get(ip) || []), currentTime]);
      hitsByEmail.set(email, [...(hitsByEmail.get(email) || []), currentTime]);
    },
  };
}

export function cleanName(value) {
  return String(value ?? "")
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 100);
}

export function isValidEmail(value) {
  if (typeof value !== "string" || value.length < 3 || value.length > 254) {
    return false;
  }
  if (/[\s\u0000-\u001f\u007f]/.test(value)) {
    return false;
  }
  return /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+$/.test(
    value,
  );
}

export function buildWelcomeText(name) {
  return `Hi ${name},

Thanks for reaching out on nskien.com. This is me saying hello back.

Just reply to this email and tell me what's on your mind. I personally read and reply to every email, so your reply comes straight to my inbox.

— Kien
https://nskien.com`;
}

function htmlResponse(html, status, extraHeaders = {}) {
  return new Response(html, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-content-type-options": "nosniff",
      "referrer-policy": "same-origin",
      ...extraHeaders,
    },
  });
}

function formValue(formData, key) {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

async function readForm(request) {
  const contentType = (request.headers.get("content-type") || "").toLowerCase();
  const declaredLength = Number(request.headers.get("content-length") || 0);

  if (declaredLength > 8192) {
    throw new Error("Form body too large");
  }

  if (contentType.startsWith("multipart/form-data")) {
    const formData = await request.formData();
    return {
      name: formValue(formData, "name"),
      email: formValue(formData, "email"),
      lastname: formValue(formData, "lastname"),
      url: formValue(formData, "url"),
    };
  }

  if (
    contentType.startsWith("application/x-www-form-urlencoded") ||
    contentType === ""
  ) {
    const body = await request.text();
    if (body.length > 8192) {
      throw new Error("Form body too large");
    }
    const params = new URLSearchParams(body);
    return {
      name: params.get("name") ?? "",
      email: params.get("email") ?? "",
      lastname: params.get("lastname") ?? "",
      url: params.get("url") ?? "",
    };
  }

  throw new Error("Unsupported form encoding");
}

function originRequest(request, env) {
  if (!env.CONTACT_ORIGIN) {
    return request;
  }

  const target = new URL(request.url);
  const origin = new URL(env.CONTACT_ORIGIN);
  target.protocol = origin.protocol;
  target.host = origin.host;
  return new Request(target.toString(), {
    method: request.method,
    headers: request.headers,
  });
}

export function createContactApp({
  connectFn,
  sendMail = sendGmailMessage,
  now = () => Date.now(),
  passthrough = (request, env) => fetch(originRequest(request, env)),
  throttleOptions = {},
} = {}) {
  const throttle = createThrottle({ now, ...throttleOptions });

  async function handlePost(request, env) {
    let form;
    try {
      form = await readForm(request);
    } catch {
      return htmlResponse(
        renderContactPage({ error: "Please submit the form again." }),
        400,
      );
    }

    const name = cleanName(form.name);
    const email = String(form.email ?? "").trim();
    const lastName = String(form.lastname ?? "").trim();
    const honeypot = String(form.url ?? "").trim();

    if (honeypot) {
      return htmlResponse(
        renderContactPage({ name, email, error: "Something went wrong. Please try again." }),
        400,
      );
    }
    if (!name) {
      return htmlResponse(
        renderContactPage({ name, email, error: "Please enter your full name." }),
        400,
      );
    }
    if (!isValidEmail(email)) {
      return htmlResponse(
        renderContactPage({ name, email, error: "Please enter a valid email address." }),
        400,
      );
    }
    if (lastName.toLowerCase() !== "nguyen") {
      return htmlResponse(
        renderContactPage({ name, email, error: "That isn't my last name. Try again?" }),
        400,
      );
    }

    const user = String(env.GMAIL_USER || "nsongkien@gmail.com").trim();
    const password = String(env.GMAIL_APP_PASSWORD || "").replace(/\s+/g, "");

    if (!user || !password) {
      return htmlResponse(renderTemporaryErrorPage(), 503, {
        "retry-after": "300",
      });
    }

    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    const emailKey = email.toLowerCase();
    const verdict = throttle.check({ ip, email: emailKey });
    if (!verdict.allowed) {
      return htmlResponse(
        renderContactPage({
          name,
          email,
          error: "Too many attempts. Please try again in a few minutes.",
        }),
        429,
        { "retry-after": String(verdict.retryAfter) },
      );
    }
    throttle.record({ ip, email: emailKey });

    try {
      await sendMail({
        connectFn,
        host: env.SMTP_HOST || "smtp.gmail.com",
        port: Number(env.SMTP_PORT) || 465,
        secureTransport: env.SMTP_TLS === "off" ? "off" : "on",
        user,
        password,
        fromName: "Kien Nguyen",
        to: email,
        subject: EMAIL_SUBJECT,
        text: buildWelcomeText(name),
        timeoutMs: Number(env.SMTP_TIMEOUT_MS) || 15000,
      });
    } catch (error) {
      console.error("contact form: sending email failed", {
        name: error?.name,
        code: error?.code,
        message: error?.message,
      });
      return htmlResponse(renderTemporaryErrorPage(), 503, {
        "retry-after": "300",
      });
    }

    return htmlResponse(renderConfirmationPage({ name, email }), 200);
  }

  return {
    async fetch(request, env = {}) {
      const method = request.method.toUpperCase();
      const url = new URL(request.url);
      const isFormPath = url.pathname === "/contact" || url.pathname === "/contact/";

      if (method === "GET" || method === "HEAD") {
        return passthrough(request, env);
      }

      if (method === "POST" && isFormPath) {
        return handlePost(request, env);
      }

      if (method === "POST") {
        return new Response("Not Found", {
          status: 404,
          headers: { "content-type": "text/plain; charset=utf-8" },
        });
      }

      return new Response("Method Not Allowed", {
        status: 405,
        headers: {
          allow: "GET, HEAD, POST",
          "content-type": "text/plain; charset=utf-8",
        },
      });
    },
  };
}
