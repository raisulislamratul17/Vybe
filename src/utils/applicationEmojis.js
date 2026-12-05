const fs = require("node:fs");
const path = require("node:path");
const {
  ASSET_DIRECTORY,
  EMOJI_MANIFEST,
  LEGACY_PREFIXES,
  namesFor,
} = require("./emojiManifest");

function formatEmoji(emoji) {
  if (!emoji || !/^\d{17,20}$/.test(String(emoji.id || ""))) return null;
  return `<${emoji.animated ? "a" : ""}:${emoji.name}:${emoji.id}>`;
}

function buildLookup(emojis) {
  const byName = new Map();
  for (const emoji of emojis) {
    if (emoji?.name) byName.set(emoji.name, emoji);
  }
  return byName;
}

function findEmoji(byName, key) {
  for (const name of namesFor(key)) {
    for (const prefix of LEGACY_PREFIXES) {
      const emoji = byName.get(prefix + name);
      if (emoji && /^\d{17,20}$/.test(String(emoji.id || ""))) return emoji;
    }
  }
  return null;
}

function applyApplicationEmojis(target, emojis) {
  const byName = buildLookup(emojis);
  let count = 0;
  for (const key of Object.keys(target)) {
    const emoji = findEmoji(byName, key);
    const formatted = formatEmoji(emoji);
    if (!formatted) continue;
    target[key] = formatted;
    count++;
  }
  return count;
}

function missingManifestEntries(byName) {
  return EMOJI_MANIFEST.filter((entry) => !byName.has(entry.name));
}

async function uploadApplicationEmojis(client, byName = new Map()) {
  const missing = missingManifestEntries(byName);
  const result = { uploaded: 0, skipped: EMOJI_MANIFEST.length - missing.length, failed: 0, errors: [] };

  for (const entry of missing) {
    const attachment = path.join(ASSET_DIRECTORY, entry.file);
    if (!fs.existsSync(attachment)) {
      result.failed++;
      result.errors.push(`${entry.name}: missing ${entry.file}`);
      continue;
    }

    try {
      const emoji = await client.application.emojis.create({ attachment, name: entry.name });
      byName.set(emoji.name, emoji);
      result.uploaded++;
    } catch (error) {
      result.failed++;
      result.errors.push(`${entry.name}: ${error.message}`);
    }
  }

  return result;
}

async function loadApplicationEmojis(client, { upload = false } = {}) {
  try {
    let emojis = await client.application.emojis.fetch();
    let byName = buildLookup(emojis.values());

    if (upload) {
      const result = await uploadApplicationEmojis(client, byName);
      if (result.uploaded || result.failed) {
        const summary = `uploaded ${result.uploaded}, skipped ${result.skipped}, failed ${result.failed}`;
        client.logger.log(`Application emoji sync: ${summary}.`, result.failed ? "warn" : "event");
        if (result.errors.length) {
          client.logger.log(`Application emoji sync details: ${result.errors.join(" | ")}`, "warn");
        }
      }
      if (result.uploaded) {
        emojis = await client.application.emojis.fetch();
        byName = buildLookup(emojis.values());
      }
    }

    const count = applyApplicationEmojis(client.emoji, byName.values());
    client.applicationEmojiMap = byName;
    client.logger.log(`Application emojis loaded: ${count} UI icons.`, "event");
    return byName;
  } catch (error) {
    client.logger.log(`Application emojis could not be loaded; using neutral fallbacks (${error.message}).`, "warn");
    return new Map();
  }
}

module.exports = {
  applyApplicationEmojis,
  buildLookup,
  findEmoji,
  formatEmoji,
  loadApplicationEmojis,
  uploadApplicationEmojis,
};
