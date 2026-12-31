// Scroll choreography for the page. The checker in app.js works without any of this.
import { createBands } from './bands.js';

const $ = (id) => document.getElementById(id);
const calm = matchMedia('(prefers-reduced-motion: reduce), (max-width: 50rem) and (max-height: 28rem)'); // no room for the scene either
const narrow = matchMedia('(max-width: 50rem)');
const pinned = matchMedia('(min-width: 50.01rem) and (min-height: 46rem) and (prefers-reduced-motion: no-preference)');
const pointer = matchMedia('(hover: hover) and (pointer: fine)');
const clamp = (n, low = 0, high = 1) => Math.min(high, Math.max(low, n));
const ease = (n) => { const x = clamp(n); return x * x * (3 - 2 * x); };
const between = (n, from, to) => ease((n - from) / (to - from));
const mix = (a, b, n) => a + (b - a) * n;

const BANDS = [
  { label: 'UNDER 13', colour: '#ffd02e', ink: '#14201a' },
  { label: '13 TO 15', colour: '#ff7ab8', ink: '#14201a' },
  { label: '16 TO 17', colour: '#ff6a2b', ink: '#14201a' },
  { label: '18+', colour: '#8fd3ff', ink: '#14201a' },
];
const SHADE = '#084a30';
const SIZE = { half: 164, bend: 26, height: 66 };
const REST = { x: 0, y: 0, z: 0, rx: 0, ry: 0, rz: 0, loose: 1, round: 1, wrap: 1 };
const pose = (values) => ({ ...REST, ...values });
// Around the phone when the page opens, loose and untidy.
const OPENING = [
  pose({ y: 226, rx: 0.12, rz: 0.03 }),
  pose({ y: 108, rx: 0.36, rz: -0.17, loose: 1.3, round: 3.6 }),
  pose({ y: -34, rx: 0.1, rz: 0.05 }),
  pose({ y: -214, rx: 0.5, rz: 0.2, loose: 1.5, round: 5, wrap: 0.95 }),
];
// Thrown clear, past the viewer and away from the words.
const THROWN = [
  pose({ x: -260, y: 900, z: 420, rx: 0.9, rz: 0.7, wrap: 0.5, round: 3 }),
  pose({ x: 1100, y: 300, z: 300, rx: 0.4, rz: -0.8, wrap: 0.3, round: 4 }),
  pose({ x: 1150, y: -260, z: 380, rx: 1, rz: 0.5, wrap: 0.4, round: 3 }),
  pose({ x: 900, y: -760, z: 460, rx: 0.8, rz: 0.9, wrap: 0.5, round: 5 }),
];
// Fastened: youngest at the bottom, like marks on a height chart.
const WORN = [236, 157, 78, -1].map((y, i) => pose({ y, rx: 0.08, rz: [0.02, -0.025, 0.015, -0.015][i] }));

// Times are in screen heights scrolled.
const SNAP = [2.3, 2.9, 3.5, 4.1];
const CUES = [[0.85, 1.4], [1.5, 1.95], [2.1, 2.7], [2.8, 3.3], [3.4, 3.9], [4.0, 4.5], [4.62, 99]];
const FEATURES = [
  ['On', 'Ask a parent', 'Off', 'Off'], ['On', 'On', 'Off', 'Off'], ['On', 'On', 'On', 'Off'], ['On', 'On', 'On', 'On'],
];
const NAMES = ['Under 13', '13 to 15', '16 to 17', '18 and over'];

const [gate, phone, pitch, beats] = [$('gate'), $('phone'), $('pitch'), [...$('beats').children]];
const rows = [...$('features').querySelectorAll('b')];
let draw = null;
let now = 0; // smoothed scroll position, in screens
let arrived = calm.matches ? 1 : 0; // the bands drop on once, when the page opens
const shut = [0, 0, 0, 0]; // how far each snap has closed, driven by time so it clicks
const speed = [0, 0, 0, 0];
let jolt = 0;
let joltSpeed = 0;
const lean = { x: 0, y: 0, toX: 0, toY: 0 };
let last = 0;
let running = false;

function blend(a, b, n) {
  return Object.fromEntries(Object.keys(REST).map((key) => [key, mix(a[key], b[key], n)]));
}

