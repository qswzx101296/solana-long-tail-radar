'use strict';
const { handleCoinGecko } = require('../../lib/proxy-core');

module.exports = function handler(req, res) {
  const id = req && req.query ? req.query.id : undefined;
  return handleCoinGecko(req, res, 'coin', id);
};
