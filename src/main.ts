import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { dropAxisRatio, fallSpeed, habitAt, lognormal, maxDiameter, type Habit, type HabitInfo } from './physics';
import './style.css';

// ---------- Geometry of the globe ----------
const R_IN = 0.965; // inner radius of the glass, particles stay inside
const R_T = 0.82; // radius of the landscape disc
const FLOOR = -0.5; // lowest point of the landscape
const SKIRT = -0.56; // bottom of the landscape block
// Landscape: 2.4 km square of real terrain, heights in metres above sea level.
const HALF_WIDTH_M = 1200;
const H_MIN = 135.94;
const H_MAX = 173.25;
const EXAGGERATION = 4;
const M_TO_UNITS = R_T / HALF_WIDTH_M;

// ---------- Display scaling ----------
const SPEED_SCALE = 0.12; // scene units per second for 1 m/s of real fall speed
const SIZE_SCALE = { snow: 0.011, drop: 0.014 }; // scene units per mm of diameter
const MAX_PARTICLES = 12000; // pool shared by falling snow and snow thrown up from the ground

const asset = (path: string): string => `${import.meta.env.BASE_URL}${path}`;

// ---------- DOM ----------
const app = document.querySelector<HTMLElement>('#app');
if (app === null) throw new Error('Missing #app in index.html');
app.innerHTML = `
  <canvas id="scene"></canvas>
  <div id="spin">
    <button id="spinLeft" type="button" aria-label="Turn the globe left">◀</button>
    <button id="shakeQuick" type="button" class="pill phone-only">Shake</button>
    <button id="uprightQuick" type="button" class="pill phone-only">Upright</button>
    <button id="spinRight" type="button" aria-label="Turn the globe right">▶</button>
  </div>
  <button id="panelToggle" type="button" aria-expanded="false">⚙ Settings</button>
  <aside id="panel">
    <label for="temp">Temperature <output id="tempOut"></output></label>
    <input id="temp" type="range" min="-30" max="10" step="0.5" value="-14" />
    <p id="habit" class="habit"></p>
    <label for="median">Median diameter D₀ <output id="medianOut"></output></label>
    <input id="median" type="range" min="0.2" max="4" step="0.1" value="1.5" />
    <label for="sigma">Spread σ of ln D <output id="sigmaOut"></output></label>
    <input id="sigma" type="range" min="0.1" max="0.6" step="0.05" value="0.3" />
    <label for="count">Snowfall (flakes in the air) <output id="countOut"></output></label>
    <input id="count" type="range" min="200" max="4000" step="100" value="2000" />
    <label class="check"><input id="keep" type="checkbox" checked /> Keep it snowing (new flakes fall from the top)</label>
    <div class="buttons">
      <button id="shake" type="button">Shake <kbd>space</kbd></button>
      <button id="clear" type="button" class="secondary">Clear the snow</button>
    </div>
    <div class="buttons">
      <button id="upright" type="button" class="secondary">Stand it upright</button>
    </div>
    <p id="fill" class="fill"></p>
    <p class="fill">Drag to turn the globe, scroll to zoom.</p>
    <canvas id="chart" width="270" height="170"></canvas>
    <p id="formula" class="formula"></p>
    <details>
      <summary>What is simulated</summary>
      <p>Diameters are drawn from a lognormal distribution. Each particle falls at the terminal speed of its size
      and type: power laws v = a·D<sup>b</sup> measured for snow by Locatelli and Hobbs (1974), and the
      Atlas et al. (1973) fit for rain. Big drops are flattened as observed by Pruppacher and Beard (1970).</p>
      <p>The temperature picks the crystal habit from the Nakaya diagram (Magono and Lee 1966): plates near 0 °C,
      needles and columns at −4 to −10 °C, dendrites at −12 to −16 °C. Above +1 °C the snow melts into rain.</p>
      <p>Shaking stirs the fluid. Particles relax back to their fall speed with a response time that grows with
      the fall speed, as τ = v<sub>t</sub>/g in the real atmosphere; here it is slowed down to be visible.
      Speeds keep their real ratios, scaled by a common factor.</p>
      <p>Crystals fall broadside-down while the Reynolds number Re = v·D/ν is below about 10, swing and glide in a
      zigzag up to about 100, and tumble above that. Millimetre flakes are already in the tumbling range.</p>
      <p>Landed flakes build up a snow cover. Fresh snow settles into packed snow within about half a minute and
      loses volume as it compacts. A shake throws the fresh snow back up; packed snow stays. Rain melts it.</p>
    </details>
  </aside>
`;

const $ = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (el === null) throw new Error(`Missing #${id}`);
  return el as T;
};
// Show problems on the page, for browsers without WebGL.
function showError(message: string): void {
  const box = document.createElement('p');
  box.className = 'error';
  box.textContent = message;
  $('panel').prepend(box);
}
window.addEventListener('error', (e) => showError(`Error: ${e.message}`));
window.addEventListener('unhandledrejection', (e) => showError(`Error: ${String(e.reason)}`));
if (!document.createElement('canvas').getContext('webgl2')) {
  showError('This browser has WebGL 2 turned off or unavailable, so the globe cannot be drawn.');
}

const canvas = $<HTMLCanvasElement>('scene');
const tempIn = $<HTMLInputElement>('temp');
const medianIn = $<HTMLInputElement>('median');
const sigmaIn = $<HTMLInputElement>('sigma');
const countIn = $<HTMLInputElement>('count');
const keepIn = $<HTMLInputElement>('keep');
const chart = $<HTMLCanvasElement>('chart');

// ---------- Renderer, scene, camera ----------
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
// Weak reflections, and a dark night sky behind the scene so the glass looks through to darkness
// (a transparent background leaves the glass milky).
scene.environmentIntensity = 0.35;
{
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const g = c.getContext('2d');
  if (g === null) throw new Error('No 2D context');
  const grad = g.createRadialGradient(300, 180, 0, 256, 256, 420);
  grad.addColorStop(0, '#2b3a5c');
  grad.addColorStop(0.55, '#121a2c');
  grad.addColorStop(1, '#070a12');
  g.fillStyle = grad;
  g.fillRect(0, 0, 512, 512);
  const sky = new THREE.CanvasTexture(c);
  sky.colorSpace = THREE.SRGBColorSpace;
  scene.background = sky;
}

const camera = new THREE.PerspectiveCamera(35, 1, 0.05, 50);
camera.position.set(0.4, 0.55, 3.7);
const controls = new OrbitControls(camera, canvas);
controls.target.set(0, -0.2, 0);
controls.enablePan = false;
controls.enableRotate = false; // dragging turns the globe itself
controls.enableDamping = true;
controls.minDistance = 1.8;
controls.maxDistance = 7;

scene.add(new THREE.HemisphereLight('#dfe8ff', '#3a3226', 0.45));
const sun = new THREE.DirectionalLight('#fff4e0', 2.4);
sun.position.set(2, 3, 1.5);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.left = -1.2;
sun.shadow.camera.right = 1.2;
sun.shadow.camera.top = 1.2;
sun.shadow.camera.bottom = -1.2;
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 8;
sun.shadow.bias = -0.0005;
sun.shadow.normalBias = 0.01;
scene.add(sun);

