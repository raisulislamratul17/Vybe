const { Client, GatewayIntentBits, Events } = require("discord.js");
const config = require("../src/config");
const { uploadApplicationEmojis, buildLookup } = require("../src/utils/applicationEmojis");
const { EMOJI_MANIFEST } = require("../src/utils/emojiManifest");

async function main() {
  const client = new Client({ intents: [GatewayIntentBits.Guilds] });
  try {
    await new Promise((resolve, reject) => {
      client.once(Events.ClientReady, resolve);
      client.once(Events.Error, reject);
      client.login(config.token).catch(reject);
    });

    const existing = await client.application.emojis.fetch();
    const byName = buildLookup(existing.values());
    const result = await uploadApplicationEmojis(client, byName);

    console.log(JSON.stringify({
      total: EMOJI_MANIFEST.length,
      alreadyPresent: result.skipped,
      uploaded: result.uploaded,
      failed: result.failed,
      errors: result.errors,
    }, null, 2));

    if (result.failed) process.exitCode = 1;
  } finally {
    await client.destroy().catch(() => {});
  }
}

main().catch((error) => {
  console.error(`Emoji upload failed: ${error.message}`);
  process.exitCode = 1;
});
