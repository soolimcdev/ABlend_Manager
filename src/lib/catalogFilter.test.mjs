import test from "node:test";
import assert from "node:assert/strict";

function normalizeKey(value) {
  return value.toLowerCase().replace(/[^a-z0-9]/g, "");
}

function findInstalledAddon(addon, installed) {
  const nameKey = normalizeKey(addon.name);
  const repoKey = addon.githubRepo ? normalizeKey(addon.githubRepo.split("/")[1] ?? "") : "";
  const matches = [];
  for (const item of installed) {
    const modKey = normalizeKey(item.module.replace(/^bl_ext\.[^.]+\./, ""));
    const installedName = normalizeKey(item.name);
    const nameMatch = nameKey.length >= 4 && installedName === nameKey;
    const moduleMatch = repoKey.length >= 4 && modKey === repoKey;
    const moduleNameMatch = nameKey.length >= 4 && modKey === nameKey;
    if (nameMatch || moduleMatch || moduleNameMatch) matches.push(item);
  }
  return matches.length === 1 ? matches[0] : null;
}

test("matches one installed add-on by exact normalized name", () => {
  const found = findInstalledAddon(
    { name: "Node Wrangler", githubRepo: "转动/unused" },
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