// ---------- Glass and pedestal ----------
// Everything that turns with the globe. Gravity stays pointing down the screen.
const globe = new THREE.Group();
scene.add(globe);
const glass = new THREE.Mesh(
  new THREE.SphereGeometry(1, 96, 64),
  new THREE.MeshPhysicalMaterial({
    color: '#ffffff',
    // Clear and sharp: no roughness (it blurs what is behind), thin, weak reflections.
    transmission: 1,
    roughness: 0,
    thickness: 0.02,
    ior: 1.45,
    specularIntensity: 0.6,
    clearcoat: 0.4,
    clearcoatRoughness: 0,
    envMapIntensity: 0.5,
  }),
);
glass.renderOrder = 2;
globe.add(glass);

// Festive band around the base: red with green borders, white trees and stars.
function festiveTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 2048;
  c.height = 256;
  const g = c.getContext('2d');
  if (g === null) throw new Error('No 2D context');
  g.fillStyle = '#b8232f';
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#0f5b3a';
  g.fillRect(0, 0, c.width, 46);
  g.fillRect(0, 210, c.width, 46);
  g.fillStyle = '#e2ab2f';
  g.fillRect(0, 46, c.width, 6);
  g.fillRect(0, 204, c.width, 6);
  // Zigzag on the green borders.
  g.strokeStyle = '#f6ecd6';
  g.lineWidth = 4;
  for (const y0 of [8, 218]) {
    g.beginPath();
    for (let x = 0; x <= c.width; x += 32) g.lineTo(x, y0 + ((x / 32) % 2 === 0 ? 0 : 28));
    g.stroke();
  }
  // Trees and stars alternating on the red.
  const n = 16;
  for (let k = 0; k < n; k++) {
    const cx = ((k + 0.5) / n) * c.width;
    g.fillStyle = '#f6ecd6';
    if (k % 2 === 0) {
      for (let t = 0; t < 3; t++) {
        g.beginPath();
        g.moveTo(cx, 70 + t * 30);
        g.lineTo(cx - 26 - t * 10, 110 + t * 30);
        g.lineTo(cx + 26 + t * 10, 110 + t * 30);
        g.fill();
      }
      g.fillRect(cx - 6, 170, 12, 18);
    } else {
      g.beginPath();
      for (let p = 0; p < 10; p++) {
        const r = p % 2 === 0 ? 40 : 16;
        const a = -Math.PI / 2 + (p * Math.PI) / 5;
        g.lineTo(cx + Math.cos(a) * r, 128 + Math.sin(a) * r);
      }
      g.fill();
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}
const festive = new THREE.MeshStandardMaterial({ map: festiveTexture(), roughness: 0.5 });
const baseTop = new THREE.MeshStandardMaterial({ color: '#0f5b3a', roughness: 0.5 });
const pedestal = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.98, 0.42, 96), [festive, baseTop, baseTop]);
pedestal.position.y = -0.99;
globe.add(pedestal);
const rim = new THREE.Mesh(
  new THREE.TorusGeometry(0.66, 0.03, 16, 96),
  new THREE.MeshStandardMaterial({ color: '#c9a45c', metalness: 0.9, roughness: 0.3 }),
);
rim.rotation.x = Math.PI / 2;
rim.position.y = -0.78;
globe.add(rim);

// Block under the landscape, following the inside of the glass.
const earth = new THREE.MeshStandardMaterial({ color: '#4a3b2f', roughness: 0.9, side: THREE.DoubleSide });
const plugBottom = -0.8;
const plug = new THREE.Mesh(
  new THREE.CylinderGeometry(R_T, Math.sqrt(1 - plugBottom * plugBottom) - 0.01, SKIRT - plugBottom, 96),
  earth,
);
plug.position.y = (SKIRT + plugBottom) / 2;
globe.add(plug);

// ---------- Landscape ----------
let heights = new Float32Array(1);
let hmapN = 1;

// Ground height (scene units) under (x, z). Outside the disc it follows the edge.
function groundAt(x: number, z: number): number {
  const r = Math.hypot(x, z);
  if (r > R_T) {
    x *= R_T / r;
    z *= R_T / r;
  }
  const fx = ((x / R_T + 1) / 2) * (hmapN - 1);
  const fz = ((z / R_T + 1) / 2) * (hmapN - 1);
  const i = Math.min(hmapN - 2, Math.max(0, Math.floor(fx)));
  const j = Math.min(hmapN - 2, Math.max(0, Math.floor(fz)));
  const tx = Math.min(1, Math.max(0, fx - i));
  const tz = Math.min(1, Math.max(0, fz - j));
  const h00 = heights[j * hmapN + i];
  const h10 = heights[j * hmapN + i + 1];
  const h01 = heights[(j + 1) * hmapN + i];
  const h11 = heights[(j + 1) * hmapN + i + 1];
  const h = (h00 * (1 - tx) + h10 * tx) * (1 - tz) + (h01 * (1 - tx) + h11 * tx) * tz;
  return FLOOR + h * (H_MAX - H_MIN) * M_TO_UNITS * EXAGGERATION;
}

// ---------- Snow cover ----------
// Two layers on a grid over the landscape: fresh, loose snow that a shake throws up again,
// and packed snow it has settled into. Settling compacts it (loses volume).
const SN = 96;
const CELL = (2 * R_T) / SN;
const LOOSE = new Float32Array(SN * SN); // depth, scene units
const PACKED = new Float32Array(SN * SN);
const SETTLE_TIME = 25; // s, fresh snow turns into packed
const COMPACTION = 0.6; // packed volume per unit of fresh volume
const FLAKE_VOLUME = 1.2e-5; // scene units³ for a 2.5 mm flake, scales with D²

function clampToDisc(x: number, z: number): [number, number] {
  const r = Math.hypot(x, z);
  return r > R_T ? [(x * R_T) / r, (z * R_T) / r] : [x, z];
}

function snowAt(x: number, z: number): number {
  [x, z] = clampToDisc(x, z);
  const fx = Math.min(SN - 1.001, Math.max(0, (x + R_T) / CELL - 0.5));
  const fz = Math.min(SN - 1.001, Math.max(0, (z + R_T) / CELL - 0.5));
  const i = Math.floor(fx);
  const j = Math.floor(fz);
  const tx = fx - i;
  const tz = fz - j;
  const c = (a: number, b: number): number => LOOSE[b * SN + a] + PACKED[b * SN + a];
  return (c(i, j) * (1 - tx) + c(i + 1, j) * tx) * (1 - tz) + (c(i, j + 1) * (1 - tx) + c(i + 1, j + 1) * tx) * tz;
}

// Highest the snow can reach: just under the glass.
function ceilingAt(x: number, z: number): number {
  return Math.sqrt(Math.max(0, (R_IN - 0.02) ** 2 - x * x - z * z));
}

function surfaceAt(x: number, z: number): number {
  return Math.min(ceilingAt(x, z), groundAt(x, z) + snowAt(x, z));
}

