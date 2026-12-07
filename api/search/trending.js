'use strict';
const { handleCoinGecko } = require('../../lib/proxy-core');

module.exports = function handler(req, res) {
  return handleCoinGecko(req, res, 'trending');
};
