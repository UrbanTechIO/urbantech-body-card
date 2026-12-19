import {
  WebGLRenderer, Scene, PerspectiveCamera, Group, BufferGeometry, BufferAttribute, Mesh, MeshPhongMaterial,
  ShaderMaterial, IcosahedronGeometry, InstancedMesh, Object3D, AmbientLight, DirectionalLight, Vector3, SphereGeometry, DoubleSide, MathUtils,
} from 'three';
import { METRICS, bandsFor, statusOf } from './content.js';

const VERSION = '1.0.0';
// the model files carry the card's own version in the URL so a new release is never served from the browser cache
const MODEL_VER = '?m=1.2.7';
const MODEL_URLS = { m: new URL('body-model.bin', import.meta.url).href + MODEL_VER, f: new URL('body-model-f.bin', import.meta.url).href + MODEL_VER };
const FOV = 14;

/* ---------- model loading ---------- */
const MODEL_PROMISES = {};
function loadModel(key = 'm') {
  const MODEL_URL = MODEL_URLS[key];
  if (!MODEL_PROMISES[key]) {
    MODEL_PROMISES[key] = fetch(MODEL_URL).then(r => { if (!r.ok) throw new Error('Model file not found: ' + MODEL_URL); return r.arrayBuffer(); }).then(buf => {
      const dv = new DataView(buf);
      if (dv.getUint32(0, true) !== 0x42444d31) throw new Error('Invalid body-model.bin');
      const hl = dv.getUint32(4, true), base = 8 + hl;
      const meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 8, hl)));
      const groups = {};
      for (const g of meta.groups) {
        const q = new Int16Array(buf, base + g.po, g.vc * 4), nq = new Int8Array(buf, base + g.no, g.vc * 4);
        const pos = new Float32Array(g.vc * 3), nrm = new Float32Array(g.vc * 3);
        for (let i = 0; i < g.vc; i++) {
          pos[i * 3] = q[i * 4] / 32767 * meta.sx; pos[i * 3 + 1] = meta.y0 + q[i * 4 + 1] / 32767 * meta.sy; pos[i * 3 + 2] = q[i * 4 + 2] / 32767 * meta.sz;
          nrm[i * 3] = nq[i * 4] / 127; nrm[i * 3 + 1] = nq[i * 4 + 1] / 127; nrm[i * 3 + 2] = nq[i * 4 + 2] / 127;
        }
        const idx = g.i16 ? new Uint16Array(buf, base + g.io, g.ic) : new Uint32Array(buf, base + g.io, g.ic);
        groups[g.name] = { pos, nrm, idx, min: g.min, max: g.max };
      }
      return groups;
    });
  }
  return MODEL_PROMISES[key];
}

/* ---------- view presets per metric ---------- */
const VIEW = {
  weight: { rot: 0, y: .9, z: 1.0, op: { skin: 1, bone: .1 }, skinHi: 0, tint: 1 },
  bmi: { rot: 0, y: .9, z: 1.0, op: { skin: 1, bone: .1 }, skinHi: 0, tint: 1 },
  water: { rot: 0, y: 1.2, z: 1.5, op: { skin: 1, heart: .75, brain: .75, gut: .65, kidney: .65, lung: .6 }, hi: [1.2, .45], skinHi: 1 },
  body_fat: { rot: 75, y: 1.0, z: 1.3, op: { skin: .55, bone: .08, sfat: 1 }, skinHi: 0 },
  visceral_fat: { rot: 25, y: 1.05, z: 2.0, op: { skin: .14, gut: 1, kidney: 1, fat: 1 }, focus: ['gut', 'kidney'] },
  metabolic_age: { rot: 20, y: 1.58, z: 2.8, op: { skin: .14, brain: 1 }, focus: ['brain'] },
  protein: { rot: 15, y: 1.25, z: 1.7, op: { skin: .14, muscle: 1 }, focus: ['muscle'] },
  basal_metabolism: { rot: 0, y: 1.2, z: 1.6, op: { skin: .12, heart: 1, brain: 1, kidney: 1, gut: .35 }, focus: ['heart', 'brain', 'kidney'] },
  muscle_mass: { rot: -25, y: .9, z: 1.05, op: { skin: .12, muscle: 1 }, focus: ['muscle'] },
  bone_mass: { rot: -20, y: .88, z: 1.05, op: { skin: .12, bone: 1 }, focus: ['bone'] },
};
/* which way is better while a value is inside its healthy range (+1 higher, -1 lower, 0 neither) */
const GOOD_DIR = { body_fat: -1, visceral_fat: -1, metabolic_age: -1, water: 1, protein: 1, basal_metabolism: 1, muscle_mass: 1, bone_mass: 1 };
const GROUPS = ['skin', 'bone', 'muscle', 'gut', 'heart', 'kidney', 'brain', 'lung', 'fat', 'sfat'];
const MATS = {
  lung: { color: 0xb4c3cf, shininess: 10 }, bone: { color: 0xdcd5c4, shininess: 18 }, muscle: { color: 0xb98a86, shininess: 14 }, gut: { color: 0xcdb79a, shininess: 20 },
  heart: { color: 0xb86a68, shininess: 25 }, kidney: { color: 0xa78a8a, shininess: 20 }, brain: { color: 0xd7c7c9, shininess: 20 }, fat: { color: 0xe3b45a, shininess: 30 },
};

/* anchor points on the model (metres), used for leader lines */
const ANCHOR = {
  weight: () => [-.1, .72, 0], bmi: () => [0, 1.08, .06], water: () => [-.07, 1.3, 0], body_fat: () => [.13, 1.0, 0], visceral_fat: m => m.gut,
  metabolic_age: m => m.brain, protein: () => [-.09, 1.3, .05], basal_metabolism: m => m.heart, muscle_mass: () => [.27, 1.22, 0], bone_mass: () => [.09, .65, 0],
};

