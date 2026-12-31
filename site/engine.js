// Files in, findings out. No I/O, so the website and the command line give the same answer.
export const VERSION = '0.1.0';
export const RULES_CHECKED = '2026-12-30';

const SKIP_DIR = /(^|\/)(node_modules|Pods|Carthage|DerivedData|build|dist|vendor|\.[^/]+|tests?|testing|(?:shared|common|android\w*)Test|src\/(?:test[A-Z]\w*|\w+Test\w*)|__tests__|__mocks__|[^/]*Tests)\//;
const SKIP_FILE = /\.(test|spec)\.[jt]sx?$|_test\.dart$/;
const CODE = /\.(kt|java|swift|m|mm|dart|vue|svelte|[cm]?[jt]sx?)$/;
const CONFIG = /(^|\/)(build\.gradle(\.kts)?|[^/]*\.versions\.toml|AndroidManifest\.xml|project\.pbxproj|Podfile|pubspec\.yaml|package\.json|app\.json|config\.xml|[^/]+\.entitlements)$/;

export const shouldRead = (path) =>
  !SKIP_DIR.test(path) && !SKIP_FILE.test(path) && (CODE.test(path) || CONFIG.test(path));

// Source files over 1 MB are generated code, but a large app's Xcode project file is often bigger.
export const fits = (path, bytes) => bytes <= (path.endsWith('.pbxproj') ? 20_000_000 : 1_000_000);

// These bundle a Google library too old to ask for access (npm packages read on 30 December 2026).
const STALE_WRAPPERS = new Set(['@capgo/capacitor-android-age-signals', 'react-native-store-age-signals-native-modules']);
// Libraries that wrap the store APIs, and the platforms each one covers.
const WRAPPERS = {
  'expo-age-range': ['android', 'ios'],
  'react-native-age-signals': ['android', 'ios'],
  'react-native-play-age-range-declaration': ['android', 'ios'],
  'react-native-store-age-signals-native-modules': ['android', 'ios'],
  '@capgo/capacitor-age-range': ['android', 'ios'],
  '@capawesome/capacitor-age-signals': ['android', 'ios'],
  '@capgo/capacitor-android-age-signals': ['android'],
  'cordova-plugin-play-age-signals': ['android'],
  '@globules-io/cordova-plugin-google-play-age': ['android'],
  age_range_signals: ['android', 'ios'],
};