// Spread a volume over the 3×3 cells around (x, z). Negative volume takes loose snow away.
// Gaussian footprint over 7×7 cells, so single flakes do not make spikes.
const KR = 3;
const KERNEL: number[] = [];
{
  let sum = 0;
  for (let b = -KR; b <= KR; b++) for (let a = -KR; a <= KR; a++) {
    const w = Math.exp(-(a * a + b * b) / 4);
    KERNEL.push(w);
    sum += w;
  }
  for (let k = 0; k < KERNEL.length; k++) KERNEL[k] /= sum;
}
function addSnow(x: number, z: number, volume: number): void {
  [x, z] = clampToDisc(x, z);
  const ci = Math.floor((x + R_T) / CELL);
  const cj = Math.floor((z + R_T) / CELL);
  const dh = volume / (CELL * CELL);
  for (let b = -KR; b <= KR; b++) {
    for (let a = -KR; a <= KR; a++) {
      const i = Math.min(SN - 1, Math.max(0, ci + a));
      const j = Math.min(SN - 1, Math.max(0, cj + b));
      const k = j * SN + i;
      LOOSE[k] = Math.max(0, LOOSE[k] + dh * KERNEL[(b + KR) * (2 * KR + 1) + a + KR]);
    }
  }
}

// Ground height at the centre of each snow cell, for the angle of repose.
const GROUND_C = new Float32Array(SN * SN);
function computeGroundCells(): void {
  for (let j = 0; j < SN; j++) {
    for (let i = 0; i < SN; i++) GROUND_C[j * SN + i] = groundAt(-R_T + (i + 0.5) * CELL, -R_T + (j + 0.5) * CELL);
  }
}

// Loose snow slides down wherever the snow surface is steeper than the angle of repose (about 35°).
const MAX_STEP = Math.tan((35 * Math.PI) / 180) * CELL;
function avalanche(): void {
  for (let pass = 0; pass < 2; pass++) {
    for (let j = 0; j < SN; j++) {
      for (let i = 0; i < SN; i++) {
        const k = j * SN + i;
        for (const n of [i < SN - 1 ? k + 1 : -1, j < SN - 1 ? k + SN : -1]) {
          if (n < 0) continue;
          const hk = GROUND_C[k] + LOOSE[k] + PACKED[k];
          const hn = GROUND_C[n] + LOOSE[n] + PACKED[n];
          const excess = Math.abs(hk - hn) - MAX_STEP;
          if (excess <= 0) continue;
          const [hi, lo] = hk > hn ? [k, n] : [n, k];
          const m = Math.min(excess / 2, LOOSE[hi]);
          LOOSE[hi] -= m;
          LOOSE[lo] += m;
        }
      }
    }
  }
}

function looseAt(x: number, z: number): number {
  [x, z] = clampToDisc(x, z);
  const i = Math.min(SN - 1, Math.max(0, Math.floor((x + R_T) / CELL)));
  const j = Math.min(SN - 1, Math.max(0, Math.floor((z + R_T) / CELL)));
  return LOOSE[j * SN + i];
}

const SMOOTH = new Float32Array(SN * SN);
function evolveSnow(dt: number, raining: boolean): void {
  const settle = 1 - Math.exp(-dt / SETTLE_TIME);
  const melt = raining ? Math.exp(-dt / 40) : 1;
  // Loose snow slides a little: diffusion flattens single-cell spikes.
  for (let j = 0; j < SN; j++) {
    for (let i = 0; i < SN; i++) {
      const k = j * SN + i;
      const n = (i > 0 ? LOOSE[k - 1] : LOOSE[k]) + (i < SN - 1 ? LOOSE[k + 1] : LOOSE[k]);
      const m = (j > 0 ? LOOSE[k - SN] : LOOSE[k]) + (j < SN - 1 ? LOOSE[k + SN] : LOOSE[k]);
      SMOOTH[k] = LOOSE[k] + Math.min(0.25, dt * 3) * ((n + m) / 4 - LOOSE[k]);
    }
  }
  LOOSE.set(SMOOTH);
  avalanche();
  for (let k = 0; k < SN * SN; k++) {
    const moved = LOOSE[k] * settle;
    LOOSE[k] = (LOOSE[k] - moved) * melt;
    PACKED[k] = (PACKED[k] + moved * COMPACTION) * melt;
  }
}

let snowMesh: THREE.Mesh | null = null;
let snowWall: THREE.Mesh | null = null;
const WALL_N = 256;
const snowCoverMaterial = new THREE.MeshStandardMaterial({
  vertexColors: true,
  alphaTest: 0.5,
  roughness: 0.85,
  side: THREE.DoubleSide,
});
// Bluish, so the cover stands apart from the white falling flakes. Packed snow is a deeper blue.
// Colours given as on screen (sRGB) and converted to the linear values vertex colours use.
const toLinear = (hex: string): number[] => {
  const c = new THREE.Color().setStyle(hex, THREE.SRGBColorSpace);
  return [c.r, c.g, c.b];
};
const FRESH_RGB = toLinear('#8fb4ec');
const PACKED_RGB = toLinear('#2f4f8f');
let snowXZ = new Float32Array(0);

function buildSnowMesh(terrain: THREE.BufferGeometry): void {
  const geo = new THREE.BufferGeometry();
  const src = terrain.getAttribute('position');
  const n = src.count;
  snowXZ = new Float32Array(2 * n);
  for (let v = 0; v < n; v++) {
    snowXZ[2 * v] = src.getX(v);
    snowXZ[2 * v + 1] = src.getZ(v);
  }
  geo.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(3 * n), 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(4 * n), 4));
  geo.setIndex(terrain.getIndex());
  snowMesh = new THREE.Mesh(
    geo,
    // Opaque with a cut-out edge: transparent objects would not show through the transmissive glass.
    snowCoverMaterial,
  );
  snowMesh.receiveShadow = true;
  snowMesh.castShadow = true;
  globe.add(snowMesh);

  // Side of the snow layer at the edge of the landscape.
  const wall = new THREE.BufferGeometry();
  wall.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(6 * (WALL_N + 1)), 3));
  const wc = new Float32Array(8 * (WALL_N + 1));
  for (let v = 0; v < 2 * (WALL_N + 1); v++) wc.set([...PACKED_RGB, 1], 4 * v);
  wall.setAttribute('color', new THREE.Float32BufferAttribute(wc, 4));
  const widx: number[] = [];
  for (let k = 0; k < WALL_N; k++) widx.push(2 * k, 2 * k + 2, 2 * k + 1, 2 * k + 1, 2 * k + 2, 2 * k + 3);
  wall.setIndex(widx);
  snowWall = new THREE.Mesh(wall, snowCoverMaterial);
  globe.add(snowWall);
  updateSnowMesh();
}

