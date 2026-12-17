// In-memory mock of Gmail's SMTP server, exposed with the same
// { readable, writable, close() } shape as a cloudflare:sockets Socket.

const ENCODER = new TextEncoder();
const DECODER = new TextDecoder();

function decodeBase64(value) {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return DECODER.decode(bytes);
}

function extractAddress(line) {
  const match = /<([^>]+)>/.exec(line);
  return match ? match[1] : line.split(":").slice(1).join(":").trim();
}

export function createFakeSmtpServer({
  user = "nsongkien@gmail.com",
  password = "test-app-password",
  chunkSize = 0,
} = {}) {
  const state = {
    connectArgs: null,
    commands: [],
    ehlo: null,
    auth: { username: null, password: null },
    mailFrom: null,
    rcptTo: [],
    dataLines: [],
    dataRaw: null,
    quit: false,
    closed: false,
  };

  let controller;
  let readableClosed = false;
  let writableClosed = false;
  let buffer = "";
  let mode = "command";

  const readable = new ReadableStream({
    start(streamController) {
      controller = streamController;
    },
    cancel() {
      readableClosed = true;
    },
  });

  function respond(text) {
    if (readableClosed) {
      return;
    }
    const bytes = ENCODER.encode(text);
    if (chunkSize > 0) {
      for (let i = 0; i < bytes.length; i += chunkSize) {
        controller.enqueue(bytes.subarray(i, i + chunkSize));
      }
    } else {
      controller.enqueue(bytes);
    }
  }

  function handleLine(line) {
    state.commands.push(line);

    if (mode === "data") {
      if (line === ".") {
        mode = "command";
        state.dataRaw = state.dataLines.join("\r\n");
        respond("250 2.0.0 OK 123456789 - gsmtp\r\n");
        return;
      }
      state.dataLines.push(line.startsWith("..") ? line.slice(1) : line);
      return;
    }

    if (mode === "auth-user") {
      state.auth.username = decodeBase64(line);
      mode = "auth-pass";
      respond("334 UGFzc3dvcmQ6\r\n");
      return;
    }

    if (mode === "auth-pass") {
      state.auth.password = decodeBase64(line);
      mode = "command";
      if (state.auth.username === user && state.auth.password === password) {
        respond("235 2.7.0 Accepted\r\n");
      } else {
        respond(
          "535-5.7.8 Username and Password not accepted. Learn more at\r\n" +
            "535 5.7.8 https://support.google.com/mail/?p=BadCredentials - gsmtp\r\n",
        );
      }
      return;
    }

    const upper = line.toUpperCase();
    if (upper.startsWith("EHLO ")) {
      state.ehlo = line;
      respond(
        [
          "250-smtp.gmail.com at your service",
          "250-SIZE 35882577",
          "250-8BITMIME",
          "250-AUTH LOGIN PLAIN XOAUTH2 PLAIN-CLIENTTOKEN OAUTHBEARER XOAUTH",
          "250-ENHANCEDSTATUSCODES",
          "250-PIPELINING",
          "250-CHUNKING",
          "250 SMTPUTF8",
        ].join("\r\n") + "\r\n",
      );
      return;
    }
    if (upper === "AUTH LOGIN") {
      mode = "auth-user";
      respond("334 VXNlcm5hbWU6\r\n");
      return;
    }
    if (upper.startsWith("MAIL FROM:")) {
      state.mailFrom = extractAddress(line);
      respond("250 2.1.0 OK\r\n");
      return;
    }
    if (upper.startsWith("RCPT TO:")) {
      state.rcptTo.push(extractAddress(line));
      respond("250 2.1.5 OK\r\n");
      return;
    }
    if (upper === "DATA") {
      mode = "data";
      state.dataLines = [];
      respond("354 Go ahead\r\n");
      return;
    }
    if (upper === "QUIT") {
      state.quit = true;
      respond("221 2.0.0 closing connection\r\n");
      return;
    }

    respond("500 5.5.2 Unrecognized command\r\n");
  }

  const writable = new WritableStream({
    write(chunk) {
      if (writableClosed) {
        return;
      }
      buffer += DECODER.decode(chunk, { stream: true });
      let newline;
      while ((newline = buffer.indexOf("\n")) !== -1) {
        const line = buffer.slice(0, newline).replace(/\r$/, "");
        buffer = buffer.slice(newline + 1);
        handleLine(line);
      }
    },
    close() {
      writableClosed = true;
    },
  });

  const socket = {
    readable,
    writable,
    closed: Promise.resolve(),
    close() {
      state.closed = true;
      readableClosed = true;
      try {
        controller.close();
      } catch {
        // already closed
      }
      return Promise.resolve();
    },
  };

  function connectFn(address, options) {
    state.connectArgs = { address, options };
    respond("220-smtp.gmail.com ESMTP\r\n220 2.0.0 Ready\r\n");
    return socket;
  }

  return { connectFn, state, socket };
}

export function parseMimeMessage(raw) {
  const separator = raw.indexOf("\r\n\r\n");
  if (separator === -1) {
    throw new Error("No header/body separator in message");
  }
  const headerLines = raw.slice(0, separator).split("\r\n");
  const body = raw.slice(separator + 4);
  const headers = {};
  for (const line of headerLines) {
    const colon = line.indexOf(":");
    if (colon !== -1) {
      headers[line.slice(0, colon).toLowerCase()] = line.slice(colon + 1).trim();
    }
  }
  const decodedBody = DECODER.decode(
    Uint8Array.from(atob(body.replace(/\r\n/g, "")), (character) => character.charCodeAt(0)),
  );
  return { headers, headerLines, rawBody: body, body: decodedBody };
}
