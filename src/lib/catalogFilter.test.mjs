import test from "node:test";
import assert from "node:assert/strict";
import { findInstalledAddon } from "./catalogFilter.ts";

test("matches one installed add-on by exact normalized name", () => {
  const found = findInstalledAddon(
    { name: "Node Wrangler", githubRepo: "owner/unused" },
    [{ module: "node_wrangler", name: "Node Wrangler" }]
  );
  assert.equal(found?.module, "node_wrangler");
});

test("does not match a short name", () => {
  const found = findInstalledAddon(
    { name: "UV", githubRepo: null },
    [{ module: "uv", name: "UV" }]
  );
  assert.equal(found, null);
});

test("does not guess when two installed add-ons match", () => {
  const found = findInstalledAddon(
    { name: "Scatter", githubRepo: null },
    [
      { module: "scatter", name: "Scatter" },
      { module: "other", name: "Scatter" },
    ]
  );
  assert.equal(found, null);
});