const GOOGLE = 'https://developer.android.com/google/play/age-signals/';
const APPLE = 'https://developer.apple.com/documentation/declaredagerange/requesting-people-share-their-age-range-with-your-app';
const ENTITLEMENT = 'com.apple.developer.declared-age-range';
const TRACKING = /FirebaseAnalytics|\blogEvent\s*\(|setUserProperty|mixpanel|amplitude|appsflyer|posthog|MobileAds|\bAdRequest\b/i;

// Commented-out code must not count as a working request.
function stripComments({ path, text }) {
  if (/\.(xml|entitlements)$/.test(path)) return text.replace(/<!--[\s\S]*?(?:-->|$)/g, '');
  if (/\.(yaml|toml)$|Podfile$/.test(path)) return text.replace(/(^|\s)#.*$/gm, '$1');
  if (/\.json$|\.pbxproj$/.test(path)) return text;
  // Match strings first, so "image/*" and "https://" are kept.
  return text.replace(/("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?(?:\*\/|$)|(?<!:)\/\/.*/g,
    (match, string) => string ?? match.replace(/[^\n]/g, ''));
}

const older = (a, b) => {
  const [x, y] = [a, b].map((v) => v.split('.').map((n) => parseInt(n, 10) || 0));
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) < (y[i] ?? 0);
  return false;
};

const json = (text) => { try { return JSON.parse(text.replace(/^\uFEFF/, '')) ?? {}; } catch { return {}; } };

export function analyze(input) {
  const files = input.filter((f) => shouldRead(f.path)).map((f) => ({ path: f.path, text: stripComments(f) }));
  const find = (list, re) => {
    for (const f of list) {
      const m = re.exec(f.text);
      if (m) return { file: f.path, line: f.text.slice(0, m.index).split('\n').length, match: m };
    }
    return null;
  };
  const named = (re) => files.filter((f) => re.test(f.path));

  const packages = named(/(^|\/)package\.json$/).map((f) => json(f.text));
  const deps = new Set(packages.flatMap((p) => Object.keys({ ...p.dependencies, ...p.devDependencies })));
  for (const f of named(/(^|\/)pubspec\.yaml$/)) if (/^[ \t]+age_range_signals[ \t]*:/m.test(f.text)) deps.add('age_range_signals');

  // Cordova copies its plugins' own source into these folders, which is not the app asking.
  const isCordova = deps.has('cordova-android') || deps.has('cordova-ios') || files.some((f) => f.path === 'config.xml');
  const code = files.filter((f) => CODE.test(f.path) && !(isCordova && /(^|\/)(platforms|plugins)\//.test(f.path)));

  const expoJson = named(/(^|\/)app\.json$/).map((f) => json(f.text).expo).find(Boolean);
  const expoCode = find(named(/(^|\/)app\.config\.[cm]?[jt]s$/), /\bplatforms\s*:\s*\[([^\]]*)\]/)?.match[1].match(/\w+/g);
  const expoPlatforms = deps.has('expo') ? expoCode ?? expoJson?.platforms ?? ['android', 'ios'] : [];
  const cordova = (name) => deps.has(`cordova-${name}`) || find(named(/(^|\/)config\.xml$/), new RegExp(`<platform\\s+name="${name}"`));
  const androidApps = named(/build\.gradle(\.kts)?$/).filter((f) => /\bandroid[.\w]{0,80}\.application\b(?!.*\bapply\(?\s*false)/.test(f.text));
  const iosApps = named(/project\.pbxproj$/).filter((f) => /IPHONEOS_DEPLOYMENT_TARGET/.test(f.text));
  const platforms = [];
  if (expoPlatforms.includes('android') || androidApps.length || cordova('android')
    || find(named(/AndroidManifest\.xml$/), /android\.intent\.category\.LAUNCHER/)) platforms.push('android');
  if (expoPlatforms.includes('ios') || iosApps.length || cordova('ios')) platforms.push('ios');
  const several = Math.max(androidApps.length, iosApps.length, packages.filter((p) => p.dependencies?.expo).length) > 1;

  const findings = [];
  const add = (level, platform, title, fix, source, at) =>
    findings.push({ level, platform, title, fix, source, ...(at && { file: at.file, line: at.line }) });

  // Which wrapper library is installed for a platform, where it is imported, and where it is called.
  const wrapperFor = (platform) => {
    const other = platform === 'ios' ? /\.android\.\w+$/ : /\.ios\.\w+$/;
    const own = code.filter((f) => !other.test(f.path));
    const installed = Object.keys(WRAPPERS).filter((name) => deps.has(name) && WRAPPERS[name].includes(platform)).map((name) => {
      if (name.includes('cordova')) return { name, call: find(own, /(?<![A-Za-z])age[_-]?(signals|range)|Age(Signals|Range)/) };
      const from = new RegExp(`^(?!\\s*(?:import|export)\\s+type\\b).*(?:\\bfrom\\s*|\\bimport\\s*\\(?\\s*|\\brequire\\(\\s*)['"](package:)?${name.replace(/[/.]/g, '\\$&')}(/[^'"]*)?['"]`, 'm');
      const importers = own.filter((f) => from.test(f.text));
      return { name, imported: find(importers, from), call: find(importers, /\b\w*(AgeRange|AgeSignals|OlderThan)\w*\s*\(/) };
    });
    return installed.find((w) => w.call) ?? installed.find((w) => w.imported) ?? installed[0];
  };

  if (platforms.includes('android')) {
    const wrapper = wrapperFor('android');
    const native = code.filter((f) => /\.(kt|java)$/.test(f.path));
    const call = find(native, /\.\s*checkAgeSignals\s*\(/);
    const dep = find(named(/\.gradle(\.kts)?$|\.toml$/), /com\.google\.android\.play(?::|"\s*,\s*name\s*[=:]\s*")age-signals(?::([\w.-]+))?/);
    if (call) {
      add('ok', 'android', 'Your Android code asks Google Play for the age signal', 'Run it on a real device to confirm an answer comes back.', `${GOOGLE}test-age-signals-api`, call);
      let version = dep?.match[1];
      if (dep && !version) {
        const toml = files.find((f) => f.path === dep.file).text;
        const entry = toml.split('\n')[dep.line - 1];
        const ref = /version\.ref\s*=\s*"([^"]+)"/.exec(entry)?.[1];
        version = /version\s*=\s*"([^"]+)"/.exec(entry)?.[1]
          ?? (ref && new RegExp(`^[ \\t]*${ref.replace(/\W/g, '\\$&')}[ \\t]*=[ \\t]*"([^"]+)"`, 'm').exec(toml)?.[1]);
      }
      if (version && older(version, '0.0.6')) {
        add('fix', 'android', `Age signals library ${version} is out of date`, 'Move to 0.0.6. Google returns answers worldwide from that version; older ones only cover some regions.', `${GOOGLE}use-age-signals-api`, dep);
      } else if (!version) {
        add('check', 'android', 'We could not read your age signals library version', 'Make sure the build uses com.google.android.play:age-signals 0.0.6 or newer.', `${GOOGLE}use-age-signals-api`);
      }
      if (!find(native, /\.\s*requestAgeSignalsAccess\s*\(/)) {
        add('fix', 'android', 'The app never asks for permission to read the age signal', 'Since 0.0.4 you must call requestAgeSignalsAccess() before checkAgeSignals().', `${GOOGLE}release-notes`, call);
      } else if (!find(native, /\bVERIFICATION_REQUIRED\b/)) {
        add('check', 'android', 'No handling found for users who still have to verify their age', 'When the status is VERIFICATION_REQUIRED, send the user to the Play Store to finish.', `${GOOGLE}request-age-signals`, call);
      }
      const status = find(native.filter((f) => /agesignals/i.test(f.text)), /\buserStatus\s*\(/);
      if (status) add('fix', 'android', 'The app reads userStatus, which Google has retired', 'Use ageRangeSource and significantChangeStatus instead.', `${GOOGLE}release-notes`, status);
    } else if (wrapper?.call && STALE_WRAPPERS.has(wrapper.name)) {
      add('fix', 'android', `${wrapper.name} uses a Google library that is too old`, 'It cannot ask for access, which Google has required since 0.0.4. Switch to a library built on age-signals 0.0.6.', `${GOOGLE}release-notes`, wrapper.call);
    } else if (wrapper?.call) {
      add('ok', 'android', `Your app uses ${wrapper.name} for the Android age signal`, 'Run it on a real device to confirm an answer comes back.', `${GOOGLE}test-age-signals-api`, wrapper.call);
      add('check', 'android', `Check which Google library ${wrapper.name} includes`, 'Your installed version should include age-signals 0.0.6. Older ones only return answers in some regions.', `${GOOGLE}release-notes`);
    } else if (wrapper?.imported) {
      add('check', 'android', `Your app imports ${wrapper.name}, but we found no call`, 'Make sure the signal is requested when the app launches.', `${GOOGLE}request-age-signals`, wrapper.imported);
    } else if (dep || wrapper) {
      add('missing', 'android', 'An age signals library is installed, but nothing calls it', 'Request the signal when the app launches.', `${GOOGLE}request-age-signals`, dep);
    } else {
      add('missing', 'android', 'Your Android app does not ask for the age signal', 'Add com.google.android.play:age-signals:0.0.6 and request the signal when the app launches.', `${GOOGLE}use-age-signals-api`);
    }
  }

  if (platforms.includes('ios')) {
    const wrapper = wrapperFor('ios');
    const notMac = (f) => !/(^|\/)macos\//i.test(f.path);
    const swift = code.filter((f) => notMac(f) && f.path.endsWith('.swift') && /DeclaredAgeRange/.test(f.text));
    const call = find(swift, /\(\s*ageGates\s*:/);
    const key = ENTITLEMENT.replace(/\./g, '\\.');
    const targets = named(/\.entitlements$/).filter(notMac);
    const entitledTargets = targets.filter((f) => new RegExp(`${key}</key>\\s*<true\\s*/>`).test(f.text));
    const entitled = entitledTargets.length > 0
      || find(named(/(^|\/)app\.(json|config\.[cm]?[jt]s)$/), new RegExp(`${key}['"]\\s*:\\s*true`));
    if (call || wrapper?.call) {
      add('ok', 'ios', call ? 'Your iOS code asks for the declared age range' : `Your app uses ${wrapper.name} for the iOS age range`, 'Run it on a real device to confirm an answer comes back.', APPLE, call ?? wrapper.call);
      if (!entitled) add(call ? 'fix' : 'check', 'ios', 'The Declared Age Range entitlement was not found', `Turn on the Declared Age Range capability in Xcode. It adds ${ENTITLEMENT}.`, APPLE);
      else if (entitledTargets.length && entitledTargets.length < targets.length) add('check', 'ios', 'Only some of your targets have the age range entitlement', 'Make sure the main app target is one of them.', APPLE, { file: entitledTargets[0].path, line: 1 });
      if (call && !find(swift, /\bdeclinedSharing\b|\bguard\s+case\s+(let\s+)?\.sharing\b/)) add('check', 'ios', 'No handling found for people who decline to share their age', 'Handle the declinedSharing response and decide what those people see.', APPLE, call);
    } else if (wrapper?.imported) {
      add('check', 'ios', `Your app imports ${wrapper.name}, but we found no call`, 'Make sure the age range is requested when the app launches.', APPLE, wrapper.imported);
    } else {
      add('missing', 'ios', entitled || wrapper ? 'Age range support is set up on iOS, but nothing calls it' : 'Your iOS app does not ask for the age range', 'Turn on the Declared Age Range capability and call requestAgeRange when the app launches.', APPLE);
    }
  }

  const mixed = code.find((f) => /AgeSignals|AgeRangeService|requestAgeRange|age_range_signals|\bage-(signals|range)/.test(f.text) && TRACKING.test(f.text));
  if (mixed && platforms.length) {
    const onPlay = platforms.includes('android');
    add('check', 'both', 'Age and analytics or ads code share a file', `Check that the age signal never reaches analytics or ads.${onPlay ? ' Google allows it only for age-appropriate experiences.' : ''}`, onPlay ? `${GOOGLE}overview` : APPLE, { file: mixed.path, line: 1 });
  }
  if (several) add('check', 'both', 'This folder holds more than one app', 'One app that asks can hide another that does not. Scan each app folder separately.', 'https://github.com/5-Vighnesh-0/bandcheck#what-it-cannot-do');

  const order = ['missing', 'fix', 'check', 'ok'];
  findings.sort((a, b) => order.indexOf(a.level) - order.indexOf(b.level));
  return { platforms, findings, filesRead: files.length };
}

export async function fingerprint(files) {
  const body = [...files].sort((a, b) => (a.path < b.path ? -1 : 1)).map((f) => `${f.path}\0${f.text}\0`).join('');
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(body));
  return [...new Uint8Array(hash)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const BANDS = ['Under 13', '13 to 15', '16 to 17', '18 and over', 'No answer'];
export const LEVELS = { missing: 'Missing', fix: 'Fix', check: 'Check', ok: 'Found' };

// User text goes into a table, so pipes and line breaks must not break the row.
const cell = (s) => String(s || '').replace(/\s+/g, ' ').replace(/[|\\]/g, '\\$&').trim();

export function record({ app, version, person, date, hash, result, decisions, laws }) {
  const blank = '_not filled in_';
  return `# Age signal record: ${cell(app) || 'unnamed app'}

| | |
|---|---|
| App version | ${cell(version) || blank} |
| Decided by | ${cell(person) || blank} |
| Date | ${date} |
| Platforms found | ${result.platforms.join(', ')} |
| Files read | ${result.filesRead} |
| Fingerprint of those files (SHA-256) | ${hash} |
| Checked with | Bandcheck ${VERSION}, rules last checked ${RULES_CHECKED} |

## What each age band sees

| Age band | Decision | Reason |
|---|---|---|
${BANDS.map((b, i) => `| ${b} | ${cell(decisions[i]?.choice) || blank} | ${cell(decisions[i]?.why) || blank} |`).join('\n')}

## What the scan found

${result.findings.map((f) => `- **${LEVELS[f.level]}** (${f.platform}): ${f.title}.${f.file ? ` \`${f.file}:${f.line}\`` : ''} ${f.fix}`).join('\n')}

## Places this app is offered

${laws.map((l) => `- **${l.place}**, ${l.when}: ${l.what} ${l.source}`).join('\n') || blank}

---
This is a record of a code scan and of decisions made by the app's owner. It is not legal advice and does not show that the app complies with any law.
`;
}
