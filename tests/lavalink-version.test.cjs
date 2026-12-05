const { test } = require("node:test");
const assert = require("node:assert/strict");
const {
  compareSemver,
  nodeVersion,
  parseSemver,
  supportsDave,
} = require("../src/utils/lavalinkVersion");

test("parseSemver reads plain and object versions", () => {
  assert.deepEqual(parseSemver("4.2.0"), { major: 4, minor: 2, patch: 0 });
  assert.deepEqual(parseSemver({ version: { semver: "4.2.2" } }), { major: 4, minor: 2, patch: 2 });
  assert.deepEqual(parseSemver("0.1.0"), { major: 0, minor: 1, patch: 0 });
});

test("parseSemver rejects versions without a numeric triple", () => {
  assert.equal(parseSemver("3d2748ed-SNAPSHOT"), null);
  assert.equal(parseSemver(null), null);
  assert.equal(parseSemver(""), null);
});

test("compareSemver orders versions correctly", () => {
  assert.ok(compareSemver(parseSemver("4.2.0"), parseSemver("4.1.9")) > 0);
  assert.ok(compareSemver(parseSemver("4.2.0"), parseSemver("4.2.0")) === 0);
  assert.ok(compareSemver(parseSemver("0.1.0"), parseSemver("4.2.0")) < 0);
});

test("DAVE support starts at Lavalink 4.2.0", () => {
  assert.equal(supportsDave({ version: { semver: "4.2.0" } }), true);
  assert.equal(supportsDave({ version: { semver: "4.2.2" } }), true);
  assert.equal(supportsDave({ version: { semver: "4.4.36" } }), true);
  assert.equal(supportsDave({ version: { semver: "4.1.9" } }), false);
  assert.equal(supportsDave({ version: { semver: "0.1.0" } }), false);
});

test("unknown versions are reported as unknown instead of unsupported", () => {
  assert.equal(supportsDave(null), null);
  assert.equal(supportsDave({}), null);
  assert.equal(nodeVersion({ version: { semver: "4.2.2" } }), "4.2.2");
  assert.equal(nodeVersion(null), null);
});
