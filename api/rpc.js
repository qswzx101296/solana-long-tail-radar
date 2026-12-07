'use strict';
const { handleRpc } = require('../lib/proxy-core');

module.exports = function handler(req, res) {
  return handleRpc(req, res);
};
