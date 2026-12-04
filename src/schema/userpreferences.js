const createModel = require("../database/model");

module.exports = createModel("userpreferences", {
  musicSource: "ytmsearch",
  createdAt: () => new Date(),
  updatedAt: () => new Date(),
});
