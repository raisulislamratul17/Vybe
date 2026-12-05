const {
  ActionRowBuilder,
  ContainerBuilder,
  MessageFlags,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  TextDisplayBuilder,
} = require("discord.js");
const { THEME } = require("./theme");
const {
  MAX_TRACKS_PER_PLAYLIST,
  createPlaylistTrackSnapshot,
  findPlaylist,
  getUserPlaylistDocument,
  touchPlaylist,
} = require("./playlistUtils");

function card(color = THEME.accent) {
  return new ContainerBuilder().setAccentColor(color);
}

function text(content) {
  return new TextDisplayBuilder().setContent(content);
}

function payload(container, ephemeral = true) {
  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2 | (ephemeral ? MessageFlags.Ephemeral : 0),
  };
}

function updatePayload(container) {
  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2,
  };
}

function errorCard(client, message) {
  return card(0xED4245).addTextDisplayComponents(text(`**${client.emoji.warn} ${message}**`));
}

async function openPlaylistPicker(interaction, client, player) {
  const track = player?.queue?.current;
  if (!track) {
    return interaction.reply(payload(errorCard(client, "Nothing is playing right now.")));
  }

  const document = await getUserPlaylistDocument(interaction.user.id);
  const playlists = Array.isArray(document.playlists) ? document.playlists : [];
  if (!playlists.length) {
    return interaction.reply(payload(card().addTextDisplayComponents(text(
      `### ${client.emoji.add} Save to playlist\n` +
      `You do not have any playlists yet.\n` +
      `Create one with \`/pl-create\`, then press **Playlist** again to save **${track.title}**.`,
    ))));
  }

  const select = new StringSelectMenuBuilder()
    .setCustomId(`np_add_playlist_${interaction.user.id}`)
    .setPlaceholder("Choose a playlist")
    .addOptions(playlists.slice(0, 25).map((playlist, index) => {
      const count = Array.isArray(playlist.songs) ? playlist.songs.length : 0;
      return new StringSelectMenuOptionBuilder()
        .setLabel(String(playlist.name || "Playlist").slice(0, 100))
        .setValue(String(playlist.normalizedName || index))
        .setDescription(`${count} track${count === 1 ? "" : "s"}`.slice(0, 100))
        .setEmoji(client.emoji.music);
    }));

  const container = card()
    .addTextDisplayComponents(text(
      `### ${client.emoji.add} Save to playlist\n` +
      `**${track.title}**\n` +
      `-# Pick one of your playlists below.`,
    ))
    .addActionRowComponents(new ActionRowBuilder().addComponents(select));

  return interaction.reply(payload(container));
}

async function handlePlaylistSelect(interaction, client) {
  const userId = interaction.customId.split("_").pop();
  if (interaction.user.id !== userId) {
    return interaction.reply(payload(errorCard(client, "This playlist menu belongs to someone else.")));
  }

  const player = client.manager.players.get(interaction.guildId);
  const track = player?.queue?.current;
  if (!track) {
    return interaction.update(updatePayload(errorCard(client, "Nothing is playing right now.")));
  }

  const value = interaction.values?.[0];
  const document = await getUserPlaylistDocument(userId);
  let playlist = findPlaylist(document, value);
  if (!playlist && /^\d+$/.test(String(value))) {
    playlist = document.playlists?.[Number(value)] || null;
  }
  if (!playlist) {
    return interaction.update(updatePayload(errorCard(client, "That playlist no longer exists.")));
  }

  const songs = Array.isArray(playlist.songs) ? playlist.songs : (playlist.songs = []);
  if (songs.length >= MAX_TRACKS_PER_PLAYLIST) {
    return interaction.update(updatePayload(errorCard(client, `\`${playlist.name}\` is full.`)));
  }

  const snapshot = createPlaylistTrackSnapshot(track);
  if (!snapshot.url) {
    return interaction.update(updatePayload(errorCard(client, "This track has no stable URL to save.")));
  }

  if (songs.some((song) => song.url === snapshot.url)) {
    return interaction.update(updatePayload(card().addTextDisplayComponents(text(
      `**${client.emoji.info} \`${snapshot.title}\` is already in \`${playlist.name}\`.**`,
    ))));
  }

  songs.push(snapshot);
  touchPlaylist(playlist);
  await document.save();

  return interaction.update(updatePayload(card(0x57F287).addTextDisplayComponents(text(
    `### ${client.emoji.check} Saved to playlist\n` +
    `**${snapshot.title}** → \`${playlist.name}\`\n` +
    `-# ${songs.length} track${songs.length === 1 ? "" : "s"} saved.`,
  ))));
}

async function handleRefreshCard(interaction, client) {
  const userId = interaction.customId.split("_").pop();
  if (interaction.user.id !== userId) {
    return interaction.reply(payload(errorCard(client, "This now-playing card belongs to someone else.")));
  }

  const player = client.manager.players.get(interaction.guildId);
  if (!player?.queue?.current) {
    return interaction.reply(payload(errorCard(client, "Nothing is playing right now.")));
  }

  const { buildNowPlayingProgress } = require("../commands/Music/nowplaying");
  return interaction.update({
    components: [buildNowPlayingProgress(client, player, userId)],
    flags: MessageFlags.IsComponentsV2,
  });
}

module.exports = {
  errorCard,
  handlePlaylistSelect,
  handleRefreshCard,
  openPlaylistPicker,
  payload,
};
