import { analyze, fingerprint, record, shouldRead, fits, BANDS, LEVELS, RULES_CHECKED } from './engine.js';
import { LAWS } from './laws.js';
import { SAMPLE } from './sample.js';
import { CHECKOUT_URL, PRICE } from './config.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};
const CHOICES = ['No change', 'Some features limited', 'Parent approval needed', 'App not available', 'Treated as under 18'];
const EXAMPLE = 'Notes (a made-up sample)';
let scan = null;
let picks = 0;

$('checked').textContent = RULES_CHECKED;
// Links open in a new tab, because leaving this one can lose the scan and the decisions typed below it.
for (const law of LAWS) {
  const links = [el('a', { href: law.source, target: '_blank', rel: 'noopener' }, `Source: ${law.by}`)];
  if (law.official) links.push(el('a', { href: law.official, target: '_blank', rel: 'noopener' }, law.id === 'ca' ? 'Official text' : 'Google Play dates'));
  $('laws').append(el('li', {}, el('b', {}, law.place), el('p', { className: 'when' }, law.when), el('p', {}, law.what), el('p', { className: 'links' }, ...links)));
  $('places').append(el('label', {}, el('input', { type: 'checkbox', name: 'place', value: law.id, checked: true }), law.place));
}
[...BANDS.keys()].reverse().forEach((i) => {
  const select = el('select', { name: `choice${i}` }, el('option', { value: '' }, 'Choose a decision'), ...CHOICES.map((c) => el('option', {}, c)));
  select.setAttribute('aria-label', `${BANDS[i]}: decision`);
  const why = el('input', { name: `why${i}`, placeholder: 'Why?', autocomplete: 'off' });
  why.setAttribute('aria-label', `${BANDS[i]}: reason`);
  $('chart').append(el('div', { className: 'row' }, el('b', {}, BANDS[i]), select, why));
});

// Some browsers block storage. Those visitors get the record free, because paying could never unlock it.
let store;
try { store = localStorage; } catch { /* blocked */ }
if (CHECKOUT_URL && new URLSearchParams(location.search).has('paid')) {
  store?.setItem('paid', '1');
  history.replaceState(null, '', location.pathname);
  $('status').textContent = 'Thank you, your payment went through. Go back to the tab with your results to save the record. If it has closed, choose your folder again here.';
  $('status').focus();
}
const locked = () => CHECKOUT_URL && store && store.getItem('paid') !== '1';
const showPrice = () => {
  const free = CHECKOUT_URL ? '' : 'Free during launch.';
  $('price').textContent = locked() ? `${PRICE} per app, paid once.` : free;
  $('save').textContent = locked() ? `Buy the record for ${PRICE}` : 'Download the record';
  $('saved').textContent = '';
};
showPrice();
// Paying happens in another tab, which unlocks this one.
addEventListener('storage', showPrice);

const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

// Clear the last app first, so a failed scan can never be saved under its results.
function clear() {
  scan = null;
  $('results').hidden = $('decide').hidden = true;
  $('saved').textContent = '';
}

async function show(files, sample = false) {
  clear();
  const result = analyze(files);
  if (!result.platforms.length) {
    $('status').textContent = 'No iOS or Android app found in that folder. Choose the folder that holds your Xcode, Gradle, Flutter or Expo project.';
    return;
  }
  scan = { result, hash: await fingerprint(files) };
  $('status').textContent = '';
  const missing = result.findings.filter((f) => f.level === 'missing').length;
  const fixes = result.findings.filter((f) => f.level === 'fix').length;
  const app = sample ? 'This sample app' : 'Your app';
  let title = `${app} asks for the age signal`;
  if (missing === result.platforms.length) title = `${app} does not ask for the age signal`;
  else if (missing) title = `${app} is missing the request on one platform`;
  else if (fixes) title = `${app} has ${count(fixes, 'thing')} to fix`;
  else if (!result.findings.some((f) => f.level === 'ok')) title = 'We could not confirm that your app asks';
  $('results-title').textContent = title;
  $('results-sub').textContent = `Read ${count(result.filesRead, 'file')}. Found ${result.platforms.map((p) => (p === 'ios' ? 'iOS' : 'Android')).join(' and ')}.`;
  $('findings').replaceChildren(...result.findings.map((f) => el('li', {},
    el('strong', { className: f.level }, LEVELS[f.level]),
    el('div', {},
      el('h3', {}, f.title),
      el('p', {}, `${f.fix} `, el('a', { href: f.source, target: '_blank', rel: 'noopener' }, 'Read the docs')),
      ...(f.file ? [el('p', {}, el('code', {}, `${f.file}:${f.line}`))] : [])))));
  const name = $('form').elements.app;
  name.readOnly = sample; // a sample result must never be saved under a real app's name
  $('hint').textContent = sample ? 'This is the sample. Choose your app folder to make a record for your own app.' : '';
  if (sample) name.value = EXAMPLE;
  else if (name.value === EXAMPLE) name.value = '';
  $('results').hidden = $('decide').hidden = false;
}

// The page opens with a real result for a made-up app, so there is something to read before you scan.
// Someone coming back from paying has a message to read instead.
if (!$('status').textContent) show(SAMPLE, true);
$('sample').addEventListener('click', async () => {
  await show(SAMPLE, true);
  $('results-title').focus();
});
for (const button of document.querySelectorAll('.pick')) button.addEventListener('click', () => $('folder').click());
$('folder').addEventListener('change', async (event) => {
  const picked = [...event.target.files];
  event.target.value = '';
  if (!picked.length) return;
  clear();
  const pick = ++picks;
  $('status').textContent = 'Reading your project';
  $('check').scrollIntoView();
  try {
    const wanted = picked
      .map((file) => ({ file, path: file.webkitRelativePath.split('/').slice(1).join('/') }))
      .filter(({ file, path }) => shouldRead(path) && fits(path, file.size));
    const files = await Promise.all(wanted.map(async ({ file, path }) => ({ path, text: await file.text() })));
    if (pick !== picks) return; // another folder was chosen while this one was being read
    await show(files);
    $(scan ? 'results-title' : 'status').focus();
  } catch {
    if (pick !== picks) return;
    $('status').textContent = 'Your browser could not read some of those files. Close any program that is changing them, then choose the folder again.';
  }
});

$('form').addEventListener('submit', (event) => {
  event.preventDefault();
  if (locked()) {
    open(CHECKOUT_URL, '_blank', 'noopener');
    $('saved').textContent = 'Checkout opens in a new tab. If it did not, allow pop-ups and press the button again.';
    return;
  }
  const data = new FormData(event.target);
  const date = new Date().toISOString();
  const text = record({
    app: data.get('app'), version: data.get('version'), person: data.get('person'), date, ...scan,
    decisions: BANDS.map((_, i) => ({ choice: data.get(`choice${i}`), why: data.get(`why${i}`) })),
    laws: LAWS.filter((law) => data.getAll('place').includes(law.id)),
  });
  const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }));
  const name = `age-signal-record-${date.slice(0, 10)}.md`;
  el('a', { href: url, download: name }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  $('saved').textContent = `Downloaded ${name}. Keep it with your release notes.`;
});
