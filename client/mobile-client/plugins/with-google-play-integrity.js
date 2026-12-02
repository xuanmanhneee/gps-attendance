const path = require('node:path');
const {
  createRunOncePlugin,
  withAppBuildGradle,
  withMainApplication,
  withSettingsGradle,
} = require('expo/config-plugins');

const withGooglePlayIntegrity = (config) => {
  config = withSettingsGradle(config, (mod) => {
    const packageAndroidPath = path.join(
      path.dirname(require.resolve('react-native-google-play-integrity/package.json')),
      'android',
    );
    const relativeAndroidPath = path
      .relative(
        path.join(mod.modRequest.projectRoot, 'android'),
        packageAndroidPath,
      )
      .split(path.sep)
      .join('/');
    const include =
      "\ninclude ':react-native-google-play-integrity'\n" +
      "project(':react-native-google-play-integrity').projectDir = " +
      `new File(rootProject.projectDir, '${relativeAndroidPath}')\n`;
    if (!mod.modResults.contents.includes("include ':react-native-google-play-integrity'")) {
      mod.modResults.contents += include;
    }
    return mod;
  });

  config = withAppBuildGradle(config, (mod) => {
    const dependency =
      "    implementation project(':react-native-google-play-integrity')";
    if (!mod.modResults.contents.includes(dependency)) {
      const dependencyBlock = /dependencies\s*\{/;
      if (!dependencyBlock.test(mod.modResults.contents)) {
        throw new Error('Could not locate dependencies block in app/build.gradle');
      }
      mod.modResults.contents = mod.modResults.contents.replace(
        dependencyBlock,
        (match) => `${match}\n${dependency}`,
      );
    }
    return mod;
  });

  return withMainApplication(config, (mod) => {
    if (mod.modResults.language !== 'kt') {
      throw new Error('Google Play Integrity plugin requires Kotlin MainApplication');
    }

    let contents = mod.modResults.contents;
    const packageImport =
      'import sk.kedros.playintegrity.RNGooglePlayIntegrityPackage';
    if (!contents.includes(packageImport)) {
      contents = contents.replace(
        /^(package [^\n]+\n)/m,
        `$1\n${packageImport}\n`,
      );
    }

    const packageList = /PackageList\(this\)\.packages\.apply\s*\{/;
    if (!packageList.test(contents)) {
      throw new Error('Could not locate React Native package list in MainApplication.kt');
    }
    if (!contents.includes('add(RNGooglePlayIntegrityPackage())')) {
      contents = contents.replace(
        packageList,
        (match) => `${match}\n          add(RNGooglePlayIntegrityPackage())`,
      );
    }
    mod.modResults.contents = contents;
    return mod;
  });
};

module.exports = createRunOncePlugin(
  withGooglePlayIntegrity,
  'with-google-play-integrity',
  '1.0.0',
);
