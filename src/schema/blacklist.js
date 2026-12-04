const createModel = require("../database/model");

module.exports = createModel("blacklist", {
  type: "user",
  timestamp: () => new Date(),
});