function updateSnowMesh(): void {
  if (snowMesh === null) return;
  const posAttr = snowMesh.geometry.getAttribute('position') as THREE.BufferAttribute;
  const colAttr = snowMesh.geometry.getAttribute('color') as THREE.BufferAttribute;
  const pa = posAttr.array as Float32Array;
  const ca = colAttr.array as Float32Array;
  const n = snowXZ.length / 2;
  for (let v = 0; v < n; v++) {
    const x = snowXZ[2 * v];
    const z = snowXZ[2 * v + 1];
    const g = groundAt(x, z);
    const s = snowAt(x, z);
    const alpha = Math.min(1, s / 0.002);
    pa[3 * v] = x;
    // Small ripples in the snow, growing with its depth up to a few millimetres.
    const ripple = (Math.sin(x * 61 + z * 23) * Math.cos(x * 19 - z * 67) + 0.5 * Math.sin(x * 140 + z * 97)) * Math.min(s, 0.01) * 0.35;
    pa[3 * v + 1] = alpha > 0 ? Math.min(ceilingAt(x, z), g + s + ripple) + 0.0015 : g - 0.003;
    pa[3 * v + 2] = z;
    // Fresh snow is bright white, packed snow a little grey-blue.
    const loose = looseAt(x, z);
    // Any fresh layer on top shows light blue; bare packed snow shows dark blue.
    const fresh = Math.min(1, loose / 0.003);
    ca[4 * v] = PACKED_RGB[0] + (FRESH_RGB[0] - PACKED_RGB[0]) * fresh;
    ca[4 * v + 1] = PACKED_RGB[1] + (FRESH_RGB[1] - PACKED_RGB[1]) * fresh;
    ca[4 * v + 2] = PACKED_RGB[2] + (FRESH_RGB[2] - PACKED_RGB[2]) * fresh;
    ca[4 * v + 3] = alpha;
  }
  posAttr.needsUpdate = true;
  colAttr.needsUpdate = true;
  snowMesh.geometry.computeVertexNormals();
  // Steeper snow is a little darker, like a drift seen in low light.
  const na = (snowMesh.geometry.getAttribute('normal') as THREE.BufferAttribute).array as Float32Array;
  for (let v = 0; v < n; v++) {
    const shade = 0.72 + 0.28 * na[3 * v + 1] * na[3 * v + 1];
    ca[4 * v] *= shade;
    ca[4 * v + 1] *= shade;
    ca[4 * v + 2] *= shade;
  }

  if (snowWall !== null) {
    const wp = snowWall.geometry.getAttribute('position') as THREE.BufferAttribute;
    const w = wp.array as Float32Array;
    for (let k = 0; k <= WALL_N; k++) {
      const t = (k / WALL_N) * Math.PI * 2;
      const x = Math.cos(t) * R_T;
      const z = Math.sin(t) * R_T;
      const g = groundAt(x, z);
      const top = snowAt(x, z) > 0.002 ? Math.min(ceilingAt(x, z), g + snowAt(x, z)) + 0.0015 : g;
      w.set([x, top, z, x, g - 0.002, z], 6 * k);
    }
    wp.needsUpdate = true;
    snowWall.geometry.computeVertexNormals();
  }
}

// Share of the globe's air space already filled with snow (by height at the centre region).
function fillLevel(): number {
  let sum = 0;
  let k = 0;
  for (let a = 0; a < 40; a++) {
    const t = (a / 40) * Math.PI * 2;
    const x = Math.cos(t) * 0.4;
    const z = Math.sin(t) * 0.4;
    sum += surfaceAt(x, z);
    k++;
  }
  return (sum / k - FLOOR) / (ceilingAt(0.4, 0) - FLOOR);
}

function buildLandscape(orto: THREE.Texture): void {
  const n = 180;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= n; j++) {
    for (let i = 0; i <= n; i++) {
      let x = (i / n) * 2 * R_T - R_T;
      let z = (j / n) * 2 * R_T - R_T;
      const r = Math.hypot(x, z);
      if (r > R_T) {
        x *= R_T / r;
        z *= R_T / r;
      }
      pos.push(x, groundAt(x, z), z);
      uv.push((x / R_T + 1) / 2, 1 - (z / R_T + 1) / 2);
    }
  }
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const a = j * (n + 1) + i;
      idx.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  orto.colorSpace = THREE.SRGBColorSpace;
  orto.anisotropy = renderer.capabilities.getMaxAnisotropy();
  const land = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: orto, roughness: 0.95 }));
  land.receiveShadow = true;
  land.castShadow = true;
  globe.add(land);
  computeGroundCells();
  buildSnowMesh(geo);

  // Side wall of the landscape block.
  const m = 256;
  const spos: number[] = [];
  const sidx: number[] = [];
  for (let k = 0; k <= m; k++) {
    const a = (k / m) * Math.PI * 2;
    const x = Math.cos(a) * R_T;
    const z = Math.sin(a) * R_T;
    spos.push(x, groundAt(x, z), z, x, SKIRT, z);
  }
  for (let k = 0; k < m; k++) {
    const a = 2 * k;
    sidx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const sgeo = new THREE.BufferGeometry();
  sgeo.setAttribute('position', new THREE.Float32BufferAttribute(spos, 3));
  sgeo.setIndex(sidx);
  sgeo.computeVertexNormals();
  globe.add(new THREE.Mesh(sgeo, earth));
}

async function loadHeights(url: string): Promise<void> {
  const img = new Image();
  img.src = url;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = img.width;
  c.height = img.height;
  const ctx = c.getContext('2d');
  if (ctx === null) throw new Error('No 2D context');
  ctx.drawImage(img, 0, 0);
  const data = ctx.getImageData(0, 0, img.width, img.height).data;
  hmapN = img.width;
  heights = new Float32Array(img.width * img.height);
  for (let k = 0; k < heights.length; k++) heights[k] = data[4 * k] / 255;
}

// ---------- Particle shapes (diameter 1) ----------
function dendriteGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const bar = (len: number, width: number, cx: number, cz: number, angle: number): void => {
    const g = new THREE.BoxGeometry(len, 0.03, width);
    g.translate(len / 2, 0, 0);
    g.rotateY(-angle);
    g.translate(cx, 0, cz);
    parts.push(g);
  };
  const branches: [number, number][] = [
    [0.16, 0.15],
    [0.27, 0.13],
    [0.37, 0.09],
    [0.45, 0.05],
  ];
  for (let k = 0; k < 6; k++) {
    const a = (k * Math.PI) / 3;
    bar(0.5, 0.05, 0, 0, a);
    for (const [s, l] of branches) {
      const cx = Math.cos(a) * s;
      const cz = Math.sin(a) * s;
      bar(l, 0.035, cx, cz, a + Math.PI / 3);
      bar(l, 0.035, cx, cz, a - Math.PI / 3);
    }
  }
  const merged = mergeGeometries(parts);
  if (merged === null) throw new Error('Could not build the dendrite');
  return merged;
}

function sectoredGeometry(): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  for (let k = 0; k < 12; k++) {
    const a = (k * Math.PI) / 6;
    const r = k % 2 === 0 ? 0.5 : 0.3;
    if (k === 0) shape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else shape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  const g = new THREE.ExtrudeGeometry(shape, { depth: 0.04, bevelEnabled: false });
  g.translate(0, 0, -0.02);
  g.rotateX(-Math.PI / 2);
  return g;
}

