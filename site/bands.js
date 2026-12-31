// Draws the wristbands. Two canvases share one scene, so the phone (ordinary HTML) sits between
// the back half of every loop and the front half. All units are CSS pixels; z points at the viewer.
const STEPS = 160;
const DISTANCE = 1700; // camera to phone
const WALL = 190; // phone to wall
const LIGHT = [-0.42, -0.55, 0.72];

const VERTEX = `
attribute vec4 at; attribute vec2 normal; attribute float along;
uniform vec2 view, centre; uniform vec4 turn; uniform vec3 move; uniform float plane; uniform vec3 light;
varying vec3 n; varying vec2 uv; varying float depth; varying vec2 local;
vec3 spin(vec3 p) {
  float s = sin(turn.x), c = cos(turn.x); p = vec3(p.x, c * p.y - s * p.z, s * p.y + c * p.z);
  s = sin(turn.y); c = cos(turn.y); p = vec3(c * p.x + s * p.z, p.y, c * p.z - s * p.x);
  s = sin(turn.z); c = cos(turn.z); return vec3(c * p.x - s * p.y, s * p.x + c * p.y, p.z);
}
void main() {
  vec3 p = spin(at.xyz) + move;
  n = spin(vec3(normal.x, 0., normal.y)); depth = p.z; uv = vec2(along, at.w);
  float s = sin(turn.w), c = cos(turn.w);
  n = vec3(c * n.x - s * n.y, s * n.x + c * n.y, n.z);
  p = vec3(c * p.x - s * p.y, s * p.x + c * p.y, p.z);
  if (plane < 900.) { p.xy -= light.xy * (p.z - plane) / light.z; p.z = plane; }
  local = vec2(c * p.x + s * p.y, c * p.y - s * p.x);
  float w = ${DISTANCE}. - p.z;
  vec2 q = (p.xy + centre) * 2. / view - 1.;
  gl_Position = vec4(q.x * ${DISTANCE}., -q.y * ${DISTANCE}., -p.z / 2000. * w, w);
}`;
const FRAGMENT = `
precision highp float;
uniform sampler2D weave; uniform vec4 flat_; uniform vec3 light, base; uniform float side; uniform vec3 phone;
varying vec3 n; varying vec2 uv; varying float depth; varying vec2 local;
void main() {
  if (side * depth < 0.) discard;
  if (flat_.a > 0.) {
    if (phone.x > 0.) {
      vec2 d = abs(local) - phone.xy + phone.z;
      if (length(max(d, 0.)) > phone.z) discard;
    }
    gl_FragColor = vec4(flat_.rgb * flat_.a, flat_.a); return;
  }
  bool outside = !gl_FrontFacing;
  vec3 m = normalize(outside ? n : -n);
  float lit = max(dot(m, light), 0.);
  vec3 c = outside ? texture2D(weave, uv).rgb : base * .74;
  c *= .5 + .62 * lit;
  c += .16 * pow(lit, 14.);
  gl_FragColor = vec4(c, 1.);
}`;

// The loop's centre line: a rounded slot, unrolled by \`wrap\` (0 is a flat strip, 1 is closed).
function strip({ half, bend, wrap, overlap = 26, seam = 142 }) {
  const straight = Math.max(half - bend, 0);
  const lap = 4 * straight + 2 * Math.PI * bend;
  const length = lap + overlap;
  const curve = (s) => {
    const t = ((s % lap) + lap) % lap;
    const arc = Math.PI * bend;
    return (t > straight && t < straight + arc) || (t > 3 * straight + arc && t < 3 * straight + 2 * arc) ? wrap / bend : 0;
  };
  const walk = (from, to) => {
    const points = [];
    const count = STEPS * 4;
    let x = 0, z = -bend, turn = 0;
    const step = (to - from) / count;
    for (let i = 0; i <= count; i++) {
      if (i % 8 === 0) points.push([from + i * step, x, z, Math.sin(turn), -Math.cos(turn)]);
      turn += curve(from + (i + 0.5) * step) * step;
      x += Math.cos(turn) * step;
      z += Math.sin(turn) * step;
    }
    return points;
  };
  const left = walk(0, -(length / 2 - seam)).reverse();
  const right = walk(0, length / 2 + seam).slice(1);
  return { points: [...left, ...right], length, lap, start: -(length / 2 - seam) };
}

function weave(colour, ink, label, { length, lap, start }, height) {
  const middle = lap / 2 - 36; // where the front shows clear of the snap
  const canvas = document.createElement('canvas');
  canvas.width = 2048;
  canvas.height = 256;
  const g = canvas.getContext('2d');
  const sx = canvas.width / length, sy = canvas.height / height;
  g.fillStyle = colour;
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = 'rgba(0,0,0,.07)';
  for (let y = 0; y < canvas.height; y += 8) g.fillRect(0, y, canvas.width, 3);
  g.fillStyle = 'rgba(255,255,255,.10)';
  for (let x = 0; x < canvas.width; x += 8) g.fillRect(x, 0, 2, canvas.height);
  g.fillStyle = ink;
  g.fillRect(0, 7 * sy, canvas.width, 2.5 * sy);
  g.fillRect(0, canvas.height - 9.5 * sy, canvas.width, 2.5 * sy);
  g.save();
  g.scale(sx, sy);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const face = (size) => { g.font = `900 ${size}px Anybody, system-ui, sans-serif`; };
  g.fontStretch = 'ultra-expanded'; // ignored where it is not supported
  face(height * 0.42);
  face(height * 0.42 * Math.min(1, 222 / g.measureText(label).width)); // the whole label has to fit on the front
  const wide = g.measureText(label).width;
  const pitch = lap / Math.max(1, Math.round(lap / (wide + height * 0.9)));
  // Read from outside, the strip runs right to left, so the texture is laid down from its far end.
  for (let n = -9; n < 9; n++) {
    const at = start + length - middle - n * pitch;
    if (at - wide / 2 > height * 0.85 && at + wide / 2 < length) g.fillText(label, at, height * 0.52);
  }
  // The snap that holds the loop closed.
  g.fillStyle = colour;
  g.fillRect(0, 0, height * 0.8, height);
  g.fillStyle = ink;
  g.beginPath(); g.arc(height * 0.42, height / 2, height * 0.24, 0, 7); g.fill();
  g.fillStyle = 'rgba(255,255,255,.85)';
  g.beginPath(); g.arc(height * 0.42, height / 2, height * 0.11, 0, 7); g.fill();
  g.restore();
  return canvas;
}

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

