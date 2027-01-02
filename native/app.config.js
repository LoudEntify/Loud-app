// app.json, plus Firebase's file when it is here. Android only hands out a
// push address to a build that carries it (docs/NEEDS_KOREY.md); without it
// the build still works and says so about messages while it is running.
const { existsSync } = require('fs');
const { join } = require('path');

module.exports = ({ config }) => (existsSync(join(__dirname, 'google-services.json'))
  ? { ...config, android: { ...config.android, googleServicesFile: './google-services.json' } }
  : config);