const shapes: Record<Habit, THREE.BufferGeometry> = {
  plate: new THREE.CylinderGeometry(0.5, 0.5, 0.05, 6),
  sectored: sectoredGeometry(),
  dendrite: dendriteGeometry(),
  needle: new THREE.CylinderGeometry(0.03, 0.03, 1, 6).rotateZ(Math.PI / 2),
  column: new THREE.CylinderGeometry(0.2, 0.2, 1, 6).rotateZ(Math.PI / 2),
  drop: new THREE.SphereGeometry(0.5, 14, 10),
};

const snowMaterial = new THREE.MeshStandardMaterial({
  color: '#f4f8ff',
  emissive: '#9fb3d9',
  emissiveIntensity: 0.3,
  roughness: 0.35,
});
// Opaque: transparent objects would not show through the transmissive glass.
const dropMaterial = new THREE.MeshStandardMaterial({
  color: '#b9d3fa',
  roughness: 0.05,
  metalness: 0.3,
});

const particles = new THREE.InstancedMesh(shapes.dendrite, snowMaterial, MAX_PARTICLES);
particles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
particles.frustumCulled = false;
particles.castShadow = true;
particles.count = MAX_PARTICLES;
globe.add(particles);

// ---------- Particle state ----------
const P = new Float32Array(MAX_PARTICLES * 3); // position
const V = new Float32Array(MAX_PARTICLES * 3); // velocity, scene units/s
const D = new Float32Array(MAX_PARTICLES); // diameter, mm
const VT = new Float32Array(MAX_PARTICLES); // terminal speed, m/s
const PHASE = new Float32Array(MAX_PARTICLES);
const YAW = new Float32Array(MAX_PARTICLES);
const LANDED = new Float32Array(MAX_PARTICLES); // time since landing, 0 = in the air
const HIDDEN = new Uint8Array(MAX_PARTICLES); // 1 = part of the snow cover, waits for a shake
const TILT = new Float32Array(MAX_PARTICLES); // tumbling angle
const ON_GLASS = new Uint8Array(MAX_PARTICLES); // 1 = resting on the inside of the glass

let info: HabitInfo = habitAt(-14);
const count = MAX_PARTICLES;
let target = 0; // flakes in the air at steady snowfall
let spawnDebt = 0;
// Free particles (hidden, not in use), kept on a stack.
const FREE = new Int32Array(MAX_PARTICLES);
let freeTop = 0;
function hide(i: number): void {
  if (HIDDEN[i] === 1) return;
  HIDDEN[i] = 1;
  LANDED[i] = 0;
  ON_GLASS[i] = 0;
  FREE[freeTop++] = i;
}
function takeFree(): number {
  return freeTop > 0 ? FREE[--freeTop] : -1;
}
function giveBack(i: number): void {
  FREE[freeTop++] = i;
}
let stir = 0; // strength of the flow set up by shaking or turning, scene units/s; calm at the start

function drawSize(i: number): void {
  const median = Number(medianIn.value);
  const sigma = Number(sigmaIn.value);
  D[i] = lognormal(median, sigma, maxDiameter(info.habit));
  VT[i] = fallSpeed(info, D[i]);
}

// Gravity in the globe's own frame: straight down the screen, whatever way the globe is turned.
const GL = new THREE.Vector3(0, -1, 0);
const UP = new THREE.Vector3(0, 1, 0);
const Y_AXIS = new THREE.Vector3(0, 1, 0);
const qAlign = new THREE.Quaternion();
const qInv = new THREE.Quaternion();

function updateGravity(): void {
  qInv.copy(globe.quaternion).invert();
  GL.set(0, -1, 0).applyQuaternion(qInv);
  UP.copy(GL).negate();
  qAlign.setFromUnitVectors(Y_AXIS, UP);
}

// New particle somewhere in the air. Upright, it starts over a point spread evenly over the whole
// landscape, high in the globe, so the snow cover grows evenly. Turned, anywhere up along gravity.
function placeInAir(i: number, upMin: number): void {
  for (let attempt = 0; attempt < 400; attempt++) {
    let x: number;
    let y: number;
    let z: number;
    if (UP.y > 0.95) {
      const t = Math.random() * Math.PI * 2;
      const r = R_T * Math.sqrt(Math.random());
      x = Math.cos(t) * r;
      z = Math.sin(t) * r;
      const top = ceilingAt(x, z) - 0.03;
      const bottom = Math.max(surfaceAt(x, z) + 0.05, Math.min(upMin, top - 0.1));
      y = bottom + Math.random() * (top - bottom);
    } else {
      x = (Math.random() * 2 - 1) * R_IN;
      y = (Math.random() * 2 - 1) * R_IN;
      z = (Math.random() * 2 - 1) * R_IN;
    }
    if (
      x * x + y * y + z * z < (R_IN - 0.03) ** 2 &&
      (UP.y > 0.95 || x * UP.x + y * UP.y + z * UP.z > upMin) &&
      y > surfaceAt(x, z) + 0.05
    ) {
      setAir(i, x, y, z);
      return;
    }
  }
  // The globe is (nearly) full: no room for this particle.
  if (HIDDEN[i] === 0) hide(i);
  else giveBack(i);
}

function setAir(i: number, x: number, y: number, z: number): void {
  P[3 * i] = x;
  P[3 * i + 1] = y;
  P[3 * i + 2] = z;
  V[3 * i] = GL.x * VT[i] * SPEED_SCALE;
  V[3 * i + 1] = GL.y * VT[i] * SPEED_SCALE;
  V[3 * i + 2] = GL.z * VT[i] * SPEED_SCALE;
  LANDED[i] = 0;
  HIDDEN[i] = 0;
  ON_GLASS[i] = 0;
}

function initPool(): void {
  for (let i = MAX_PARTICLES - 1; i >= 0; i--) {
    drawSize(i);
    PHASE[i] = Math.random() * Math.PI * 2;
    YAW[i] = Math.random() * Math.PI * 2;
    TILT[i] = Math.random() * Math.PI * 2;
    HIDDEN[i] = 1;
    FREE[freeTop++] = i;
  }
}

// Start with the globe already full of falling snow at the chosen intensity.
function setCount(n: number): void {
  const first = target === 0;
  target = n;
  if (!first) return;
  for (let k = 0; k < n; k++) {
    const i = takeFree();
    if (i < 0) break;
    drawSize(i);
    placeInAir(i, FLOOR);
  }
}

// New flakes enter at the top at a steady rate: the target number divided by the time to fall through the globe.
function spawn(dt: number): void {
  if (!keepIn.checked) {
    spawnDebt = 0;
    return;
  }
  const v = Math.max(0.05, fallSpeed(info, Number(medianIn.value))) * SPEED_SCALE;
  const fallTime = 1.0 / v;
  spawnDebt = Math.min(200, spawnDebt + (target / fallTime) * dt);
  while (spawnDebt >= 1) {
    const i = takeFree();
    if (i < 0) break;
    drawSize(i);
    placeInAir(i, 0.55);
    spawnDebt -= 1;
  }
}

const flakeVolume = (d: number): number => FLAKE_VOLUME * (d / 2.5) ** 2;