function layer(canvas, side, designs) {
  const gl = canvas.getContext('webgl', { antialias: true, alpha: true });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  const u = Object.fromEntries(['view', 'centre', 'turn', 'move', 'plane', 'light', 'flat_', 'base', 'side', 'phone']
    .map((name) => [name, gl.getUniformLocation(program, name)]));
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  [['at', 4, 0], ['normal', 2, 16], ['along', 1, 24]].forEach(([name, size, offset]) => {
    const place = gl.getAttribLocation(program, name);
    gl.enableVertexAttribArray(place);
    gl.vertexAttribPointer(place, size, gl.FLOAT, false, 28, offset);
  });
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LESS);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.uniform3fv(u.light, LIGHT);
  gl.uniform1f(u.side, side);
  const textures = designs.map((source) => {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, source.art);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    const sharp = gl.getExtension('EXT_texture_filter_anisotropic');
    if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 8);
    return texture;
  });
  const none = [0, 0, 0, 0];

  return ({ width, height, phone, meshes, shade }) => {
    const ratio = Math.min(devicePixelRatio || 1, 2);
    const [w, h] = [Math.round(width * ratio), Math.round(height * ratio)];
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.uniform2f(u.view, width, height);
    gl.uniform2f(u.centre, phone.x, phone.y);
    const paint = (mesh) => {
      gl.uniform4f(u.turn, mesh.rx, mesh.ry, mesh.rz, phone.turn);
      gl.uniform3f(u.move, mesh.x, mesh.y, mesh.z);
      gl.bufferData(gl.ARRAY_BUFFER, mesh.data, gl.DYNAMIC_DRAW);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, mesh.data.length / 7);
    };
    if (side < 0) {
      gl.uniform1f(u.side, 0);
      gl.uniform1f(u.plane, -WALL);
      gl.uniform3f(u.phone, 0, 0, 0);
      gl.uniform4f(u.flat_, ...rgb(shade), 1);
      const [a, b] = [phone.width / 2, phone.height / 2];
      const r = phone.radius;
      const edge = [];
      for (let i = 0; i <= 40; i++) {
        const y = -b + (2 * b * i) / 40;
        const into = Math.max(r - (b - Math.abs(y)), 0);
        const x = a - r + Math.sqrt(Math.max(r * r - into * into, 0));
        edge.push(-x, y, 0, 0, 0, 1, 0, x, y, 0, 0, 0, 1, 0);
      }
      paint({ rx: 0, ry: 0, rz: 0, x: 0, y: 0, z: 0, data: new Float32Array(edge) });
      meshes.forEach(paint);
      gl.uniform1f(u.side, side);
    } else {
      gl.uniform1f(u.plane, 2);
      gl.uniform3f(u.phone, phone.width / 2, phone.height / 2, phone.radius);
      gl.uniform4f(u.flat_, 0.03, 0.06, 0.04, 0.26);
      meshes.forEach(paint);
      gl.uniform3f(u.phone, 0, 0, 0);
    }
    gl.uniform1f(u.plane, 999);
    gl.uniform4f(u.flat_, ...none);
    meshes.forEach((mesh) => {
      gl.bindTexture(gl.TEXTURE_2D, textures[mesh.design]);
      gl.uniform3f(u.base, ...rgb(designs[mesh.design].colour));
      paint(mesh);
    });
  };
}

export function createBands(back, front, bands, size) {
  const designs = bands.map(({ colour, ink, label }) => ({
    colour, art: weave(colour, ink, label, strip({ ...size, wrap: 1 }), size.height),
  }));
  const layers = [layer(back, -1, designs), layer(front, 1, designs)];
  if (layers.includes(null)) return null;
  const made = []; // most frames move a band without bending it, so its shape is kept
  // `scale` turns the band's own units (a phone 300 wide) into pixels on this screen.
  return ({ states, scale, ...scene }) => {
    const meshes = states.map((state, design) => ({ design, rx: 0, ry: 0, rz: 0, x: 0, y: 0, z: 0, ...state })).filter((s) => !s.hidden);
    for (const mesh of meshes) {
      mesh.x *= scale; mesh.y *= scale; mesh.z *= scale;
      const { loose = 1, round = 1, wrap = 1, design } = mesh;
      const key = [scale, loose, round, wrap].join();
      if (made[design]?.key === key) { mesh.data = made[design].data; continue; }
      const { points, length, start } = strip({ ...size, half: size.half * loose, bend: size.bend * round, wrap });
      mesh.data = new Float32Array(points.flatMap(([s, x, z, nx, nz]) => {
        const along = 1 - (s - start) / length;
        const lift = (1 - along) * 5; // the loose end lies on top of the other
        return [-1, 1].flatMap((v) => [(x + nx * lift) * scale, v * scale * size.height / 2, (z + nz * lift) * scale, (v + 1) / 2, nx, nz, along]);
      }));
      made[design] = { key, data: mesh.data };
    }
    for (const paint of layers) paint({ ...scene, meshes });
  };
}
