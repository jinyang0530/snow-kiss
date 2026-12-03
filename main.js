// 吹雪 Snow Kiss（横版）
// 人像抠出来，背景换成通透的冷白雪景；雪和雾一起落在镜头上，手指擦过的地方完全变清楚（名字看得见）；
// 嘟起嘴 + 吹气，雪从嘴边往外被吹开，写的名字变成光；张开手掌，掌心长出一棵粉白的螺旋粒子树，握拳炸开。
import { FilesetResolver, ImageSegmenter, FaceLandmarker, HandLandmarker } from './vendor/vision_bundle.mjs';

const P = window.XG.P;
const $ = (id) => document.getElementById(id);
const stage = $('stage'), view = $('view'), glowCv = $('glow'), fx = $('fx'), video = $('video'), hint = $('hint');
const params = new URLSearchParams(location.search);
const say = (t) => { hint.textContent = t; };
const rand = (a, b) => a + Math.random() * (b - a);
const ease = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };

// ================================================================ 画面来源
let source = null, mirrored = true, audioStream = null;
const srcW = () => source.videoWidth || source.naturalWidth || source.width;
const srcH = () => source.videoHeight || source.naturalHeight || source.height;
async function openCamera() {
  const still = params.get('still');          // 调试：?still=图片地址，用静态图顶替摄像头
  if (still) { const img = new Image(); img.src = still; await img.decode(); source = img; mirrored = false; return; }
  let s;
  try {
    s = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false }
    });
  } catch (e) {
    s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } } });
  }
  video.srcObject = new MediaStream(s.getVideoTracks()); await video.play();
  if (s.getAudioTracks().length) audioStream = new MediaStream(s.getAudioTracks());
  source = video; mirrored = true;
}

// ================================================================ 识别：人像 / 脸 / 手
let segmenter = null, face = null, hands = null;
const maskCv = document.createElement('canvas'), maskCtx = maskCv.getContext('2d');
let maskImg = null, maskPrev = null, maskReady = false;
let mouth = null, pucker = 0, handInfo = null;     // 嘴的位置（屏幕坐标）、嘟嘴程度、手

async function loadVision() {
  const fs = await FilesetResolver.forVisionTasks('./vendor/wasm');
  face = await FaceLandmarker.createFromOptions(fs, {
    baseOptions: { modelAssetPath: './models/face_landmarker.task', delegate: 'CPU' },
    runningMode: 'VIDEO', numFaces: 1, outputFaceBlendshapes: true
  });
  hands = await HandLandmarker.createFromOptions(fs, {
    baseOptions: { modelAssetPath: './models/hand_landmarker.task', delegate: 'CPU' },
    runningMode: 'VIDEO', numHands: 2, minHandDetectionConfidence: 0.35, minHandPresenceConfidence: 0.35, minTrackingConfidence: 0.35
  });
}
let lastTs = 0;
const ts = (now) => { lastTs = Math.max(lastTs + 1, Math.round(now)); return lastTs; };   // 时间戳必须严格递增

function runSegment(now) {
  segmenter.segmentForVideo(source, ts(now), (res) => {
    const m = res.confidenceMasks[0], w = m.width, h = m.height, f = m.getAsFloat32Array();
    if (maskCv.width !== w || maskCv.height !== h) { maskCv.width = w; maskCv.height = h; maskImg = null; }
    if (!maskImg) { maskImg = maskCtx.createImageData(w, h); maskPrev = new Float32Array(f); }
    const d = maskImg.data;
    for (let i = 0; i < f.length; i++) {
      const v = maskPrev[i] = maskPrev[i] * 0.45 + f[i] * 0.55;
      const b = v * 255; d[i * 4] = b; d[i * 4 + 1] = b; d[i * 4 + 2] = b; d[i * 4 + 3] = 255;
    }
    maskCtx.putImageData(maskImg, 0, 0); maskReady = true;
  });
}
// 视频里的归一化坐标 → 屏幕上的 CSS 坐标（算上铺满裁切和镜像）
function toScreen(nx, ny) {
  const ca = W / H, va = srcW() / srcH();
  let sx = 1, sy = 1; if (va > ca) sx = ca / va; else sy = va / ca;
  const qx = mirrored ? 1 - nx : nx;
  return [((qx - 0.5) / sx + 0.5) * W, ((ny - 0.5) / sy + 0.5) * H];
}
function runFace(now) {
  const r = face.detectForVideo(source, ts(now));
  if (!r.faceLandmarks || !r.faceLandmarks.length) { mouth = null; pucker = 0; return; }
  const lm = r.faceLandmarks[0];
  mouth = toScreen((lm[13].x + lm[14].x) / 2, (lm[13].y + lm[14].y) / 2);
  let p = 0, f = 0, ch = 0;
  const cats = r.faceBlendshapes && r.faceBlendshapes[0] ? r.faceBlendshapes[0].categories : [];
  for (const c of cats) { if (c.categoryName === 'mouthPucker') p = c.score; if (c.categoryName === 'mouthFunnel') f = c.score; if (c.categoryName === 'cheekPuff') ch = c.score; }
  pucker = pucker * 0.5 + Math.max(p, f * 1.2) * 0.5;
  cheek = cheek * 0.5 + ch * 0.5;
  if (faceN < 40) cheekBase = cheekBase < 0 ? cheek : cheekBase * 0.9 + cheek * 0.1;
  else if (cheek < cheekBase + 0.1) cheekBase = cheekBase * 0.995 + cheek * 0.005;
  // 每个人平时的嘴型不一样：先记住"不嘟嘴"时的值，后面只看比平时高出多少
  faceN++;
  if (faceN < 40) puckBase = puckBase < 0 ? pucker : puckBase * 0.9 + pucker * 0.1;
  else if (pucker < puckBase + 0.12) puckBase = puckBase * 0.995 + pucker * 0.005;
}
let faceN = 0, puckBase = -1, cheek = 0, cheekBase = -1;
// 嘟嘴或者鼓起腮帮子，都算在吹
// 门槛有两档：开始算要明显嘟起来；已经在算了，稍微松一点也不打断（模型的分数一帧一帧会抖）
function puckOn() {
  if (faceN < 40 || !mouth) return false;
  const holding = puckT > 0.3;
  const pk = holding ? Math.max(0.5, puckBase + 0.2) : Math.max(0.66, puckBase + 0.3);
  const ck = holding ? Math.max(0.28, cheekBase + 0.17) : Math.max(0.38, cheekBase + 0.27);
  return pucker > pk || cheek > ck;
}
const handVotes = []; let pinching = false, pinchHits = 0, pinchMiss = 0;
let gesture = 'none';
const duo = { grip: false, hits: 0, miss: 0, pens: null };   // 双手捏住
function runHands(now) {
  const r = hands.detectForVideo(source, ts(now));
  if (!r.landmarks || !r.landmarks.length) { handInfo = null; handVotes.push('none'); duo.pens = null; duo.miss++; duo.hits = 0; if (duo.miss >= 3) duo.grip = false; }
  else {
    const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
    // 两只手都看：每只手捏没捏、捏的点在哪（拉丝带用）
    const all = r.landmarks.map((q) => ({ pd: d(q[4], q[8]) / (d(q[0], q[9]) || 1), pen: toScreen((q[4].x + q[8].x) / 2, (q[4].y + q[8].y) / 2), c: toScreen((q[0].x + q[9].x) / 2, (q[0].y + q[9].y) / 2) }));
    duo.pens = all.length >= 2 ? [all[0].pen, all[1].pen] : null;
    if (all.length >= 2 && all[0].pd < 0.3 && all[1].pd < 0.3) { duo.hits++; duo.miss = 0; } else { duo.miss++; duo.hits = 0; }
    if (!duo.grip && duo.hits >= 2) duo.grip = true; else if (duo.grip && duo.miss >= 3) duo.grip = false;
    // 其余手势只看"主手"：跟上一帧那只手离得最近的那只（两只手的顺序每帧可能对调）
    let pi = 0;
    if (handInfo && all.length > 1) pi = Math.hypot(all[1].c[0] - handInfo.x, all[1].c[1] - handInfo.y) < Math.hypot(all[0].c[0] - handInfo.x, all[0].c[1] - handInfo.y) ? 1 : 0;
    const k = r.landmarks[pi];
    // 每根手指伸直没有：指尖到手腕 / 指根到手腕
    const ext = [[8, 5], [12, 9], [16, 13], [20, 17]].map(([t, m]) => d(k[t], k[0]) / (d(k[m], k[0]) || 1));
    const up = ext.map((e) => e > 1.6), down = ext.map((e) => e < 1.3), palm = d(k[0], k[9]) || 1;
    // 捏笔：拇指尖碰到食指尖才算落笔，松开一点才算抬笔（两个门槛，免得笔画断断续续）
    const pd = d(k[4], k[8]) / palm;
    if (pd < 0.24) { pinchHits++; pinchMiss = 0; } else { pinchMiss++; pinchHits = 0; }
    // 落笔要捏紧并保持两次；手指一分开就立刻抬笔
    if (pinching && pd > 0.27) pinching = false; else if (!pinching && pinchHits >= 3 && pd < 0.2) pinching = true;
    if (duo.grip) { pinching = false; pinchHits = 0; }     // 两只手都捏着 = 在拉丝带，不写字
    let raw = 'none';
    if (pinching) raw = 'pinch';
    else if (up[0] && up[1] && up[2] && up[3]) raw = 'open';                   // ✋ 撒金粉、炸开
    else if (down.filter(Boolean).length >= 3 && !up.some(Boolean)) raw = 'fist';   // ✊ 四根手指里至少三根收起来就算（抓一下通常握不紧）
    handVotes.push(raw);
    const c = toScreen((k[0].x + k[9].x) / 2, (k[0].y + k[9].y) / 2), th = toScreen((k[4].x + k[8].x) / 2, (k[4].y + k[8].y) / 2);
    handInfo = { x: c[0], y: c[1], pen: th };
  }
  if (!handInfo) { pinchMiss++; pinchHits = 0; if (pinchMiss >= 3) pinching = false; }   // 手短暂没认出来，笔先停在原地
  if (handVotes.length > 5) handVotes.shift();
  // 最近 5 次里有 4 次一样才算，避免一闪而过的误判
  const cnt = {}; for (const v of handVotes) cnt[v] = (cnt[v] || 0) + 1;
  for (const v in cnt) if (cnt[v] >= 4) gesture = v;
}

