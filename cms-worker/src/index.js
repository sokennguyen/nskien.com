import HTML from "./index.html";
import CONFIG from "./config.yml";

const COMMON_HEADERS = {
  "x-robots-tag": "noindex, nofollow",
  "x-content-type-options": "nosniff",
  "referrer-policy": "no-referrer",
  "cache-control": "no-cache",
};

const HTML_HEADERS = {
  ...COMMON_HEADERS,
  "content-type": "text/html; charset=utf-8",
};

const YAML_HEADERS = {
  ...COMMON_HEADERS,
  "content-type": "application/yaml; charset=utf-8",
};

const TEXT_HEADERS = {
  ...COMMON_HEADERS,
  "content-type": "text/plain; charset=utf-8",
};

export default {
  async fetch(request) {
    const method = request.method;

    if (method !== "GET" && method !== "HEAD") {
      return new Response("Method Not Allowed", {
        status: 405,
        headers: { ...TEXT_HEADERS, allow: "GET, HEAD" },
      });
    }

    const head = method === "HEAD";
    const { pathname } = new URL(request.url);

    if (pathname === "/" || pathname === "/index.html") {
      return new Response(head ? null : HTML, { status: 200, headers: HTML_HEADERS });
    }

    if (pathname === "/config.yml") {
      return new Response(head ? null : CONFIG, { status: 200, headers: YAML_HEADERS });
    }

    if (pathname === "/robots.txt") {
      return new Response(head ? null : "User-agent: *\nDisallow: /\n", {
        status: 200,
        headers: TEXT_HEADERS,
      });
    }

    if (pathname === "/admin" || pathname === "/admin/") {
      return new Response(null, {
        status: 302,
        headers: { ...COMMON_HEADERS, location: "/" },
      });
    }

    if (pathname === "/favicon.ico") {
      return new Response(null, { status: 204, headers: COMMON_HEADERS });
    }

    return new Response(head ? null : "Not Found", { status: 404, headers: TEXT_HEADERS });
  },
};