const CSS = `
:host{display:block;height:100%}
ha-card{height:100%;box-sizing:border-box;display:flex!important;flex-direction:column;padding:14px 14px 10px;overflow:auto;--ub-ok:var(--success-color,#2e9e6b);--ub-warn:var(--warning-color,#e0a020);--ub-bad:var(--error-color,#d9534f);--ub-line:var(--divider-color,rgba(127,127,127,.35));--ub-mut:var(--secondary-text-color,#7a7f87);--ub-acc:var(--primary-color,#03a9f4)}
.top{display:flex;justify-content:space-between;align-items:flex-start;gap:12px;margin-bottom:8px}
.ttl b{font-size:16px;font-weight:500;display:block}.ttl span{font-size:12px;color:var(--ub-mut)}
.kpis{display:flex;gap:18px;text-align:right}.kpis small{display:block;font-size:11px;color:var(--ub-mut);letter-spacing:.05em;text-transform:uppercase}.kpis b{font-size:18px;font-weight:500}
.stage{position:relative;display:grid;grid-template-columns:190px minmax(0,1fr) 190px;gap:10px;min-height:420px;flex:1 1 auto}
.col{display:flex;flex-direction:column;justify-content:center;gap:12px;z-index:2}
.view{position:relative;min-height:0;border-radius:12px;overflow:hidden}
canvas{position:absolute;inset:0;width:100%;height:100%;display:block;touch-action:pan-y;cursor:grab}
canvas:active{cursor:grabbing}
.hud{position:absolute;left:8px;top:6px;font:11px ui-monospace,Menlo,Consolas,monospace;color:var(--ub-mut);pointer-events:none;letter-spacing:.05em}
.lay{position:absolute;left:0;right:0;bottom:-2px;display:flex;justify-content:center;gap:6px;flex-wrap:wrap;z-index:3}
.chip{font:inherit;font-size:12px;color:var(--primary-text-color);background:transparent;border:1px solid var(--ub-line);border-radius:999px;padding:3px 10px;cursor:pointer}
.chip.on{border-color:var(--ub-acc);color:var(--ub-acc)}
.ov{position:absolute;inset:0;width:100%;height:100%;pointer-events:none;z-index:1;overflow:visible}
.ov path{fill:none;stroke:var(--ub-line);stroke-width:1;transition:stroke .2s,opacity .2s}
.ov circle{fill:var(--ub-mut)}
.ov text{font:11px ui-monospace,Menlo,Consolas,monospace;fill:var(--ub-mut)}
.card{position:relative;text-align:left;font:inherit;color:var(--primary-text-color);background:transparent;border:1px solid var(--ub-line);border-left:3px solid var(--ub-mut);border-radius:10px;padding:8px 11px;cursor:pointer;display:flex;flex-direction:column;gap:1px;transition:border-color .2s,background .2s}
.card:hover,.card.on{border-color:var(--ub-acc);background:rgba(127,127,127,.08)}
.card:focus-visible{outline:2px solid var(--ub-acc);outline-offset:2px}
.card .tp{display:flex;justify-content:space-between;align-items:baseline;gap:6px}
.card .l{font-size:11px;letter-spacing:.03em;text-transform:uppercase;color:var(--ub-mut);min-width:0}
.card .pv{flex:none;font-size:12px;font-weight:500;font-variant-numeric:tabular-nums;white-space:nowrap;color:var(--ub-mut)}.card .pv:empty{display:none}
.card .pv.good{color:var(--ub-ok)}.card .pv.warn{color:var(--ub-warn)}.card .pv.bad{color:var(--ub-bad)}
.card .v{display:flex;align-items:baseline;gap:5px;font-size:21px;font-variant-numeric:tabular-nums}.card .v i{font-style:normal;font-size:11px;color:var(--ub-mut)}
.card .s{display:flex;align-items:center;gap:6px;font-size:11px;color:var(--ub-mut)}.card .s u{width:7px;height:7px;border-radius:50%;background:var(--ub-mut)}
.card.ok{border-left-color:var(--ub-ok)}.card.warn{border-left-color:var(--ub-warn)}.card.bad{border-left-color:var(--ub-bad)}
.card.ok .s u{background:var(--ub-ok)}.card.warn .s u{background:var(--ub-warn)}.card.bad .s u{background:var(--ub-bad)}
.detail{margin-top:12px;border-top:1px solid var(--ub-line);padding-top:12px;flex:none;height:210px;box-sizing:border-box;overflow-y:auto;overscroll-behavior:contain}
.dg{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:20px}
.dt{display:flex;align-items:baseline;flex-wrap:wrap;gap:0 8px}.dt h3{margin:0;font-size:18px;font-weight:500;display:inline}.hbtn{margin-left:auto;font:inherit;font-size:12.5px;color:var(--ub-acc);background:transparent;border:1px solid var(--ub-acc);border-radius:999px;padding:3px 11px;cursor:pointer;display:inline-flex;align-items:center;gap:6px;align-self:center}.hbtn:hover{background:color-mix(in srgb,var(--ub-acc) 14%,transparent)}.hbtn svg{width:14px;height:14px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}.dt .lat{font:italic 12px ui-monospace,Menlo,Consolas,monospace;color:var(--ub-mut);margin-left:8px}
.big{font-size:28px;margin:6px 0 0;font-variant-numeric:tabular-nums}.big i{font-style:normal;font-size:13px;color:var(--ub-mut);margin-left:5px}
.pill{font-size:12px;padding:2px 10px;border-radius:999px;margin-left:10px;vertical-align:middle;background:rgba(127,127,127,.15)}
.pill.ok{background:color-mix(in srgb,var(--ub-ok) 20%,transparent);color:var(--ub-ok)}.pill.warn{background:color-mix(in srgb,var(--ub-warn) 20%,transparent);color:var(--ub-warn)}.pill.bad{background:color-mix(in srgb,var(--ub-bad) 20%,transparent);color:var(--ub-bad)}
.band{position:relative;display:flex;height:20px;margin:20px 0 3px;border-radius:5px;overflow:visible}
.seg{display:flex;align-items:center;justify-content:center;font-size:11px;color:#111;overflow:hidden;white-space:nowrap}.seg:first-child{border-radius:5px 0 0 5px}.seg:last-child{border-radius:0 5px 5px 0}
.seg.ok{background:var(--ub-ok)}.seg.warn{background:var(--ub-warn)}.seg.bad{background:var(--ub-bad)}
.mk{position:absolute;top:-7px;bottom:-4px;width:3px;background:var(--primary-text-color);border-radius:2px;transition:left .5s}
.ticks{position:relative;height:14px;font:11px ui-monospace,Menlo,Consolas,monospace;color:var(--ub-mut)}.ticks span{position:absolute;transform:translateX(-50%)}
.sec{margin:0 0 10px}.sec h4{margin:0 0 2px;font-size:11px;font-weight:500;letter-spacing:.08em;text-transform:uppercase;color:var(--ub-acc)}
.sec p,.sec ul{margin:0;font-size:13.5px;line-height:1.5;color:var(--primary-text-color)}.sec ul{padding-left:18px}
.formula{display:inline-block;margin-top:4px;font:12.5px ui-monospace,Menlo,Consolas,monospace;background:rgba(127,127,127,.12);border-radius:6px;padding:2px 8px}
table{width:100%;border-collapse:collapse;font-size:13px}th{font-size:11px;font-weight:500;letter-spacing:.06em;text-transform:uppercase;color:var(--ub-mut);text-align:left;padding:3px 6px;border-bottom:1px solid var(--ub-line)}
td{padding:6px;border-bottom:1px solid var(--ub-line)}tr.row{cursor:pointer}tr.row:hover td{background:rgba(127,127,127,.08)}td.n{font-variant-numeric:tabular-nums}
.cap{font-size:12px;color:var(--ub-mut);margin:0 0 6px}
.foot{margin-top:6px;font-size:11px;color:var(--ub-mut);text-align:right}
.msg{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;text-align:center;padding:20px;color:var(--ub-mut);font-size:13px}
.stage.act .card:not(.on){opacity:.32;filter:grayscale(1)}
.sum{display:flex;flex-direction:column;gap:8px}.sbar{display:flex;gap:3px}.sbar i{flex:1;height:5px;border-radius:3px;background:var(--ub-mut);opacity:.9}.sbar i.ok{background:var(--ub-ok)}.sbar i.warn{background:var(--ub-warn)}.sbar i.bad{background:var(--ub-bad)}
.stx{font-size:13px;color:var(--ub-mut)}.stx b{color:var(--primary-text-color);font-weight:500}
.flags{display:flex;flex-wrap:wrap;gap:6px}.fl{font:inherit;font-size:12.5px;color:var(--primary-text-color);background:transparent;border:1px solid var(--ub-line);border-radius:999px;padding:4px 11px;cursor:pointer;display:inline-flex;align-items:center;gap:6px}.fl:hover{border-color:var(--ub-acc)}.fl u{width:7px;height:7px;border-radius:50%;background:var(--ub-mut)}.fl.warn u{background:var(--ub-warn)}.fl.bad u{background:var(--ub-bad)}.fl b{font-weight:500;font-variant-numeric:tabular-nums}.fl em{font-style:normal;color:var(--ub-mut)}.allok{font-size:13px;color:var(--ub-ok)}
@container (max-width:640px){.fl{padding:3px 9px;font-size:12px;gap:5px}.fl em{display:none}.stx{font-size:12px}}
ha-card{display:block;container-type:inline-size}
@container (max-width:640px){.card .tp{flex-direction:column-reverse;align-items:stretch;gap:1px}.card .pv{align-self:flex-end;font-size:11px;line-height:1}.stage{grid-template-columns:84px minmax(0,1fr) 84px;gap:4px;min-height:380px}.card{padding:5px 6px;border-radius:8px;border-left-width:2px}.card .l{font-size:9px;letter-spacing:.02em}.card .v{font-size:15px;gap:2px}.card .v i{font-size:9px}.card .s{font-size:9px;gap:3px}.card .s u{width:6px;height:6px}.dg{grid-template-columns:1fr}.kpis{gap:10px}.kpis b{font-size:15px}}
@container (max-width:380px){.stage{grid-template-columns:72px minmax(0,1fr) 72px}.card .s em{display:none}}
`;

const KN = [[0, 1], [.45, 1], [.7, 1.05], [.9, 1.11], [1.05, .84], [1.2, .87], [1.4, .85], [1.5, .89], [1.6, .93], [1.9, .94]];
const wfn = y => { if (y <= KN[0][0]) return KN[0][1]; for (let i = 1; i < KN.length; i++) if (y <= KN[i][0]) { const t = (y - KN[i - 1][0]) / (KN[i][0] - KN[i - 1][0]), e = t * t * (3 - 2 * t); return KN[i - 1][1] + (KN[i][1] - KN[i - 1][1]) * e; } return KN[KN.length - 1][1]; };
const fmtNum = (key, v) => key === 'basal_metabolism' ? Math.round(v).toLocaleString() : (Math.abs(v - Math.round(v)) < 1e-9 ? String(Math.round(v)) : v.toFixed(1));
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const gauss = (y, c, s) => Math.exp(-((y - c) * (y - c)) / (2 * s * s));

