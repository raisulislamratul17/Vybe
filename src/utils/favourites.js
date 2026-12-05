const Liked = require("../schema/liked");

function favouriteSnapshot(track) {
  if (!track || typeof track !== "object") return null;
  const url = track.uri || track.url;
  if (!url) return null;
  return {
    title: track.title || "Unknown title",
    url,
    duration: track.length || track.duration || 0,
    thumbnail: track.thumbnail || track.artworkUrl || "",
    author: track.author || "Unknown artist",
  };
}

async function addFavourite(userId, track) {
  const snapshot = favouriteSnapshot(track);
  if (!snapshot) return { status: "invalid" };

  let document = await Liked.findOne({ userId });
  if (!document) document = new Liked({ userId, songs: [] });
  if (!Array.isArray(document.songs)) document.songs = [];

  if (document.songs.some((song) => song.url === snapshot.url)) {
    return { status: "duplicate", track: snapshot };
  }

  document.songs.push(snapshot);
  await document.save();
  return { status: "added", track: snapshot };
}

module.exports = { addFavourite, favouriteSnapshot };