// ================================================================ 玻璃：雾（fog 画布）+ 已经积好的雪（snow 画布），两张都是透明度当厚度
const fogCv = document.createElement('canvas'), fogCtx = fogCv.getContext('2d', { willReadFrequently: true });
const snowCv = document.createElement('canvas'), snowCtx = snowCv.getContext('2d', { willReadFrequently: true });
const LK = 0.5, SK = 1;            // 雾半分辨率就够；雪要清楚，用全分辨率
let W = 1, H = 1, snowT = 0, blown = null, fogAcc = 0;

function soft(c, x, y, r, a) {
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, `rgba(255,255,255,${a})`); g.addColorStop(0.55, `rgba(255,255,255,${a * 0.75})`); g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
}
// 一颗软雪粒（预先画好的小圆点，缩放着贴，画几万颗也快）
const dotImg = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 32;
  const x = c.getContext('2d'), g = x.createRadialGradient(16, 16, 0, 16, 16, 16);
  g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(0.5, 'rgba(255,255,255,0.85)'); g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, 32, 32); return c;
})();
function dot(c, x, y, r, a) { c.globalAlpha = a; c.drawImage(dotImg, x - r, y - r, r * 2, r * 2); }
// 一粒碎冰晶：不规则的小多边形，边缘是脆的
function shard(c, x, y, r, a) {
  const n = 5 + Math.floor(Math.random() * 4);
  c.globalAlpha = a; c.fillStyle = '#fff'; c.beginPath();
  for (let i = 0; i < n; i++) { const t = i / n * 6.283 + rand(-0.3, 0.3), rr = r * rand(0.35, 1.2); const px = x + Math.cos(t) * rr, py = y + Math.sin(t) * rr; if (i) c.lineTo(px, py); else c.moveTo(px, py); }
  c.closePath(); c.fill();
}
// 一簇积雪：从中心往外撒雪粒和碎冰晶，越往外越稀，边缘自然蓬松
function clump(c, x, y, R, dens) {
  const n = Math.round(R * R * dens * 0.12) + 6;
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.283, d = R * Math.pow(Math.random(), 0.8) * rand(0.7, 1.15);
    const px = x + Math.cos(a) * d, py = y + Math.sin(a) * d * rand(0.7, 1.1), edge = d / R;
    if (Math.random() < 0.3) shard(c, px, py, rand(0.8, 2.4), rand(0.5, 0.95) * (1 - edge * 0.4));
    else dot(c, px, py, rand(1.2, 4.5) * (1.2 - edge * 0.5), rand(0.25, 0.75) * (1 - edge * 0.5));
  }
}
// 起伏：几条正弦叠出来，让雪的轮廓像一条条往里伸的雪舌
const wav = (t, s) => 0.5 + 0.22 * Math.sin(t * 7.3 + s) + 0.15 * Math.sin(t * 17.1 + s * 2.3) + 0.08 * Math.sin(t * 41.0 + s * 4.1);

// 整块玻璃上已经积好的雪：左右两边最厚，上面两个角次之，中间零星的雪粒，底下一堆厚雪
function buildSnow() {
  const c = snowCtx, w = snowCv.width, h = snowCv.height;
  c.clearRect(0, 0, w, h);
  const side = (x0, dir) => {
    for (let i = 0; i < 380; i++) {
      const t = Math.random(), reach = w * (0.04 + 0.19 * wav(t, dir * 3.1)) * Math.pow(Math.random(), 1.5);
      clump(c, x0 + dir * reach, t * h, h * rand(0.01, 0.04) * (1 - reach / (w * 0.28)), rand(0.9, 1.7));
    }
    for (let i = 0; i < 22; i++) { const t = Math.random(); clump(c, x0 + dir * w * rand(0, 0.035), t * h, h * rand(0.03, 0.06), 1.8); }
  };
  side(0, 1); side(w, -1);
  // 上面两个角
  for (const cx of [0, w]) for (let i = 0; i < 100; i++) {
    const a = Math.random() * Math.PI / 2, d = Math.pow(Math.random(), 1.4) * h * 0.55;
    clump(c, Math.abs(cx - Math.cos(a) * d * 1.2), Math.sin(a) * d * 0.7, h * rand(0.01, 0.045), rand(1.2, 2));
  }
  for (let i = 0; i < 90; i++) clump(c, Math.random() * w, Math.pow(Math.random(), 2) * h * 0.08, h * rand(0.01, 0.03), 1.4);
  // 中间零星的雪粒和小雪花
  for (let i = 0; i < 900; i++) {
    const x = Math.random() * w, y = Math.random() * h;
    if (Math.random() < 0.5) shard(c, x, y, rand(0.6, 1.8), rand(0.35, 0.85)); else dot(c, x, y, rand(0.8, 2.2), rand(0.3, 0.7));
  }
  for (let i = 0; i < 70; i++) clump(c, Math.random() * w, Math.random() * h, h * rand(0.006, 0.018), 1.3);
  // 底下的雪堆：先铺实，再在顶上堆一圈蓬松的雪团
  const top = (t) => h * (0.915 + 0.05 * (wav(t, 1.7) - 0.5) * 2 - 0.09 * Math.pow(Math.abs(t - 0.5) * 2, 2.5));
  c.globalAlpha = 1; c.fillStyle = '#fff'; c.beginPath(); c.moveTo(0, h);
  for (let i = 0; i <= 80; i++) c.lineTo(i / 80 * w, top(i / 80) + h * 0.03);
  c.lineTo(w, h); c.closePath(); c.fill();
  for (let i = 0; i < 700; i++) { const t = Math.random(); clump(c, t * w, top(t) + h * rand(-0.01, 0.05), h * rand(0.012, 0.04), 2); }
  c.globalAlpha = 1;
  edgeFlakes();
}
// 一朵六角冰晶雪花 ❄：六根主枝，每根两三对小枝
function flake(c, x, y, r, rot, a) {
  c.save(); c.translate(x, y); c.rotate(rot);
  c.globalAlpha = a; c.strokeStyle = '#fff'; c.lineCap = 'round';
  c.shadowColor = 'rgba(255,255,255,0.9)'; c.shadowBlur = r * 0.25;
  c.lineWidth = Math.max(0.9, r * 0.075);
  const br = [[0.38, 0.32], [0.62, 0.24], [0.82, 0.14]];
  for (let i = 0; i < 6; i++) {
    c.rotate(Math.PI / 3);
    c.beginPath(); c.moveTo(0, 0); c.lineTo(0, -r);
    for (const [at, len] of br) {
      c.moveTo(0, -r * at); c.lineTo(-r * len * 0.87, -r * at - r * len * 0.5);
      c.moveTo(0, -r * at); c.lineTo(r * len * 0.87, -r * at - r * len * 0.5);
    }
    c.stroke();
  }
  c.beginPath(); c.arc(0, 0, r * 0.1, 0, 6.283); c.fillStyle = '#fff'; c.fill();
  c.restore();
}
function edgeFlakes() {
  const c = snowCtx, w = snowCv.width, h = snowCv.height, s = Math.min(w, h);
  for (let i = 0; i < 70; i++) {
    const side = Math.random();
    let x, y;
    if (side < 0.35) { x = rand(0.01, 0.13) * w; y = rand(0.05, 0.9) * h; }          // 左边
    else if (side < 0.7) { x = rand(0.87, 0.99) * w; y = rand(0.05, 0.9) * h; }      // 右边
    else if (side < 0.92) { x = rand(0.05, 0.95) * w; y = rand(0.01, 0.12) * h; }    // 上边
    else { x = rand(0.1, 0.9) * w; y = rand(0.8, 0.88) * h; }                         // 底下雪堆上沿
    const r = s * (Math.random() < 0.75 ? rand(0.008, 0.018) : rand(0.022, 0.038));
    flake(c, x, y, r, Math.random() * 1.05, rand(0.7, 0.95));
  }
  c.globalAlpha = 1;
}
// 雾：整块玻璃蒙满，四周略厚
function fogFill(a) {
  const w = fogCv.width, h = fogCv.height, g = fogCtx.createRadialGradient(w / 2, h * 0.45, Math.min(w, h) * 0.1, w / 2, h * 0.45, Math.max(w, h) * 0.6);
  g.addColorStop(0, `rgba(255,255,255,${a * 0.85})`); g.addColorStop(1, `rgba(255,255,255,${a})`);
  fogCtx.fillStyle = g; fogCtx.fillRect(0, 0, w, h);
}
function accumulate(dt) {
  // 擦掉的地方，雾会很慢地长回来，字一点点糊回去
  if (blown) return;
  fogAcc += dt * 0.008;
  if (fogAcc >= 0.02) { fogFill(fogAcc); fogAcc = 0; }
}
// 手指擦字：雾和水珠一起擦干净，雪也推开
const strokes = []; let curStroke = null;
function wipe(x0, y0, x1, y1) {
  lastInkT = performance.now();
  for (const [c, k] of [[fogCtx, LK], [snowCtx, SK]]) {
    const R = 15 * k, dx = (x1 - x0) * k, dy = (y1 - y0) * k, len = Math.hypot(dx, dy), n = Math.max(1, Math.ceil(len / (R * 0.25)));
    c.globalCompositeOperation = 'destination-out'; c.globalAlpha = 1;
    for (let i = 0; i <= n; i++) {
      const x = x0 * k + dx * i / n, y = y0 * k + dy * i / n, r = R * rand(0.95, 1.05);
      const g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(0,0,0,1)'); g.addColorStop(0.72, 'rgba(0,0,0,1)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
    }
    c.globalCompositeOperation = 'source-over';
  }
  // 被手指推到两边的雪：贴着笔画边缘挤成一道细细的雪埂，外面再散一些碎雪粒
  const dx = x1 - x0, dy = y1 - y0, len = Math.hypot(dx, dy), n = Math.max(1, Math.ceil(len / 2.5));
  const nx = len > 0.5 ? -dy / len : 0, ny = len > 0.5 ? dx / len : 0, c = snowCtx;
  for (let i = 0; i <= n; i++) {
    const bx = x0 + dx * i / n, by = y0 + dy * i / n;
    for (const side of [1, -1]) {
      let ox = nx * side, oy = ny * side;
      if (!len || len < 0.5) { const a = Math.random() * 6.283; ox = Math.cos(a); oy = Math.sin(a); }
      const d1 = 14 + rand(0, 3.5);                                  // 雪埂：紧贴着擦干净的边
      dot(c, (bx + ox * d1) * SK, (by + oy * d1) * SK, rand(1.4, 2.8), rand(0.55, 0.95));
      if (Math.random() < 0.45) shard(c, (bx + ox * (d1 + 1)) * SK, (by + oy * (d1 + 1)) * SK, rand(0.8, 1.8), rand(0.6, 0.95));
      if (Math.random() < 0.5) dot(c, (bx + ox * rand(17, 26) + rand(-2, 2)) * SK, (by + oy * rand(17, 26) + rand(-2, 2)) * SK, rand(0.6, 1.6), rand(0.35, 0.8));
      if (Math.random() < 0.05) clump(c, (bx + ox * rand(18, 24)) * SK, (by + oy * rand(18, 24)) * SK, rand(2.5, 5), 1.6);
    }
  }
  c.globalAlpha = 1;
}
// 吹开：从嘴的位置往外，把雾吹散；角上的冰晶和底下的积雪留着
// 吹开：吹的那一刻把雾和雪各拍一张快照，之后每帧都从快照重画——一圈从嘴边往外扩，
// 圈里的雾只擦掉六成左右（留一层朦胧），雪只在中间擦薄一点，窗边的积雪和雪花都留着。和帧率无关。
let fogSnap = null, snowSnap = null;
function snap(cv) { const c = document.createElement('canvas'); c.width = cv.width; c.height = cv.height; c.getContext('2d').drawImage(cv, 0, 0); return c; }
function reveal(ctx, cv, src, cx, cy, R, maxR, center, edge, reach) {
  ctx.globalCompositeOperation = 'copy'; ctx.globalAlpha = 1; ctx.drawImage(src, 0, 0);
  ctx.globalCompositeOperation = 'destination-out';
  const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, Math.max(2, R));
  const n = 8;
  for (let i = 0; i <= n; i++) {
    const rr = (i / n) * R, k = Math.min(1, rr / (maxR * reach));   // 离嘴越远，擦得越少
    const a = (center + (edge - center) * k) * (i === n ? 0 : 1);
    g.addColorStop(i / n, `rgba(0,0,0,${Math.max(0, a)})`);
  }
  ctx.fillStyle = g; ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.globalCompositeOperation = 'source-over';
}
function blowStep(now) {
  if (!blown || !fogSnap) return;
  const t = (now - blown.t0) / 1000;
  if (blown.done) return;
  const p = ease(t / 1.4), D = Math.hypot(W, H);
  const R = p * D * 1.05 + 1;
  reveal(fogCtx, fogCv, fogSnap, blown.x * LK, blown.y * LK, R * LK * 1.08, D * LK, 0.62, 0.5, 1);
  reveal(snowCtx, snowCv, snowSnap, blown.x * SK, blown.y * SK, R * SK, D * SK, 0.55, 0, 0.38);
  if (t > 1.5) blown.done = true;
}