// Take a flake's worth of loose snow from a random spot and put particle i in the air above it.
function liftLooseSnow(i: number): boolean {
  for (let attempt = 0; attempt < 6; attempt++) {
    const t = Math.random() * Math.PI * 2;
    const r = R_T * Math.sqrt(Math.random());
    const x = Math.cos(t) * r;
    const z = Math.sin(t) * r;
    const vol = flakeVolume(D[i]);
    if (looseAt(x, z) * CELL * CELL > vol) {
      addSnow(x, z, -vol);
      setAir(i, x, surfaceAt(x, z) + 0.01, z);
      return true;
    }
  }
  return false;
}

// Turbulence after a shake: an ABC flow, divergence-free and chaotic, with no pull towards the glass.
const abc = { a: 1, b: 1, c: 1, p1: 0, p2: 0, p3: 0 };
function newTurbulence(): void {
  abc.a = 0.5 + Math.random() * 0.5;
  abc.b = 0.5 + Math.random() * 0.5;
  abc.c = 0.5 + Math.random() * 0.5;
  abc.p1 = Math.random() * 6.28;
  abc.p2 = Math.random() * 6.28;
  abc.p3 = Math.random() * 6.28;
}

function flow(x: number, y: number, z: number, out: THREE.Vector3): THREE.Vector3 {
  const k = 2.6;
  const s = stir * 0.7;
  return out.set(
    s * (abc.a * Math.sin(k * z + abc.p1) + abc.c * Math.cos(k * y + abc.p2)),
    s * (abc.b * Math.sin(k * x + abc.p3) + abc.a * Math.cos(k * z + abc.p1)),
    s * (abc.c * Math.sin(k * y + abc.p2) + abc.b * Math.cos(k * x + abc.p3)),
  );
}

// Shaking stirs the fluid and throws loose snow back up. Packed snow stays put.
function shake(): void {
  stir = 1.4;
  newTurbulence();
  // Throw up fresh snow from the ground with free particles, so the snowfall itself goes on.
  if (info.habit !== 'drop') liftMany(1500);
  for (let i = 0; i < count; i++) {
    const k = 3 * i;
    if (HIDDEN[i] === 1) continue;
    LANDED[i] = 0;
    ON_GLASS[i] = 0;
    const kick = 0.5 + Math.random() * 0.8;
    V[k] += (Math.random() - 0.5) * 1.4 + UP.x * kick;
    V[k + 1] += (Math.random() - 0.5) * 1.4 + UP.y * kick;
    V[k + 2] += (Math.random() - 0.5) * 1.4 + UP.z * kick;
  }
}

// Lift up to n flakes' worth of loose snow into the fluid, using free particles.
function liftMany(n: number): void {
  let misses = 0;
  for (let k = 0; k < n && misses < 20; k++) {
    const i = takeFree();
    if (i < 0) return;
    drawSize(i);
    if (!liftLooseSnow(i)) {
      giveBack(i);
      misses++;
    }
  }
}

function clearSnow(): void {
  LOOSE.fill(0);
  PACKED.fill(0);
  for (let i = 0; i < count; i++) if (LANDED[i] > 0 && HIDDEN[i] === 0) hide(i);
  updateSnowMesh();
}

// Tilted past the angle of repose, fresh snow slides off the landscape and falls.
const REPOSE_COS = Math.cos((35 * Math.PI) / 180);
function shedSnow(dt: number): void {
  if (UP.y > REPOSE_COS || info.habit === 'drop') return;
  const rate = Math.min(1, (REPOSE_COS - UP.y) / REPOSE_COS);
  liftMany(Math.ceil(rate * 500 * dt));
}

// Reynolds number of a falling particle in air (ν ≈ 1.4e-5 m²/s near −10 °C).
const reynolds = (d: number, v: number): number => (v * d * 1e-3) / 1.4e-5;

// ---------- Simulation step ----------
const tmp = new THREE.Vector3();
const m4 = new THREE.Matrix4();
const q = new THREE.Quaternion();
const euler = new THREE.Euler();
const pos = new THREE.Vector3();
const scl = new THREE.Vector3();
const ZERO = new THREE.Matrix4().makeScale(0, 0, 0);

