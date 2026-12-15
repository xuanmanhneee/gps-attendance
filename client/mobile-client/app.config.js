module.exports = ({ config }) => {
  const packageName = process.env.ANDROID_PACKAGE?.trim();
  if (!packageName) return config;
  if (!/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/.test(packageName)) {
    throw new Error('ANDROID_PACKAGE không hợp lệ');
  }

  return { ...config, android: { ...config.android, package: packageName } };
};
