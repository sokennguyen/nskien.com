// Minimal SMTP client for Gmail (smtp.gmail.com:465, implicit TLS, AUTH LOGIN).
//
// `connectFn` is injected so the client can be tested outside Workers. In the
// Worker it is `connect` from `cloudflare:sockets`; in tests it is a mock
// socket. It must return `{ readable, writable, close() }`.

export class SmtpError extends Error {
  constructor(message, { code = 0, response = "" } = {}) {
    super(message);
    this.name = "SmtpError";
    this.code = code;
    this.response = response;
  }
}

function encodeBase64(text) {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

function wrapBase64(base64) {
  return base64.replace(/(.{76})(?=.)/g, "$1\r\n");
}

function withTimeout(promise, ms, message) {
  let timer;
  const timeout = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new SmtpError(message)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

class SmtpConnection {
  constructor(socket, deadlineAt) {
    this.socket = socket;
    this.deadlineAt = deadlineAt;
    this.reader = socket.readable.getReader();
    this.writer = socket.writable.getWriter();
    this.decoder = new TextDecoder();
    this.buffer = "";
  }

  remaining() {
    return Math.max(1, this.deadlineAt - Date.now());
  }

  async writeLine(line) {
    const bytes = new TextEncoder().encode(`${line}\r\n`);
    await withTimeout(this.writer.write(bytes), this.remaining(), "SMTP write timed out");
  }

  async writeRaw(text) {
    const bytes = new TextEncoder().encode(text);
    await withTimeout(this.writer.write(bytes), this.remaining(), "SMTP write timed out");
  }

  async readLine() {
    while (true) {
      const newline = this.buffer.indexOf("\n");
      if (newline !== -1) {
        const line = this.buffer.slice(0, newline).replace(/\r$/, "");
        this.buffer = this.buffer.slice(newline + 1);
        return line;
      }

      const { value, done } = await withTimeout(
        this.reader.read(),
        this.remaining(),
        "SMTP read timed out",
      );

      if (done) {
        throw new SmtpError("SMTP connection closed unexpectedly");
      }

      this.buffer += this.decoder.decode(value, { stream: true });
    }
  }

  async readResponse() {
    const lines = [];

    while (true) {
      const line = await this.readLine();
      lines.push(line);

      const match = /^(\d{3})([ -]?)(.*)$/.exec(line);
      if (!match) {
        throw new SmtpError(`Unexpected SMTP response: ${line.slice(0, 200)}`);
      }

      if (match[2] === "-") {
        continue;
      }

      return { code: Number(match[1]), lines };
    }
  }

  async expect(codes, context) {
    const expected = Array.isArray(codes) ? codes : [codes];
    const response = await this.readResponse();

    if (!expected.includes(response.code)) {
      const text = response.lines.join("\n").slice(0, 500);
      throw new SmtpError(`SMTP ${context} failed (${response.code}): ${text}`, {
        code: response.code,
        response: text,
      });
    }

    return response;
  }

  async close() {
    try {
      await this.reader.cancel();
    } catch {
      // ignore
    }
    try {
      await this.writer.close();
    } catch {
      // ignore
    }
    try {
      await this.socket.close();
    } catch {
      // ignore
    }
  }
}

function buildMessage({ fromName, user, to, subject, text }) {
  const body = encodeBase64(String(text).replace(/\r?\n/g, "\r\n"));
  const headers = [
    `From: ${fromName} <${user}>`,
    `To: <${to}>`,
    `Reply-To: ${user}`,
    `Subject: ${subject}`,
    `Date: ${new Date().toUTCString().replace("GMT", "+0000")}`,
    `Message-ID: <${crypto.randomUUID()}@nskien.com>`,
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: base64",
  ];
  return `${headers.join("\r\n")}\r\n\r\n${wrapBase64(body)}`;
}

function dotStuff(message) {
  return message.replace(/(^|\r\n)\./g, "$1..");
}

export async function sendGmailMessage({
  connectFn,
  host = "smtp.gmail.com",
  port = 465,
  secureTransport = "on",
  user,
  password,
  fromName = "Kien Nguyen",
  to,
  subject,
  text,
  timeoutMs = 15000,
}) {
  if (typeof connectFn !== "function") {
    throw new Error("connectFn is required");
  }
  if (!user || !password || !to || !subject) {
    throw new Error("user, password, to and subject are required");
  }

  const deadlineAt = Date.now() + timeoutMs;
  const socket = connectFn({ hostname: host, port }, { secureTransport });
  const connection = new SmtpConnection(socket, deadlineAt);

  try {
    await connection.expect(220, "greeting");

    await connection.writeLine("EHLO nskien.com");
    await connection.expect(250, "EHLO");

    await connection.writeLine("AUTH LOGIN");
    await connection.expect(334, "AUTH LOGIN");
    await connection.writeLine(encodeBase64(user));
    await connection.expect(334, "AUTH username");
    await connection.writeLine(encodeBase64(password));
    await connection.expect(235, "AUTH password");

    await connection.writeLine(`MAIL FROM:<${user}>`);
    await connection.expect(250, "MAIL FROM");

    await connection.writeLine(`RCPT TO:<${to}>`);
    await connection.expect([250, 251], "RCPT TO");

    await connection.writeLine("DATA");
    await connection.expect(354, "DATA");

    const message = buildMessage({ fromName, user, to, subject, text });
    await connection.writeRaw(`${dotStuff(message)}\r\n.\r\n`);
    await connection.expect(250, "message delivery");

    try {
      await connection.writeLine("QUIT");
      await connection.expect(221, "QUIT");
    } catch {
      // The message is already accepted; a failed QUIT must not fail the send.
    }

    return { accepted: true };
  } finally {
    await connection.close();
  }
}