function step(dt: number, time: number): void {
  stir *= Math.exp(-dt / 2.5);
  updateGravity();
  shedSnow(dt);
  spawn(dt);
  const isDrop = info.habit === 'drop';
  const size = isDrop ? SIZE_SCALE.drop : SIZE_SCALE.snow;

  for (let i = 0; i < count; i++) {
    const k = 3 * i;
    if (HIDDEN[i] === 1) {
      particles.setMatrixAt(i, ZERO);
      continue;
    }
    const half = (D[i] * size) / 2;
    const re = reynolds(D[i], VT[i]);
    // Planar crystals and columns: steady below Re ≈ 10, swinging and gliding up to ≈ 100, tumbling above.
    const swing = re < 10 ? 0.05 : re < 100 ? 0.05 + (0.55 * (re - 10)) / 90 : 0.6;
    const tumbling = re >= 100;

    if (ON_GLASS[i] === 1) {
      // Resting on the inside of the glass: slide towards its lowest point, fall off when it turns away.
      const r = Math.hypot(P[k], P[k + 1], P[k + 2]);
      const nx = P[k] / r;
      const ny = P[k + 1] / r;
      const nz = P[k + 2] / r;
      const gn = GL.x * nx + GL.y * ny + GL.z * nz;
      if (gn < 0.2) {
        ON_GLASS[i] = 0;
        LANDED[i] = 0;
      } else {
        const slide = 0.12 * dt;
        P[k] += (GL.x - gn * nx) * slide;
        P[k + 1] += (GL.y - gn * ny) * slide;
        P[k + 2] += (GL.z - gn * nz) * slide;
        const r2 = Math.hypot(P[k], P[k + 1], P[k + 2]);
        const rmax = R_IN - half;
        P[k] *= rmax / r2;
        P[k + 1] *= rmax / r2;
        P[k + 2] *= rmax / r2;
        if (P[k + 1] < surfaceAt(P[k], P[k + 2]) + half) {
          ON_GLASS[i] = 0;
          LANDED[i] = 1e-4;
        }
      }
    } else if (LANDED[i] > 0) {
      LANDED[i] += dt;
      if (isDrop ? LANDED[i] > 0.15 : LANDED[i] > 1.5) {
        // A drop soaks in; a flake becomes part of the snow cover. Either way the particle is free again.
        if (!isDrop) addSnow(P[k], P[k + 2], flakeVolume(D[i]));
        hide(i);
        particles.setMatrixAt(i, ZERO);
        continue;
      }
    } else {
      // Relax towards flow + terminal fall along gravity. Real τ = v_t / g; slowed down for display.
      flow(P[k], P[k + 1], P[k + 2], tmp);
      const vf = VT[i] * SPEED_SCALE;
      tmp.x += GL.x * vf;
      tmp.y += GL.y * vf;
      tmp.z += GL.z * vf;
      if (!isDrop) {
        // Swinging crystals glide sideways in a zigzag.
        const glide = swing * vf * 0.5;
        tmp.x += Math.sin(time * 2.4 + PHASE[i]) * glide;
        tmp.z += Math.cos(time * 1.9 + PHASE[i]) * glide;
      }
      const tau = Math.min(2, 0.3 + 0.25 * VT[i]);
      const a = Math.min(1, dt / tau);
      V[k] += (tmp.x - V[k]) * a;
      V[k + 1] += (tmp.y - V[k + 1]) * a;
      V[k + 2] += (tmp.z - V[k + 2]) * a;
      P[k] += V[k] * dt;
      P[k + 1] += V[k + 1] * dt;
      P[k + 2] += V[k + 2] * dt;

      // Glass wall: bounce, or come to rest if gravity presses the particle against it.
      const r = Math.hypot(P[k], P[k + 1], P[k + 2]);
      const rmax = R_IN - half;
      if (r > rmax) {
        const nx = P[k] / r;
        const ny = P[k + 1] / r;
        const nz = P[k + 2] / r;
        P[k] = nx * rmax;
        P[k + 1] = ny * rmax;
        P[k + 2] = nz * rmax;
        const vn = V[k] * nx + V[k + 1] * ny + V[k + 2] * nz;
        if (vn > 0) {
          V[k] -= 1.3 * vn * nx;
          V[k + 1] -= 1.3 * vn * ny;
          V[k + 2] -= 1.3 * vn * nz;
        }
        if (GL.x * nx + GL.y * ny + GL.z * nz > 0.35 && stir < 0.3 && !isDrop) {
          ON_GLASS[i] = 1;
          LANDED[i] = 1e-4;
        }
      }

      // Ground or snow surface: the particle lands when it gets there.
      const g = surfaceAt(P[k], P[k + 2]);
      if (P[k + 1] < g + half * 0.3) {
        P[k + 1] = g + (isDrop ? half * 0.3 : 0.003);
        V[k] = 0;
        V[k + 1] = 0;
        V[k + 2] = 0;
        LANDED[i] = 1e-4;
        ON_GLASS[i] = 0;
      }
    }

    // Orientation (relative to gravity) and size.
    const d = D[i] * size;
    if (isDrop) {
      q.copy(qAlign);
      scl.set(d, d * dropAxisRatio(D[i]), d);
      if (LANDED[i] > 0) scl.multiplyScalar(Math.max(0.001, 1 - LANDED[i] / 0.15));
    } else {
      const air = LANDED[i] === 0;
      if (air) {
        YAW[i] += dt * (0.4 + stir * 3) * (i % 2 === 0 ? 1 : -1);
        const amp = Math.min(1.2, swing + stir * 0.8);
        if (tumbling || stir > 0.5) {
          TILT[i] += dt * (1.5 + Math.min(3, (re - 100) / 100) + stir * 4);
          euler.set(TILT[i], YAW[i], Math.sin(time * 1.3 + PHASE[i]) * 0.3);
        } else {
          euler.set(Math.sin(time * 2.4 + PHASE[i]) * amp, YAW[i], Math.cos(time * 1.9 + PHASE[i]) * amp);
        }
        q.setFromEuler(euler).premultiply(qAlign);
      } else {
        euler.set(0, YAW[i], 0);
        q.setFromEuler(euler);
      }
      scl.set(d, d, d);
    }
    pos.set(P[k], P[k + 1], P[k + 2]);
    m4.compose(pos, q, scl);
    particles.setMatrixAt(i, m4);
  }
  particles.instanceMatrix.needsUpdate = true;
}

// ---------- Chart: size distribution and fall speed ----------
function drawChart(): void {
  const ctx = chart.getContext('2d');
  if (ctx === null) return;
  const dpr = Math.min(window.devicePixelRatio, 2);
  const W = 270;
  const H = 170;
  chart.width = W * dpr;
  chart.height = H * dpr;
  chart.style.width = `${W}px`;
  chart.style.height = `${H}px`;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);

  const median = Number(medianIn.value);
  const sigma = Number(sigmaIn.value);
  const dMax = Math.min(maxDiameter(info.habit), median * Math.exp(2.6 * sigma));
  const L = 30;
  const R = 44;
  const T = 10;
  const B = 28;
  const pw = W - L - R;
  const ph = H - T - B;

  // Histogram of the particles now in the globe.
  const bins = 28;
  const hist = new Array<number>(bins).fill(0);
  for (let i = 0; i < count; i++) {
    if (HIDDEN[i] === 1) continue;
    const b = Math.floor((D[i] / dMax) * bins);
    if (b >= 0 && b < bins) hist[b]++;
  }
  const hmax = Math.max(1, ...hist);
  ctx.fillStyle = '#648FFF';
  for (let b = 0; b < bins; b++) {
    const h = (hist[b] / hmax) * ph;
    ctx.fillRect(L + (b / bins) * pw + 0.5, T + ph - h, pw / bins - 1, h);
  }

  // Fall speed curve.
  const vMax = Math.max(0.5, fallSpeed(info, dMax) * 1.1);
  ctx.strokeStyle = '#DC267F';
  ctx.lineWidth = 2;
  ctx.beginPath();
  for (let s = 0; s <= 100; s++) {
    const d = 0.05 + (s / 100) * (dMax - 0.05);
    const x = L + (d / dMax) * pw;
    const y = T + ph - (fallSpeed(info, d) / vMax) * ph;
    if (s === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();

  // Axes.
  ctx.strokeStyle = '#8a93a6';
  ctx.lineWidth = 1;
  ctx.strokeRect(L, T, pw, ph);
  ctx.fillStyle = '#c9d1e0';
  ctx.font = '11px system-ui, sans-serif';
  ctx.textAlign = 'center';
  for (let s = 0; s <= 4; s++) {
    const d = (s / 4) * dMax;
    ctx.fillText(d.toFixed(d < 10 ? 1 : 0), L + (s / 4) * pw, T + ph + 13);
  }
  ctx.fillText('diameter D (mm)', L + pw / 2, H - 2);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#DC267F';
  for (let s = 0; s <= 2; s++) {
    const v = (s / 2) * vMax;
    ctx.fillText(v.toFixed(1), L + pw + 4, T + ph - (s / 2) * ph + 4);
  }
  ctx.save();
  ctx.translate(W - 6, T + ph / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.textAlign = 'center';
  ctx.fillText('fall speed (m/s)', 0, 0);
  ctx.restore();
  ctx.save();
  ctx.translate(11, T + ph / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#648FFF';
  ctx.fillText('number', 0, 0);
  ctx.restore();
}

// ---------- Controls ----------
function updateLabels(): void {
  const t = Number(tempIn.value);
  $('tempOut').textContent = `${t > 0 ? '+' : ''}${t.toFixed(1)} °C`;
  $('medianOut').textContent = `${Number(medianIn.value).toFixed(1)} mm`;
  $('sigmaOut').textContent = Number(sigmaIn.value).toFixed(2);
  $('countOut').textContent = countIn.value;
  $('habit').textContent = info.label;
  const median = Number(medianIn.value);
  const formula =
    info.habit === 'drop'
      ? 'v = 9.65 − 10.3·exp(−0.6·D) m/s, Atlas et al. (1973)'
      : `v = ${info.a.toFixed(2)}·D^${info.b.toFixed(2)} m/s, ${info.source}`;
  $('formula').textContent = `${formula}. At D₀: ${fallSpeed(info, median).toFixed(2)} m/s.`;
}

function resampleAll(): void {
  for (let i = 0; i < count; i++) drawSize(i);
}

tempIn.addEventListener('input', () => {
  const next = habitAt(Number(tempIn.value));
  const changed = next.habit !== info.habit || next.a !== info.a;
  const meltOrFreeze = (next.habit === 'drop') !== (info.habit === 'drop');
  info = next;
  if (changed) {
    particles.geometry = shapes[info.habit];
    particles.material = info.habit === 'drop' ? dropMaterial : snowMaterial;
    resampleAll();
    if (meltOrFreeze) for (let i = 0; i < count; i++) if (LANDED[i] > 0) hide(i);
  }
  updateLabels();
  drawChart();
});
for (const el of [medianIn, sigmaIn]) {
  el.addEventListener('input', () => {
    resampleAll();
    updateLabels();
    drawChart();
  });
}
countIn.addEventListener('input', () => {
  setCount(Number(countIn.value));
  updateLabels();
  drawChart();
});
$('shake').addEventListener('click', shake);
$('clear').addEventListener('click', clearSnow);
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && !(e.target instanceof HTMLInputElement)) {
    e.preventDefault();
    shake();
  }
});
canvas.addEventListener('dblclick', shake);

