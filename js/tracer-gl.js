// WebGL2 driver for the GLSL path tracer: scene upload, fluence estimates, progressive view.
import { VERT, SENSOR, CAMERA, DISPLAY } from './shaders.js';
import { NB, CMF } from './spectra.js';
import { sunVisible } from './tracer-cpu.js';
import { glassAngular } from './sky.js';

const N = 128; // sensor batch: N*N paths per draw

function compile(gl, vs, fs) {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
  const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const info = gl.getActiveUniform(p, i); const nm = info.name.replace(/\[0\]$/, ''); u[nm] = gl.getUniformLocation(p, info.name); }
  return { p, u };
}
const v3 = a => [a.slice(0, 4), a.slice(4, 8), a.slice(8, 12)].flat();

function floatTex(gl, w, h) {
  const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, w, h, 0, gl.RGBA, gl.FLOAT, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  return t;
}

export class GLTracer {
  constructor(canvas) {
    const gl = canvas.getContext('webgl2', { antialias: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL2 tidak tersedia');
    if (!gl.getExtension('EXT_color_buffer_float')) throw new Error('EXT_color_buffer_float tidak tersedia');
    this.gl = gl; this.canvas = canvas;
    this.sensor = compile(gl, VERT, SENSOR);
    this.cam = compile(gl, VERT, CAMERA);
    this.disp = compile(gl, VERT, DISPLAY);
    this.vao = gl.createVertexArray();
    // sensor targets
    this.sTex = [0, 1, 2].map(() => floatTex(gl, N, N));
    this.sFb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, this.sFb);
    this.sTex.forEach((t, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + i, gl.TEXTURE_2D, t, 0));
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2]);
    this.buf = new Float32Array(N * N * 4);
    this.frame = 1; this.acc = null; this.accN = 0;
    this.renderer = gl.getParameter(gl.RENDERER);
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    if (dbg) this.renderer = gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL);
  }

  // Static scene (geometry, materials, lamps).
  setScene(sc) {
    this.sc = sc;
    const mats = [sc.wallR, sc.ceilR, sc.floorR, sc.lumR]; const idx = R => { let i = mats.indexOf(R); if (i < 0) { mats.push(R); i = mats.length - 1; } return i; };
    const bmin = [], bmax = [];
    for (const b of sc.boxes.slice(0, 12)) { bmin.push(...b.min, idx(b.R)); bmax.push(...b.max, 0); }
    const cyl = [], cylY = [];
    for (const c of sc.cylinders.slice(0, 2)) { cyl.push(c.x, c.z, c.r, idx(c.R)); cylY.push(c.y0, c.y1, 0, 0); }
    const lum = []; for (const L of sc.lums.slice(0, 6)) lum.push(L.x0, L.x1, L.z0, L.z1);
    const matArr = mats.slice(0, 16).flatMap(v3);
    const gl = this.gl;
    for (const pr of [this.sensor, this.cam]) {
      gl.useProgram(pr.p); const u = pr.u;
      gl.uniform3f(u.uRoom, sc.W, sc.H, sc.D);
      gl.uniform4f(u.uWin, sc.win.x0, sc.win.x1, sc.win.y0, sc.win.y1);
      gl.uniform4fv(u.uMat, matArr);
      gl.uniform1i(u.uNBox, bmin.length / 4); if (bmin.length) { gl.uniform4fv(u.uBoxMin, bmin); gl.uniform4fv(u.uBoxMax, bmax); }
      gl.uniform1i(u.uNCyl, cyl.length / 4); if (cyl.length) { gl.uniform4fv(u.uCyl, cyl); gl.uniform4fv(u.uCylY, cylY); }
      gl.uniform1i(u.uNLum, lum.length / 4); if (lum.length) gl.uniform4fv(u.uLum, lum);
      gl.uniform1f(u.uLumY, sc.H); gl.uniform1f(u.uLumArea, sc.lums[0] ? sc.lums[0].area : 0);
      gl.uniform4fv(u.uLe, v3(sc.lums[0] ? sc.lums[0].Le : new Array(NB).fill(0)));
      const t = sc.test || {};
      gl.uniform1f(u.uWallEmit, t.wallEmit || 0); gl.uniform1f(u.uAlbedo, t.albedo != null ? t.albedo : -1);
      gl.uniform1i(u.uMaxDepth, Math.min(64, sc.maxDepth || 8));
    }
    this.resetView();
  }

  // Outside light state (null = dark) and lamp dimming factor.
  setLight(day, lumScale) {
    this.day = day; this.lumScale = lumScale;
    const gl = this.gl, Z = new Array(NB).fill(0);
    const mode = !day || !day.up || (this.sc.test && this.sc.test.blackWindow) ? 0 : (day.curtainTau > 0 ? 2 : 1);
    for (const pr of [this.sensor, this.cam]) {
      gl.useProgram(pr.p); const u = pr.u;
      gl.uniform1i(u.uDay, mode); gl.uniform1f(u.uLumScale, lumScale);
      gl.uniform3fv(u.uSunDir, day ? day.sunDir : [0, 1, 0]); gl.uniform1f(u.uNorm, day ? day.norm : 1);
      gl.uniform4fv(u.uDni, v3(day ? day.dni : Z)); gl.uniform4fv(u.uDhi, v3(day ? day.dhi : Z));
      gl.uniform4fv(u.uGround, v3(day ? day.groundL : Z)); gl.uniform4fv(u.uGlass, v3(day ? day.glassT : Z));
      gl.uniform4fv(u.uCurt, v3(day ? day.curtainL : Z));
    }
    this.resetView();
  }

  // Fluence rate (W/m^2 per band) at pos from `batches` x N*N paths.
  fluence(pos, batches = 1) {
    const gl = this.gl, pr = this.sensor, E = new Float64Array(NB);
    gl.useProgram(pr.p); gl.uniform3fv(pr.u.uPos, pos);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.sFb); gl.viewport(0, 0, N, N); gl.bindVertexArray(this.vao);
    for (let k = 0; k < batches; k++) {
      gl.uniform1ui(pr.u.uFrame, this.frame++);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      for (let a = 0; a < 3; a++) {
        gl.readBuffer(gl.COLOR_ATTACHMENT0 + a);
        gl.readPixels(0, 0, N, N, gl.RGBA, gl.FLOAT, this.buf);
        const b = this.buf; let s0 = 0, s1 = 0, s2 = 0, s3 = 0;
        for (let i = 0; i < b.length; i += 4) { s0 += b[i]; s1 += b[i + 1]; s2 += b[i + 2]; s3 += b[i + 3]; }
        E[a * 4] += s0; E[a * 4 + 1] += s1; E[a * 4 + 2] += s2; E[a * 4 + 3] += s3;
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    const out = Array.from(E, v => v / (batches * N * N));
    const d = this.day;
    if (d && d.up && d.curtainTau === 0 && !(this.sc.test && this.sc.test.blackWindow) && sunVisible(this.sc, pos, d.sunDir)) {
      const g = glassAngular(-d.sunDir[2]);
      for (let b = 0; b < NB; b++) out[b] += d.dni[b] * d.glassT[b] * g;
    }
    return out;
  }
  get pathsPerBatch() { return N * N; }

  // --- progressive camera view ---
  resetView() { this.accN = 0; this.accDirty = true; }
  setCamera(eye, yaw, pitch, fov = 0.75) {
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const f = [sy * cp, sp, -cy * cp]; // forward
    const r = [cy, 0, sy]; const up = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
    this.camM = [...r, ...up, -f[0], -f[1], -f[2]]; this.eye = eye; this.fov = fov; this.resetView();
  }
  ensureAcc() {
    const gl = this.gl, w = this.canvas.width, h = this.canvas.height;
    if (this.acc && this.acc.w === w && this.acc.h === h) return;
    const mk = () => { const t = floatTex(gl, w, h); const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return { t, fb }; };
    this.acc = { w, h, a: mk(), b: mk() }; this.accN = 0; this.accDirty = true;
  }
  renderView(samples = 1) {
    const gl = this.gl; this.ensureAcc(); const A = this.acc;
    if (this.accDirty) { for (const x of [A.a, A.b]) { gl.bindFramebuffer(gl.FRAMEBUFFER, x.fb); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); } this.accDirty = false; }
    const pr = this.cam; gl.useProgram(pr.p); const u = pr.u;
    gl.uniform3fv(u.uEye, this.eye); gl.uniformMatrix3fv(u.uCam, false, this.camM); gl.uniform1f(u.uFov, Math.tan(this.fov / 2));
    gl.uniform2f(u.uRes, A.w, A.h); gl.uniform4fv(u.uCx, v3(CMF.x)); gl.uniform4fv(u.uCy, v3(CMF.y)); gl.uniform4fv(u.uCz, v3(CMF.z));
    gl.uniform1i(u.uPrev, 0); gl.viewport(0, 0, A.w, A.h); gl.bindVertexArray(this.vao);
    for (let s = 0; s < samples; s++) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, A.b.fb); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, A.a.t);
      gl.uniform1ui(u.uFrame, this.frame++); gl.drawArrays(gl.TRIANGLES, 0, 3);
      const t = A.a; A.a = A.b; A.b = t; this.accN++;
    }
  }
  display({ exposure = 1 / 300, view = 0, uvMax = 0.05, marks = [[0, -9, 0], [0, -9, 0]] } = {}) {
    const gl = this.gl, A = this.acc, pr = this.disp, u = pr.u; if (!A) return;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, A.w, A.h); gl.useProgram(pr.p);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, A.a.t); gl.uniform1i(u.uAcc, 0);
    gl.uniform1f(u.uN, this.accN); gl.uniform1f(u.uExp, exposure); gl.uniform1i(u.uView, view); gl.uniform1f(u.uUvMax, uvMax);
    gl.uniform3fv(u.uEye, this.eye); gl.uniformMatrix3fv(u.uCam, false, this.camM); gl.uniform1f(u.uFov, Math.tan(this.fov / 2));
    gl.uniform2f(u.uRes, A.w, A.h); gl.uniform3fv(u.uMark, marks.flat());
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  finish() { const b = new Float32Array(4); const gl = this.gl; gl.bindFramebuffer(gl.FRAMEBUFFER, this.sFb); gl.readBuffer(gl.COLOR_ATTACHMENT0); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, b); gl.bindFramebuffer(gl.FRAMEBUFFER, null); }
}
