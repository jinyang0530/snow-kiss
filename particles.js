/* 粒子层：圣诞树 / 名字 / Merry Christmas / 金粉 / 水晶球里的雪，全是同一批粒子变来变去 */
(function () {
  'use strict';
  var XG = window.XG = window.XG || {};

  var N_MAIN = 9000, N_SNOW = 700, N_FACE = 224, FACE0 = N_MAIN + N_SNOW, N = FACE0 + N_FACE;
  // 冰晶妆：位置用「两眼间距」当单位，原点在两眼正中
  var fLx = new Float32Array(N_FACE), fLy = new Float32Array(N_FACE), fS = new Float32Array(N_FACE);
  var FC = { on: false, vis: 0, x: 0, y: 0, d: 0.3, ang: 0, tx: 0, ty: 0, td: 0.3, tang: 0 };
  var CAM_Z = 4.2, F = 2.2, STRIDE = 9;
  var SCRIPT_FONT = '"Snell Roundhand","Savoye LET","Apple Chancery",cursive';
  var NAME_FONT = '"Songti SC","STSong","Noto Serif CJK SC","Source Han Serif SC",serif';

  var canvas, gl, prog, buf, loc = {};
  var data = new Float32Array(N * STRIDE);
  var vx = new Float32Array(N), vy = new Float32Array(N), vz = new Float32Array(N);
  var tx = new Float32Array(N), ty = new Float32Array(N), tz = new Float32Array(N);
  var tr = new Float32Array(N), tg = new Float32Array(N), tb = new Float32Array(N);
  var ts = new Float32Array(N), stiff = new Float32Array(N), rnd = new Float32Array(N);
  // 预生成的树形
  var treeX = new Float32Array(N_MAIN), treeY = new Float32Array(N_MAIN), treeZ = new Float32Array(N_MAIN);
  var treeC = new Float32Array(N_MAIN * 3), treeS = new Float32Array(N_MAIN), treeK = new Float32Array(N_MAIN);
  var treeGround = new Uint8Array(N_MAIN);

  var W = 1, H = 1, dpr = 1, dprCap = 1.5, aspect = 1;
  var mainCount = N_MAIN, snowCount = N_SNOW;
  var S = {
    rotOn: true, angle: 0, spin: 0.3, baseSpin: 0.3,
    scale: 1, offX: 0, offY: 0, curScale: 1, curOffX: 0, curOffY: 0,
    freeT: 0, wander: 0.006, shadow: 0, shadowAmt: 0,
    snow: 'sky', globe: null, energy: 0, swirl: 1, solid: 0
  };
  var lost = false;

  function rand(a, b) { return a + Math.random() * (b - a); }
  function gauss() { return (Math.random() + Math.random() + Math.random() - 1.5) / 1.5; }

  var VS = [
    'attribute vec3 aPos; attribute vec3 aCol; attribute float aSize; attribute float aPhase; attribute float aKind;',
    'uniform float uAspect; uniform float uF; uniform float uCamZ; uniform float uPx; uniform float uTime; uniform float uShadowV;',
    'varying vec3 vCol; varying float vKind; varying float vTw;',
    'void main(){',
    '  float w = max(uCamZ - aPos.z, uCamZ * 0.35);',
    '  gl_Position = vec4(aPos.x * uF / uAspect, aPos.y * uF, 0.0, w);',
    '  if (aSize < 0.0015) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);',
    '  float tw = 0.62 + 0.38 * sin(uTime * (1.2 + aPhase * 2.8) + aPhase * 40.0);',
    '  vTw = tw; vKind = aKind; vCol = aCol * (0.72 + 0.28 * clamp((aPos.z + 0.7) / 1.4, 0.0, 1.0));',
    '  gl_PointSize = max(1.0, aSize * uPx / w * (0.8 + 0.2 * tw) * (1.0 + min(aKind, 1.0) * 1.6)) * (1.0 + uShadowV * 2.4); gl_PointSize = min(gl_PointSize, 48.0);',
    '  if (uShadowV > 0.5 && aKind > 0.5) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);',
    '}'
  ].join('\n');
  var FS = [
    'precision mediump float;',
    'varying vec3 vCol; varying float vKind; varying float vTw; uniform float uShadowF; uniform float uSolid;',
    'void main(){',
    '  vec2 uv = gl_PointCoord * 2.0 - 1.0;',
    '  float d = length(uv);',
    '  if (uShadowF > 0.0) { gl_FragColor = vec4(0.0, 0.0, 0.0, exp(-d * d * 3.2) * 0.05 * uShadowF * smoothstep(1.0, 0.6, d)); return; }',
    '  float a = exp(-d * d * 5.0) * 0.5 + smoothstep(0.38, 0.0, d) * 0.85;',
    '  if (vKind > 1.5) {',
    '    a = exp(-d * d * 3.4) * 0.5;',
    '  } else if (vKind > 0.5) {',
    '    vec2 q = abs(uv);',
    '    float star = exp(-q.x * 26.0) * exp(-q.y * 3.4) + exp(-q.y * 26.0) * exp(-q.x * 3.4);',
    '    a = (star * 1.3 + exp(-d * d * 16.0) * 0.9) * (0.25 + 0.75 * vTw * vTw);',
    '  }',
    '  a *= smoothstep(1.0, 0.7, d) * (0.7 + 0.3 * vTw);',
    // 实心模式（浅色背景上的圣诞树）：普通点不发光，是一颗颗实打实的小色块；星芒照旧发光
    '  float o = uSolid * (1.0 - step(0.5, vKind));',
    '  float ao = clamp(a * 1.5, 0.0, 1.0) * 0.9;',
    '  gl_FragColor = vec4(mix(vCol * a, vCol * ao, o), mix(a * 0.22, ao, o));',
    '}'
  ].join('\n');

  function compile(type, src) {
    var s = gl.createShader(type);
    gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) || 'shader');
    return s;
  }

  function setupGL() {
    gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false }) ||
         canvas.getContext('experimental-webgl');
    if (!gl) return false;
    prog = gl.createProgram();
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('link');
    gl.useProgram(prog);
    buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
    var names = ['aPos', 3, 0, 'aCol', 3, 3, 'aSize', 1, 6, 'aPhase', 1, 7, 'aKind', 1, 8];
    for (var i = 0; i < names.length; i += 3) {
      var l = gl.getAttribLocation(prog, names[i]);
      gl.enableVertexAttribArray(l);
      gl.vertexAttribPointer(l, names[i + 1], gl.FLOAT, false, STRIDE * 4, names[i + 2] * 4);
    }
    ['uAspect', 'uF', 'uCamZ', 'uPx', 'uTime', 'uShadowV', 'uShadowF', 'uSolid'].forEach(function (n) { loc[n] = gl.getUniformLocation(prog, n); });
    gl.disable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.clearColor(0, 0, 0, 0);
    return true;
  }

  // ---------- 树 ----------
  function buildTree() {
    var R = 0.64, Y0 = -0.92, HT = 1.95;
    for (var i = 0; i < N_MAIN; i++) {
      var u = Math.random(), h, r, a, x, y, z, c = [1, 0.85, 0.55], s = 0.02, k = 0, ground = 0;
      if (u < 0.52) {            // 螺旋灯带
        h = 1 - Math.sqrt(Math.random());
        a = Math.floor(Math.random() * 3) * 2.0944 + h * 5.2 * 6.2832 + gauss() * 0.22;
        r = (1 - h) * R * rand(0.9, 1.04) + 0.012;
        x = Math.cos(a) * r; z = Math.sin(a) * r; y = Y0 + h * HT + gauss() * 0.012;
        var m = Math.random();
        c = m < 0.5 ? [1, 0.82, 0.48] : (m < 0.85 ? [1, 0.93, 0.74] : [0.96, 0.7, 0.36]);
        s = rand(0.016, 0.03);
        if (Math.random() < 0.07) { k = 1; s = rand(0.03, 0.05); c = [1, 0.96, 0.84]; }
      } else if (u < 0.8) {      // 树身填充
        h = 1 - Math.sqrt(Math.random());
        a = Math.random() * 6.2832; r = (1 - h) * R * Math.sqrt(Math.random()) * 0.96;
        x = Math.cos(a) * r; z = Math.sin(a) * r; y = Y0 + h * HT;
        c = Math.random() < 0.45 ? [0.1, 0.42, 0.3] : [0.62, 0.44, 0.2];
        s = rand(0.012, 0.022);
      } else if (u < 0.855) {    // 挂饰
        h = 1 - Math.sqrt(Math.random()); h = Math.min(h, 0.9);
        a = Math.random() * 6.2832; r = (1 - h) * R * 1.02;
        x = Math.cos(a) * r; z = Math.sin(a) * r; y = Y0 + h * HT;
        var o = Math.random();
        c = o < 0.5 ? [1, 0.2, 0.3] : (o < 0.8 ? [1, 0.78, 0.82] : [0.82, 0.92, 1]);
        s = rand(0.04, 0.062);
      } else if (u < 0.868) {    // 树顶的星
        var rr = Math.abs(gauss()) * 0.06; a = Math.random() * 6.2832;
        x = Math.cos(a) * rr; z = Math.sin(a) * rr * 0.6; y = Y0 + HT + 0.06 + gauss() * 0.04;
        c = [1, 0.9, 0.66]; s = rand(0.014, 0.03);
        if (Math.random() < 0.12) { k = 1; s = rand(0.07, 0.12); x *= 0.2; y = Y0 + HT + 0.06; c = [1, 0.95, 0.8]; }
      } else {                   // 地上的一圈雪光
        a = Math.random() * 6.2832; r = R * Math.sqrt(rand(0.05, 3.2));
        x = Math.cos(a) * r; z = Math.sin(a) * r; y = Y0 - 0.03 + gauss() * 0.008;
        c = Math.random() < 0.6 ? [0.95, 0.96, 1] : [1, 0.86, 0.6];
        s = rand(0.01, 0.024); ground = 1;
        if (Math.random() < 0.08) { k = 1; s = rand(0.03, 0.05); }
      }
      treeX[i] = x; treeY[i] = y; treeZ[i] = z;
      treeC[i * 3] = c[0]; treeC[i * 3 + 1] = c[1]; treeC[i * 3 + 2] = c[2];
      treeS[i] = s; treeK[i] = k; treeGround[i] = ground;
    }
  }

  // 粉白色的树：一条发亮的螺旋丝带绕着往上，树身是细密的粉色光丝，顶上一颗心
  function buildPinkTree() {
    var R = 0.66, Y0 = -0.92, HT = 1.95;
    for (var i = 0; i < N_MAIN; i++) {
      var u = Math.random(), h, r, a, x, y, z, c, s, k = 0, ground = 0, m;
      if (u < 0.24) {            // 螺旋丝带
        h = 1 - Math.pow(Math.random(), 0.8);
        a = h * 4.6 * 6.2832 + gauss() * 0.05;
        r = (1 - h) * R * 1.04 + 0.02;
        x = Math.cos(a) * r; z = Math.sin(a) * r; y = Y0 + h * HT + gauss() * 0.03 * (1 - h * 0.6);
        m = Math.random();
        c = m < 0.6 ? [1, 0.9, 0.96] : [1, 0.72, 0.88];
        s = rand(0.026, 0.046);
        if (Math.random() < 0.06) { k = 1; s = rand(0.03, 0.05); c = [1, 0.97, 1]; }
      } else if (u < 0.86) {     // 树身：贴着圆锥表面的细密光丝
        h = 1 - Math.sqrt(Math.random());
        a = Math.random() * 6.2832; r = (1 - h) * R * Math.sqrt(rand(0.3, 1));
        x = Math.cos(a) * r; z = Math.sin(a) * r; y = Y0 + h * HT + gauss() * 0.01;
        m = Math.random();
        c = m < 0.5 ? [1, 0.42, 0.7] : (m < 0.82 ? [0.95, 0.5, 0.9] : [1, 0.8, 0.92]);
        s = rand(0.022, 0.04);
        if (Math.random() < 0.025) { k = 1; s = rand(0.025, 0.04); c = [1, 0.92, 0.98]; }
      } else if (u < 0.92) {     // 树顶的心
        var t = Math.random() * 6.2832, f = Math.sqrt(Math.random());
        var hx = 16 * Math.pow(Math.sin(t), 3), hy = 13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t);
        x = hx * 0.0062 * f; y = Y0 + HT + 0.1 + hy * 0.0062 * f; z = gauss() * 0.015;
        c = f > 0.8 ? [1, 0.82, 0.92] : [1, 0.55, 0.8]; s = rand(0.018, 0.034);
        if (Math.random() < 0.08) { k = 1; s = rand(0.03, 0.05); c = [1, 0.95, 0.98]; }
      } else {                   // 树底一圈光
        a = Math.random() * 6.2832; r = R * Math.sqrt(rand(0.1, 2.2));
        x = Math.cos(a) * r; z = Math.sin(a) * r; y = Y0 - 0.02 + gauss() * 0.01;
        c = Math.random() < 0.6 ? [1, 0.9, 0.96] : [1, 0.62, 0.82];
        s = rand(0.01, 0.022); ground = 1;
        if (Math.random() < 0.08) { k = 1; s = rand(0.03, 0.05); }
      }
      treeX[i] = x; treeY[i] = y; treeZ[i] = z;
      treeC[i * 3] = c[0]; treeC[i * 3 + 1] = c[1]; treeC[i * 3 + 2] = c[2];
      treeS[i] = s; treeK[i] = k; treeGround[i] = ground;
    }
  }

  // 圣诞树（浅色背景版）：深祖母绿的实心枝叶一层层往下垂，枝头压一层白雪，暖金色灯泡和细金链绕着，红色丝绒球和金球，顶上一颗实心金星
  function buildXmasTree() {
    // 香槟色的光之树：稀疏的暖白/香槟/浅金光点堆出锥形，一条亮白光带螺旋绕上去，几颗柔光大光斑，顶上一朵雪花，底下一圈淡光
    var R = 0.62, Y0 = -0.92, HT = 1.95, TURNS = 3.3;
    var CREAM = [1, 0.98, 0.95], CHAMP = [0.95, 0.91, 0.84], GOLD = [0.88, 0.84, 0.78], TAUPE = [0.74, 0.76, 0.8], WHITE = [1, 1, 1];   // 白霜色：跟抠出来的那棵霜树一个色
    for (var i = 0; i < N_MAIN; i++) {
      var u = Math.random(), h, r, a, x, y, z, c, s, k = 0, ground = 0, m;
      if (u < 0.42) {             // 树身：稀疏光点，越往外越多；颜色在奶白、香槟、浅金、一点灰棕（浅底上也看得出层次）
        h = 1 - Math.pow(Math.random(), 0.7);
        a = Math.random() * 6.2832; r = (1 - h) * R * Math.sqrt(rand(0.15, 1));
        x = Math.cos(a) * r; z = Math.sin(a) * r; y = Y0 + h * HT + gauss() * 0.02;
        m = Math.random(); c = m < 0.35 ? CREAM : (m < 0.65 ? CHAMP : (m < 0.85 ? GOLD : TAUPE));
        s = rand(0.012, 0.026);
      } else if (u < 0.68) {      // 螺旋光带：一条连续的亮线，从底下绕到顶
        h = Math.random(); a = h * TURNS * 6.2832;
        r = (1 - h) * R * 1.05 + 0.02;
        x = Math.cos(a) * r + gauss() * 0.006; z = Math.sin(a) * r + gauss() * 0.006; y = Y0 + h * HT + gauss() * 0.006;
        c = Math.random() < 0.8 ? WHITE : CREAM; s = rand(0.011, 0.017);
        if (Math.random() < 0.07) { k = 1; s = rand(0.03, 0.045); }
      } else if (u < 0.8) {       // 柔光大光斑（会闪）
        h = 1 - Math.pow(Math.random(), 0.8);
        a = Math.random() * 6.2832; r = (1 - h) * R * rand(0.5, 1.05);
        x = Math.cos(a) * r; z = Math.sin(a) * r; y = Y0 + h * HT;
        k = 1; c = Math.random() < 0.6 ? [1, 0.96, 0.86] : [1, 0.99, 0.95]; s = rand(0.04, 0.085);
      } else if (u < 0.9) {       // 四周飘着的细光尘，比树身宽一圈
        h = Math.random() * 0.85;
        a = Math.random() * 6.2832; r = (1 - h) * R * rand(0.9, 1.35);
        x = Math.cos(a) * r; z = Math.sin(a) * r; y = Y0 + h * HT + gauss() * 0.04;
        c = Math.random() < 0.5 ? CREAM : CHAMP; s = rand(0.007, 0.013);
      } else if (u < 0.96) {      // 顶上一朵雪花：六根主枝，每根两对小枝
        var arm = Math.floor(Math.random() * 6), ang = arm / 6 * 6.2832 + 1.5708, t = Math.random(), L = 0.13, px, py;
        if (Math.random() < 0.6) { px = Math.cos(ang) * L * t; py = Math.sin(ang) * L * t; }
        else { var at = Math.random() < 0.5 ? 0.45 : 0.72, sd = Math.random() < 0.5 ? -1 : 1, bl = L * (at < 0.5 ? 0.32 : 0.22) * Math.random(), ba = ang + sd * 0.75;
          px = Math.cos(ang) * L * at + Math.cos(ba) * bl; py = Math.sin(ang) * L * at + Math.sin(ba) * bl; }
        x = px; y = Y0 + HT + 0.1 + py; z = gauss() * 0.006;
        c = WHITE; s = rand(0.012, 0.018);
        if (Math.random() < 0.05) { k = 1; s = rand(0.07, 0.1); x = 0; y = Y0 + HT + 0.1; }
      } else {                    // 树下一圈淡淡的光
        a = Math.random() * 6.2832; r = R * 1.3 * Math.sqrt(Math.random());
        x = Math.cos(a) * r; z = Math.sin(a) * r; y = Y0 - 0.04 + gauss() * 0.008;
        c = Math.random() < 0.6 ? CHAMP : CREAM; s = rand(0.008, 0.016);
      }
      treeX[i] = x; treeY[i] = y; treeZ[i] = z;
      treeC[i * 3] = c[0]; treeC[i * 3 + 1] = c[1]; treeC[i * 3 + 2] = c[2];
      treeS[i] = s; treeK[i] = k; treeGround[i] = ground;
    }
  }

  function initParticles() {
    buildTree();
    for (var i = 0; i < N; i++) {
      var o = i * STRIDE;
      rnd[i] = Math.random();
      stiff[i] = rand(0.018, 0.055);
      data[o + 7] = rnd[i];
      if (i < N_MAIN) {
        // 从四散的位置飞来聚成树
        var a = Math.random() * 6.2832, r = rand(1.5, 3.5);
        data[o] = Math.cos(a) * r; data[o + 1] = rand(-2.5, 2.5); data[o + 2] = Math.sin(a) * r * 0.5;
        data[o + 3] = 1; data[o + 4] = 0.8; data[o + 5] = 0.5; data[o + 6] = 0;
      } else {
        resetSnow(i, true);
      }
    }
    buildFace();
    setTree(1, 0, 0);
  }

  function buildFace() {
    var n = 0;
    function put(lx, ly, s, c, k) {
      if (n >= N_FACE) return;
      var o = (FACE0 + n) * STRIDE;
      fLx[n] = lx; fLy[n] = ly; fS[n] = s;
      data[o] = 0; data[o + 1] = 9; data[o + 2] = 0;
      data[o + 3] = c[0]; data[o + 4] = c[1]; data[o + 5] = c[2]; data[o + 6] = 0; data[o + 8] = k;
      n++;
    }
    var ICE = [0.86, 0.94, 1], WHITE = [1, 1, 1], GOLD = [1, 0.9, 0.7], PINK = [1, 0.8, 0.86], i, u;
    for (var side = -1; side <= 1; side += 2) {
      for (i = 0; i < 26; i++) {      // 眉毛上的霜
        u = i / 25;
        put(side * (0.16 + u * 0.74), 0.31 + 0.1 * Math.sin(u * 3.14) - u * 0.05 + gauss() * 0.02, rand(0.035, 0.06), Math.random() < 0.6 ? WHITE : ICE, 0);
      }
      for (i = 0; i < 16; i++) {      // 睫毛根的一线白
        u = i / 15;
        put(side * (0.2 + u * 0.62), 0.1 + 0.05 * Math.sin(u * 3.14) + gauss() * 0.012, rand(0.028, 0.045), WHITE, 0);
      }
      for (i = 0; i < 3; i++) put(side * rand(0.84, 0.98), rand(0.02, 0.16), rand(0.1, 0.16), WHITE, 1);   // 眼尾的星
      for (i = 0; i < 22; i++) {      // 卧蚕下的碎闪
        u = Math.random();
        put(side * (0.18 + u * 0.72), -0.17 - 0.06 * Math.sin(u * 3.14) + gauss() * 0.03, rand(0.028, 0.05),
          [GOLD, WHITE, PINK][Math.floor(Math.random() * 3)], Math.random() < 0.15 ? 1 : 0);
      }
      for (i = 0; i < 30; i++) {      // 脸颊上的冰晶
        var big = Math.random() < 0.2;
        put(side * (0.78 + gauss() * 0.26), -0.62 + gauss() * 0.2, big ? rand(0.07, 0.11) : rand(0.03, 0.06), Math.random() < 0.7 ? ICE : WHITE, big ? 1 : 0);
      }
      for (i = 0; i < 12; i++) put(side * (1.04 + gauss() * 0.1), 0.1 + gauss() * 0.3, rand(0.03, 0.055), ICE, 0);   // 太阳穴
      for (i = 0; i < 3; i++) put(side * (0.74 + gauss() * 0.07), -0.58 + gauss() * 0.06, rand(0.7, 0.9), [0.17, 0.035, 0.07], 2);   // 冻红的腮
    }
  }

  function setFace(f) {
    if (!f) { FC.on = false; return; }
    if (!FC.on && FC.vis < 0.05) { FC.x = f.x; FC.y = f.y; FC.d = f.d; FC.ang = f.ang; }
    FC.on = true; FC.tx = f.x; FC.ty = f.y; FC.td = f.d; FC.tang = f.ang;
  }

  function halfW() { return CAM_Z / F * aspect; }
  function halfH() { return CAM_Z / F; }

  function resetSnow(i, anywhere) {
    var o = i * STRIDE, hw = halfW() * 1.25, hh = halfH() * 1.1;
    data[o] = rand(-hw, hw);
    data[o + 1] = anywhere ? rand(-hh, hh) : hh;
    data[o + 2] = rand(-1.6, 1.4);
    data[o + 3] = 0.92; data[o + 4] = 0.95; data[o + 5] = 1;
    data[o + 6] = rand(0.008, 0.026); data[o + 8] = 0;
    vx[i] = 0; vy[i] = -rand(0.1, 0.32); vz[i] = 0;
  }

  // ---------- 各种造型 ----------
  function setTree(scale, offX, offY) {
    for (var i = 0; i < N_MAIN; i++) {
      tx[i] = treeX[i]; ty[i] = treeY[i]; tz[i] = treeZ[i];
      tr[i] = treeC[i * 3]; tg[i] = treeC[i * 3 + 1]; tb[i] = treeC[i * 3 + 2];
      ts[i] = treeS[i]; data[i * STRIDE + 8] = treeK[i];
    }
    S.rotOn = true; S.scale = scale; S.offX = offX; S.offY = offY; S.wander = 0.006; S.shadow = 0;
  }

  var tcv = null;
  function sampleText(lines, fonts) {
    // 把字画到离屏画布上，取出有墨的像素点
    if (!tcv) { tcv = document.createElement('canvas'); tcv.width = 900; tcv.height = 520; }
    var c = tcv.getContext('2d'), w = tcv.width, h = tcv.height;
    c.clearRect(0, 0, w, h);
    c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle';
    var lh = h / lines.length;
    for (var l = 0; l < lines.length; l++) {
      var size = Math.min(lh * 0.74, 190);
      c.font = fonts[l].replace('SIZE', size + 'px');
      var mw = c.measureText(lines[l]).width;
      if (mw > w * 0.92) { size *= w * 0.92 / mw; c.font = fonts[l].replace('SIZE', size + 'px'); }
      c.fillText(lines[l], w / 2, lh * (l + 0.5));
      c.strokeStyle = '#fff'; c.lineJoin = 'round'; c.lineWidth = size * 0.012; c.strokeText(lines[l], w / 2, lh * (l + 0.5));
    }
    var img = c.getImageData(0, 0, w, h).data, pts = [], x, y;
    var minX = w, maxX = 0, minY = h, maxY = 0;
    for (y = 0; y < h; y += 2) {
      for (x = 0; x < w; x += 2) {
        if (img[(y * w + x) * 4 + 3] > 110) {
          pts.push(x, y);
          if (x < minX) minX = x; if (x > maxX) maxX = x;
          if (y < minY) minY = y; if (y > maxY) maxY = y;
        }
      }
    }
    return { pts: pts, minX: minX, maxX: maxX, minY: minY, maxY: maxY };
  }

  function setText(lines, opts) {
    opts = opts || {};
    var fonts = lines.map(function (t) {
      return /^[\x20-\x7e]+$/.test(t) ? '700 SIZE ' + SCRIPT_FONT : '700 SIZE ' + NAME_FONT;
    });
    var smp = sampleText(lines, fonts), n = smp.pts.length / 2;
    if (!n) return false;
    var bw = smp.maxX - smp.minX + 1, bh = smp.maxY - smp.minY + 1;
    var k = Math.min(halfW() * 2 * 0.86 / bw, (opts.maxH || 1.3) / bh);
    var cx = (smp.minX + smp.maxX) / 2, cy = (smp.minY + smp.maxY) / 2, oy = opts.y || 0.25, bold = opts.bold ? 1.55 : 1;
    for (var i = 0; i < N_MAIN; i++) {
      var o = i * STRIDE;
      if (rnd[i] < 0.86) {
        var p = Math.floor(Math.random() * n) * 2;
        tx[i] = (smp.pts[p] - cx + rand(-1, 1)) * k;
        ty[i] = -(smp.pts[p + 1] - cy + rand(-1, 1)) * k + oy;
        tz[i] = gauss() * 0.02;
        var m = Math.random();
        if (m < 0.6) { tr[i] = 1; tg[i] = 0.84; tb[i] = 0.5; }
        else if (m < 0.9) { tr[i] = 1; tg[i] = 0.95; tb[i] = 0.8; }
        else { tr[i] = 0.95; tg[i] = 0.68; tb[i] = 0.34; }
        ts[i] = rand(0.008, 0.016) * bold; data[o + 8] = 0;
        if (Math.random() < 0.025) { data[o + 8] = 1; ts[i] = rand(0.028, 0.05); tr[i] = 1; tg[i] = 0.97; tb[i] = 0.88; }
      } else {
        // 留一小部分在周围当浮动的金粉
        tx[i] = rand(-1, 1) * halfW() * 1.1; ty[i] = rand(-1.5, 1.7); tz[i] = rand(-1.2, 0.8);
        tr[i] = 1; tg[i] = 0.86; tb[i] = 0.58; ts[i] = rand(0.008, 0.02);
        data[o + 8] = Math.random() < 0.12 ? 1 : 0;
        if (data[o + 8]) ts[i] = rand(0.02, 0.04);
      }
    }
    S.rotOn = false; S.scale = 1; S.offX = 0; S.offY = 0; S.wander = 0.004; S.shadow = opts.shadow ? 1 : 0;
    return true;
  }

  // 让粒子聚成任意一组点（手写的笔迹）。pts: [x0, y0, x1, y1, …] 世界坐标
  function setPoints(pts, opts) {
    opts = opts || {};
    var n = pts.length / 2, bold = opts.bold ? 1.5 : 1, jit = opts.jitter || 0.012;
    if (!n) return false;
    for (var i = 0; i < N_MAIN; i++) {
      var o = i * STRIDE;
      if (rnd[i] < 0.9) {
        var p = Math.floor(Math.random() * n) * 2;
        tx[i] = pts[p] + gauss() * jit; ty[i] = pts[p + 1] + gauss() * jit; tz[i] = gauss() * 0.02;
        var m = Math.random();
        if (m < 0.55) { tr[i] = 1; tg[i] = 0.86; tb[i] = 0.56; } else { tr[i] = 1; tg[i] = 0.96; tb[i] = 0.84; }
        ts[i] = rand(0.008, 0.016) * bold; data[o + 8] = 0;
        if (Math.random() < 0.03) { data[o + 8] = 1; ts[i] = rand(0.028, 0.05); tr[i] = 1; tg[i] = 0.98; tb[i] = 0.9; }
      } else {
        tx[i] = rand(-1, 1) * halfW() * 1.1; ty[i] = rand(-1.5, 1.7); tz[i] = rand(-1.2, 0.8);
        tr[i] = 1; tg[i] = 0.86; tb[i] = 0.58; ts[i] = rand(0.008, 0.018);
        data[o + 8] = Math.random() < 0.12 ? 1 : 0;
        if (data[o + 8]) ts[i] = rand(0.02, 0.04);
      }
    }
    S.rotOn = false; S.scale = 1; S.offX = 0; S.offY = 0; S.wander = 0.003; S.shadow = opts.shadow ? 1 : 0;
    return true;
  }

  function setDust() {
    // 镜头前的金粉：中间留空给脸，往四周堆
    var hw = halfW(), hh = halfH();
    for (var i = 0; i < N_MAIN; i++) {
      var o = i * STRIDE, x, y, tries = 0;
      do { x = rand(-1.1, 1.1); y = rand(-1.1, 1.1); tries++; }
      while (tries < 8 && (x * x + (y - 0.1) * (y - 0.1) * 0.7) < 0.7);
      tx[i] = x * hw; ty[i] = y * hh; tz[i] = rand(-1.5, 1.2);
      var m = Math.random();
      if (m < 0.55) { tr[i] = 1; tg[i] = 0.86; tb[i] = 0.56; } else { tr[i] = 1; tg[i] = 0.97; tb[i] = 0.95; }
      ts[i] = rnd[i] < 0.2 ? rand(0.008, 0.022) : 0;
      data[o + 8] = Math.random() < 0.2 ? 1 : 0;
      if (data[o + 8] && ts[i] > 0) ts[i] = rand(0.024, 0.048);
    }
    S.rotOn = false; S.scale = 1; S.offX = 0; S.offY = 0; S.wander = 0.03; S.shadow = 0;
  }

  function setGlobe(g, withTree) {
    // g: {cx, cy, R} 世界坐标。球里放一棵小树，或者只留底部的雪堆和金粉（有照片时）
    S.globe = g;
    var sc = g.R * 0.6;
    for (var i = 0; i < N_MAIN; i++) {
      var o = i * STRIDE;
      if (withTree && !treeGround[i]) {
        tx[i] = treeX[i]; ty[i] = treeY[i] - 0.01; tz[i] = treeZ[i];
        tr[i] = treeC[i * 3]; tg[i] = treeC[i * 3 + 1]; tb[i] = treeC[i * 3 + 2];
        ts[i] = treeS[i] * 0.9; data[o + 8] = treeK[i];
        continue;
      }
      // 局部坐标（之后统一乘 sc、加偏移）
      var R = 1 / 0.6, a, r, x, y;
      if (rnd[i] < (withTree ? 1 : 0.14)) {         // 雪堆：球底的一个弓形（有照片时压低、变少，不挡人）
        do { x = rand(-0.82, 0.82) * R; y = -rand(withTree ? 0.5 : 0.6, 0.86) * R; } while (x * x + y * y > R * R * 0.86);
        y += gauss() * 0.03;
        tx[i] = x; ty[i] = y; tz[i] = gauss() * 0.1;
        tr[i] = 0.96; tg[i] = 0.97; tb[i] = 1; ts[i] = rand(0.016, 0.034); data[o + 8] = Math.random() < 0.05 ? 1 : 0;
      } else if (rnd[i] < 0.18) {                    // 贴着玻璃边的一点金粉，脸的位置留空
        a = Math.random() * 6.2832; r = rand(0.68, 0.9) * R;
        tx[i] = Math.cos(a) * r; ty[i] = Math.sin(a) * r; tz[i] = gauss() * 0.1;
        tr[i] = 1; tg[i] = 0.88; tb[i] = 0.6; ts[i] = rand(0.01, 0.022);
        data[o + 8] = Math.random() < 0.25 ? 1 : 0; if (data[o + 8]) ts[i] = rand(0.03, 0.06);
      } else {
        tx[i] = rand(-0.5, 0.5) * R; ty[i] = -0.8 * R; tz[i] = 0; ts[i] = 0;
      }
    }
    S.rotOn = true; S.scale = sc; S.offX = g.cx; S.offY = g.cy; S.wander = 0.004; S.shadow = 0;
    // 雪关进球里
    S.snow = 'globe'; S.energy = 1.2;
    for (var j = N_MAIN; j < FACE0; j++) {
      var q = j * STRIDE, aa = Math.random() * 6.2832, rr2 = Math.sqrt(Math.random()) * g.R * 0.9;
      data[q] = g.cx + Math.cos(aa) * rr2; data[q + 1] = g.cy + Math.sin(aa) * rr2; data[q + 2] = 0;
      data[q + 6] = (!withTree && rnd[j] < 0.55) ? 0 : rand(0.012, 0.028) * Math.max(0.6, g.R);
      vx[j] = 0; vy[j] = 0;
    }
  }

  // 炸开：粒子散成一片悬浮的金粉，慢慢飘
  function setScatter() {
    var hw = halfW(), hh = halfH();
    for (var i = 0; i < N_MAIN; i++) {
      var o = i * STRIDE;
      tx[i] = rand(-1.05, 1.05) * hw; ty[i] = rand(-1, 1) * hh; tz[i] = rand(-1.6, 1.2);
      var m = Math.random();
      if (m < 0.5) { tr[i] = 1; tg[i] = 0.84; tb[i] = 0.52; } else if (m < 0.85) { tr[i] = 1; tg[i] = 0.96; tb[i] = 0.88; } else { tr[i] = 1; tg[i] = 0.42; tb[i] = 0.42; }
      ts[i] = rnd[i] < 0.55 ? rand(0.008, 0.02) : 0;
      data[o + 8] = Math.random() < 0.07 ? 1 : 0;
      if (data[o + 8] && ts[i] > 0) ts[i] = rand(0.03, 0.06);
    }
    S.rotOn = false; S.scale = 1; S.offX = 0; S.offY = 0; S.wander = 0.05; S.shadow = 0;
  }

  // 主粒子全部收起来（只留天上的雪）
  function setNone() {
    for (var i = 0; i < N_MAIN; i++) ts[i] = 0;
    S.rotOn = false; S.shadow = 0; S.wander = 0.004;
  }

  function setSky() {
    S.snow = 'sky'; S.globe = null;
    for (var j = N_MAIN; j < FACE0; j++) resetSnow(j, true);
  }

  function burst(power) {
    // 吹散：整体往上、往外飞
    power = power || 1;
    for (var i = 0; i < N_MAIN; i++) {
      var o = i * STRIDE, a = Math.random() * 6.2832, sp = rand(0.01, 0.07) * power;
      vx[i] += Math.cos(a) * sp + data[o] * 0.012 * power;
      vy[i] += Math.sin(a) * sp * 0.7 + rand(0.01, 0.05) * power;
      vz[i] += rand(-0.03, 0.05) * power;
    }
    S.freeT = 1.25;
  }

  function gust(dx) {
    // 挥手带起的一阵风
    for (var i = 0; i < mainCount; i++) vx[i] += dx * (0.05 + rnd[i] * 0.12);
  }

  // 把所有粒子变成满屏的雪，再一口气吹散（之后它们会聚成新的字）
  function snowBurst(power) {
    var hw = halfW() * 1.1, hh = halfH() * 1.05;
    for (var i = 0; i < N_MAIN; i++) {
      var o = i * STRIDE;
      data[o] = rand(-hw, hw); data[o + 1] = rand(-hh, hh); data[o + 2] = rand(-0.6, 0.6);
      data[o + 3] = 1; data[o + 4] = 1; data[o + 5] = 1; data[o + 6] = rand(0.012, 0.03);
      vx[i] = 0; vy[i] = 0; vz[i] = 0;
    }
    burst(power);
  }

  function shake(e, dir) {
    S.energy = Math.min(3, S.energy + e);
    if (dir) S.swirl = dir > 0 ? 1 : -1;
  }

  // ---------- 每帧 ----------
  function step(dt, t) {
    var s60 = Math.min(dt * 60, 2.5), i, o;
    S.shadowAmt += (S.shadow - S.shadowAmt) * (1 - Math.pow(0.95, s60));
    S.spin += (S.baseSpin - S.spin) * 0.02 * s60;
    S.angle += S.spin * dt;
    var lerp = 1 - Math.pow(0.9, s60);
    S.curScale += (S.scale - S.curScale) * lerp;
    S.curOffX += (S.offX - S.curOffX) * lerp;
    S.curOffY += (S.offY - S.curOffY) * lerp;
    var c = S.rotOn ? Math.cos(S.angle) : 1, sn = S.rotOn ? Math.sin(S.angle) : 0;
    var free = S.freeT > 0; if (free) S.freeT -= dt;
    var damp = Math.pow(free ? 0.965 : 0.84, s60), cl = 1 - Math.pow(0.93, s60);
    var sc = S.curScale, szk = Math.max(sc, 0.4), wd = S.wander;

    for (i = 0; i < mainCount; i++) {
      o = i * STRIDE;
      var ph = rnd[i] * 50;
      var X = (tx[i] * c + tz[i] * sn) * sc + S.curOffX + Math.sin(t * 0.7 + ph) * wd;
      var Y = ty[i] * sc + S.curOffY + Math.cos(t * 0.6 + ph * 1.3) * wd;
      var Z = (-tx[i] * sn + tz[i] * c) * sc;
      if (free) {
        vx[i] += Math.sin(t * 2 + ph) * 0.0006 * s60;
        vy[i] += 0.0005 * s60;
      } else {
        var k = stiff[i] * s60;
        vx[i] += (X - data[o]) * k; vy[i] += (Y - data[o + 1]) * k; vz[i] += (Z - data[o + 2]) * k;
      }
      vx[i] *= damp; vy[i] *= damp; vz[i] *= damp;
      data[o] += vx[i] * s60; data[o + 1] += vy[i] * s60; data[o + 2] += vz[i] * s60;
      if (data[o + 2] > CAM_Z * 0.6) { data[o + 2] = CAM_Z * 0.6; if (vz[i] > 0) vz[i] = -vz[i] * 0.3; }
      data[o + 3] += (tr[i] - data[o + 3]) * cl;
      data[o + 4] += (tg[i] - data[o + 4]) * cl;
      data[o + 5] += (tb[i] - data[o + 5]) * cl;
      data[o + 6] += (ts[i] * szk - data[o + 6]) * cl;
    }

    // 冰晶妆跟着脸走
    var fl = 1 - Math.pow(0.55, s60);
    FC.x += (FC.tx - FC.x) * fl; FC.y += (FC.ty - FC.y) * fl; FC.d += (FC.td - FC.d) * fl; FC.ang += (FC.tang - FC.ang) * fl;
    FC.vis += ((FC.on ? 1 : 0) - FC.vis) * (1 - Math.pow(0.85, s60));
    if (FC.vis > 0.01) {
      var fc = Math.cos(FC.ang), fs = Math.sin(FC.ang);
      for (i = 0; i < N_FACE; i++) {
        o = (FACE0 + i) * STRIDE;
        data[o] = FC.x + (fLx[i] * fc - fLy[i] * fs) * FC.d;
        data[o + 1] = FC.y + (fLx[i] * fs + fLy[i] * fc) * FC.d;
        data[o + 6] = fS[i] * FC.d * FC.vis;
      }
    }

    if (S.snow === 'sky') {
      var hh = halfH() * 1.1, hw2 = halfW() * 1.25;
      S.energy *= Math.pow(0.985, s60);
      for (i = N_MAIN; i < N_MAIN + snowCount; i++) {
        o = i * STRIDE;
        data[o] += (Math.sin(t * 0.9 + rnd[i] * 30) * 0.0016 * (1 + S.energy * 3) + S.swirl * S.energy * 0.004) * s60;
        data[o + 1] += vy[i] * dt * (1 + S.energy * 5);
        if (data[o + 1] < -hh) resetSnow(i, false);
        if (data[o] > hw2) data[o] -= hw2 * 2; else if (data[o] < -hw2) data[o] += hw2 * 2;
      }
    } else if (S.globe) {
      var g = S.globe, Rb = g.R * 0.9, E = S.energy;
      S.energy *= Math.pow(0.985, s60);
      for (i = N_MAIN; i < N_MAIN + snowCount; i++) {
        o = i * STRIDE;
        var dx = data[o] - g.cx, dy = data[o + 1] - g.cy, ph2 = rnd[i] * 40;
        vx[i] += (-dy * S.swirl * E * 1.6 + Math.sin(t * 1.7 + ph2) * (0.06 + E * 0.5) * g.R) * dt;
        vy[i] += (dx * S.swirl * E * 1.6 - (0.35 + rnd[i] * 0.3) * g.R + Math.cos(t * 1.3 + ph2) * E * 0.5 * g.R) * dt;
        var dmp = Math.pow(0.96, s60); vx[i] *= dmp; vy[i] *= dmp;
        data[o] += vx[i] * dt; data[o + 1] += vy[i] * dt;
        dx = data[o] - g.cx; dy = data[o + 1] - g.cy;
        var d = Math.sqrt(dx * dx + dy * dy);
        if (d > Rb) {
          if (dy < -Rb * 0.55 && E < 0.5) {
            // 落到底了，从上面再飘一片下来
            var nx = rand(-0.7, 0.7) * Rb;
            data[o] = g.cx + nx; data[o + 1] = g.cy + Math.sqrt(Rb * Rb - nx * nx) * rand(0.6, 0.98);
            vx[i] = 0; vy[i] = 0;
          } else {
            data[o] = g.cx + dx / d * Rb; data[o + 1] = g.cy + dy / d * Rb;
            var vn = (vx[i] * dx + vy[i] * dy) / d;
            if (vn > 0) { vx[i] -= vn * dx / d * 1.4; vy[i] -= vn * dy / d * 1.4; }
          }
        }
      }
    }
  }

  var solidV = 0;
  function render(t) {
    if (!gl || lost) return;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
    gl.uniform1f(loc.uAspect, aspect);
    gl.uniform1f(loc.uF, F);
    gl.uniform1f(loc.uCamZ, CAM_Z);
    gl.uniform1f(loc.uPx, canvas.height * F / 2);
    gl.uniform1f(loc.uTime, t);
    if (S.shadowAmt > 0.02) {
      // 先给字垫一层贴着笔画的暗影，只压暗字周围一点点，比整块黑底干净
      gl.blendFuncSeparate(gl.ZERO, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform1f(loc.uShadowV, 1); gl.uniform1f(loc.uShadowF, S.shadowAmt);
      gl.drawArrays(gl.POINTS, 0, mainCount);
      gl.drawArrays(gl.POINTS, N_MAIN, snowCount);   // 白雪地上，落雪也要垫影子才看得见
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    }
    gl.uniform1f(loc.uShadowV, 0); gl.uniform1f(loc.uShadowF, 0);
    solidV += (S.solid - solidV) * 0.06;
    gl.uniform1f(loc.uSolid, solidV);
    gl.drawArrays(gl.POINTS, 0, mainCount);
    gl.uniform1f(loc.uSolid, 0);
    gl.drawArrays(gl.POINTS, N_MAIN, snowCount);
    if (FC.vis > 0.01) gl.drawArrays(gl.POINTS, FACE0, N_FACE);
  }

  // 只画冰晶妆（拍照时把妆印到照片上用）
  function renderFaceOnly(t) {
    if (!gl || lost) return false;
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (FC.vis <= 0.01) return false;
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, data);
    gl.uniform1f(loc.uAspect, aspect); gl.uniform1f(loc.uF, F); gl.uniform1f(loc.uCamZ, CAM_Z);
    gl.uniform1f(loc.uPx, canvas.height * F / 2); gl.uniform1f(loc.uTime, t); gl.uniform1f(loc.uSolid, 0);
    gl.drawArrays(gl.POINTS, FACE0, N_FACE);
    return true;
  }

  function resize() {
    W = canvas.clientWidth || window.innerWidth; H = canvas.clientHeight || window.innerHeight;
    dpr = Math.min(window.devicePixelRatio || 1, dprCap);
    // 像素预算：约 200 万以内
    var px = W * H * dpr * dpr;
    if (px > 2000000) dpr *= Math.sqrt(2000000 / px);
    canvas.width = Math.max(1, Math.round(W * dpr)); canvas.height = Math.max(1, Math.round(H * dpr));
    aspect = W / H;
  }

  // 持续掉帧时逐级降档：先降分辨率，再减粒子
  var slow = 0, tier = 0;
  function watch(dt) {
    if (dt > 0.042) slow++; else if (slow > 0) slow -= 0.5;
    if (slow > 70 && tier < 3) {
      tier++; slow = 0;
      if (tier === 1) { dprCap = 1; resize(); }
      else if (tier === 2) { mainCount = Math.round(N_MAIN * 0.62); snowCount = Math.round(N_SNOW * 0.6); }
      else { mainCount = Math.round(N_MAIN * 0.4); snowCount = Math.round(N_SNOW * 0.4); }
    }
  }

  XG.P = {
    init: function (cv) {
      canvas = cv;
      try { if (!setupGL()) return false; } catch (e) { return false; }
      resize();
      initParticles();
      canvas.addEventListener('webglcontextlost', function (e) { e.preventDefault(); lost = true; if (XG.P.onLost) XG.P.onLost(); });
      canvas.addEventListener('webglcontextrestored', function () {
        try { if (setupGL()) { lost = false; if (XG.P.onRestored) XG.P.onRestored(); } } catch (e) { /* 保持兜底提示 */ }
      });
      return true;
    },
    resize: resize,
    frame: function (dt, t) { if (lost) return; watch(dt); step(dt, t); render(t); },
    render: render, renderFaceOnly: renderFaceOnly, setFace: setFace,
    world: function () { return { halfW: halfW(), halfH: halfH() }; },
    setTree: setTree,
    pinkTree: buildPinkTree, setText: setText, setPoints: setPoints, setDust: setDust, setGlobe: setGlobe, setSky: setSky, setNone: setNone, setScatter: setScatter,
    setShadow: function (v) { S.shadow = v; },
    setSolid: function (v) { S.solid = v; },
    moveTo: function (x, y) { S.offX = x; S.offY = y; },
    snowOff: function () { snowCount = 0; },
    snowOn: function (n) { if (snowCount > 0) return; snowCount = Math.min(n, N_SNOW); S.snow = 'sky'; S.globe = null; for (var j = N_MAIN; j < N_MAIN + snowCount; j++) resetSnow(j, true); },
    xmasTree: buildXmasTree,
    // 所有主粒子瞬移到一点（从掌心炸出来用）
    spawnAt: function (x, y) {
      for (var i = 0; i < N_MAIN; i++) { var o = i * STRIDE; data[o] = x + gauss() * 0.03; data[o + 1] = y + gauss() * 0.03; data[o + 2] = gauss() * 0.03; vx[i] = vy[i] = vz[i] = 0; }
    },
    explodeFrom: function (power) {
      for (var i = 0; i < N_MAIN; i++) { var a = Math.random() * 6.2832, b = Math.acos(rand(-1, 1)), sp = rand(0.02, 0.16) * power;
        vx[i] = Math.sin(b) * Math.cos(a) * sp; vy[i] = Math.sin(b) * Math.sin(a) * sp; vz[i] = Math.cos(b) * sp; }
      S.freeT = 0.5;
    },
    treeUp: function () { return S.rotOn; },
    burst: burst, snowBurst: snowBurst, shake: shake, gust: gust,
    addSpin: function (v) { S.spin = Math.max(-6, Math.min(6, S.spin + v)); },
    // 世界坐标 1 个单位在 z=0 处对应多少 CSS 像素
    pxPerUnit: function () { return (H / 2) * F / CAM_Z; },
    size: function () { return { W: W, H: H }; },
    canvas: function () { return canvas; }
  };
})();