// Drag to turn the globe. A quick turn also stirs the fluid.
let dragging = false;
let lastX = 0;
let lastY = 0;
let uprighting = false;
const qTurn = new THREE.Quaternion();
const camRight = new THREE.Vector3();
const camUp = new THREE.Vector3();
// One finger or the mouse turns the globe; two fingers are a pinch to zoom and never turn it.
const pointers = new Set<number>();
canvas.addEventListener('pointerdown', (e) => {
  pointers.add(e.pointerId);
  dragging = pointers.size === 1;
  uprighting = false;
  lastX = e.clientX;
  lastY = e.clientY;
  canvas.setPointerCapture(e.pointerId);
});
const release = (e: PointerEvent): void => {
  pointers.delete(e.pointerId);
  dragging = false;
};
canvas.addEventListener('pointerup', release);
canvas.addEventListener('pointercancel', release);
canvas.addEventListener('pointermove', (e) => {
  if (!dragging || pointers.size !== 1) return;
  const dx = e.clientX - lastX;
  const dy = e.clientY - lastY;
  lastX = e.clientX;
  lastY = e.clientY;
  camRight.setFromMatrixColumn(camera.matrixWorld, 0);
  camUp.setFromMatrixColumn(camera.matrixWorld, 1);
  const sens = e.pointerType === 'touch' ? 0.003 : 0.004; // radians per pixel
  qTurn.setFromAxisAngle(camUp, dx * sens);
  globe.quaternion.premultiply(qTurn);
  qTurn.setFromAxisAngle(camRight, dy * sens);
  globe.quaternion.premultiply(qTurn);
  if (stir < 0.05) newTurbulence(); // a fresh, random swirl for each new turn
  // Turning stirs the fluid only gently; a real shake is the button or the space bar.
  stir = Math.min(0.6, stir + Math.hypot(dx, dy) * 0.0012);
});
$('upright').addEventListener('click', () => (uprighting = true));
$('uprightQuick').addEventListener('click', () => (uprighting = true));
$('shakeQuick').addEventListener('click', shake);

// On a phone the panel is a sheet that slides up from the bottom, hidden until asked for.
const panelToggle = $<HTMLButtonElement>('panelToggle');
panelToggle.addEventListener('click', () => {
  const open = document.body.classList.toggle('panel-open');
  panelToggle.textContent = open ? '✕ Close' : '⚙ Settings';
  panelToggle.setAttribute('aria-expanded', String(open));
});

// Arrows turn the globe about the vertical, to look at it from another side. Gravity is unchanged.
let spinLeft = 0; // radians still to turn
const WORLD_UP = new THREE.Vector3(0, 1, 0);
const spinBy = (angle: number): void => {
  spinLeft += angle;
};
$('spinLeft').addEventListener('click', () => spinBy(-Math.PI / 4));
$('spinRight').addEventListener('click', () => spinBy(Math.PI / 4));
window.addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement) return;
  if (e.code === 'ArrowLeft') spinBy(-Math.PI / 4);
  if (e.code === 'ArrowRight') spinBy(Math.PI / 4);
});
const IDENTITY = new THREE.Quaternion();

// Fit the whole globe and its base on screen, also on a narrow portrait phone.
function resize(): void {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  const t = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const narrow = w <= 720;
  const halfH = narrow ? 1.3 : 1.15; // from the target: glass top to base bottom, with a margin
  const halfW = 1.08;
  const dist = Math.max(halfH / t, halfW / (t * camera.aspect)) + 0.4;
  const dir = camera.position.clone().sub(controls.target).normalize();
  camera.position.copy(controls.target).addScaledVector(dir, dist);
  controls.maxDistance = Math.max(7, dist * 1.5);
}
window.addEventListener('resize', resize);

// ---------- Start ----------
async function start(): Promise<void> {
  const [orto] = await Promise.all([
    new THREE.TextureLoader().loadAsync(asset('terrain/orto.jpg')),
    loadHeights(asset('terrain/height.png')),
  ]);
  buildLandscape(orto);
  info = habitAt(Number(tempIn.value));
  particles.geometry = shapes[info.habit];
  initPool();
  setCount(Number(countIn.value));
  updateLabels();
  drawChart();
  resize();

  const clock = new THREE.Clock();
  let chartTimer = 0;
  let snowTimer = 0;
  const fillOut = $('fill');
  renderer.setAnimationLoop(() => {
    const dt = Math.min(0.05, clock.getDelta());
    if (uprighting) {
      globe.quaternion.slerp(IDENTITY, 1 - Math.exp(-dt * 4));
      if (globe.quaternion.angleTo(IDENTITY) < 0.002) {
        globe.quaternion.identity();
        uprighting = false;
      }
    }
    if (spinLeft !== 0) {
      const d = Math.sign(spinLeft) * Math.min(Math.abs(spinLeft), dt * 2.5);
      qTurn.setFromAxisAngle(WORLD_UP, d);
      globe.quaternion.premultiply(qTurn);
      spinLeft -= d;
      if (Math.abs(spinLeft) < 1e-4) spinLeft = 0;
    }
    step(dt, clock.elapsedTime);
    snowTimer += dt;
    if (snowTimer > 0.15) {
      evolveSnow(snowTimer, info.habit === 'drop');
      updateSnowMesh();
      const level = fillLevel();
      fillOut.textContent =
        level > 0.85 ? 'The globe is full of snow. Clear it to start again.' : `Snow cover: ${Math.round(level * 100)}% of the way up`;
      snowTimer = 0;
    }
    chartTimer += dt;
    if (chartTimer > 1) {
      chartTimer = 0;
      drawChart();
    }
    controls.update();
    renderer.render(scene, camera);
  });
}

void start();
