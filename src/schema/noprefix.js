const createModel = require("../database/model");

module.exports = createModel("noprefix", { noprefix: true, expiresAt: null });
