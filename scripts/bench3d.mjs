// Frame cost of the 3D table: CPU ms, GPU ms, draw calls and missed frames,
// per scene. Hooks WebGL from outside, so it measures any build of the app.
//
//   bun scripts/bench3d.mjs                      # every scene, uncapped
//   bun scripts/bench3d.mjs --headed             # real window, real vsync
//   bun scripts/bench3d.mjs --only judging --base http://localhost:3211
//
// Flags: --size 1728x1117 · --dpr 2 · --seconds 6 · --only a,b · --json out.json
//        --base http://localhost:3210 · --headed · --query 'extra=1&x=2'
//        --timeline (half-second averages, to see which moment costs what)
//
// Uncapped numbers compare two builds. `--headed` is the one that answers
// "does it hold 120 fps on this screen": it runs vsynced in a visible window.
import { writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const args = process.argv.slice(2);
const flag = (name, fallback) => {
  const index = args.indexOf(`--${name}`);
  return index < 0 ? fallback : args[index + 1];
};
const isHeaded = args.includes('--headed');
const [width, height] = flag('size', '1728x1117').split('x').map(Number);
const dpr = Number(flag('dpr', '2'));
// Overrides every scene's own length.
const seconds = Number(flag('seconds', '0'));
const base = flag('base', 'http://localhost:3210');
const only = flag('only', '').split(',').filter(Boolean);
const extra = flag('query', '');
const hasTimeline = args.includes('--timeline');
// What counts as a missed 120 Hz refresh. A vsynced frame lands a whole refresh
// late or not at all, but its timestamp wobbles by up to a millisecond.
const MISSED_MS = isHeaded ? 12.5 : 9.3;

// `hover` sweeps the pointer across the Hand; `auto` plays whole Rounds.
const SCENES = {
  lobby: { query: 'phase=lobby&bots=7' },
  playing: { query: 'phase=playing&bots=7' },
  hover: { query: 'phase=playing&bots=7', isHovering: true },
  judging: { query: 'phase=judging&judge=me&bots=7&pick=2' },
  finished: { query: 'phase=finished&bots=7' },
  auto: { query: 'phase=playing&bots=7&auto=1&speed=3', seconds: 20 }
};

// Runs in the page before any app code.
function instrument() {
  const stats = {
    at: [],
    frames: [],
    cpu: [],
    gpu: [],
    gpuAt: [],
    draws: [],
    tris: []
  };
  window.__bench = stats;
  window.__benchOn = false;
  // Who held the main thread during a long frame. A stall that shows up in
  // `frame.max` but not here came from outside the page: the GPU, the browser
  // or whatever else the machine was busy with.
  stats.stalls = [];
  new PerformanceObserver(list => {
    if (!window.__benchOn) return;
    for (const entry of list.getEntries()) {
      const [script] = [...entry.scripts].sort(
        (a, b) => b.duration - a.duration
      );
      stats.stalls.push({
        ms: Math.round(entry.duration),
        script: script
          ? `${script.invoker} ${Math.round(script.duration)}ms`
          : 'no script'
      });
    }
  }).observe({ type: 'long-animation-frame' });
  let gl = null;
  let ext = null;
  let draws = 0;
  let tris = 0;
  const pending = [];
  const proto = WebGL2RenderingContext.prototype;
  for (const name of [
    'drawElements',
    'drawArrays',
    'drawElementsInstanced',
    'drawArraysInstanced'
  ]) {
    const original = proto[name];
    const isElements = name.startsWith('drawElements');
    const isInstanced = name.endsWith('Instanced');
    proto[name] = function (...params) {
      if (!gl) {
        // eslint-disable-next-line @typescript-eslint/no-this-alias -- `this` is the WebGL context
        gl = this;
        ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
      }
      draws++;
      const count = isElements ? params[1] : params[2];
      const instances = isInstanced ? params[isElements ? 4 : 3] : 1;
      tris += (count / 3) * instances;
      return original.apply(this, params);
    };
  }
  const raf = window.requestAnimationFrame.bind(window);
  // Everything queued for one frame shares its timestamp: sum their CPU.
  let frame = null;
  window.requestAnimationFrame = callback =>
    raf(now => {
      if (!frame || frame.now !== now) {
        if (frame && window.__benchOn) {
          stats.at.push(now);
          stats.frames.push(now - frame.now);
          stats.cpu.push(frame.cpu);
          stats.draws.push(draws);
          stats.tris.push(tris);
        }
        frame = { now, cpu: 0 };
        draws = 0;
        tris = 0;
        while (pending.length) {
          const query = pending[0];
          if (!gl.getQueryParameter(query, gl.QUERY_RESULT_AVAILABLE)) break;
          pending.shift();
          const ns = gl.getQueryParameter(query, gl.QUERY_RESULT);
          if (window.__benchOn && ns > 0) {
            stats.gpu.push(ns / 1e6);
            stats.gpuAt.push(now);
          }
          gl.deleteQuery(query);
        }
      }
      const before = draws;
      let query = null;
      if (gl && ext && window.__benchOn && pending.length < 8) {
        query = gl.createQuery();
        gl.beginQuery(ext.TIME_ELAPSED_EXT, query);
      }
      const start = performance.now();
      callback(now);
      frame.cpu += performance.now() - start;
      if (query) {
        gl.endQuery(ext.TIME_ELAPSED_EXT);
        if (draws > before) pending.push(query);
        else gl.deleteQuery(query);
      }
    });
}

const summarise = values => {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const at = q =>
    sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * q))];
  const round = value => Number(value.toFixed(2));
  return {
    mean: round(values.reduce((sum, v) => sum + v, 0) / values.length),
    p50: round(at(0.5)),
    p95: round(at(0.95)),
    p99: round(at(0.99)),
    max: round(sorted.at(-1))
  };
};

