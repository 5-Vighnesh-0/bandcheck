import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { analyze, fingerprint, fits, record, shouldRead } from '../site/engine.js';
import { SAMPLE } from '../site/sample.js';

const gradle = (dep = '') => ({ path: 'app/build.gradle', text: `plugins { id 'com.android.application' }\n${dep}` });
const DEP = "implementation 'com.google.android.play:age-signals:0.0.6'";
const GOOD_KT = 'manager.requestAgeSignalsAccess(req)\nif (s == AgeSignalsStatus.VERIFICATION_REQUIRED) openPlay()\nmanager.checkAgeSignals(r)';
const kt = (text) => ({ path: 'app/src/main/java/Main.kt', text });
const pbx = { path: 'ios/App.xcodeproj/project.pbxproj', text: 'IPHONEOS_DEPLOYMENT_TARGET = 17.0;' };
const swift = (text) => ({ path: 'ios/App/App.swift', text });
const entitlements = { path: 'ios/App/App.entitlements', text: '<key>com.apple.developer.declared-age-range</key>\n<true/>' };
const levels = (files) => analyze(files).findings.map((f) => `${f.platform}:${f.level}`);

test('Android app with no request is missing', () => assert.deepEqual(levels([gradle(), kt('fun main() {}')]), ['android:missing']));
test('complete Android request passes cleanly', () => assert.deepEqual(levels([gradle(DEP), kt(GOOD_KT)]), ['android:ok']));
test('dependency without a call is still missing', () => assert.deepEqual(levels([gradle(DEP), kt('')]), ['android:missing']));
test('commented-out calls do not count', () => {
  assert.deepEqual(levels([gradle(DEP), kt('// manager.checkAgeSignals(r)\n/* manager.checkAgeSignals(r) */')]), ['android:missing']);
});
test('a URL is not mistaken for a comment', () => {
  assert.deepEqual(levels([gradle(DEP), kt(`val u = "https://x.dev"; ${GOOD_KT}`)]), ['android:ok']);
});
test('calls that exist only in tests do not count', () => {
  assert.deepEqual(levels([gradle(DEP), { path: 'app/src/test/java/T.kt', text: GOOD_KT }]), ['android:missing']);
});
test('version catalog versions are resolved', () => {
  const toml = (v) => ({ path: 'gradle/libs.versions.toml', text: `[versions]\nageSignals = "${v}"\n[libraries]\nage = { module = "com.google.android.play:age-signals", version.ref = "ageSignals" }` });
  assert.deepEqual(levels([gradle(), toml('0.0.4'), kt(GOOD_KT)]), ['android:fix', 'android:ok']);
  assert.deepEqual(levels([gradle(), toml('0.0.6'), kt(GOOD_KT)]), ['android:ok']);
});
test('catalog group and name form is recognised', () => {
  const toml = { path: 'gradle/libs.versions.toml', text: 'age = { group = "com.google.android.play", name = "age-signals", version = "0.0.10" }' };
  assert.deepEqual(levels([gradle(), toml, kt(GOOD_KT)]), ['android:ok']);
});
test('iOS request needs the entitlement', () => {
  const code = 'import DeclaredAgeRange\nlet r = try await AgeRangeService.shared.requestAgeRange(ageGates: 13, 16, 18, in: vc)\ncase .declinedSharing: break';
  assert.deepEqual(levels([pbx, swift(code)]), ['ios:fix', 'ios:ok']);
  assert.deepEqual(levels([pbx, swift(code), entitlements]), ['ios:ok']);
});
test('iOS entitlement without a call is missing', () => assert.deepEqual(levels([pbx, swift(''), entitlements]), ['ios:missing']));
test('Expo app is both platforms and accepts a wrapper', () => {
  const pkg = { path: 'package.json', text: '{"dependencies":{"expo":"1","expo-age-range":"1"}}' };
  const app = { path: 'app.json', text: '{"expo":{"ios":{"entitlements":{"com.apple.developer.declared-age-range":true}}}}' };
  assert.deepEqual(levels([pkg, app]), ['android:missing', 'ios:missing']);
  const use = { path: 'App.tsx', text: "import * as AgeRange from 'expo-age-range'\nawait AgeRange.requestAgeRangeAsync({})" };
  assert.deepEqual(levels([pkg, app, use]), ['android:check', 'android:ok', 'ios:ok']);
  assert.deepEqual(levels([pkg, app, { ...use, path: 'age.ios.ts' }]), ['android:missing', 'ios:ok']);
  assert.deepEqual(levels([pkg, { path: 'app.config.ts', text: "export default { platforms: ['ios'] }" }]), ['ios:missing']);
});
test('an Android-only wrapper does not cover iOS', () => {
  const pkg = { path: 'package.json', text: '{"dependencies":{"@capgo/capacitor-android-age-signals":"1"}}' };
  const use = { path: 'src/a.ts', text: "import { AgeSignals } from '@capgo/capacitor-android-age-signals'\nAgeSignals.checkAgeSignals()" };
  assert.deepEqual(levels([gradle(), pbx, pkg, use]), ['ios:missing', 'android:fix']);
});
test('age code beside analytics is flagged', () => {
  assert.ok(levels([gradle(DEP), kt(`${GOOD_KT}\nval a: AgeSignalsResult\nanalytics.logEvent("age")`)]).includes('both:check'));
});
test('naming a wrapper is not the same as using it', () => {
  const pkg = { path: 'package.json', text: '{"dependencies":{"expo":"1","expo-age-range":"1"}}' };
  for (const text of ["plugins: ['expo-age-range']", "jest.mock('expo-age-range', () => ({}))", "import type { AgeRangeResponse } from 'expo-age-range'"]) {
    assert.deepEqual(levels([pkg, { path: 'setup.ts', text }]), ['android:missing', 'ios:missing'], text);
  }
  assert.deepEqual(levels([pkg, { path: 'a.ts', text: "import * as A from 'expo-age-range'" }]), ['android:check', 'ios:check']);
});
test('Cordova needs real age code, not a similar word', () => {
  const base = [{ path: 'config.xml', text: '<platform name="android" />' }, { path: 'package.json', text: '{"devDependencies":{"cordova-plugin-play-age-signals":"1"}}' }];
  assert.deepEqual(levels([...base, { path: 'www/js/a.js', text: 'var pageRange = [1, 5]' }]), ['android:missing']);
  assert.deepEqual(levels([...base, { path: 'www/js/a.js', text: 'cordova.plugins.AgeSignals.check()' }]), ['android:check', 'android:ok']);
});
test('text and stubs that mention the call do not count', () => {
  assert.deepEqual(levels([gradle(DEP), kt('TODO("call checkAgeSignals() later")')]), ['android:missing']);
  assert.deepEqual(levels([gradle(), kt('fun checkAgeSignals() { }')]), ['android:missing']);
  assert.deepEqual(levels([gradle(DEP), { path: 'app/src/sharedTest/T.kt', text: GOOD_KT }]), ['android:missing']);
});
test('strings that look like comments do not hide code', () => {
  assert.deepEqual(levels([gradle(DEP), kt(`pick("image/*")\n${GOOD_KT}\n/* end */`)]), ['android:ok']);
});
test('an unused SwiftUI declaration and Mac-only code are not iOS requests', () => {
  assert.deepEqual(levels([pbx, entitlements, swift('import DeclaredAgeRange\n@Environment(\\.requestAgeRange) var requestAgeRange')]), ['ios:missing']);
  assert.deepEqual(levels([pbx, { path: 'macos/Runner/A.swift', text: 'import DeclaredAgeRange\nrequestAgeRange(ageGates: 13)' }]), ['ios:missing']);
});
test('a folder with two apps says so', () => {
  const second = { ...gradle(), path: 'other/build.gradle' };
  assert.deepEqual(levels([gradle(DEP), second, kt(GOOD_KT)]), ['both:check', 'android:ok']);
  const root = { path: 'build.gradle.kts', text: 'plugins { id("com.android.application") version "9" apply false }' };
  assert.deepEqual(levels([gradle(DEP), root, kt(GOOD_KT)]), ['android:ok']);
});
test('Vue components are read', () => {
  const pkg = { path: 'package.json', text: '{"dependencies":{"@capawesome/capacitor-age-signals":"1"}}' };
  const vue = { path: 'src/App.vue', text: "<script setup>\nimport { AgeSignals } from '@capawesome/capacitor-age-signals'\nAgeSignals.requestAgeRange()\n</script>" };
  assert.deepEqual(levels([gradle(), pkg, vue]), ['android:check', 'android:ok']);
});
test('a Cordova plugin copied into platforms is not the app asking', () => {
  const pkg = { path: 'package.json', text: '{"devDependencies":{"cordova-android":"1","cordova-plugin-play-age-signals":"1"}}' };
  assert.deepEqual(levels([pkg, { path: 'platforms/android/app/src/main/java/P.java', text: 'm.checkAgeSignals(r);' }]), ['android:missing']);
});
test('calls in other test folders do not count', () => {
  for (const dir of ['androidUnitTest', 'commonTest', 'testDebug']) {
    assert.deepEqual(levels([gradle(DEP), { path: `app/src/${dir}/T.kt`, text: GOOD_KT }]), ['android:missing'], dir);
  }
});
test('malformed config files do not crash the scan', () => {
  const toml = { path: 'gradle/libs.versions.toml', text: 'age = { module = "com.google.android.play:age-signals", version.ref = "(" }' };
  assert.deepEqual(levels([gradle(), toml, { path: 'package.json', text: 'null' }, kt(GOOD_KT)]), ['android:check', 'android:ok']);
});
test('hostile files finish quickly', () => {
  const size = 256 * 1024;
  const started = performance.now();
  analyze([
    { path: 'pubspec.yaml', text: '\n'.repeat(size) },
    { path: 'build.gradle', text: 'android.'.repeat(size / 8) },
    { path: 'AndroidManifest.xml', text: '<!--'.repeat(size / 4) },
    { path: 'a.js', text: '/*'.repeat(size / 2) },
  ]);
  assert.ok(performance.now() - started < 2000);
});
test('unrelated folders report no platform', () => assert.deepEqual(analyze([{ path: 'index.js', text: '' }]).platforms, []));
test('dependencies and hidden folders are skipped', () => {
  for (const p of ['node_modules/a/b.js', 'ios/Pods/X/y.swift', '.git/a.kt', 'app/build/x.java']) assert.equal(shouldRead(p), false, p);
  assert.equal(shouldRead('src/latest/a.kt'), true);
});
test('a large Xcode project file is still read', () => {
  assert.equal(fits('ios/App.xcodeproj/project.pbxproj', 1_346_872), true);
  assert.equal(fits('src/generated.kt', 1_346_872), false);
});
test('sample shows every problem level the page promises', () => {
  assert.deepEqual(levels(SAMPLE), ['ios:missing', 'android:fix', 'android:fix', 'android:fix', 'android:ok']);
});
test('fingerprint ignores order but not content', async () => {
  const [a, b] = [{ path: 'a', text: '1' }, { path: 'b', text: '2' }];
  assert.equal(await fingerprint([a, b]), await fingerprint([b, a]));
  assert.notEqual(await fingerprint([a]), await fingerprint([{ path: 'a', text: '2' }]));
});
test('record keeps user text inside its table cell', () => {
  const md = record({ app: 'A|B\nC', date: 'd', hash: 'h', result: analyze(SAMPLE), decisions: [{ choice: 'No change', why: 'x | y' }], laws: [] });
  assert.match(md, /# Age signal record: A\\\|B C\n/);
  assert.match(md, /\| Under 13 \| No change \| x \\\| y \|/);
  assert.match(md, /not legal advice/);
});
test('command line exit codes: 1 for gaps, 0 when complete, 2 when unreadable', () => {
  const run = (files) => {
    const dir = mkdtempSync(join(tmpdir(), 'bandcheck-'));
    try {
      for (const f of files) { mkdirSync(join(dir, dirname(f.path)), { recursive: true }); writeFileSync(join(dir, f.path), f.text); }
      return spawnSync(process.execPath, ['bin/bandcheck.js', dir]).status;
    } finally { rmSync(dir, { recursive: true }); }
  };
  assert.equal(run(SAMPLE), 1);
  assert.equal(run([gradle(DEP), kt(GOOD_KT)]), 0);
  assert.equal(run([]), 2);
  assert.equal(spawnSync(process.execPath, ['bin/bandcheck.js', '/no/such/dir']).status, 2);
});
test('the code in the guide passes the check', () => {
  const page = readFileSync(new URL('../site/guide.html', import.meta.url), 'utf8');
  const snippet = (id) => page.split(`id="${id}"><code>`)[1].split('</code>')[0].replaceAll('&gt;', '>');
  assert.deepEqual(levels([gradle(snippet('gradle')), kt(snippet('kotlin')), pbx, swift(snippet('swift')), entitlements]), ['android:ok', 'ios:ok']);
});
