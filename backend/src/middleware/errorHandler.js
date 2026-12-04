const { maskCardNumbers } = require('../lib/redact');

// Last stop for errors (DP-44). Always answers with JSON and never sends back
// or logs the request body, which may hold card details.
// eslint-disable-next-line no-unused-vars
function errorHandler(err, req, res, next) {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Request body is not valid JSON' });
  }
  if (err && err.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request body is too large' });
  }
  console.error('Unhandled error:', maskCardNumbers(err && err.message));
  return res.status(500).json({ error: 'Internal server error' });
}

module.exports = { errorHandler };
