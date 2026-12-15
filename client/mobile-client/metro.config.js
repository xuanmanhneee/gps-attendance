const { getDefaultConfig } = require('expo/metro-config');

const config = getDefaultConfig(__dirname);

// Gradle truyền entry tương đối với thư mục app. Giữ watchFolders của monorepo.
if (process.argv.includes('export:embed')) {
  config.server.unstable_serverRoot = __dirname;
}

module.exports = config;
