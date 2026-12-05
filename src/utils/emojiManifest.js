const path = require("node:path");

// Source PNGs shipped with the bot. The filename is the public name of the
// application emoji that gets uploaded to Discord on first boot.
const ASSET_DIRECTORY = path.join(__dirname, "../../tempassets");

const EMOJI_MANIFEST = Object.freeze([
  { key: "add", name: "add", file: "add.png" },
  { key: "apps", name: "apps", file: "apps.png" },
  { key: "arrow", name: "arrow", file: "arrow.png" },
  { key: "autoplay", name: "autoplay", file: "autoplay.png" },
  { key: "check", name: "check", file: "checkmark.png" },
  { key: "cross", name: "cross", file: "crossmark.png" },
  { key: "dot", name: "dot", file: "dot.png" },
  { key: "favourite", name: "favourite", file: "Favorite.png" },
  { key: "home", name: "home", file: "home.png" },
  { key: "info", name: "info", file: "info.png" },
  { key: "loop", name: "loop", file: "loop.png" },
  { key: "music", name: "music", file: "music.png" },
  { key: "pause", name: "pause", file: "pause.png" },
  { key: "play", name: "play", file: "play.png" },
  { key: "refresh", name: "refresh", file: "refresh.png" },
  { key: "shuffle", name: "shuffle", file: "shuffle.png" },
  { key: "skip", name: "skip", file: "skip.png" },
  { key: "star", name: "star", file: "star.png" },
  { key: "stop", name: "stop", file: "stop.png" },
  { key: "utility", name: "utility", file: "utility.png" },
  { key: "voldown", name: "voldown", file: "volume down.png" },
  { key: "volup", name: "volup", file: "volume up.png" },
  { key: "warn", name: "warn", file: "warn.png" },
]);

// Every key that the rest of the bot can read from client.emoji. The first
// matching name wins, so legacy prefixed application emojis keep working while
// the new plain names are preferred when both exist.
const EMOJI_NAME_CANDIDATES = Object.freeze({
  add: ["add"],
  apps: ["apps"],
  arrow: ["arrow", "previous"],
  autoplay: ["autoplay"],
  check: ["check", "checkmark"],
  cross: ["cross", "crossmark"],
  dot: ["dot"],
  favourite: ["favourite", "favorite", "like"],
  home: ["home"],
  info: ["info"],
  loop: ["loop"],
  music: ["music"],
  pause: ["pause"],
  play: ["play"],
  refresh: ["refresh", "loading"],
  shuffle: ["shuffle"],
  skip: ["skip"],
  star: ["star"],
  stop: ["stop"],
  utility: ["utility", "config", "filters"],
  voldown: ["voldown", "volume down", "volumedown"],
  volup: ["volup", "volume up", "volumeup"],
  warn: ["warn"],

  // Legacy aliases used by existing commands.
  load: ["loading", "refresh"],
  loading: ["loading", "refresh"],
  like: ["favourite", "favorite", "like"],
  favorite: ["favourite", "favorite", "like"],
  suffle: ["shuffle"],
  previous: ["previous", "arrow"],
  config: ["config", "utility"],
  filters: ["filters", "utility"],
  dance: ["dance", "music"],
  youtube: ["youtube", "music"],
  spotify: ["spotify", "music"],
  ytmusic: ["ytmusic", "music"],
  applemusic: ["applemusic", "music"],
  deezer: ["deezer", "music"],
  jiosaavn: ["jiosaavn", "music"],
});

const LEGACY_PREFIXES = Object.freeze(["km_purple2_", "km_purple_", "sb_", ""]);

function namesFor(key) {
  return EMOJI_NAME_CANDIDATES[key] || [key];
}

module.exports = {
  ASSET_DIRECTORY,
  EMOJI_MANIFEST,
  EMOJI_NAME_CANDIDATES,
  LEGACY_PREFIXES,
  namesFor,
};
