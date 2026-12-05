// Discord's DAVE (E2EE) voice protocol became mandatory for normal voice
// channels in 2026. Lavalink only gained support in v4.2.0, so older nodes
// (for example the 4.0.8 proxy) connect to the websocket but never finish the
// voice handshake: playback stays silent and Lavalink reports ping -1.
const DAVE_MINIMUM = Object.freeze({ major: 4, minor: 2, patch: 0 });

function parseSemver(value) {
  const text = typeof value === "string"
    ? value
    : value?.semver ?? value?.version?.semver;
  const match = /(\d+)\.(\d+)\.(\d+)/.exec(String(text || ""));
  if (!match) return null;
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
  };
}

function compareSemver(a, b) {
  if (!a || !b) return 0;
  if (a.major !== b.major) return a.major - b.major;
  if (a.minor !== b.minor) return a.minor - b.minor;
  return a.patch - b.patch;
}

function nodeVersion(info) {
  return info?.version?.semver || null;
}

// Returns true/false when the version is known, or null when it cannot be
// parsed. Callers should treat null as "unknown" and not block playback.
function supportsDave(info) {
  const version = parseSemver(info?.version);
  if (!version) return null;
  return compareSemver(version, DAVE_MINIMUM) >= 0;
}

module.exports = {
  DAVE_MINIMUM,
  compareSemver,
  nodeVersion,
  parseSemver,
  supportsDave,
};
