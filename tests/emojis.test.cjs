const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { applyApplicationEmojis } = require("../src/utils/applicationEmojis");
const { displayEmoji } = require("../src/utils/ui");
const { ASSET_DIRECTORY, EMOJI_MANIFEST, namesFor } = require("../src/utils/emojiManifest");

test("every shipped emoji asset exists and has a safe Discord name", () => {
  const names = new Set();
  for (const entry of EMOJI_MANIFEST) {
    assert.match(entry.name, /^[a-z0-9_]{2,32}$/);
    assert.equal(names.has(entry.name), false, `duplicate emoji name: ${entry.name}`);
    names.add(entry.name);
    assert.equal(fs.existsSync(path.join(ASSET_DIRECTORY, entry.file)), true, `missing asset: ${entry.file}`);
  }
});

test("new UI keys resolve to uploaded application emojis and keep legacy aliases", () => {
  const target = {
    add: "•", apps: "•", arrow: "•", favourite: "•", home: "•", music: "•",
    refresh: "•", voldown: "•", volup: "•", load: "•", suffle: "•", previous: "•",
  };
  applyApplicationEmojis(target, [
    { name: "add", id: "111111111111111111" },
    { name: "apps", id: "222222222222222222" },
    { name: "arrow", id: "333333333333333333" },
    { name: "favourite", id: "444444444444444444" },
    { name: "home", id: "555555555555555555" },
    { name: "music", id: "666666666666666666" },
    { name: "refresh", id: "777777777777777777" },
    { name: "voldown", id: "888888888888888888" },
    { name: "volup", id: "999999999999999999" },
    { name: "shuffle", id: "121212121212121212" },
  ]);

  assert.equal(target.add, "<:add:111111111111111111>");
  assert.equal(target.apps, "<:apps:222222222222222222>");
  assert.equal(target.arrow, "<:arrow:333333333333333333>");
  assert.equal(target.favourite, "<:favourite:444444444444444444>");
  assert.equal(target.home, "<:home:555555555555555555>");
  assert.equal(target.music, "<:music:666666666666666666>");
  assert.equal(target.refresh, "<:refresh:777777777777777777>");
  assert.equal(target.voldown, "<:voldown:888888888888888888>");
  assert.equal(target.volup, "<:volup:999999999999999999>");
  assert.equal(target.load, "<:refresh:777777777777777777>");
  assert.equal(target.suffle, "<:shuffle:121212121212121212>");
  assert.equal(target.previous, "<:arrow:333333333333333333>");
});

test("legacy prefixed application emojis still win for existing installs", () => {
  const target = { check: "•", load: "•" };
  applyApplicationEmojis(target, [
    { name: "check", id: "111111111111111111" },
    { name: "km_purple2_check", id: "222222222222222222" },
    { name: "km_purple2_loading", id: "333333333333333333", animated: true },
  ]);
  assert.equal(target.check, "<:km_purple2_check:222222222222222222>");
  assert.equal(target.load, "<a:km_purple2_loading:333333333333333333>");
});

test("neutral fallbacks never reintroduce the old colorful Unicode set", () => {
  assert.equal(displayEmoji(undefined), "•");
  assert.equal(displayEmoji(""), "•");
  assert.equal(displayEmoji("•"), "•");
  assert.equal(namesFor("load")[0], "loading");
  assert.deepEqual(namesFor("previous"), ["previous", "arrow"]);
});
