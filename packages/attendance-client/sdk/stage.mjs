import { cpSync, readFileSync, writeFileSync } from 'node:fs';

const native = '../../client/mobile-client/modules/attendance-key';
for (const file of ['package.json', 'README.md']) {
  cpSync('sdk/' + file, 'dist/' + file);
}
for (const file of ['android/build.gradle', 'android/src']) {
  cpSync(native + '/' + file, 'dist/' + file, { recursive: true });
}
const { android } = JSON.parse(
  readFileSync(native + '/expo-module.config.json', 'utf8'),
);
writeFileSync(
  'dist/expo-module.config.json',
  JSON.stringify({ platforms: ['android'], android }),
);