class UrbanTechBodyCard extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._hover = null; this._pin = null; this._act = null;
    this._vals = {}; this._shape = { F: 0, Mu: 0, tF: 0, tMu: 0 };
    this._cam = { rot: .4, tRot: null, y: .9, tY: .9, z: 1, tZ: 1 };
    this._layers = { skin: true, muscle: false, bone: true, organs: true };
    this._op = {}; this._opT = {}; this._focus = {};
    this._ctx = { height: 175, age: 35, female: false, weight: 75 };
    this._lastAct = performance.now(); this._last = 0; this._running = false; this._drag = false; this._lastDrag = 0;
  }

  static getStubConfig(hass) {
    const e = hass && Object.keys(hass.states).find(k => k.startsWith('bodymiscale.'));
    return { type: 'custom:urbantech-body-card', entity: e || 'bodymiscale.your_name' };
  }

  setConfig(cfg) {
    if (!cfg || (!cfg.entity && !cfg.prefix && !cfg.entities)) throw new Error('Set `entity` (for example bodymiscale.rami), or `prefix`, or `entities`.');
    this._cfg = { ...cfg };
    this._buildDom();
    this._update();
  }

  getCardSize() { return 12; }
  getGridOptions() { return { columns: 12, rows: 12, min_columns: 6, min_rows: 7 }; }
  static getConfigElement() { return document.createElement('urbantech-body-card-editor'); }
  set hass(h) { this._hass = h; if (this._root) this._update(); }

  connectedCallback() { if (!this._root && this._cfg) { this._buildDom(); this._update(); } else if (this._root) this._start(); }
  disconnectedCallback() {
    this._stop(); this._disposeGL();
    this._gl = null; this._renderer = null; this._root = null; this._detailKey = undefined; this._detailSig = undefined;
    this.shadowRoot.innerHTML = '';
  }

  /* ---------- DOM ---------- */
  _buildDom() {
    const sr = this.shadowRoot;
    if (this._root) { this._root.querySelector('.ttl b').textContent = this._cfg.name || 'Body composition'; return; }
    sr.innerHTML = `<style>${CSS}</style><ha-card><div class="top"><div class="ttl"><b></b><span>Body composition scan</span></div><div class="kpis"><div><small>Body score</small><b id="sc">-</b></div><div><small>Body type</small><b id="ty">-</b></div></div></div>
<div class="stage" id="stage"><div class="col" id="cl"></div><div class="view" id="view"><canvas id="gl"></canvas><div class="hud" id="hud"></div><div class="lay" id="lay"></div></div><div class="col" id="cr"></div><svg class="ov" id="ov"></svg></div>
<div class="detail" id="detail"></div></ha-card>`;
    this._root = sr.querySelector('ha-card');
    this._root.querySelector('.ttl b').textContent = this._cfg.name || 'Body composition';
    const $ = s => sr.querySelector(s);
    this._el = { stage: $('#stage'), view: $('#view'), canvas: $('#gl'), hud: $('#hud'), ov: $('#ov'), detail: $('#detail'), sc: $('#sc'), ty: $('#ty') };
    const NSV = 'http://www.w3.org/2000/svg';
    this._cards = {}; this._lines = {};
    METRICS.forEach(m => {
      const b = document.createElement('button'); b.className = 'card'; b.dataset.k = m.key;
      b.innerHTML = `<span class="tp"><span class="l">${m.label}</span><span class="pv"></span></span><span class="v"><b>-</b><i>${m.unit}</i></span><span class="s"><u></u><em>No data</em></span>`;
      b.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') { this._hover = m.key; this._apply(); } });
      b.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') { this._hover = null; this._apply(); } });
      b.addEventListener('click', () => { this._pin = this._pin === m.key ? null : m.key; this._apply(); });
      b.addEventListener('focus', () => { this._hover = m.key; this._apply(); });
      b.addEventListener('blur', () => { this._hover = null; this._apply(); });
      sr.querySelector(m.side === 'L' ? '#cl' : '#cr').appendChild(b); this._cards[m.key] = b;
      const path = document.createElementNS(NSV, 'path'), dot = document.createElementNS(NSV, 'circle'); dot.setAttribute('r', 3);
      this._el.ov.appendChild(path); this._el.ov.appendChild(dot); this._lines[m.key] = { path, dot };
    });
    [['skin', 'Skin'], ['muscle', 'Muscle'], ['bone', 'Skeleton'], ['organs', 'Organs']].forEach(([k, t]) => {
      const c = document.createElement('button'); c.className = 'chip' + (this._layers[k] ? ' on' : ''); c.textContent = t; c.dataset.l = k;
      c.addEventListener('click', () => { this._layers[k] = !this._layers[k]; c.classList.toggle('on', this._layers[k]); this._apply(); });
      sr.querySelector('#lay').appendChild(c);
    });
    const cv = this._el.canvas;
    cv.addEventListener('pointerdown', e => { this._drag = true; this._wake(); cv.setPointerCapture(e.pointerId); this._dx = e.clientX; if (this._pin) { this._pin = null; this._apply(); } });
    cv.addEventListener('pointermove', e => { if (!this._drag) return; this._cam.rot += (e.clientX - this._dx) * .012; this._dx = e.clientX; this._cam.tRot = null; });
    const end = () => { this._drag = false; this._lastDrag = performance.now(); this._wake(); };
    cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
    this._ro = new ResizeObserver(() => this._resize()); this._ro.observe(this._el.view); this._ro.observe(this._el.stage);
    this._io = new IntersectionObserver(es => { this._visible = es[0].isIntersecting; if (this._visible) this._start(); else this._stop(); }); this._io.observe(this);
    this._renderDetail(null);
    this._initGL();
  }

  /* ---------- data ---------- */
  _read(key) {
    const h = this._hass, c = this._cfg; if (!h) return { v: null };
    let st = null, raw = null;
    const ent = c.entities && c.entities[key];
    if (ent && h.states[ent]) { st = h.states[ent]; raw = st.state; }
    else {
      const pre = c.prefix || (c.entity ? c.entity.split('.')[1] : null);
      // bodymiscale sensors can get a numeric suffix (weight_2, body_fat_2) when an entity id was already taken
      let s = pre && h.states['sensor.' + pre + '_' + key];
      for (let i = 2; pre && !s && i <= 5; i++) s = h.states['sensor.' + pre + '_' + key + '_' + i];
      if (s) { st = s; raw = s.state; }
      else { const um = c.entity && h.states[c.entity]; if (um && um.attributes[key] !== undefined) raw = um.attributes[key]; }
    }
    const n = parseFloat(raw);
    return { v: isFinite(n) ? n : null, raw, unit: st && st.attributes.unit_of_measurement, ent: st && st.entity_id };
  }

  _update() {
    if (!this._root) return;
    const c = this._cfg, um = this._hass && c.entity && this._hass.states[c.entity];
    const at = (um && um.attributes) || {}, num = v => (v === '' || v == null || !isFinite(+v)) ? null : +v;
    let age = num(c.age);
    if (age == null && c.birthday) { const b = new Date(c.birthday), n = new Date(); if (!isNaN(b)) { age = n.getFullYear() - b.getFullYear(); if (n < new Date(n.getFullYear(), b.getMonth(), b.getDate())) age--; } }
    if (age == null) age = num(at.age);
    if (age == null) age = 35;
    const height = num(c.height) ?? num(at.height) ?? 175, gender = (c.gender || at.gender || 'male').toString().toLowerCase();
    const vals = {}; METRICS.forEach(m => { vals[m.key] = this._read(m.key); });
    const score = this._read('body_score'), type = this._read('body_type');
    const w = vals.weight.v || 75;
    this._ctx = { height, age, female: gender === 'female', weight: w };
    this._vals = vals;
    METRICS.forEach(m => {
      const v = vals[m.key], b = this._cards[m.key], bands = bandsFor(m.key, this._ctx);
      b.querySelector('.v b').textContent = v.v == null ? '-' : fmtNum(m.key, v.v);
      const s = v.v == null ? null : statusOf(bands, v.v);
      b.classList.remove('ok', 'warn', 'bad'); if (s) b.classList.add(s.tone);
      b.querySelector('.s em').textContent = s ? s.label : 'No data';
      this._paintPrev(m, v, bands);
    });
    this._queuePrev(vals);
    this._el.sc.textContent = score.v == null ? '-' : Math.round(score.v);
    this._el.ty.textContent = type.raw && type.raw !== 'unknown' && type.raw !== 'unavailable' ? String(type.raw).replace(/_/g, ' ').replace(/^./, s => s.toUpperCase()) : '-';
    // body shape from BMI and body fat
    const bmi = vals.bmi.v != null ? vals.bmi.v : (w / Math.pow(this._ctx.height / 100, 2));
    const fatBands = bandsFor('body_fat', this._ctx), mid = (fatBands.segs[1].to + fatBands.segs[2].to) / 2;
    const fat = vals.body_fat.v != null ? vals.body_fat.v : mid;
    const F = clamp(.6 * (bmi - 22) / 9 + .4 * (fat - mid) / 15, -.7, 2);
    const mus = vals.muscle_mass.v != null ? vals.muscle_mass.v : w * .5;
    const Mu = clamp((mus / w - .6) / .17, -.5, 1) * clamp(1.25 - Math.max(F, 0) * .5, .3, 1);
    this._shape.tF = F; this._shape.tMu = Mu;
    this._fatPct = vals.body_fat.v;
    this._visc = vals.visceral_fat.v != null ? vals.visceral_fat.v : 5;
    if (this._gl && this._gl.female !== !!this._ctx.female) { this._rebuildScene(); }
    else if (this._gl) { this._buildFat(); this._updateFat(); }
    this._theme(); this._tintTarget(); this._dirty = true; this._start();
    if (this._act) this._renderDetail(this._act); else this._renderDetail(null);
  }


  /* ---------- previous value (arrow in the tile corner) ---------- */
  _paintPrev(m, v, bands) {
    const el = this._cards[m.key].querySelector('.pv'), p = this._prev && this._prev[m.key];
    if (!el) return;
    const clear = () => { el.textContent = ''; el.className = 'pv'; el.removeAttribute('title'); };
    if (v.v == null || p == null) return clear();
    const d = v.v - p, eps = (m.key === 'basal_metabolism' || m.key === 'visceral_fat' || m.key === 'metabolic_age') ? .5 : .05;
    // no change: no arrow and no previous value
    if (Math.abs(d) < eps || fmtNum(m.key, p) === fmtNum(m.key, v.v)) return clear();
    // green = better, yellow = worse (red when the condition itself is bad)
    const ok = bands.segs.map((sg, i) => ({ a: i ? bands.segs[i - 1].to : -Infinity, b: sg.to, t: sg.tone })).filter(x => x.t === 'ok');
    const dist = x => ok.length ? Math.min(...ok.map(r => x < r.a ? r.a - x : x > r.b ? x - r.b : 0)) : 0;
    const dc = dist(v.v), dp = dist(p), gd = GOOD_DIR[m.key] || 0;
    let better;
    if (dc !== dp) better = dc < dp;                         // closer to the healthy range
    else if (gd) better = d * gd > 0;                        // inside it: the generally good direction
    else { const r = ok.find(x => isFinite(x.a) && isFinite(x.b)); const mid = r ? (r.a + r.b) / 2 : v.v; better = Math.abs(v.v - mid) < Math.abs(p - mid); }  // weight, BMI: toward the middle
    const tone = statusOf(bands, v.v).tone;
    el.className = 'pv ' + (better ? 'good' : tone === 'bad' ? 'bad' : 'warn');
    el.textContent = (d > 0 ? '▲ ' : '▼ ') + fmtNum(m.key, p);
    el.title = 'Previous value ' + fmtNum(m.key, p) + (m.unit ? ' ' + m.unit : '') + ', now ' + (d > 0 ? 'up ' : 'down ') + fmtNum(m.key, Math.abs(d));
  }

  _queuePrev(vals) {
    const h = this._hass; if (!h || typeof h.callWS !== 'function') return;
    const ents = {}; let sig = '';
    METRICS.forEach(m => { const v = vals[m.key]; if (v && v.ent) { ents[m.key] = v.ent; sig += v.ent + '=' + v.raw + ';'; } });
    if (!sig || sig === this._prevSig) return;
    this._prevSig = sig; clearTimeout(this._prevT);
    this._prevT = setTimeout(() => this._fetchPrev(ents, sig), 1200);
  }

  async _fetchPrev(ents, sig) {
    const h = this._hass; if (!h || this._prevBusy) return; this._prevBusy = true;
    try {
      const end = new Date(), start = new Date(end.getTime() - 120 * 864e5);
      const res = await h.callWS({ type: 'history/history_during_period', start_time: start.toISOString(), end_time: end.toISOString(), entity_ids: Object.values(ents), include_start_time_state: true, significant_changes_only: false, minimal_response: true, no_attributes: true });
      const prev = {};
      for (const k in ents) {
        const rows = (res && res[ents[k]]) || [], seq = [];
        for (const r of rows) { const n = parseFloat(r.s !== undefined ? r.s : r.state); if (isFinite(n) && (!seq.length || seq[seq.length - 1] !== n)) seq.push(n); }
        const cur = this._vals && this._vals[k] && this._vals[k].v;
        prev[k] = seq.length && seq[seq.length - 1] === cur ? (seq.length > 1 ? seq[seq.length - 2] : null) : (seq.length ? seq[seq.length - 1] : null);
      }
      this._prev = prev;
      if (this._vals && this._ctx) METRICS.forEach(m => this._paintPrev(m, this._vals[m.key], bandsFor(m.key, this._ctx)));
    } catch (e) { /* history is optional: tiles simply show no arrow */ }
    this._prevBusy = false;
    if (this._prevSig !== sig) { const n = this._prevSig; this._prevSig = null; this._queuePrev(this._vals); if (!this._prevSig) this._prevSig = n; }
  }

  /* ---------- scene ---------- */
  async _initGL() {
    const view = this._el.view;
    try {
      const dpr = window.devicePixelRatio || 1, coarse = matchMedia('(pointer: coarse)').matches;
      const renderer = new WebGLRenderer({ canvas: this._el.canvas, antialias: dpr < 2, alpha: true, powerPreference: 'low-power' });
      this._pr = Math.min(dpr, coarse ? 1.5 : 2); renderer.setPixelRatio(this._pr); renderer.setClearColor(0x000000, 0);
      this._renderer = this._renderer0 = renderer;
    } catch (e) { view.insertAdjacentHTML('beforeend', '<div class="msg">WebGL is not available in this browser.</div>'); return; }
    let model;
    try { await Promise.resolve(); let want = this._ctx.female ? 'f' : 'm'; model = await loadModel(want); const now = this._ctx.female ? 'f' : 'm'; if (now !== want) model = await loadModel(now); } catch (e) { view.insertAdjacentHTML('beforeend', `<div class="msg">${e.message}</div>`); return; }
    if (!this._root || this._renderer !== this._renderer0) { try { this._renderer0 && this._renderer0.dispose(); } catch (e) {} return; }
    this._buildScene(model);
  }

  _buildScene(model) {
    const female = !!this._ctx.female, view = this._el.view;
    const scene = new Scene(), cam = new PerspectiveCamera(FOV, 1, .1, 50), body = new Group();
    scene.add(body); scene.add(new AmbientLight(0xffffff, .62));
    const dl = new DirectionalLight(0xffffff, .85); dl.position.set(1, 2, 3); scene.add(dl);
    const dl2 = new DirectionalLight(0xffffff, .25); dl2.position.set(-2, 1, -2); scene.add(dl2);
    const gl = { scene, cam, body, groups: {}, mats: {}, model, female };
    // skin shader
    const skinMat = new ShaderMaterial({
      transparent: true, depthWrite: false, side: DoubleSide,
      uniforms: { uOp: { value: 1 }, uCol: { value: new Vector3(.45, .46, .48) }, uAcc: { value: new Vector3(.2, .65, .95) }, uHi: { value: 0 }, uHiY: { value: 1 }, uHiH: { value: .3 }, uBoost: { value: 0 }, uGrad: { value: 0 }, uCol2: { value: new Vector3(.45, .46, .48) } },
      vertexShader: 'varying vec3 n;varying vec3 v;varying float wy;void main(){vec4 mv=modelViewMatrix*vec4(position,1.0);wy=position.y;n=normalize(normalMatrix*normal);v=-mv.xyz;gl_Position=projectionMatrix*mv;}',
      fragmentShader: 'uniform float uOp,uHi,uHiY,uHiH,uBoost,uGrad;uniform vec3 uCol,uCol2,uAcc;varying vec3 n;varying vec3 v;varying float wy;void main(){float f=pow(1.0-abs(dot(normalize(n),normalize(v))),2.0);float h=uHi*exp(-pow((wy-uHiY)/uHiH,2.0));float a=(.09+uBoost*.1+f*(.55+uBoost*.35)+h*.18)*uOp;float g=exp(-pow((wy-1.0)/.34,2.0));vec3 base=mix(uCol2,uCol,mix(1.0,g,uGrad));gl_FragColor=vec4(mix(base,uAcc,clamp(h*.55,0.0,1.0)),clamp(a,0.0,1.0));}',
    });
    gl.mats.skin = skinMat;
    for (const name of GROUPS) {
      if (name === 'fat' || name === 'sfat') continue;
      const g = model[name]; if (!g) continue;
      const geo = new BufferGeometry();
      geo.setAttribute('position', new BufferAttribute(name === 'skin' ? g.pos.slice() : g.pos, 3));
      geo.setAttribute('normal', new BufferAttribute(g.nrm, 3)); geo.setIndex(new BufferAttribute(g.idx, 1));
      let mat = skinMat;
      if (name !== 'skin') { mat = new MeshPhongMaterial({ ...MATS[name], transparent: true, opacity: 1, emissive: 0x000000 }); gl.mats[name] = mat; }
      const mesh = new Mesh(geo, mat); mesh.renderOrder = name === 'skin' ? 10 : 1; mesh.frustumCulled = false; body.add(mesh); gl.groups[name] = mesh;
    }
    // skin displacement field (inflation along normals by region)
    const sg = model.skin, n = sg.pos.length / 3, d0 = new Float32Array(n * 3), wv = new Float32Array(n);
    const sstep = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
    const zc = new Float32Array(60), zn = new Float32Array(60);
    if (female) { for (let i = 0; i < n; i++) { if (Math.abs(sg.pos[i * 3]) > .2) continue; const k = Math.round(sg.pos[i * 3 + 1] / .04); if (k >= 0 && k < 60) { zc[k] += sg.pos[i * 3 + 2]; zn[k]++; } } for (let k = 0; k < 60; k++) zc[k] = zn[k] ? zc[k] / zn[k] : (k ? zc[k - 1] : 0); }
    for (let i = 0; i < n; i++) {
      const x = sg.pos[i * 3], y = sg.pos[i * 3 + 1] / (female ? .965 : 1), nx = sg.nrm[i * 3], ny = sg.nrm[i * 3 + 1], nz = sg.nrm[i * 3 + 2], ax = Math.abs(x);
      const front = .4 + .6 * Math.max(0, nz), tm = clamp(1 - Math.max(0, ax - .17) / .05, 0, 1), arm = clamp((ax - .2) / .04, 0, 1);
      let a = (female ? .06 : .085) * gauss(y, 1.02, .1) * front * tm + (female ? .05 : .034) * gauss(y, .9, .08) * tm + (female ? .045 : .03) * gauss(y, .66, .15) * tm + (female ? .03 * gauss(y, .88, .07) * Math.max(0, -nz) * tm : 0) + .018 * gauss(y, 1.32, .08) * front * tm
        + (.016 * gauss(y, 1.25, .13) + .011 * gauss(y, 1.0, .12)) * arm + .012 * gauss(y, 1.5, .04) * (ax < .1 ? 1 : 0) + .01 * gauss(y, .3, .1) * tm;
      if (female) { // female: outline-aware taper and outward push from the torso / leg axis (no normal-driven lobes, keeps the thigh gap)
        const yr = sg.pos[i * 3 + 1], tmax = yr > 1.05 ? .15 : yr > .97 ? .17 : .21, tf = 1 - sstep(tmax + .01, tmax + .05, ax);
        const leg = 1 - sstep(.74, .84, yr), cx = Math.sign(x) * .1 * leg, bz = zc[Math.max(0, Math.min(zc.length - 1, Math.round(yr / .04)))];
        let rx = x - cx, rz = sg.pos[i * 3 + 2] - bz; const rl = Math.hypot(rx, rz) || 1; rx /= rl; rz /= rl;
        let dx = .65 * rx + .35 * nx, dz = .65 * rz + .35 * nz; const dl = Math.hypot(dx, dz) || 1; dx /= dl; dz /= dl;
        const inner = leg * (Math.sign(x) * dx < 0 ? .45 : 1), fr = .4 + .6 * Math.max(0, dz), rr = Math.max(0, -dz);
        a = .06 * gauss(y, 1.02, .13) * fr * tf + .05 * gauss(y, .9, .1) * tf * inner + .042 * gauss(y, .64, .17) * tf * inner + .035 * gauss(y, .88, .09) * rr * tf + .018 * gauss(y, 1.32, .09) * fr * tf
          + (.016 * gauss(y, 1.25, .13) + .011 * gauss(y, 1.0, .12)) * arm + .012 * gauss(y, 1.5, .04) * (ax < .1 ? 1 : 0) + .01 * gauss(y, .3, .1) * tf;
        wv[i] = a; d0[i * 3] = dx * a; d0[i * 3 + 1] = 0; d0[i * 3 + 2] = dz * a; continue;
      }
      wv[i] = a; d0[i * 3] = nx * a; d0[i * 3 + 1] = ny * a * .4; d0[i * 3 + 2] = nz * a;
    }
    { // smooth the displacement field over the (welded) mesh so fat swells as one soft volume instead of ledges and spikes
      const idx = sg.idx, wid = new Int32Array(n), mp = new Map(); let nw = 0;
      for (let i = 0; i < n; i++) { const k = Math.round(sg.pos[i * 3] * 4000) + ',' + Math.round(sg.pos[i * 3 + 1] * 4000) + ',' + Math.round(sg.pos[i * 3 + 2] * 4000); let w = mp.get(k); if (w === undefined) { w = nw++; mp.set(k, w); } wid[i] = w; }
      const deg = new Uint16Array(nw), ea = [], eb = [];
      for (let t = 0; t < idx.length; t += 3) for (let e = 0; e < 3; e++) { const a = wid[idx[t + e]], b = wid[idx[t + (e + 1) % 3]]; if (a !== b) { ea.push(a); eb.push(b); deg[a]++; deg[b]++; } }
      let cur = new Float32Array(nw * 3), nxt = new Float32Array(nw * 3), sum = new Float32Array(nw * 3);
      for (let i = 0; i < n; i++) { const w = wid[i] * 3; cur[w] = d0[i * 3]; cur[w + 1] = d0[i * 3 + 1]; cur[w + 2] = d0[i * 3 + 2]; }
      for (let it = 0; it < 28; it++) {
        sum.fill(0);
        for (let e = 0; e < ea.length; e++) { const a = ea[e] * 3, b = eb[e] * 3; sum[a] += cur[b]; sum[a + 1] += cur[b + 1]; sum[a + 2] += cur[b + 2]; sum[b] += cur[a]; sum[b + 1] += cur[a + 1]; sum[b + 2] += cur[a + 2]; }
        for (let w = 0; w < nw; w++) { const dg = deg[w] || 1, o = w * 3; for (let c = 0; c < 3; c++) nxt[o + c] = cur[o + c] * .35 + sum[o + c] / dg * .65; }
        const tmp = cur; cur = nxt; nxt = tmp;
      }
      for (let i = 0; i < n; i++) { const w = wid[i] * 3; d0[i * 3] = cur[w] * 1.25; d0[i * 3 + 1] = cur[w + 1] * 1.25; d0[i * 3 + 2] = cur[w + 2] * 1.25; }
    }
    gl.d0 = d0; gl.pos0 = sg.pos; gl.nrm0 = sg.nrm;
    { // subcutaneous fat: thin layer just under the skin everywhere, thicker deposits on belly and buttocks
      const NB = 1500, NR = 2800, NMAX = NB + NR; gl.NB = NB; gl.NR = NR; gl.NMAX = NMAX; gl.cand = new Uint32Array(NMAX); gl.cr = new Float32Array(NMAX * 8); gl.wvN = new Float32Array(n);
      const cb = new Float32Array(n), cr2 = new Float32Array(n); let tb = 0, tr = 0;
      for (let i = 0; i < n; i++) {
        const x = sg.pos[i * 3], y = sg.pos[i * 3 + 1] / (female ? .965 : 1), nz = sg.nrm[i * 3 + 2], ax = Math.abs(x), tm = clamp(1 - Math.max(0, ax - .17) / .05, 0, 1);
        const base = (y > 1.4 || y < .55 || ax > .2) ? 0 : tm * (y > 1.25 ? .4 : 1);
        const belly = gauss(y, 1.03, .09) * (.15 + .85 * Math.max(0, nz)) * tm, rear = gauss(y, .9, .085) * Math.max(0, -nz) * tm, flank = gauss(y, .98, .1) * (1 - Math.abs(nz)) * tm * .45;
        const reg = belly * (female ? .8 : 1) + rear * (female ? 1.4 : 1.1) + flank + (female ? gauss(y, .66, .1) * tm * .55 : 0); gl.wvN[i] = reg;
        tb += base; cb[i] = tb; tr += reg * reg; cr2[i] = tr;
      }
      let sd = 20260; const rnd = () => { sd = (sd * 16807) % 2147483647; return (sd - 1) / 2147483646; };
      const pick = (cum, tot) => { const r = rnd() * tot; let lo = 0, hi = n - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < r) lo = m + 1; else hi = m; } return lo; };
      for (let k = 0; k < NMAX; k++) { gl.cand[k] = k < NB ? pick(cb, tb) : pick(cr2, tr); for (let j = 0; j < 8; j++) gl.cr[k * 8 + j] = rnd(); }
      const mat = new MeshPhongMaterial({ color: 0xf3d070, emissive: 0x4d3a05, transparent: true, opacity: .8, shininess: 60 });
      gl.sfat = new InstancedMesh(new IcosahedronGeometry(1, 1), mat, NMAX); gl.sfat.frustumCulled = false; gl.sfat.renderOrder = 2; gl.sfat.count = 0; body.add(gl.sfat);
      gl.dummy = new Object3D();
    }

    gl.fat = new Group(); body.add(gl.fat);
    gl.sph = new SphereGeometry(1, 12, 9);
    const c = k => model[k] ? model[k].min.map((m, i) => (m + model[k].max[i]) / 2) : [0, 1, 0];
    gl.centers = { gut: c('gut'), heart: c('heart'), brain: c('brain') };
    this._gl = gl;
    GROUPS.forEach(g => { this._op[g] = 0; });
    this._shape.F = this._shape.tF; this._shape.Mu = this._shape.tMu; this._lastF = 9;
    this._buildFat(); this._applyShape(); this._apply(); this._resize(); this._theme();
    this._start();
  }

  async _rebuildScene() {
    const want = !!this._ctx.female, tok = this._rb = (this._rb || 0) + 1; let model;
    try { model = await loadModel(want ? 'f' : 'm'); } catch (e) { return; }
    if (tok !== this._rb || !this._root || !this._gl) return;
    const old = this._gl; this._gl = null; this._stop();
    old.body.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material && o.material.dispose) o.material.dispose(); });
    this._buildScene(model);
  }

  _buildFat() {
    const gl = this._gl; if (!gl) return;
    while (gl.fat.children.length) { const m = gl.fat.children[0]; gl.fat.remove(m); m.material.dispose(); }
    const n = Math.round((this._visc || 0) * 2.6), cen = gl.centers.gut; let seed = 11;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    for (let i = 0; i < n; i++) {
      const r = (.012 + .022 * rnd()) * (.7 + (this._visc || 0) / 22);
      const mat = new MeshPhongMaterial({ ...MATS.fat, transparent: true, opacity: .6 * (this._op.fat || 0) });
      const m = new Mesh(gl.sph, mat); m.scale.setScalar(r);
      m.position.set(cen[0] + (rnd() - .5) * .24, cen[1] + (rnd() - .5) * .2, cen[2] + (rnd() - .35) * .1); gl.fat.add(m);
    }
  }

  // skin swelling factor; the female reference body is wide at hips and belly, so her neutral shape is slimmer
  _k(F) {
    if (!(this._gl && this._gl.female)) return F >= 0 ? F : F * .45;
    const t = F - .45;
    return t >= 0 ? t * 1.35 : Math.max(t * .9, -.55);
  }

  _applyShape() {
    const gl = this._gl; if (!gl) return;
    const F = this._shape.F, k = this._k(F), pos = gl.groups.skin.geometry.attributes.position, a = pos.array, p0 = gl.pos0, d = gl.d0;
    for (let i = 0; i < a.length; i++) a[i] = p0[i] + d[i] * k;
    pos.needsUpdate = true;
    this._updateFat();
    // muscle layer scales slightly with muscle score
    if (gl.groups.muscle) { const s = 1 + this._shape.Mu * .03; gl.groups.muscle.scale.set(s, 1, s); }
  }

  _updateFat() {
    const gl = this._gl; if (!gl || !gl.sfat) return;
    let fat = this._fatPct == null ? 22 : this._fatPct;
    if (gl.female && this._ctx) {
      // her healthy range sits higher; show the fat a man at the same point of his range would have, so a healthy body is not drawn heavy
      const T = f => bandsFor('body_fat', { ...this._ctx, female: f }).segs.map(x => x.to), fk = [3, ...T(true).slice(0, 4), 45], mk = [3, ...T(false).slice(0, 4), 45];
      let i = 1; while (i < fk.length - 1 && fat > fk[i]) i++;
      fat = mk[i - 1] + (mk[i] - mk[i - 1]) * clamp((fat - fk[i - 1]) / (fk[i] - fk[i - 1]), 0, 1);
    }
    const amt = clamp((fat - 6) / 34, .03, 1) * .68;
    const n1 = Math.round(gl.NB * Math.pow(amt, .8)), n2 = Math.round(gl.NR * Math.pow(amt, 1.2)), F = this._shape.F, kk = this._k(F);
    const p0 = gl.pos0, nr = gl.nrm0, d = gl.d0, c = gl.cr, o = gl.dummy; let m = 0;
    const put = (i, extra, r, flat) => {
      const v = gl.cand[i], j = i * 8, J = .004, depth = r * 1.15 + extra;
      const x = p0[v * 3] + d[v * 3] * kk - nr[v * 3] * depth + (c[j + 5] - .5) * J, y = p0[v * 3 + 1] + d[v * 3 + 1] * kk - nr[v * 3 + 1] * depth + (c[j + 6] - .5) * J, z = p0[v * 3 + 2] + d[v * 3 + 2] * kk - nr[v * 3 + 2] * depth + (c[j + 7] - .5) * J;
      o.position.set(x, y, z); o.rotation.set(c[j + 2] * 6.28, c[j + 3] * 6.28, c[j + 4] * 6.28);
      o.scale.set(r * (.85 + c[j + 5] * .4), r * flat, r * (.85 + c[j + 6] * .4)); o.updateMatrix(); gl.sfat.setMatrixAt(m++, o.matrix);
    };
    for (let i = 0; i < n1; i++) put(i, .003 + gl.cr[i * 8] * .004, (.0055 + gl.cr[i * 8 + 1] * .0045) * (.8 + amt * .5), .85);
    for (let i = 0; i < n2; i++) { const k = gl.NB + i, w = gl.wvN[gl.cand[k]]; put(k, .004 + gl.cr[k * 8] * (.004 + w * .02) * (.6 + amt), (.009 + gl.cr[k * 8 + 1] * .008) * (.8 + amt * .5), 1); }
    gl.sfat.count = m; gl.sfat.instanceMatrix.needsUpdate = true;
  }

  _theme() {
    const gl = this._gl; if (!gl) return;
    const t = document.createElement('span'); t.style.color = getComputedStyle(this).getPropertyValue('--primary-text-color') || '#888'; this.shadowRoot.appendChild(t);
    const m = /rgba?\((\d+)[ ,]+(\d+)[ ,]+(\d+)/.exec(getComputedStyle(t).color); t.remove();
    const col = m ? [m[1] / 255, m[2] / 255, m[3] / 255] : [.4, .4, .4];
    this._skinBase = [col[0] * .9, col[1] * .9, col[2] * .9]; gl.mats.skin.uniforms.uCol.value.set(...this._skinBase);
    const a = getComputedStyle(this).getPropertyValue('--primary-color'); const am = /#([0-9a-f]{6})/i.exec(a);
    if (am) { const n = parseInt(am[1], 16); gl.mats.skin.uniforms.uAcc.value.set((n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255); }
  }

  /* ---------- state -> targets ---------- */
  _apply() {
    const key = this._hover || this._pin, v = key ? VIEW[key] : null; this._act = key;
    const gl = this._gl, L = this._layers, T = {};
    GROUPS.forEach(g => { T[g] = 0; });
    if (!v) {
      T.skin = L.skin ? 1 : 0; T.bone = L.bone ? .92 : 0; T.muscle = L.muscle ? .95 : 0;
      T.gut = T.heart = T.kidney = T.brain = T.lung = L.organs ? .95 : 0;
      this._cam.tRot = null; this._cam.tY = .9; this._cam.tZ = 1; this._focus = {};
      if (gl) gl.mats.skin.uniforms.uHi.value = 0;
    } else {
      Object.assign(T, v.op);
      this._cam.tRot = v.rot * Math.PI / 180; this._cam.tY = v.y; this._cam.tZ = v.z;
      this._focus = {}; (v.focus || []).forEach(g => { this._focus[g] = 1; });
      if (gl) { const u = gl.mats.skin.uniforms; u.uHi.value = v.skinHi || 0; if (v.hi) { u.uHiY.value = v.hi[0]; u.uHiH.value = v.hi[1]; } }
    }
    this._tint = v && v.tint ? key : null; this._tintTarget(); this._opT = T;
    METRICS.forEach(m => this._cards[m.key].classList.toggle('on', m.key === key)); this._el.stage.classList.toggle('act', !!key);
    this._renderDetail(key); if (this._gl) this._wake();
  }

  /* open Home Assistant's own dialog (history graph, "Show more" for the full page) for the sensor behind a tile */
  _openHistory(key) {
    const v = this._vals[key], entityId = (v && v.ent) || (this._cfg && this._cfg.entity);
    if (entityId) this.dispatchEvent(new CustomEvent('hass-more-info', { bubbles: true, composed: true, detail: { entityId } }));
  }

  _renderDetail(key) {
    const d = this._el.detail, ctx = this._ctx;
    if (this._detailKey === key && this._detailSig === this._sig(key)) return;
    this._detailKey = key; this._detailSig = this._sig(key);
    if (!key) {
      const items = METRICS.map(m => { const v = this._vals[m.key]; if (!v || v.v == null) return { m, none: true }; const st = statusOf(bandsFor(m.key, ctx), v.v); return { m, st, val: fmtNum(m.key, v.v) + (m.unit ? ' ' + m.unit : '') }; });
      const bad = items.filter(x => x.st && x.st.tone !== 'ok'), okN = items.filter(x => x.st && x.st.tone === 'ok').length, tot = items.filter(x => x.st).length;
      d.innerHTML = `<div class="sum"><div class="sbar">${items.map(x => `<i class="${x.st ? x.st.tone : ''}" title="${x.m.label}"></i>`).join('')}</div><div class="stx"><b>${okN} of ${tot}</b> in range${bad.length ? ' · ' + bad.length + ' to watch' : ''}</div><div class="flags">${bad.length ? bad.map(x => `<button class="fl ${x.st.tone}" data-k="${x.m.key}"><u></u>${x.m.label}<b>${x.val}</b><em>${x.st.label}</em></button>`).join('') : '<span class="allok">Everything is in the healthy range</span>'}</div></div>`;
      d.querySelectorAll('.fl').forEach(r => r.addEventListener('click', () => { this._pin = r.dataset.k; this._apply(); }));
      return;
    }
    const m = METRICS.find(x => x.key === key), v = this._vals[key];
    if (!v || v.v == null) { d.innerHTML = `<div class="dt"><h3>${m.label}</h3><span class="lat">${m.latin}</span></div><p class="cap">No reading yet. Step on the scale to measure it.</p>`; return; }
    const b = bandsFor(key, ctx), s = statusOf(b, v.v), rng = b.max - b.min; let from = b.min, segs = '', ticks = '';
    b.segs.forEach((sg, i) => { segs += `<div class="seg ${sg.tone}" style="width:${(sg.to - from) / rng * 100}%">${sg.label}</div>`; if (i < b.segs.length - 1) ticks += `<span style="left:${(sg.to - b.min) / rng * 100}%">${sg.to < 100 ? +sg.to.toFixed(1) : Math.round(sg.to)}</span>`; from = sg.to; });
    const unit = m.unit || '';
    d.innerHTML = `<div class="dg"><div><div class="dt"><h3>${m.label}</h3><span class="lat">${m.latin}</span><button class="hbtn" type="button" title="Open the Home Assistant history"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 17l6-6 4 4 8-8"/><path d="M15 7h6v6"/></svg>History</button></div><div class="big">${fmtNum(key, v.v)}<i>${unit}</i><span class="pill ${s.tone}">${s.label}</span></div>
<div class="band">${segs}<div class="mk" style="left:${clamp((v.v - b.min) / rng * 100, 0, 100)}%"></div></div><div class="ticks">${ticks}</div>
<div class="sec" style="margin-top:12px"><h4>Definition</h4><p>${m.def}</p>${m.formula ? `<span class="formula">${m.formula}</span>` : ''}</div></div>
<div><div class="sec"><h4>How the scale estimates it</h4><p>${m.how}</p></div><div class="sec"><h4>Why it matters</h4><p>${m.why}</p></div><div class="sec"><h4>What you can do</h4><ul>${m.tips.map(t => `<li>${t}</li>`).join('')}</ul></div></div></div>`;
    const hb = d.querySelector('.hbtn'); if (hb) hb.addEventListener('click', e => { e.stopPropagation(); this._openHistory(key); });
  }
  _sig(key) { return key ? JSON.stringify([this._vals[key], this._ctx]) : JSON.stringify([this._vals, this._ctx]); }

  /* ---------- loop ---------- */
  _resize() {
    if (!this._renderer || !this._gl) return;
    const r = this._el.view.getBoundingClientRect(); this._W = Math.max(10, r.width); this._H = Math.max(10, r.height);
    this._renderer.setSize(this._W, this._H, false); this._gl.cam.aspect = this._W / this._H; this._gl.cam.updateProjectionMatrix();
    this._measure(); this._dirty = true; this._start();
  }

  /* cache the layout used by the leader lines, so no layout reads happen per frame */
  _measure() {
    if (!this._el || !this._el.stage.isConnected) return;
    const sr = this._el.stage.getBoundingClientRect(), vr = this._el.view.getBoundingClientRect(), cards = {};
    METRICS.forEach(m => { const r = this._cards[m.key].getBoundingClientRect(); cards[m.key] = [m.side === 'L' ? r.right - sr.left : r.left - sr.left, r.top - sr.top + r.height / 2]; });
    this._geo = { ox: vr.left - sr.left, oy: vr.top - sr.top, cards }; this._dirty = true; this._start();
  }

  _wake() { this._lastAct = performance.now(); this._start(); }
  _start() {
    if (this._running || !this._gl || !this.isConnected) return;
    this._running = true; this._last = performance.now(); this._mode = 1; this._slow = 0;
    const loop = t => { if (!this._running) return; const st = this._frame(t); if (!st) { this._running = false; return; } requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  }
  _stop() { this._running = false; }
  _disposeGL() {
    if (this._ro) this._ro.disconnect(); if (this._io) this._io.disconnect();
    if (this._renderer) { try { this._renderer.dispose(); this._renderer.forceContextLoss && this._renderer.forceContextLoss(); } catch (e) {} }
    if (this._gl) { this._gl.body.traverse(o => { if (o.geometry) o.geometry.dispose(); }); }
  }

  /* colour target for the BMI / weight gradient, computed once per state change */
  _tintTarget() {
    const base = this._skinBase || [.4, .4, .4], val = this._tint && this._vals[this._tint];
    if (!val || val.v == null) { this._tt = { c1: base, c2: base, boost: 0, gr: 0 }; return; }
    const bd = bandsFor(this._tint, this._ctx), lo = bd.segs[0].to, hi = bd.segs[1].to, v = val.v;
    const t = clamp(v < lo ? (lo - v) / (lo - bd.min) * 1.5 : v > hi ? (v - hi) / (bd.max - hi) * 1.7 : 0, 0, 1);
    const G = [.2, .8, .52], A = [.96, .72, .18], R = [.92, .26, .26], mx = (a, b, k) => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
    const c1 = t < .5 ? mx(G, A, t * 2) : mx(A, R, (t - .5) * 2);
    this._tt = { c1, c2: mx([.3, .72, .86], c1, .3), boost: 1, gr: 1 };
  }

  /* one animation step. Returns 0 when everything has settled (the loop stops), 1 while animating, 2 while only the idle sway runs (30 fps) */
  _frame(now) {
    if (this._mode === 2 && now - this._last < 31) return 2;
    const gl = this._gl, cam = this._cam, sh = this._shape, dt = Math.min(.05, (now - this._last) / 1000); this._last = now;
    const k = 1 - Math.pow(.002, dt), reduce = this._reduce ??= matchMedia('(prefers-reduced-motion: reduce)').matches;
    const im = this._cfg.idle_motion || 'auto', tt = this._tt || (this._tintTarget(), this._tt);
    let moving = this._dirty || this._drag; this._dirty = false;
    if (Math.abs(sh.tF - sh.F) > .002 || Math.abs(sh.tMu - sh.Mu) > .002) { sh.F += (sh.tF - sh.F) * k * .8; sh.Mu += (sh.tMu - sh.Mu) * k * .8; this._applyShape(); moving = true; }
    else if (sh.F !== sh.tF) { sh.F = sh.tF; sh.Mu = sh.tMu; this._applyShape(); moving = true; }
    let auto = false;
    if (!this._drag) {
      if (cam.tRot !== null) { const dl = ((cam.tRot - cam.rot + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI; if (Math.abs(dl) > .004) { cam.rot += dl * k * .8; moving = true; } else cam.rot = cam.tRot; }
      else if (!reduce && im !== 'off' && now - this._lastDrag > 2500 && (im === 'always' || now - this._lastAct < 30000)) { cam.rot += .2 * dt; auto = true; }
    }
    if (Math.abs(cam.tY - cam.y) > .0008 || Math.abs(cam.tZ - cam.z) > .001) { cam.y += (cam.tY - cam.y) * k * .8; cam.z += (cam.tZ - cam.z) * k * .8; moving = true; } else { cam.y = cam.tY; cam.z = cam.tZ; }
    for (const g of GROUPS) { const d = (this._opT[g] || 0) - this._op[g]; if (Math.abs(d) > .004) { this._op[g] += d * k * 1.1; moving = true; } else this._op[g] = this._opT[g] || 0; }
    { const u = gl.mats.skin.uniforms, lerp = (c, t) => { const d = Math.abs(t[0] - c.x) + Math.abs(t[1] - c.y) + Math.abs(t[2] - c.z); if (d > .004) { c.x += (t[0] - c.x) * .12; c.y += (t[1] - c.y) * .12; c.z += (t[2] - c.z) * .12; moving = true; } else c.set(t[0], t[1], t[2]); };
      lerp(u.uCol.value, tt.c1); lerp(u.uCol2.value, tt.c2);
      for (const [n, t] of [['uBoost', tt.boost], ['uGrad', tt.gr]]) { const d = t - u[n].value; if (Math.abs(d) > .01) { u[n].value += d * .12; moving = true; } else u[n].value = t; } }
    gl.body.rotation.y = cam.rot;
    const distH = (1.8 * 1.07 / 2) / Math.tan(MathUtils.degToRad(FOV / 2)), distW = ((gl.female ? 1.06 : .8) / 2 / gl.cam.aspect) / Math.tan(MathUtils.degToRad(FOV / 2));
    const dist = Math.max(distH, distW) / cam.z; gl.cam.position.set(0, cam.y + .04, dist); gl.cam.lookAt(0, cam.y, 0);
    const o = this._op;
    gl.mats.skin.uniforms.uOp.value = o.skin; gl.groups.skin && (gl.groups.skin.visible = o.skin > .01);
    for (const name of ['bone', 'muscle', 'gut', 'heart', 'kidney', 'brain', 'lung']) {
      const m = gl.mats[name], g = gl.groups[name]; if (!m || !g) continue;
      m.opacity = clamp(o[name], 0, 1); g.visible = o[name] > .01; m.depthWrite = o[name] > .98;
      const f = this._focus[name] ? 1 : 0; m.emissive.setRGB(f * .08, f * .1, f * .14);
    }
    if (gl.sfat) { gl.sfat.visible = o.sfat > .01; gl.sfat.material.opacity = .92 * o.sfat; }
    gl.fat.visible = o.fat > .01; if (gl.fat.visible) gl.fat.children.forEach(m => { m.material.opacity = .62 * o.fat; });
    gl.scene.updateMatrixWorld(true); gl.cam.updateMatrixWorld(true); gl.cam.matrixWorldInverse.copy(gl.cam.matrixWorld).invert();
    const t0 = __PERF__ ? performance.now() : 0;
    this._renderer.render(gl.scene, gl.cam);
    if (__PERF__) { window.__fc = (window.__fc || 0) + 1; window.__rt = (window.__rt || 0) + performance.now() - t0; window.__ri = { calls: this._renderer.info.render.calls, tris: this._renderer.info.render.triangles }; }
    this._overlay(now);
    // adaptive resolution: if frames keep taking more than ~38 ms, lower the pixel ratio a step
    this._ema = (this._ema || 16) * .9 + dt * 1000 * .1;
    if (moving && this._ema > 38 && this._pr > 1 && (this._slow = (this._slow || 0) + 1) > 20) { this._pr = Math.max(1, this._pr - .25); this._renderer.setPixelRatio(this._pr); this._resize(); this._slow = 0; this._ema = 16; }
    this._mode = moving ? 1 : auto ? 2 : 0;
    return this._mode;
  }

  _overlay(now) {
    const g = this._geo, gl = this._gl; if (!g) return;
    const v = new Vector3(); gl.body.updateMatrixWorld();
    METRICS.forEach(m => {
      const a = ANCHOR[m.key](gl.centers); v.set(a[0], a[1], a[2]).applyMatrix4(gl.body.matrixWorld).project(gl.cam);
      const px = Math.round((g.ox + (v.x + 1) / 2 * this._W) * 10) / 10, py = Math.round((g.oy + (1 - v.y) / 2 * this._H) * 10) / 10, c = g.cards[m.key];
      const L = this._lines[m.key], on = m.key === this._act, dim = this._act && !on, key = `M${c[0]} ${c[1]} L${px} ${py}|${on ? 1 : dim ? 2 : 0}`;
      if (L.last === key) return; L.last = key;
      L.path.setAttribute('d', `M${c[0]} ${c[1]} L${px} ${py}`); L.dot.setAttribute('cx', px); L.dot.setAttribute('cy', py);
      const op = on ? 1 : dim ? .08 : .35;
      L.path.style.opacity = op; L.dot.style.opacity = op; L.path.style.stroke = on ? 'var(--ub-acc)' : ''; L.path.style.strokeWidth = on ? 1.5 : ''; L.dot.style.fill = on ? 'var(--ub-acc)' : '';
    });
    if (!this._hudT || now - this._hudT > 250) { this._hudT = now; const deg = ((this._cam.rot * 180 / Math.PI) % 360 + 360) % 360; this._el.hud.textContent = `FIG. 1 · θ ${('00' + Math.round(deg)).slice(-3)}°`; }
  }
}

if (!customElements.get('urbantech-body-card')) customElements.define('urbantech-body-card', UrbanTechBodyCard);
window.customCards = window.customCards || [];
window.customCards.push({ type: 'urbantech-body-card', name: 'UrbanTech body composition', description: 'Anatomical 3D body card for bodymiscale (' + VERSION + ')', preview: false });

const SCHEMA = [
  { name: 'entity', required: true, selector: { entity: { domain: 'bodymiscale' } } },
  { name: 'name', selector: { text: {} } },
  { type: 'grid', name: '', schema: [
    { name: 'gender', selector: { select: { mode: 'dropdown', options: [{ value: 'male', label: 'Male' }, { value: 'female', label: 'Female' }] } } },
    { name: 'height', selector: { number: { min: 100, max: 230, unit_of_measurement: 'cm', mode: 'box' } } },
    { name: 'age', selector: { number: { min: 3, max: 110, unit_of_measurement: 'yrs', mode: 'box' } } },
    { name: 'birthday', selector: { date: {} } },
  ] },
  { name: 'idle_motion', selector: { select: { mode: 'dropdown', options: [{ value: 'auto', label: 'Auto (sway for 30 s after you touch it, then rest)' }, { value: 'always', label: 'Always sway (uses more battery)' }, { value: 'off', label: 'Off (only moves when you interact)' }] } } },
  { name: 'prefix', selector: { text: {} } },
];
const LABELS = { entity: 'Bodymiscale entity', name: 'Name', gender: 'Gender (default: from entity)', height: 'Height (default: from entity)', age: 'Age (default: from entity)', birthday: 'Birthday (used if age is empty)', prefix: 'Sensor prefix (advanced, default: entity name)', idle_motion: 'Idle motion' };
class UrbanTechBodyCardEditor extends HTMLElement {
  setConfig(c) { this._config = c; this._render(); }
  set hass(h) { this._hass = h; if (this._form) this._form.hass = h; }
  _render() {
    if (!this._form) {
      this._form = document.createElement('ha-form');
      this._form.schema = SCHEMA;
      this._form.computeLabel = s => LABELS[s.name] || s.name;
      this._form.computeHelper = s => s.name === 'age' ? 'Age drives the healthy ranges for body fat, BMI, water and metabolic age.' : undefined;
      this._form.addEventListener('value-changed', e => {
        const cfg = { ...e.detail.value };
        Object.keys(cfg).forEach(k => { if (cfg[k] === '' || cfg[k] == null) delete cfg[k]; });
        this._config = cfg;
        this.dispatchEvent(new CustomEvent('config-changed', { detail: { config: cfg }, bubbles: true, composed: true }));
      });
      this.appendChild(this._form);
    }
    this._form.hass = this._hass; this._form.data = this._config || {};
  }
}
if (!customElements.get('urbantech-body-card-editor')) customElements.define('urbantech-body-card-editor', UrbanTechBodyCardEditor);
