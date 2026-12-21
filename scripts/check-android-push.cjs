// Local release and EAS preflight. Never print registration tokens, secrets or Firebase contents.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
process.chdir(path.resolve(__dirname, '..'));
const app = require('../app.json').expo;
const read = file => fs.readFileSync(file, 'utf8');
const plugin = app.plugins.find(p => Array.isArray(p) && p[0] === 'expo-notifications');
assert.equal(plugin?.[1]?.defaultChannel, 'default', 'Restore the Expo push plugin and default channel');
assert.ok(fs.existsSync(plugin[1].icon), 'Missing notification icon');
assert.ok(app.android.permissions.includes('android.permission.POST_NOTIFICATIONS'));
assert.equal(app.android.package, 'com.app.tukua');
const firebase = JSON.parse(read(app.android.googleServicesFile));
assert.equal(firebase.project_info.project_id, 'tukua-6a651');
assert.ok(firebase.client.some(c => c.client_info.android_client_info.package_name === app.android.package));
assert.match(read('src/navigation/MainTabs.tsx'), /<PushNotificationBootstrap\s*\/>/);
if (process.argv.includes('--native') || fs.existsSync('android/app/build.gradle')) {
  const gradle = read('android/app/build.gradle');
  assert.ok(gradle.includes('com.google.gms.google-services'));
  assert.equal(Number(gradle.match(/versionCode\s+(\d+)/)?.[1]), app.android.versionCode);
  assert.equal(gradle.match(/versionName\s+["']([^"']+)/)?.[1], app.version);
  const manifest = read('android/app/src/main/AndroidManifest.xml');
  assert.ok(manifest.includes('android.permission.POST_NOTIFICATIONS'));
  assert.match(manifest,/default_notification_channel_id"[^>]*android:value="default"/);
  assert.ok(JSON.stringify(JSON.parse(read('android/app/google-services.json'))) === JSON.stringify(firebase), 'Android Firebase config is stale. Regenerate the native project.');
}
console.log('Android notification configuration verified', app.version, app.android.versionCode);