// ================================================================ 金粉：细小的金色粉尘和星芒（不要光斑泡泡）
const dust = [];
const GOLD = [[255, 240, 215], [255, 250, 240], [246, 224, 190], [255, 255, 255]];   // 香槟白，不要土金
function sprinkle(x, y, n, power) {
  for (let i = 0; i < n; i++) {
    const a = Math.random() * 6.283, sp = rand(30, 220) * (power || 1);
    dust.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp * 0.8 - rand(10, 50), age: 0, life: rand(0.9, 2.2),
      r: Math.random() < 0.2 ? rand(2.5, 4.5) : rand(0.6, 1.6), star: Math.random() < 0.06, col: GOLD[Math.floor(Math.random() * 4)], tw: Math.random() * 6.28 });
  }
}
// 金粉拼字：先在离屏画布上写出 Merry Christmas，取出字里的点，金粉从吹气的地方飞过去落在这些点上
let words = null, wordsText = null;
// 贺卡式的金粉手写体 Merry Christmas：离屏画一次（金色渐变 + 细密金粉颗粒 + 深金描边），每帧只贴图 + 几十个闪点
let cardCv = null, cardGlints = [];
const SERIF = '"Cormorant Garamond", "SK Serif", Didot, serif';
try { document.fonts.load('300 80px "Cormorant Garamond"'); document.fonts.load('400 20px "Cormorant Garamond"'); document.fonts.load('80px "SK Script"'); document.fonts.load('500 20px "SK Serif"'); } catch (e) { /* 字体没加载也能用后备字体 */ }
function goldWords() {
  const size = Math.round(Math.max(40, Math.min(W * 0.058, 96)));
  const cx = W * 0.5, cy = H * 0.76;
  wordsText = { x: cx, y: cy, size };
  words = [];
  const dpr = Math.min(2, devicePixelRatio || 1), pad = size * 0.6;
  const c0 = document.createElement('canvas'), ctx = c0.getContext('2d', { willReadFrequently: true });
  ctx.font = `300 ${size}px ${SERIF}`;
  const tw = ctx.measureText('Merry Christmas').width, cw = tw + pad * 2, ch = size * 2.1;
  c0.width = Math.ceil(cw * dpr); c0.height = Math.ceil(ch * dpr);
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.font = `300 ${size}px ${SERIF}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const tx = cw / 2, ty = ch * 0.4;
  // 文字形状
  const m = document.createElement('canvas'); m.width = c0.width; m.height = c0.height;
  const mc = m.getContext('2d', { willReadFrequently: true }); mc.setTransform(dpr, 0, 0, dpr, 0, 0);
  mc.font = ctx.font; mc.textAlign = 'center'; mc.textBaseline = 'middle';
  mc.lineWidth = size * 0.004; mc.strokeStyle = '#000'; mc.fillStyle = '#000';
  mc.fillText('Merry Christmas', tx, ty); mc.strokeText('Merry Christmas', tx, ty);
  // 底下一层暖棕色柔影，浅色背景上才托得住
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
  // 银白字底下一层很淡的暗影，亮背景上也托得住
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.shadowColor = 'rgba(50,40,30,0.4)'; ctx.shadowBlur = size * 0.07 * dpr; ctx.shadowOffsetY = size * 0.02 * dpr;
  ctx.drawImage(m, 0, 0); ctx.restore();
  // 金色渐变
  const lay = document.createElement('canvas'); lay.width = c0.width; lay.height = c0.height;
  const lc = lay.getContext('2d'); lc.setTransform(dpr, 0, 0, dpr, 0, 0);
  const gr = lc.createLinearGradient(0, ty - size * 0.55, 0, ty + size * 0.55);
  gr.addColorStop(0, '#ffffff'); gr.addColorStop(0.4, '#f1f2f4'); gr.addColorStop(0.62, '#c8ccd2');
  gr.addColorStop(0.8, '#f3f4f6'); gr.addColorStop(1, '#b4b9c1');
  lc.fillStyle = gr; lc.fillRect(0, 0, cw, ch);
  lc.setTransform(1, 0, 0, 1, 0, 0); lc.globalCompositeOperation = 'destination-in'; lc.drawImage(m, 0, 0);
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'source-over'; ctx.drawImage(lay, 0, 0);
  // 下面一行 WITH LOVE，两边各一条细线（跟卡片一起画好，每帧不再算阴影）
  // 下面一行 DECEMBER 2026，两边各一条细线
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const ly = ty + size * 0.78, fs = Math.max(11, size * 0.2), yr = new Date().getFullYear();
  ctx.font = `400 ${fs}px ${SERIF}`; ctx.letterSpacing = `${fs * 0.5}px`; ctx.textAlign = 'center';
  const sub = `DECEMBER ${yr}`, sw = ctx.measureText(sub).width, gap = fs * 1.2, line = Math.min(tw * 0.22, size * 1.8);
  ctx.shadowColor = 'rgba(50,40,30,0.45)'; ctx.shadowBlur = 4 * dpr;
  ctx.fillStyle = '#f6f4f1'; ctx.fillText(sub, tx + fs * 0.25, ly);
  ctx.fillStyle = 'rgba(246,244,241,0.85)';
  ctx.fillRect(tx - sw / 2 - gap - line, ly - 0.5, line, 1); ctx.fillRect(tx + sw / 2 + gap, ly - 0.5, line, 1);
  ctx.shadowBlur = 0; ctx.letterSpacing = '0px';
  cardCv = { cv: c0, w: cw, h: ch };
  // 从字里挑闪点
  const id = mc.getImageData(0, 0, m.width, m.height).data; cardGlints = [];
  for (let t = 0; t < 4000 && cardGlints.length < 14; t++) {
    const px = Math.floor(Math.random() * m.width), py = Math.floor(Math.random() * m.height);
    if (id[(py * m.width + px) * 4 + 3] > 200) cardGlints.push({ x: cx - cw / 2 + px / dpr, y: cy - ch / 2 + py / dpr, ph: Math.random() * 6.28, sp: rand(0.8, 1.8), r: rand(2.5, 4.5) });
  }
}
function nameBox() {
  let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9, n = 0;
  for (const s of strokes) for (let i = 0; i < s.length; i += 2) { n++; minX = Math.min(minX, s[i]); maxX = Math.max(maxX, s[i]); minY = Math.min(minY, s[i + 1]); maxY = Math.max(maxY, s[i + 1]); }
  return n ? { cx: (minX + maxX) / 2, minY, maxY } : null;
}
function starPath(c, x, y, r) {
  c.beginPath();
  c.moveTo(x, y - r); c.quadraticCurveTo(x, y, x + r, y); c.quadraticCurveTo(x, y, x, y + r);
  c.quadraticCurveTo(x, y, x - r, y); c.quadraticCurveTo(x, y, x, y - r); c.fill();
}
function drawGlitter(dt, now) {
  const c = gctx, d = glowCv.width / W;
  c.setTransform(d, 0, 0, d, 0, 0); c.globalCompositeOperation = 'lighter';
  for (let i = dust.length - 1; i >= 0; i--) {
    const g = dust[i]; g.age += dt;
    if (g.age >= g.life) { dust.splice(i, 1); continue; }
    g.x += g.vx * dt; g.y += g.vy * dt; g.vx *= 0.97; g.vy = g.vy * 0.97 + 20 * dt;
    const k = g.age / g.life, a = Math.min(1, k * 8) * (1 - k) * (0.6 + 0.4 * Math.sin(now / 80 + g.tw));
    const [R, G, B] = g.col; c.fillStyle = `rgba(${R},${G},${B},${a})`;
    if (g.star) starPath(c, g.x, g.y, g.r * 2.4); else { c.beginPath(); c.arc(g.x, g.y, g.r, 0, 6.283); c.fill(); }
  }
  if (words && blown) {
    const el = (now - blown.t0) / 1000 - 0.5;
    // 吹开后一秒，名字下面慢慢浮出一行白色小字，字距从宽收到正常
    const ta = ease((el - 0.8) / 1.8);
    if (ta > 0 && wordsText && cardCv) {
      const { x, y, size } = wordsText, rise = (1 - ta) * 14;
      c.globalCompositeOperation = 'source-over'; c.globalAlpha = ta;
      c.drawImage(cardCv.cv, x - cardCv.w / 2, y - cardCv.h / 2 + rise, cardCv.w, cardCv.h);
      // 字上一闪一闪的星芒
      c.globalCompositeOperation = 'lighter';
      c.fillStyle = 'rgba(255,248,225,0.95)';
      for (const g of cardGlints) {
        const k = Math.pow(Math.max(0, Math.sin(now / 1000 * g.sp + g.ph)), 8) * ta;
        if (k < 0.05) continue;
        c.globalAlpha = k; starPath(c, g.x, g.y + rise, g.r);
      }
      c.globalAlpha = 1;
    }
    // 按颜色 × 亮度分成 12 组，每组一次画完（一个点一次 fill 会把显卡压垮）
    const groups = Array.from({ length: 12 }, () => []);
    for (const p of words) {
      const k = ease((el - p.delay) / 1.4);
      if (k <= 0) continue;
      const x = p.x + (p.tx - p.x) * k + Math.sin(now / 900 + p.wob) * 0.6, y = p.y + (p.ty - p.y) * k + Math.cos(now / 1100 + p.wob) * 0.6;
      const a = (0.55 + 0.45 * Math.sin(now / 160 + p.tw)) * Math.min(1, k * 3);
      groups[GOLD.indexOf(p.col) * 3 + Math.min(2, Math.floor(a * 3))].push(x, y, p.r * (p.star ? 1.8 : 1));
    }
    groups.forEach((gp, gi) => {
      if (!gp.length) return;
      const [R, G, B] = GOLD[Math.floor(gi / 3)]; c.fillStyle = `rgba(${R},${G},${B},${0.35 + (gi % 3) * 0.3})`;
      c.beginPath();
      for (let j = 0; j < gp.length; j += 3) { c.moveTo(gp[j] + gp[j + 2], gp[j + 1]); c.arc(gp[j], gp[j + 1], gp[j + 2], 0, 6.283); }
      c.fill();
    });
  }
  c.globalCompositeOperation = 'source-over';
}

// ================================================================ 名字变成光
const gctx = glowCv.getContext('2d', { willReadFrequently: true });   // 用 CPU 画，别跟 WebGL 抢显卡
function drawGlow(now) {
  gctx.setTransform(1, 0, 0, 1, 0, 0); gctx.clearRect(0, 0, glowCv.width, glowCv.height);
  // 名字就是擦开的那几笔，不再描光线
  gctx.shadowBlur = 0; gctx.shadowColor = 'rgba(0,0,0,0)';
}

// ================================================================ 吹气（麦克风里一大片持续的低频噪声）
let mic = null, blowFrames = 0, puckerFrames = 0;
function startMic() {
  if (!audioStream) return;
  const ctx = audioCtx || new (window.AudioContext || window.webkitAudioContext)();
  const src = ctx.createMediaStreamSource(audioStream), an = ctx.createAnalyser();
  an.fftSize = 512; an.smoothingTimeConstant = 0.5; src.connect(an);
  if (ctx.state === 'suspended') ctx.resume();
  mic = { an, ctx, bins: new Uint8Array(an.frequencyBinCount), alive: false, t0: performance.now() };
  // 万一还是被静音：点一下画面就恢复
  addEventListener('pointerdown', () => { if (ctx.state !== 'running') ctx.resume(); });
}
// 吹气是一片"嘶——"的宽频噪声；说话是一根根谐波。看响度，也看频谱平不平（平 = 噪声 = 吹气）
let breathDbg = { lvl: 0, flat: 0 };
function breath() {
  if (!mic) return 0;
  mic.an.getByteFrequencyData(mic.bins);
  let sum = 0, logSum = 0, n = 0;
  for (let i = 2; i < 110; i++) { const v = mic.bins[i] / 255 + 1e-3; sum += v; logSum += Math.log(v); n++; }
  const mean = sum / n, flat = Math.exp(logSum / n) / mean;
  if (mean > 0.01) mic.alive = true;
  breathDbg = { lvl: mean, flat };
  return mean > 0.28 && flat > 0.5 ? 1 : 0;
}
// 嘟嘴吹气要持续一阵子才算：嘟住 1.5 秒、其中真的在吹至少 0.5 秒（没有麦克风声音的话嘟住 2.5 秒）
let puckT = 0, breathT = 0, blowLog = null, lastInkT = 0;
function checkBlow(dt) {
  if (blown) return;
  // 真的写了字才能吹（误碰出来的几个小点不算）：笔画总长要超过画面宽度的四分之一
  let ink = 0; for (const st of strokes) for (let i = 2; i < st.length; i += 2) ink += Math.hypot(st[i] - st[i - 2], st[i + 1] - st[i - 1]);
  if (ink < W * 0.2) { puckT = breathT = 0; return; }
  // 嘟嘴 / 鼓气保持 2 秒就吹开。用真实时间算（掉帧的时候 dt 会被截断，2 秒会被拖成四五秒）
  const now = performance.now(), rdt = Math.min(0.25, (now - (checkBlow.t || now)) / 1000); checkBlow.t = now;
  // 写字的时候嘴会不自觉地嘟起来：真的在落笔（笔画还在变长）的时候不算，停笔 0.8 秒以后开始算
  const writing = pinching || !!finger || now - lastInkT < 1200;
  if (puckOn() && !writing) puckT += rdt; else puckT = Math.max(0, puckT - rdt * 2);
  if (puckT >= 2) doBlow();
}
// 嘴边的进度圈：嘟嘴的时候一圈金线慢慢走满
function drawPuckRing() {
  if (blown || !mouth || puckT <= 0.05) return;
  const d = glowCv.width / W, k = Math.min(1, puckT / 2);
  gctx.setTransform(d, 0, 0, d, 0, 0);
  gctx.lineCap = 'round'; gctx.lineWidth = 3;
  gctx.strokeStyle = 'rgba(255,255,255,0.25)'; gctx.beginPath(); gctx.arc(mouth[0], mouth[1], 46, 0, 6.283); gctx.stroke();
  gctx.strokeStyle = 'rgba(255,214,140,0.95)'; gctx.beginPath(); gctx.arc(mouth[0], mouth[1], 46, -1.571, -1.571 + k * 6.283); gctx.stroke();
}
function doBlow() {
  if (blown || !started) return;
  const m = mouth || [W / 2, H * 0.5];
  blown = { t0: performance.now(), x: m[0], y: m[1] };
  fogSnap = snap(fogCv); snowSnap = snap(snowCv);
  blowLog = { puckT, breathT, pucker, puckBase, breath: breathDbg, byButton: !puckT };
  P.shake(1.6, m[0] < W / 2 ? 1 : -1);
  sprinkle(m[0], m[1], 50, 1.1);
  goldWords(); stage.classList.add('card');
  say('');
  $('btnBlow').disabled = true;
}

// ================================================================ 圣诞树：张开手掌，粒子从掌心炸开成一片星云；握拳，星云收拢成一棵树。树固定在右边，手左右挥它就转
let tree = 'none', lastHandX = -1;              // 'none' / 'cloud' / 'tree'
function world(x, y) { const w = P.world(); return { x: (x / W - 0.5) * 2 * w.halfW, y: (0.5 - y / H) * 2 * w.halfH }; }
function treeSpot() { return { x: W * 0.795, base: H * 0.96, h: H * 0.46 }; }
function formTree() {
  const t = treeSpot(), sc = (t.h / H) * P.world().halfH * 2 / 2.2, b = world(t.x, t.base);
  P.xmasTree(); P.setTree(sc, b.x, b.y + 0.92 * sc); P.setShadow(0); P.setSolid(1); P.snowOn(260);
  tree = 'tree'; deco.treeAt = performance.now() + 1800; deco.treeFaded = false;   // 光点先聚成树形，1.8 秒后真正的霜树淡进来
}
function explode(x, y) {
  const p = world(x, y);
  if (tree === 'none') P.spawnAt(p.x, p.y);
  P.setSolid(0); P.setScatter(); P.explodeFrom(tree === 'tree' ? 1.4 : 1); P.shake(0.6, 1);
  sprinkle(x, y, 60, 1.2);
  tree = 'cloud';
  // 星云飘 8 秒，没握拳就慢慢散掉
  clearTimeout(cloudTimer); cloudTimer = setTimeout(() => { if (tree === 'cloud') { P.setNone(); tree = 'none'; } }, 8000);
}
// 每一帧：笔尖像弹簧一样追着目标点走，轨迹是连续的曲线，不会一折一折
function penStep(dt) {
  if (!penTip || !penAim || !pinching) return;
  const k = 1 - Math.exp(-dt * 16);
  const nx = penTip[0] + (penAim[0] - penTip[0]) * k, ny = penTip[1] + (penAim[1] - penTip[1]) * k;
  penTip = [nx, ny];
  if (Math.hypot(nx - penPrev[0], ny - penPrev[1]) > 1.2) {
    if (!blown) wipe(penPrev[0], penPrev[1], nx, ny);
    inkMove += Math.hypot(nx - penPrev[0], ny - penPrev[1]);
    curStroke.push(nx, ny); penPrev = [nx, ny];
  }
}
// 划开积雪的"沙沙"声：一段带颗粒感的白噪声，过一个高频带通；写得越快越响
let scr = null;
function initScratch() {
  if (!audioCtx || scr) return;
  const ctx = audioCtx, len = ctx.sampleRate * 2, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
  let env = 0;
  for (let i = 0; i < len; i++) { if (Math.random() < 0.003) env = 0.5 + Math.random() * 0.5; env *= 0.9988; d[i] = (Math.random() * 2 - 1) * (0.3 + env * 0.7); }
  const src = ctx.createBufferSource(); src.buffer = buf; src.loop = true;
  const hp = ctx.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 1200;
  const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 3200; bp.Q.value = 0.6;
  const g = ctx.createGain(); g.gain.value = 0;
  src.connect(hp); hp.connect(bp); bp.connect(g); g.connect(ctx.destination); src.start();
  scr = { g, bp, ctx };
}
function scratchStep(dt) {
  if (!scr) return;
  const v = blown ? 0 : Math.min(1, inkMove / Math.max(dt, 0.008) / 900); inkMove = 0;
  const t = scr.ctx.currentTime;
  scr.g.gain.setTargetAtTime(v * 0.55, t, v > 0 ? 0.02 : 0.06);
  scr.bp.frequency.setTargetAtTime(2600 + v * 2000, t, 0.05);
}

// ================================================================ 小装饰：直接用参考图 2 里抠出来的元素（deco/ 文件夹）
// 左上压雪的松枝 + 红果、顶上的红丝绒蝴蝶结丝带、右上两颗玻璃球和水晶星、右下一枝。坐标按参考图（1656 宽）等比放
// 画在自己的 #deco 画布上，只有在晃的时候才重画，平时一帧都不花
const decoCv = $('deco'), dctx = decoCv.getContext('2d');
const REF_W = 1656;
const META = { tree: [0, 0, 370, 500], 'branch-tl': [0, 0, 417, 340], star: [1365, 360, 115, 154], ribbon: [330, 0, 1326, 215], ball1: [1306, 113, 157, 224], ball2: [1454, 146, 167, 264] };
const IMG = {};
for (const k in META) { const im = new Image(); im.onload = () => { deco.dirty = true; }; im.src = `./deco/${k}.png`; IMG[k] = im; }
const ok = (im) => im.complete && im.naturalWidth > 0;
const deco = { W: 0, H: 0, clusters: null, items: [], balls: [], rib: { a: 0, w: 0 }, dirty: true, treeA: 0, treeAt: 0, treeFaded: false, tsw: { a: 0, w: 0 } };
// 吊着的东西：绳子顶端在参考图里的 x，绳子从屏幕顶上垂下来
const HANG = [{ k: 'ball1', sx: 1386 }, { k: 'ball2', sx: 1536 }, { k: 'star', sx: 1422 }];
function buildDeco() {
  deco.clusters = [{ k: 'branch-tl', top: true, a: 0, w: 0 }];
  deco.items = HANG.map((h) => ({ ...h, a: 0, w: 0, drop: 1 }));
  deco.balls.forEach((o) => { o.x = W * BALL_SLOTS[o.slot][0]; o.L = H * BALL_SLOTS[o.slot][1]; });   // 窗口变大小时跟着挪
  deco.W = W; deco.H = H; deco.dirty = true;
}
function swing(o, dt) { o.w += (-o.a * 22 - o.w * 2) * dt; o.a += o.w * dt; if (o.drop !== undefined) o.drop = Math.min(1, o.drop + dt * 1.8); }
const still = (o) => Math.abs(o.w) < 0.004 && Math.abs(o.a) < 0.003 && (o.drop === undefined || o.drop >= 1);
function ringBells(power) {
  // 右手摇：松枝晃、丝带抖一下、球和星荡起来，抖下一点雪，叮铃铃
  if (!deco.clusters) return;
  deco.clusters.forEach((g) => { g.w += 0.3 * power * (Math.random() < 0.5 ? -1 : 1); });
  deco.rib.w += 0.25 * power;
  for (let i = 0; i < 4; i++) sprinkle(rand(W * 0.02, W * 0.25), rand(H * 0.02, H * 0.3), 4, 0.25);
  for (let i = 0; i < 2; i++) sprinkle(rand(W * 0.82, W * 0.98), rand(H * 0.62, H * 0.9), 4, 0.25);
  deco.items.concat(deco.balls).forEach((o) => { o.w += rand(-1.4, 1.4) * power; });
  deco.dirty = true; jingle(power);
}
// 左手抓：新球挂在右上那一簇旁边，按顺序填空位（长短错开），挂满 5 个以后换掉最早那个
const BALL_SLOTS = [[0.765, 0.07], [0.965, 0.47]];   // 最多两颗：左边一颗短的，右边一颗长长坠下来的
function hangBall() {
  const used = new Set(deco.balls.map((o) => o.slot));
  let slot = BALL_SLOTS.findIndex((_, i) => !used.has(i));
  if (slot < 0) { deco.balls.forEach((o) => { o.w += rand(-1.2, 1.2); }); deco.dirty = true; tink(); return; }   // 挂满了：只让它们晃一下
  const [fx, fl] = BALL_SLOTS[slot];
  deco.balls.push({ slot, x: W * fx, L: H * fl, a: rand(-0.25, 0.25), w: 0, drop: 0, k: Math.random() < 0.5 ? 'ball1' : 'ball2', s: rand(0.68, 0.82) });
  deco.dirty = true; tink();
}
function goldString(c, len) {
  c.lineCap = 'butt'; c.strokeStyle = 'rgba(190,156,104,0.95)'; c.lineWidth = 1.6; c.beginPath(); c.moveTo(0, -4); c.lineTo(0, len); c.stroke();
  c.strokeStyle = 'rgba(255,242,210,0.8)'; c.lineWidth = 0.6; c.beginPath(); c.moveTo(-0.4, -4); c.lineTo(-0.4, len); c.stroke();
}
// 每个元素的影子：轮廓糊开、染成暖深色，只做一次
const SHADOW = {};
function shadowOf(name) {
  if (SHADOW[name]) return SHADOW[name];
  const im = IMG[name]; if (!ok(im)) return null;
  const pad = 30, cv = document.createElement('canvas'); cv.width = im.naturalWidth + pad * 2; cv.height = im.naturalHeight + pad * 2;
  const x = cv.getContext('2d'); x.filter = 'blur(14px)'; x.drawImage(im, pad, pad); x.filter = 'none';
  x.globalCompositeOperation = 'source-in'; x.fillStyle = 'rgb(38,28,20)'; x.fillRect(0, 0, cv.width, cv.height);
  return (SHADOW[name] = { c: cv, pad });
}
function drawDeco(dt) {
  if (deco.W !== W || deco.H !== H || !deco.clusters) buildDeco();
  const all = deco.items.concat(deco.balls);
  for (const g of deco.clusters) { g.w += (-g.a * 18 - g.w * 3) * dt; g.a += g.w * dt; }
  deco.rib.w += (-deco.rib.a * 30 - deco.rib.w * 4) * dt; deco.rib.a += deco.rib.w * dt;
  { const tgt = bow.done ? 1 : bow.p, pv = bow.v; bow.v += (tgt - bow.v) * Math.min(1, dt * (bow.done ? 2.2 : 10)); if (Math.abs(tgt - bow.v) < 0.002) bow.v = tgt; if (bow.v !== pv) deco.dirty = true; }
  deco.tsw.w += (-deco.tsw.a * 16 - deco.tsw.w * 2.5) * dt; deco.tsw.a += deco.tsw.w * dt;
  // 霜树：光点聚好以后淡进来，光点同时收掉；炸开/重置时马上淡出
  const want = tree === 'tree' && performance.now() > deco.treeAt ? 1 : 0, prevA = deco.treeA;
  deco.treeA += (want - deco.treeA) * Math.min(1, dt * (want ? 1.6 : 8));
  if (Math.abs(deco.treeA - want) < 0.003) deco.treeA = want;
  if (want && deco.treeA > 0.55 && !deco.treeFaded) { deco.treeFaded = true; P.setNone(); }
  if (deco.treeA !== prevA) deco.dirty = true;
  all.forEach((o) => swing(o, dt));
  if (!deco.dirty && deco.clusters.every(still) && all.every(still) && still(deco.rib) && still(deco.tsw)) return;
  deco.dirty = false;
  const c = dctx, d = decoCv.width / W, k = W / REF_W;
  c.setTransform(1, 0, 0, 1, 0, 0); c.clearRect(0, 0, decoCv.width, decoCv.height);
  c.imageSmoothingQuality = 'high';
  const put = (name, x, y, s = 1) => { const m = META[name], im = IMG[name]; if (ok(im)) c.drawImage(im, x, y, m[2] * k * s, m[3] * k * s); };
  const putShadow = (name, x, y, s, alpha) => { const sh = shadowOf(name), m = META[name]; if (!sh) return; const sc = m[2] * k * s / IMG[name].naturalWidth;
    c.globalAlpha = alpha; c.drawImage(sh.c, x - sh.pad * sc, y - sh.pad * sc, sh.c.width * sc, sh.c.height * sc); c.globalAlpha = 1; };
  // 霜树（在吊着的星星后面），手挥的时候绕树根轻轻摆
  if (deco.treeA > 0.001 && ok(IMG.tree)) {
    const t = treeSpot(), th = t.h / 0.9, tw = th * 370 / 500;
    c.setTransform(d, 0, 0, d, 0, 0); c.translate(t.x, t.base); c.rotate(deco.tsw.a * 0.08); c.globalAlpha = deco.treeA;
    c.drawImage(IMG.tree, -tw / 2, -th * 0.97, tw, th); c.globalAlpha = 1;
  }
  // 吊着的球和星、左手抓出来的球：先把所有影子画完（光从左上来，影子落在右下的玻璃上），再画东西本身
  const hang = (o, fn) => {
    const m = META[o.k];
    c.setTransform(d, 0, 0, d, 0, 0);
    if (o.x === undefined) { c.translate(o.sx * k, 0); c.rotate(o.a); fn(m, m[1] * k, (m[0] - o.sx) * k, 1); }
    else { const L = o.L * (1 - Math.pow(1 - o.drop, 3)), cap = (o.k === 'ball1' ? 1386 : 1536) - m[0]; c.translate(o.x, 0); c.rotate(o.a); fn(m, L, -cap * k * o.s, o.s); }
  };
  const SX = 12 * k, SY = 22 * k;
  for (const o of all) hang(o, (m, L, x0, s) => {
    c.globalAlpha = 0.18; c.strokeStyle = 'rgb(40,30,22)'; c.lineWidth = 1.4; c.beginPath(); c.moveTo(SX * 0.5, 0); c.lineTo(SX, L + SY); c.stroke(); c.globalAlpha = 1;
    putShadow(o.k, x0 + SX, L + SY, s, 0.24);
  });
  for (const o of all) hang(o, (m, L, x0, s) => { goldString(c, L + 6); put(o.k, x0, L, s); });
  // 红丝绒蝴蝶结丝带：从蝴蝶结往两边展开（按进度裁出中间一段），蝴蝶结本身从小弹到正常大小
  if (bow.v > 0.002 && ok(IMG.ribbon)) {
    const m = META.ribbon, cx = 810 * k, cy = 60 * k, L = m[0] * k, R = (m[0] + m[2]) * k, v = ease(bow.v);
    const s = 0.55 + 0.45 * Math.min(1, bow.v * 1.6) + Math.sin(Math.min(1, bow.v * 1.6) * Math.PI) * 0.08;
    c.setTransform(d, 0, 0, d, 0, 0); c.save();
    const bh = 300 * k, lx = cx - bh - (cx - bh - L) * v, rx = cx + bh + (R - cx - bh) * v;   // 先整个蝴蝶结出来，再两边的丝带往外伸
    c.beginPath(); c.rect(lx - 4, -10, rx - lx + 8 + (v > 0.98 ? W : 0), m[3] * k + 60); c.clip();
    c.translate(cx, cy); c.rotate(deco.rib.a * 0.15); c.scale(s, s); c.translate(-cx, -cy - Math.abs(deco.rib.a) * 6);
    putShadow('ribbon', m[0] * k + 10 * k, m[1] * k + 18 * k, 1, 0.26);
    c.globalAlpha = Math.min(1, bow.v * 3); put('ribbon', m[0] * k, m[1] * k); c.globalAlpha = 1;
    c.restore();
  }
  // 角上的松枝，绕屏幕角转一点点
  for (const g of deco.clusters) {
    const m = META[g.k]; c.setTransform(d, 0, 0, d, 0, 0);
    if (g.top) { c.rotate(g.a); putShadow(g.k, 10 * k, 18 * k, 1, 0.3); put(g.k, 0, 0); }
    else { c.translate(W, H); c.rotate(g.a); put(g.k, (m[0] - REF_W) * k, -m[3] * k); }
  }
}
// 叮铃铃：一串细小的金属碰撞声（几个不成谐波的泛音，快速衰减）
function jingle(power) {
  if (!audioCtx) return;
  const ctx = audioCtx, t0 = ctx.currentTime, out = ctx.createGain(); out.gain.value = 0.09 * Math.min(1.4, power); out.connect(ctx.destination);
  const n = 5 + Math.floor(Math.random() * 4);
  for (let i = 0; i < n; i++) {
    const t = t0 + Math.random() * 0.18, f = rand(2100, 3300);
    [[1, 1], [2.32, 0.5], [4.25, 0.28], [6.63, 0.14]].forEach(([m, a]) => {
      const o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.value = f * m;
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(a, t + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, t + rand(0.25, 0.55) / m ** 0.3);
      o.connect(g); g.connect(out); o.start(t); o.stop(t + 0.7);
    });
  }
}
function tink() {
  if (!audioCtx) return;
  const ctx = audioCtx, t = ctx.currentTime;
  [[3400, 0.05], [5230, 0.025]].forEach(([f, a]) => { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = f;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(a, t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + 0.6); });
}
// 右手摇一摇：手在画面右半边，左右来回快速晃两次以上
const shake = { dir: 0, ext: 0, swings: [], lastRing: 0 };
function shakeStep(now) {
  if (!handInfo || pinching || handInfo.x >= W * 0.5 || gesture === 'fist') { shake.dir = 0; shake.swings.length = 0; return; }   // 左手摇
  const x = handInfo.x;
  if (!shake.dir) { shake.dir = 1; shake.ext = x; return; }
  if ((x - shake.ext) * shake.dir > 0) shake.ext = x;                       // 还在往同一个方向走
  else if (Math.abs(x - shake.ext) > W * 0.022) { shake.swings.push(now); shake.dir = -shake.dir; shake.ext = x; }
  while (shake.swings.length && now - shake.swings[0] > 900) shake.swings.shift();
  if (shake.swings.length >= 2 && now - shake.lastRing > 380) { shake.lastRing = now; ringBells(Math.min(1.4, shake.swings.length / 2)); }
}
const G_NAME = { open: '✋ 撒金粉', fist: '✊ 握拳', pinch: '🤏 写字中', none: '看到手了' };
let grabbed = false, lastPinchT = 0, fistT0 = 0;
let penPrev = null, penTip = null, penAim = null, inkMove = 0, treeTimer = 0, cloudTimer = 0;
// 🎀 红丝绒蝴蝶结：双手在中间捏住，往两边拉开，蝴蝶结从中间出来、丝带跟着手往两边展开；拉过一半松手就自己展开完
const bow = { p: 0, v: 0, d0: 0, grab: false, done: false };
function bowStep() {
  if (duo.grip && duo.pens) {
    const dist = Math.abs(duo.pens[0][0] - duo.pens[1][0]) / W;
    if (!bow.grab) { bow.grab = true; bow.d0 = Math.min(dist, 0.3); }
    if (!bow.done) bow.p = Math.max(bow.p, Math.min(1, (dist - bow.d0) / 0.35));
    if (bow.p >= 1 && !bow.done) { bow.done = true; jingle(0.5); }
  } else if (bow.grab && !duo.grip) {
    bow.grab = false;
    if (bow.p > 0.45 && !bow.done) { bow.done = true; jingle(0.5); }
    if (!bow.done) bow.p = 0;
  }
}
function pullBow() { bow.done = true; bow.p = 1; jingle(0.5); }
function handStep(now, dt) {
  const stM = $('stMouth'), stH = $('stHand');
  const lvl = faceN < 40 ? '记住你平时的嘴型…' : (!mouth ? '没看到脸' : puckOn() ? '嘟住了，吹' : '嘟嘴 ·');
  stM.className = puckOn() ? 'on' : ''; stM.textContent = lvl;
  stH.className = handInfo ? 'on' : ''; stH.textContent = handInfo ? (pinching ? G_NAME.pinch : (G_NAME[gesture] || '看到手了')) : '手 ·';
  if (pinching) lastPinchT = now;
  if (!pinching) { if (penPrev) curStroke = null; penPrev = null; penTip = null; penAim = null; }
  bowStep();
  if (duo.grip) { lastHandX = -1; return; }              // 🎀 双手捏住往两边拉：只管拉丝带
  if (pinching && !handInfo) return;                     // 捏着但这一帧没认出手：笔停住，不断笔
  if (!handInfo) { lastHandX = -1; return; }
  if (pinching) {
    // 🤏 捏住写字：笔尖在拇指和食指碰到的地方。慢的时候多平滑（不抖），快的时候少平滑（跟得上）
    // 识别只负责给"目标点"（轻轻去抖），真正的笔尖在每一帧里顺滑地追过去，见 penStep
    const p = handInfo.pen;
    penAim = penAim ? [penAim[0] * 0.35 + p[0] * 0.65, penAim[1] * 0.35 + p[1] * 0.65] : p.slice();
    if (!penTip) { penTip = penAim.slice(); penPrev = penTip.slice(); curStroke = [penTip[0], penTip[1]]; strokes.push(curStroke); if (!blown) wipe(penTip[0], penTip[1], penTip[0], penTip[1]); }
    lastHandX = -1; return;
  }
  // 两只手分工（画面是镜像的：右手在屏幕右半边）
  // 右手：张开撒金粉/炸星云、握拳收成树、左右挥转树    左手：摇一摇摇风铃、抓一下挂玻璃球
  const right = handInfo.x >= W * 0.5;
  if (right && gesture === 'open') {
    sprinkle(handInfo.x, handInfo.y, 3, 0.7);
    if (tree !== 'cloud') explode(handInfo.x, handInfo.y);
  } else if (right && gesture === 'fist' && tree === 'cloud' && !treeTimer) {
    formTree();
  } else if (!right && gesture === 'fist' && !grabbed && blown && now - lastPinchT > 1200 && now - fistT0 > 350) {
    grabbed = true; hangBall();                      // 左手握拳：吹开雾以后才有；刚写完字 1.2 秒内、或者拳没握稳 0.35 秒都不算，免得和写字混
  }
  if (gesture !== 'fist') fistT0 = now;
  if (gesture !== 'fist') grabbed = false;
  shakeStep(now);
  // 👋 树出来以后左右挥手：树原地转
  if (tree === 'tree' && right && lastHandX >= 0) { const dx = (handInfo.x - lastHandX) / W; if (Math.abs(dx) > 0.004) { P.addSpin(dx * 18); deco.tsw.w += dx * 12; deco.dirty = true; } }
  lastHandX = handInfo.x;
}

// ================================================================ 合成（WebGL，两遍）
// 第一遍：人 + 暖色圣诞橱窗背景，画到离屏纹理里
// 第二遍：玻璃。雾面把后面的画面揉开；水珠是清的，会把后面的画面倒着折射进来；角上是雪花冰晶，底下是积雪
const gl = view.getContext('webgl', { alpha: false, antialias: false, depth: false, preserveDrawingBuffer: true });
if (!gl) {
  // Chrome 在显卡连续出错后会把这个网址的 WebGL 暂时封掉，只能重启浏览器
  document.getElementById('hint').textContent = '浏览器暂时关掉了这个网页的 3D 画面\n完全退出 Chrome（Cmd+Q）再打开就好';
  document.getElementById('btnStart').disabled = true;
  throw new Error('no webgl');
}
const VS = 'attribute vec2 p; varying vec2 v; void main(){ v = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }';
const COMMON = `precision mediump float;
varying vec2 v;
const vec3 LUM = vec3(0.299, 0.587, 0.114);
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
`;
const FS_SCENE = COMMON + `
uniform sampler2D uVid, uBlur, uMask, uBokeh;
uniform vec2 uScale, uTexel; uniform float uMirror, uTime, uHasMask;
vec2 vid(vec2 p){ vec2 q = (p - 0.5) * uScale + 0.5; q.x = mix(q.x, 1.0 - q.x, uMirror); return q; }
void main(){
  vec2 uv = vid(v);
  vec3 c = texture2D(uVid, uv).rgb;
  vec3 b = vec3(0.0);
  for (int i = 0; i < 6; i++) {
    float a = float(i) * 1.0472; vec2 d = vec2(cos(a), sin(a)) * uTexel;
    b += texture2D(uVid, uv + d * 4.0).rgb + texture2D(uVid, uv + d.yx * vec2(-9.0, 9.0)).rgb;
  }
  b /= 12.0;
  float flat_ = 1.0 - smoothstep(0.03, 0.15, distance(c, b));
  c = mix(c, b, 0.6 * flat_);
  // 整个画面：暖一点、亮一点，像站在圣诞灯下
  c = pow(max(c, 0.0), vec3(0.88));
  c *= vec3(1.05, 1.0, 0.94); c += vec3(0.03, 0.015, 0.01);
  c = mix(c, 0.85 + (c - 0.85) * 0.5, step(0.85, c));
  // 不抠像、不换背景：就是镜头里原本的画面
  vec3 col = c;
  vec2 q = (v - 0.5) * vec2(1.0, 0.75);
  col *= mix(0.8, 1.0, smoothstep(0.85, 0.3, length(q)));
  gl_FragColor = vec4(col, 1.0);
}`;
const FS_GLASS = COMMON + `
uniform sampler2D uScene, uFog, uSnow;
uniform vec2 uRes; uniform float uTime, uAspect;
// 一层水珠：返回 (法线 xy, 是否在水珠里, 水珠半径)
vec4 drops(vec2 p, float scale, float seed, float density){
  vec2 g = p * vec2(uAspect, 1.0) * scale, id = floor(g), f = fract(g) - 0.5;
  float h = hash(id + seed);
  if (h > density) return vec4(0.0);
  vec2 c = (vec2(hash(id + seed + 1.7), hash(id + seed + 3.1)) - 0.5) * 0.5;
  float r = 0.1 + hash(id + seed + 5.3) * 0.2;
  vec2 d = (f - c) / r;
  float l = dot(d, d);
  if (l > 1.0) return vec4(0.0);
  return vec4(d, 1.0, r / scale);
}
void main(){
  vec3 S0 = texture2D(uScene, v).rgb;
  // 雾面：后面的画面揉开、提亮一点，颜色保留（暖色透过来）
  vec3 B = vec3(0.0);
  vec2 k = vec2(1.0 / uAspect, 1.0) * 0.012;
  for (int i = 0; i < 16; i++) { float a = float(i) * 0.3927; float rr = mod(float(i), 3.0) + 1.0; B += texture2D(uScene, v + vec2(cos(a), sin(a)) * k * rr * 1.8).rgb; }
  B /= 16.0;
  vec3 mist = mix(B, vec3(dot(B, LUM)), 0.3) * 0.58 + vec3(0.36, 0.36, 0.37);   // 更白更厚，擦开的字才跳出来
  mist += (hash(floor(v * uRes * 0.5)) - 0.5) * 0.035;
  float F = texture2D(uFog, v).a;
  vec3 col = mix(S0, mist, smoothstep(0.0, 0.9, F));
  // 雪和冰晶
  vec2 px = 1.2 / uRes;
  float Sn = texture2D(uSnow, v).a;
  float Sx = texture2D(uSnow, v + vec2(px.x, 0.0)).a - texture2D(uSnow, v - vec2(px.x, 0.0)).a;
  float Sy = texture2D(uSnow, v + vec2(0.0, px.y)).a - texture2D(uSnow, v - vec2(0.0, px.y)).a;
  float sh = clamp(Sx * -0.5 + Sy * 0.5, -0.3, 0.3);
  vec3 snowCol = vec3(0.94, 0.95, 0.98) + sh * vec3(0.9, 0.95, 1.0) + (hash(floor(v * uRes)) - 0.5) * 0.08;
  snowCol = mix(mist * 1.15 + 0.12, snowCol, smoothstep(0.15, 0.75, Sn));            // 薄的地方是半透的
  col = mix(col, snowCol, smoothstep(0.03, 0.55, Sn));
  // 擦痕边上一圈湿亮
  float fx = texture2D(uFog, v + vec2(px.x, 0.0)).a - texture2D(uFog, v - vec2(px.x, 0.0)).a;
  float fy = texture2D(uFog, v + vec2(0.0, px.y)).a - texture2D(uFog, v - vec2(0.0, px.y)).a;
  float e = clamp(length(vec2(fx, fy)) * 1.6, 0.0, 1.0);
  col = mix(col, col * 0.82, e * 0.5) + e * 0.04;
  col += (hash(v * uRes + fract(uTime) * 7.0) - 0.5) * 0.018;
  gl_FragColor = vec4(col, 1.0);
}`;
function sh(type, src) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s)); return s; }
function program(fs, names) {
  const pr = gl.createProgram();
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(pr));
  const u = {}; names.forEach((n) => { u[n] = gl.getUniformLocation(pr, n); });
  return { pr, u, a: gl.getAttribLocation(pr, 'p') };
}
const SC = program(FS_SCENE, ['uVid', 'uBlur', 'uMask', 'uBokeh', 'uScale', 'uTexel', 'uMirror', 'uTime', 'uHasMask']);
const GLS = program(FS_GLASS, ['uScene', 'uFog', 'uSnow', 'uRes', 'uTime', 'uAspect']);
const quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quad);
gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
function tex(unit) {
  const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  return t;
}
const T = { vid: tex(0), blur: tex(1), mask: tex(2), bokeh: tex(3), scene: tex(4), fog: tex(5), snow: tex(6) };
const up = (unit, t, src) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src); };
const fbo = gl.createFramebuffer();
function sizeScene() {
  gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, T.scene);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, view.width, view.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, T.scene, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
}
const small = document.createElement('canvas'); small.width = 48; small.height = 27; const sctx = small.getContext('2d');

// 暖色的圣诞橱窗：左边偏酒红、右边偏墨绿，满屏虚焦的金色灯，右边一棵灯树，上面一串灯
function makeBokeh() {
  const c = document.createElement('canvas'), w = 960, h = 540; c.width = w; c.height = h;
  const x = c.getContext('2d');
  let g = x.createLinearGradient(0, 0, w, 0);
  g.addColorStop(0, '#3d0b12'); g.addColorStop(0.45, '#2a1210'); g.addColorStop(1, '#0f2a1d');
  x.fillStyle = g; x.fillRect(0, 0, w, h);
  g = x.createRadialGradient(w * 0.5, h * 0.55, 0, w * 0.5, h * 0.55, w * 0.55);
  g.addColorStop(0, 'rgba(160,80,40,0.35)'); g.addColorStop(1, 'rgba(160,80,40,0)');
  x.fillStyle = g; x.fillRect(0, 0, w, h);
  x.globalCompositeOperation = 'lighter';
  const dot = (px, py, r, col, a) => {
    const gg = x.createRadialGradient(px, py, 0, px, py, r);
    gg.addColorStop(0, `rgba(${col},${a * 0.8})`); gg.addColorStop(0.8, `rgba(${col},${a})`); gg.addColorStop(1, `rgba(${col},0)`);
    x.fillStyle = gg; x.beginPath(); x.arc(px, py, r, 0, 6.283); x.fill();
  };
  const warm = ['255,196,110', '255,214,150', '255,170,90', '255,230,190'];
  for (let i = 0; i < 70; i++) dot(Math.random() * w, Math.random() * h, rand(10, 36), warm[i % 4], rand(0.08, 0.22));
  for (let i = 0; i < 16; i++) dot(Math.random() * w, Math.random() * h, rand(14, 30), '255,70,80', rand(0.1, 0.2));
  for (let i = 0; i < 12; i++) dot(Math.random() * w, Math.random() * h, rand(14, 30), '90,200,140', rand(0.06, 0.14));
  for (let i = 0; i < 90; i++) {                    // 右边的灯树
    const u = Math.random(), ty = h * (0.18 + u * 0.75), tw = w * 0.16 * u;
    dot(w * 0.84 + rand(-tw, tw), ty, rand(5, 13), warm[i % 4], rand(0.25, 0.5));
  }
  for (let i = 0; i < 30; i++) {                    // 上面一串灯
    const t = i / 29, px = t * w, py = h * (0.06 + 0.06 * Math.sin(t * 9.4));
    dot(px, py, rand(8, 16), warm[i % 4], rand(0.3, 0.5));
  }
  return c;
}

function resize() {
  W = stage.clientWidth; H = stage.clientHeight;
  const d = Math.min(window.devicePixelRatio || 1, 1.5);
  view.width = Math.round(W * d); view.height = Math.round(H * d);
  glowCv.width = Math.round(W * d); glowCv.height = Math.round(H * d);
  decoCv.width = Math.round(W * d); decoCv.height = Math.round(H * d); deco.dirty = true;
  const lw = Math.round(W * LK), lh = Math.round(H * LK);
  if (fogCv.width !== lw || fogCv.height !== lh) { fogCv.width = lw; fogCv.height = lh; snowCv.width = Math.round(W * SK); snowCv.height = Math.round(H * SK); if (started) resetSnow(); }
  sizeScene();
  P.resize();
}
function bindQuad(prog) { gl.useProgram(prog.pr); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.enableVertexAttribArray(prog.a); gl.vertexAttribPointer(prog.a, 2, gl.FLOAT, false, 0, 0); }
function render(t) {
  const ca = view.width / view.height, va = srcW() / srcH();
  let sx = 1, sy = 1; if (va > ca) sx = ca / va; else sy = va / ca;
  up(0, T.vid, source);
  sctx.drawImage(source, 0, 0, small.width, small.height); up(1, T.blur, small);
  if (maskReady) up(2, T.mask, maskCv);
  // 第一遍
  gl.bindFramebuffer(gl.FRAMEBUFFER, fbo); gl.viewport(0, 0, view.width, view.height);
  bindQuad(SC); const u = SC.u;
  gl.uniform1i(u.uVid, 0); gl.uniform1i(u.uBlur, 1); gl.uniform1i(u.uMask, 2); gl.uniform1i(u.uBokeh, 3);
  gl.uniform2f(u.uScale, sx, sy); gl.uniform2f(u.uTexel, sx / 600, sy / 600 * ca);
  gl.uniform1f(u.uMirror, mirrored ? 1 : 0); gl.uniform1f(u.uTime, t); gl.uniform1f(u.uHasMask, maskReady ? 1 : 0);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  // 第二遍
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, view.width, view.height);
  up(5, T.fog, fogCv); up(6, T.snow, snowCv);
  gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D, T.scene);
  bindQuad(GLS); const g = GLS.u;
  gl.uniform1i(g.uScene, 4); gl.uniform1i(g.uFog, 5); gl.uniform1i(g.uSnow, 6);
  gl.uniform2f(g.uRes, view.width, view.height); gl.uniform1f(g.uTime, t); gl.uniform1f(g.uAspect, ca);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}

// ================================================================ 主循环
let started = false, visionReady = false, last = 0, frame = 0;
function loop(now) {
  const dt = Math.min(0.05, (now - last) / 1000); last = now; frame++;
  const t = now / 1000;
  if (started) {
    snowT += dt;
    accumulate(dt);
    blowStep(now);
    if (visionReady) {
      try {
        const k = frame % 3;
        if (pinching ? frame % 4 !== 0 : k === 1) runHands(now); else runFace(now);   // 写字时几乎每帧都看手
      } catch (e) { console.error(e); }
      if (!blown) checkBlow(dt);
      handStep(now, dt);
      penStep(dt);
    }
  }
  if (source) render(t);
  drawGlow(now);
  drawPuckRing();
  drawDeco(dt);
  scratchStep(dt);
  drawGlitter(dt, now);
  P.frame(dt, t);
  recFrame();
  requestAnimationFrame(loop);
}

// ================================================================ 手指在雪上写字（吹开以后就是在空中画光）
let finger = null;
const pt = (e) => { const r = view.getBoundingClientRect(); return [(e.clientX - r.left) * W / r.width, (e.clientY - r.top) * H / r.height]; };
view.addEventListener('pointerdown', (e) => {
  if (!started) return;
  finger = pt(e); curStroke = [finger[0], finger[1]]; strokes.push(curStroke);
  if (!blown) wipe(finger[0], finger[1], finger[0], finger[1]);
});
view.addEventListener('pointermove', (e) => {
  if (!finger) return;
  const p = pt(e); if (Math.hypot(p[0] - finger[0], p[1] - finger[1]) < 2) return;
  if (!blown) wipe(finger[0], finger[1], p[0], p[1]);
  inkMove += Math.hypot(p[0] - finger[0], p[1] - finger[1]);
  curStroke.push(p[0], p[1]); finger = p;
});
['pointerup', 'pointercancel', 'pointerleave'].forEach((n) => view.addEventListener(n, () => { finger = null; curStroke = null; }));

// ================================================================ 录制：玻璃画面 + 金色字 + 粒子，叠在一起录成视频，录完直接存下来
let recorder = null, recCv = null, recCtx = null, recChunks = [];
function recType() {
  for (const t of ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm']) if (window.MediaRecorder && MediaRecorder.isTypeSupported(t)) return t;
  return '';
}
function recFrame() {
  if (!recorder) return;
  recCtx.drawImage(view, 0, 0, recCv.width, recCv.height);
  recCtx.drawImage(decoCv, 0, 0, recCv.width, recCv.height);
  recCtx.drawImage(glowCv, 0, 0, recCv.width, recCv.height);
  recCtx.drawImage(fx, 0, 0, recCv.width, recCv.height);
}
function toggleRecord() {
  const btn = $('btnRec');
  if (recorder) { recorder.stop(); return; }
  const type = recType();
  if (!type) { say('这个浏览器录不了视频，换 Chrome 试试'); return; }
  recCv = document.createElement('canvas');
  // 按屏幕实际的比例录（页面现在铺满窗口，不一定是 16:9），长边 1920，宽高取偶数（编码器要求）
  const ar = W / H, ev = (v) => Math.round(v / 2) * 2;
  if (ar >= 1) { recCv.width = 1920; recCv.height = ev(1920 / ar); } else { recCv.height = 1920; recCv.width = ev(1920 * ar); }
  recCtx = recCv.getContext('2d');
  recChunks = [];
  recorder = new MediaRecorder(recCv.captureStream(30), { mimeType: type, videoBitsPerSecond: 12000000 });
  recorder.ondataavailable = (e) => { if (e.data.size) recChunks.push(e.data); };
  recorder.onstop = () => {
    const blob = new Blob(recChunks, { type: type.split(';')[0] }), a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = `snow-kiss-${Date.now()}.${type.includes('mp4') ? 'mp4' : 'webm'}`; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    recorder = null; btn.textContent = '录制'; btn.classList.remove('rec'); say('视频存好了，在下载文件夹里');
  };
  recorder.start(200); btn.textContent = '停止'; btn.classList.add('rec');
}

// ================================================================ 启动
function resetSnow() {
  fogCtx.clearRect(0, 0, fogCv.width, fogCv.height); fogFill(1);
  buildSnow();
  snowT = 0; fogAcc = 0; blown = null; strokes.length = 0;
  if (tree !== 'none') { P.setNone(); tree = 'none'; }
  words = null; wordsText = null; puckT = breathT = 0; P.snowOff(); deco.balls.length = 0; deco.dirty = true; bow.p = 0; bow.done = false; stage.classList.remove('card');
  $('btnBlow').disabled = false;
  say('用鼠标/手指，或者捏住拇指和食指隔空，在雪上写下 Ta 的名字\n写好了，嘟嘴或鼓起腮帮子保持 2 秒');
}
let audioCtx = null;
async function start() {
  // 音频必须在点按钮的这一刻创建，等镜头打开以后再建，浏览器会让它一直静音
  try { const AC = window.AudioContext || window.webkitAudioContext; audioCtx = new AC(); audioCtx.resume(); } catch (e) { audioCtx = null; }
  $('btnStart').disabled = true; say('正在打开镜头…');
  try { await openCamera(); } catch (e) { say('镜头没打开：请允许使用摄像头和麦克风后再试'); $('btnStart').disabled = false; return; }
  up(3, T.bokeh, makeBokeh());
  startMic(); initScratch();
  stage.classList.remove('intro');
  started = true; resetSnow();
  P.setSky(); P.setNone(); P.setShadow(0.6); P.setSolid(0); P.snowOff();
  loadVision().then(() => { visionReady = true; }).catch((e) => { console.error(e); say('识别模型没加载出来，嘟嘴和手势暂时用不了'); });
}
$('btnStart').addEventListener('click', start);
$('btnReset').addEventListener('click', resetSnow);
$('btnBlow').addEventListener('click', doBlow);
$('btnRec').addEventListener('click', toggleRecord);
$('btnTree').addEventListener('click', () => {
  if (tree === 'tree') explode(W * 0.78, H * 0.55);
  else { if (tree === 'none') explode(W * 0.78, H * 0.6); setTimeout(formTree, 700); }
});
window.addEventListener('keydown', (e) => { if (e.code === 'Space') e.preventDefault(); if (e.key === 'b') ringBells(1); if (e.key === 'o') hangBall(); if (e.key === 'r') pullBow(); });   // 不再用空格吹开，免得误按
window.addEventListener('resize', resize);

// 显卡偶尔会把画面收回去：等它还回来再刷新，不在一分钟里反复刷新
view.addEventListener('webglcontextlost', (e) => { e.preventDefault(); say('画面卡了一下，正在恢复…'); });
view.addEventListener('webglcontextrestored', () => {
  let n = 0; try { n = +sessionStorage.getItem('skReload') || 0; } catch (e) {}
  if (Date.now() - n > 60000) { try { sessionStorage.setItem('skReload', Date.now()); } catch (e) {} location.reload(); }
  else say('显卡有点吃力，关掉别的网页再刷新试试');
});
P.init(fx);
resize();
P.setSky(); P.setNone(); P.setShadow(0.6); P.setSolid(0); P.snowOff();
requestAnimationFrame((n) => { last = n; loop(n); });
if (params.get('auto')) start();
window.SK = { get breath() { return breathDbg; }, get blowLog() { return blowLog; }, get state() { return { started, visionReady, maskReady, snowT, blown: !!blown, pucker, mouth, gesture, hand: handInfo, tree }; }, doBlow, sprinkle, ringBells, hangBall, pullBow, get bow() { return bow; }, get vision() { return { hands, face, segmenter, ts }; } };
