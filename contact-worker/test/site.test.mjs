import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { renderContactForm } from "../src/templates.js";

const read = (relative) => readFileSync(new URL(relative, import.meta.url), "utf8");

test("Eleventy contact page and Worker form match the Sivers flow", () => {
  const page = read("../../src/contact.njk");
  const workerForm = renderContactForm();

  for (const [label, html] of [
    ["src/contact.njk", page],
    ["Worker form", workerForm],
  ]) {
    assert.ok(
      html.includes('<form action="/contact" method="post" id="contact">'),
      `${label}: form must post to /contact`,
    );
    for (const field of ["name", "email", "lastname", "url"]) {
      assert.ok(html.includes(`name="${field}"`), `${label}: missing ${field}`);
    }
    assert.ok(html.includes("prove you are human: type <strong>my last name</strong>"), label);
    assert.ok(html.includes('value="email me"'), label);
    assert.equal(html.includes("<textarea"), false, `${label}: no message textarea`);
    assert.equal(html.includes("data-netlify"), false, `${label}: no Netlify Forms`);
  }
});

test("landing page links hello to /contact/ and no longer uses mailto", () => {
  const homepage = read("../../src/index.md");
  assert.ok(homepage.includes("[hello](/contact/)"));
  assert.equal(homepage.includes("mailto:"), false);
});

test("worker config binds the contact route on nskien.com", () => {
  const config = JSON.parse(read("../wrangler.jsonc"));
  assert.equal(config.name, "nskien-contact");
  assert.equal(config.main, "src/index.js");
  assert.equal(config.workers_dev, false);
  assert.deepEqual(config.routes, [
    { pattern: "nskien.com/contact*", zone_name: "nskien.com" },
  ]);
});
