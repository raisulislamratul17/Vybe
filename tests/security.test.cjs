const { test } = require("node:test");
const assert = require("node:assert/strict");

const guildId = "111111111111111111";
const otherGuildId = "222222222222222222";
const userId = "333333333333333333";

test("owner-only commands fail before database access for non-owners", async () => {
  const { getCommandRestriction } = require("../src/utils/commandAccess");
  assert.match(await getCommandRestriction({ config: { ownerID: ["owner"] } }, {
    command: { owner: true }, userId, guildId, channelId: "channel",
  }), /bot owners/);
});

test("the slash dispatcher enforces the owner's restriction for restart", async () => {
  let executed = false;
  const client = {
    config: { ownerID: ["owner"] }, prefix: ">", commands: new Map(),
    slashCommands: new Map([["restart", { name: "restart", owner: true, slashExecute: async () => { executed = true; } }]]),
  };
  const response = await require("../src/events/Client/interactionCreate").run(client, {
    type: 2, commandName: "restart", guildId, guild: { id: guildId }, user: { id: userId },
    channelId: "channel", reply: async (body) => body,
  });
  assert.match(response.content, /bot owners/);
  assert.equal(executed, false);
});

test("ordinary members cannot reset the player with autofix", async () => {
  let destroyed = false;
  const player = { destroy: async () => { destroyed = true; } };
  const response = await require("../src/commands/Utility/autofix").execute({
    author: { id: userId }, member: { permissions: { has: () => false } },
    guild: { id: guildId }, reply: async (body) => body,
  }, [], { config: { ownerID: [] }, manager: { players: new Map([[guildId, player]]) } });
  assert.match(response.content, /Manage Server/);
  assert.equal(destroyed, false);
});

test("24/7 recovery preserves another worker's settings and unavailable channels", async () => {
  const model = require("../src/schema/247"); const original = model.find;
  let deleted = 0; let filter;
  model.find = async (query) => { filter = query; return [guildId, otherGuildId].map((id) => ({ Guild: id, TextId: "missing", VoiceId: "missing", deleteOne: async () => { deleted++; } })); };
  try {
    await require("../src/events/Node/ready").run({
      logger: { log() {} }, guilds: { cache: new Map([[guildId, {}]]) }, channels: { cache: new Map() },
    }, "test-node");
    assert.deepEqual(filter, { Guild: { $in: [guildId] } });
    assert.equal(deleted, 0);
  } finally { model.find = original; }
});
