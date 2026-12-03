const {
  createRunOncePlugin,
  withEntitlementsPlist,
} = require('expo/config-plugins');

const withAppleAppAttest = (config) => {
  const environment =
    process.env.APPLE_APP_ATTEST_ENVIRONMENT ?? 'development';
  if (!['development', 'production'].includes(environment)) {
    throw new Error(
      'APPLE_APP_ATTEST_ENVIRONMENT must be development or production',
    );
  }

  return withEntitlementsPlist(config, (mod) => {
    mod.modResults['com.apple.developer.devicecheck.appattest-environment'] =
      environment;
    return mod;
  });
};

module.exports = createRunOncePlugin(
  withAppleAppAttest,
  'with-apple-app-attest',
  '1.0.0',
);
