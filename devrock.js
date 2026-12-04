const config = require("./src/config");
const { ClusterManager } = require("discord-hybrid-sharding");
const Logger = require("./src/utils/logger");
const express = require("express");

const PORT = Number(process.env.PORT || 3000);

const manager = new ClusterManager("./index.js", {
  totalShards: "auto",
  shardsPerCluster: 1,
  mode: "process",
  token: config.token,
  respawn: true,
  restarts: {
    max: 5,
    interval: 1000,
  },
});

// Render needs the service to bind to a port. This lightweight health server
// keeps the web service alive and gives Render a health check endpoint.
const app = express();
app.get("/", (req, res) => {
  res.type("text").send("Vybe is online.");
});
app.get("/health", (req, res) => {
  res.json({ status: "ok", uptime: Math.floor(process.uptime()) });
});

const server = app.listen(PORT, () => {
  Logger.system(`Health server listening on port ${PORT}`);
});
server.on("error", (error) => {
  Logger.log(`Health server error: ${error.message}`, "warn");
});

manager.on("clusterCreate", (cluster) => {
  Logger.system(`Started Cluster #${cluster.id}`);
});

function shutdown(signal) {
  Logger.system(`Received ${signal}. Shutting down Vybe...`);
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 5000).unref();
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));

console.clear();
console.log(`\x1b[36m
    ( o.o )  VYBE
   ( > ^ < ) BOT
\x1b[0m`);
Logger.ready("System Initialized! Spawning Clusters...");

manager.spawn({ timeout: -1 });