function band(i) {
  if (calm.matches) return { ...WORN[i] };
  const t = now;
  if (t < 1.1) {
    const away = between(t, 0.06 + 0.07 * i, 0.72 + 0.07 * i);
    const state = blend(OPENING[i], THROWN[i], away);
    const drop = 1 - ease(clamp(arrived * 1.6 - (3 - i) * 0.2));
    state.y += drop * (narrow.matches ? 700 : -900); // from below on a phone, where the words are above
    state.rz += drop * (i % 2 ? 0.5 : -0.5);
    return away >= 1 ? { hidden: true } : state;
  }
  const side = i % 2 ? 1 : -1;
  const slide = between(t, SNAP[i] - 0.6, SNAP[i] - 0.28);
  if (slide <= 0) return { hidden: true };
  const wrap = 0.78 * between(t, SNAP[i] - 0.3, SNAP[i]) + 0.22 * shut[i];
  const open = 1 - clamp(wrap);
  return {
    ...WORN[i], wrap: Math.min(wrap, 1.02), x: (1 - slide) * 1500, // always from the right, clear of the words
   
    rx: WORN[i].rx + open * 0.35, rz: WORN[i].rz + side * open * 0.12,
    loose: 1 + (1 - shut[i]) * 0.12, round: 1 + (1 - shut[i]) * 1.1,
  };
}

function stand(width, height) {
  const go = calm.matches ? 0 : between(now, 0.1, 0.95);
  const [from, to] = narrow.matches
    ? [{ x: 0.5, y: Math.max(1, (pitch.offsetTop + pitch.offsetHeight + 40) / height + Math.min(width * 0.58, 238) / height), w: Math.min(width * 0.56, 230), turn: -0.14 }, { x: 0.5, y: 0.335, w: height * 0.245, turn: 0 }]
    : [{ x: 0.72, y: 0.53, w: Math.min(height * 0.35, width * 0.23), turn: -0.15 }, { x: 0.7, y: 0.5, w: Math.min(height * 0.385, width * 0.27), turn: 0 }];
  return { x: mix(from.x, to.x, go) * width, y: mix(from.y, to.y, go) * height, w: mix(from.w, to.w, go), turn: mix(from.turn, to.turn, go) + jolt };
}

let shown = '';
function screen() {
  const reached = calm.matches ? -1 : SNAP.reduce((n, at, i) => (now >= at ? i : n), -1);
  const asking = !calm.matches && now > 1.5 && reached < 0;
  const bare = !calm.matches && now > 0.6 && reached < 0;
  const key = `${reached}${asking}${bare}`;
  if (key === shown) return;
  shown = key;
  $('signal').textContent = NAMES[reached] ?? (asking ? 'asking' : 'not asked');
  phone.dataset.band = bare ? 'none' : reached;
  rows.forEach((row, i) => {
    row.textContent = reached < 0 ? 'On' : FEATURES[reached][i];
    row.className = row.textContent === 'On' ? '' : 'held';
  });
}