function printTimeline({ at, frames, cpu, draws, gpu, gpuAt }) {
  const BUCKET_MS = 500;
  const buckets = new Map();
  const add = (time, key, value) => {
    const index = Math.floor((time - at[0]) / BUCKET_MS);
    const bucket = buckets.get(index) ?? {
      frames: [],
      cpu: [],
      gpu: [],
      draws: []
    };
    if (!buckets.has(index)) buckets.set(index, bucket);
    bucket[key].push(value);
  };
  at.forEach((time, i) => {
    add(time, 'frames', frames[i]);
    add(time, 'cpu', cpu[i]);
    add(time, 'draws', draws[i]);
  });
  gpuAt.forEach((time, i) => add(time, 'gpu', gpu[i]));
  for (const [index, bucket] of [...buckets].sort((a, b) => a[0] - b[0])) {
    const { frames: f, cpu: c, gpu: g, draws: d } = bucket;
    console.log(
      `  ${((index * BUCKET_MS) / 1000).toFixed(1)}s`.padEnd(9),
      `worst ${summarise(f)?.max}`.padEnd(14),
      `cpu ${summarise(c)?.mean}`.padEnd(11),
      `gpu ${summarise(g)?.mean}`.padEnd(11),
      `draws ${summarise(d)?.p50}`
    );
  }
}

const browser = await chromium.launch({
  channel: 'chrome',
  headless: !isHeaded,
  args: [
    '--use-angle=metal',
    '--enable-gpu',
    '--ignore-gpu-blocklist',
    '--disable-backgrounding-occluded-windows',
    '--disable-renderer-backgrounding',
    '--autoplay-policy=no-user-gesture-required',
    '--mute-audio',
    ...(isHeaded
      ? [`--window-size=${width},${height}`, '--window-position=0,0']
      : ['--disable-gpu-vsync', '--disable-frame-rate-limit'])
  ]
});

const report = {};
for (const [name, scene] of Object.entries(SCENES)) {
  if (only.length && !only.includes(name)) continue;
  const page = await browser.newPage(
    isHeaded
      ? { viewport: null }
      : { viewport: { width, height }, deviceScaleFactor: dpr }
  );
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('console', message => {
    if (message.type() === 'error') errors.push(message.text());
  });
  await page.addInitScript(instrument);
  await page.goto(
    `${base}/demo?nointro=1&seed=7&${scene.query}${extra ? `&${extra}` : ''}`,
    { waitUntil: 'domcontentloaded' }
  );
  // Past loading, shader compiles and the first deal.
  await page.waitForTimeout(7000);
  await page.evaluate(() => {
    window.__benchOn = true;
  });
  const until = Date.now() + (seconds || (scene.seconds ?? 6)) * 1000;
  const view = await page.evaluate(() => [innerWidth, innerHeight]);
  let t = 0;
  while (Date.now() < until) {
    if (scene.isHovering) {
      t += 0.05;
      await page.mouse.move(
        view[0] * (0.5 + 0.22 * Math.sin(t)),
        view[1] * 0.93
      );
    }
    await page.waitForTimeout(16);
  }
  const raw = await page.evaluate(() => {
    window.__benchOn = false;
    const canvas = document.querySelector('canvas');
    return { ...window.__bench, canvas: [canvas?.width, canvas?.height] };
  });
  const frames = summarise(raw.frames);
  report[name] = {
    fps: frames ? Math.round(1000 / frames.mean) : 0,
    frame: frames,
    cpu: summarise(raw.cpu),
    gpu: summarise(raw.gpu),
    draws: summarise(raw.draws)?.p50,
    ktris: Math.round((summarise(raw.tris)?.p50 ?? 0) / 1000),
    missed: `${((100 * raw.frames.filter(ms => ms > MISSED_MS).length) / raw.frames.length).toFixed(1)}%`,
    canvas: raw.canvas.join('x'),
    ...(raw.stalls.length ? { stalls: raw.stalls.slice(0, 5) } : {}),
    ...(errors.length ? { errors: [...new Set(errors)].slice(0, 4) } : {})
  };
  console.log(name.padEnd(9), JSON.stringify(report[name]));
  if (hasTimeline) printTimeline(raw);
  await page.close();
}
await browser.close();
const out = flag('json', null);
if (out) writeFileSync(out, JSON.stringify(report, null, 2));