function frame(time) {
  const passed = clamp((time - last) / 1000, 0, 0.25);
  const step = Math.min(passed, 0.05);
  last = time;
  const height = $('back').clientHeight;
  const width = $('back').clientWidth;
  const target = clamp(-gate.getBoundingClientRect().top / height, 0, 12);
  now = calm.matches ? 0 : now + (target - now) * (1 - Math.exp(-step * 11));
  if (Math.abs(target - now) < 0.0005) now = target;
  arrived = Math.min(1, arrived + passed / 1.1);
  let moving = now !== target || arrived < 1;
  // Small fixed steps keep the springs stable when a slow device draws few frames.
  const goals = SNAP.map((at) => (now >= at ? 1 : 0));
  const ticks = Math.ceil(step * 240);
  for (let tick = 0; tick < ticks; tick++) {
    goals.forEach((goal, i) => {
      const before = shut[i];
      speed[i] += ((goal - shut[i]) * 620 - speed[i] * 30) / 240;
      shut[i] += speed[i] / 240;
      if (before < 0.9 && shut[i] >= 0.9) joltSpeed += i % 2 ? 0.75 : -0.75;
    });
    joltSpeed += (-jolt * 420 - joltSpeed * 17) / 240;
    jolt += joltSpeed / 240;
  }
  goals.forEach((goal, i) => {
    if (Math.abs(goal - shut[i]) < 0.001 && Math.abs(speed[i]) < 0.01) { shut[i] = goal; speed[i] = 0; } else moving = true;
  });
  if (Math.abs(jolt) < 0.0002 && Math.abs(joltSpeed) < 0.002) { jolt = 0; joltSpeed = 0; } else moving = true;
  lean.x += (lean.toX - lean.x) * (1 - Math.exp(-step * 7));
  lean.y += (lean.toY - lean.y) * (1 - Math.exp(-step * 7));
  if (Math.abs(lean.toX - lean.x) + Math.abs(lean.toY - lean.y) > 0.002) moving = true;

  const at = stand(width, height);
  const scale = at.w / 300;
  phone.style.transform = `translate(${at.x - 150}px, ${at.y - 310}px) rotate(${at.turn}rad) scale(${scale})`;
  screen();
  beats.forEach((beat, i) => {
    const [from, to] = CUES[i];
    const seen = calm.matches ? 1 : Math.min(clamp((now - from) / 0.1), clamp((to - now) / 0.1));
    beat.style.opacity = seen; // still there for screen readers
    if (i === CUES.length - 1) beat.lastElementChild.style.visibility = seen ? '' : 'hidden'; // but nobody can tab to an unseen button
  });
  draw?.({
    width, height, scale, shade: SHADE,
    phone: { x: at.x, y: at.y, width: at.w, height: at.w * (620 / 300), radius: 46 * scale, turn: at.turn },
    states: BANDS.map((_, i) => {
      const state = band(i);
      if (state.hidden) return state;
      const give = 0.4 + (state.loose - 1) * 2 + i * 0.1;
      return { ...state, ry: state.ry + lean.x * 0.16 * give, rx: state.rx + lean.y * 0.12 * give };
    }),
  });
  running = moving;
  if (moving) requestAnimationFrame(frame);
}
function wake() {
  if (running) return;
  running = true;
  last = performance.now();
  requestAnimationFrame(frame);
}

// The dates run past on one strip. Scrolling pulls it along; on small screens it is swiped instead.
const [rules, laws, close] = [$('rules'), $('laws'), $('close')];
let pulledTo = 0;
function sections() {
  const view = innerHeight;
  const box = rules.getBoundingClientRect();
  const travel = box.height - view;
  const reach = laws.scrollWidth - laws.clientWidth;
  if (pinned.matches && Math.abs(laws.scrollLeft - pulledTo) > 2) {
    // Something else moved the strip (a focused link, find in page, a screen reader), so bring the page to match.
    pulledTo = laws.scrollLeft;
    scrollTo(0, scrollY + box.top + (pulledTo / reach) * travel);
  } else if (pinned.matches && box.top < view && box.bottom > 0) {
    laws.scrollLeft = clamp(-box.top / travel) * reach;
    pulledTo = laws.scrollLeft;
  }
  const top = close.getBoundingClientRect().top;
  close.style.setProperty('--gap', calm.matches ? 0 : 1 - ease((view - top) / (Math.min(close.offsetHeight, view) * 0.92)));
}
function fit() {
  laws.tabIndex = pinned.matches ? -1 : 0; // only worth a stop when arrow keys can move it
  pulledTo = laws.scrollLeft;
  sections();
  wake();
}
laws.addEventListener('scroll', sections, { passive: true });

const inView = new IntersectionObserver(([entry]) => {
  gate.toggleAttribute('data-seen', entry.isIntersecting);
  if (entry.isIntersecting) wake();
});
addEventListener('scroll', () => { sections(); if (gate.hasAttribute('data-seen')) wake(); }, { passive: true });
addEventListener('resize', fit);
addEventListener('pointermove', (event) => {
  if (!pointer.matches || calm.matches || !gate.hasAttribute('data-seen')) return;
  lean.toX = (event.clientX / innerWidth) * 2 - 1;
  lean.toY = (event.clientY / innerHeight) * 2 - 1;
  wake();
}, { passive: true });
calm.addEventListener('change', fit);

fit();
inView.observe(gate);
document.fonts.load('900 40px Anybody', 'UNDER 13').catch(() => {}).then(() => {
  try { draw = createBands($('back'), $('front'), BANDS, SIZE); } catch { draw = null; }
  const plain = () => { draw = null; gate.classList.add('no-gl'); };
  if (!draw) plain();
  for (const id of ['back', 'front']) $(id).addEventListener('webglcontextlost', plain); // phones drop it to save memory
  arrived = calm.matches ? 1 : 0;
  gate.classList.add('ready');
  wake();
});
