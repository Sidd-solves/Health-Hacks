"use client";

import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { ShaderPass } from "three/addons/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { COLOR } from "../chapters";
import { W, band, clamp, lerp, smooth } from "../state";
import * as SH from "./shaders";
import { CARDS, cardTexture, glowTexture, reportTexture, textPoints } from "./textures";

/** Where each chapter lives along the one long journey down −z. */
const Z = { tunnelStart: -8, tunnelEnd: -250, gap: -275, path0: -288, pathStep: 7.2, C: -360 };
const C = new THREE.Vector3(0, 0, Z.C);
const RING_R = 4.1;
const CIRCLE_R = 6.9;

const col = (h: string) => new THREE.Color(h);
const ICE = col(COLOR.ice);

export default function Engine() {
  const host = useRef<HTMLDivElement>(null);
  // No WebGL (disabled, blocked, old GPU): the story still renders over a static backdrop.
  const [fallback, setFallback] = useState(false);

  useEffect(() => {
    const el = host.current!;
    const giveUp = () => {
      W.ready = true;
      setFallback(true);
    };
    const hasGL = (() => {
      if (/[?&]nogl=1\b/.test(window.location.search)) return false; // test switch: behave as if WebGL is missing
      try {
        const c = document.createElement("canvas");
        return Boolean(c.getContext("webgl2") || c.getContext("webgl"));
      } catch {
        return false;
      }
    })();
    if (!hasGL) return giveUp();
    const mobile = window.innerWidth < 768;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const motion = calm ? 0.35 : 1;

    // ---------------- renderer + composer ----------------
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
    } catch {
      return giveUp();
    }
    const dpr = Math.min(window.devicePixelRatio, mobile ? 1.5 : 1.75);
    renderer.setPixelRatio(dpr);
    renderer.setSize(el.clientWidth, el.clientHeight);
    renderer.setClearColor(0x000000, 1); // the navy base is added in the lens, in linear space (clearing to a colour double-encodes it)
    el.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x04060c, 0.028);
    const camera = new THREE.PerspectiveCamera(50, el.clientWidth / el.clientHeight, 0.1, 600);
    camera.position.set(0, 0, 18);

    const composer = new EffectComposer(renderer);
    composer.addPass(new RenderPass(scene, camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(el.clientWidth, el.clientHeight), 0.7, 0.22, 0.82);
    composer.addPass(bloom);
    const lens = new ShaderPass({
      uniforms: {
        tDiffuse: { value: null },
        uTime: { value: 0 },
        uDim: { value: 0 },
        uFlash: { value: 0 },
        uAberr: { value: mobile ? 0.012 : 0.022 },
        uFloor: { value: 0.003 },
        uBase: { value: new THREE.Color(0x04060c) },
        uRes: { value: new THREE.Vector2(el.clientWidth, el.clientHeight) },
      },
      vertexShader: SH.passVS,
      fragmentShader: SH.lensFS,
    });
    composer.addPass(lens);
    composer.addPass(new OutputPass());

    const visW = () => 2 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * 16 * camera.aspect; // visible width at 16 units
    const textW = (w: number) => Math.min(w, visW() * 0.86);

    // ---------------- particles ----------------
    const N = mobile ? 7000 : 16000;
    const rnd = new Float32Array(N * 4).map(() => Math.random());
    const shapes: Record<string, Float32Array> = {};
    const cloud = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const r = 6 + Math.pow(Math.random(), 0.6) * 16;
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(2 * Math.random() - 1);
      cloud.set([r * Math.sin(ph) * Math.cos(th), r * Math.sin(ph) * Math.sin(th) * 0.7, r * Math.cos(ph) - 6], i * 3);
    }
    shapes.cloud = cloud;
    const shift = (a: Float32Array, x: number, y: number, z: number) => {
      for (let i = 0; i < a.length; i += 3) {
        a[i] += x;
        a[i + 1] += y;
        a[i + 2] += z;
      }
      return a;
    };
    shapes.follow = shift(textPoints(["FOLLOW UP."], N, textW(15)), 0, 3.2, -5);
    const journey = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const z = 14 - Math.random() * 390;
      const r = 3 + Math.pow(Math.random(), 0.5) * 26;
      const th = Math.random() * Math.PI * 2;
      journey.set([Math.cos(th) * r, Math.sin(th) * r * 0.8, z], i * 3);
    }
    shapes.journey = journey;
    shapes.pct = shift(textPoints(["29%"], N, textW(mobile ? 9 : 10)), mobile ? 0 : 10, mobile ? 3.2 : 0.4, Z.gap);
    const halo = new Float32Array(N * 3);
    for (let i = 0; i < N; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = RING_R + 0.9 + Math.pow(Math.random(), 2) * 7;
      halo.set([Math.cos(a) * r, Math.sin(a) * r, Z.C - 2 + (Math.random() - 0.5) * 3 * (r / 6)], i * 3);
    }
    shapes.halo = halo;
    shapes.cta = shift(textPoints(["PICK UP", "THE THREAD"], N, textW(14)), 0, 0.6, Z.C + 1);

    // story sequence for particles: [S, shape, color]
    const SEQ: [number, string, string][] = [
      [0.0, "cloud", COLOR.ice],
      [0.3, "follow", COLOR.followup],
      [0.8, "follow", COLOR.followup],
      [1.12, "journey", COLOR.ice],
      [2.08, "journey", COLOR.ice],
      [2.4, "pct", COLOR.missed],
      [2.9, "pct", COLOR.missed],
      [3.15, "journey", COLOR.ice],
      [4.08, "journey", COLOR.ice],
      [4.5, "halo", COLOR.test],
      [8.85, "halo", COLOR.verified],
      [9.05, "journey", COLOR.ice],
      [9.12, "journey", COLOR.ice],
      [9.42, "cta", "#8fdcff"],
    ];
    const pGeo = new THREE.BufferGeometry();
    const aFrom = new THREE.BufferAttribute(cloud.slice(), 3);
    const aTo = new THREE.BufferAttribute(shapes.follow.slice(), 3);
    pGeo.setAttribute("position", new THREE.BufferAttribute(cloud.slice(), 3));
    pGeo.setAttribute("aFrom", aFrom);
    pGeo.setAttribute("aTo", aTo);
    pGeo.setAttribute("aRnd", new THREE.BufferAttribute(rnd, 4));
    const pMat = new THREE.ShaderMaterial({
      vertexShader: SH.particlesVS,
      fragmentShader: SH.particlesFS,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uMix: { value: 0 },
        uTime: { value: 0 },
        uSize: { value: mobile ? 38 : 48 },
        uPix: { value: dpr },
        uStill: { value: 0 },
        uOpacity: { value: 1 },
        uColA: { value: ICE.clone() },
        uColB: { value: ICE.clone() },
        uArc: { value: 1 },
        uBrA: { value: 0.4 },
        uBrB: { value: 1 },
      },
    });
    const points = new THREE.Points(pGeo, pMat);
    points.frustumCulled = false;
    scene.add(points);
    let seqKey = "";

    // ---------------- the report + shards ----------------
    const RW = 3.6;
    const RH = 4.8;
    const cols = 14;
    const rows = 18;
    const triCount = cols * rows * 2;
    const sPos = new Float32Array(triCount * 9);
    const sUv = new Float32Array(triCount * 6);
    const sCen = new Float32Array(triCount * 9);
    const sRnd = new Float32Array(triCount * 12);
    let t = 0;
    for (let y = 0; y < rows; y++)
      for (let x = 0; x < cols; x++) {
        const u0 = x / cols;
        const u1 = (x + 1) / cols;
        const v0 = y / rows;
        const v1 = (y + 1) / rows;
        const jitter = () => (Math.random() - 0.5) * 0.0;
        const P = (u: number, v: number) => [(u - 0.5) * RW + jitter(), (v - 0.5) * RH + jitter(), 0];
        const tris = [
          [
            [u0, v0],
            [u1, v0],
            [u1, v1],
          ],
          [
            [u0, v0],
            [u1, v1],
            [u0, v1],
          ],
        ];
        for (const tri of tris) {
          const pts = tri.map(([u, v]) => P(u, v));
          const cx = (pts[0][0] + pts[1][0] + pts[2][0]) / 3;
          const cy = (pts[0][1] + pts[1][1] + pts[2][1]) / 3;
          const r = [Math.random(), Math.random(), Math.random(), Math.random()];
          for (let k = 0; k < 3; k++) {
            sPos.set(pts[k], t * 9 + k * 3);
            sUv.set(tri[k], t * 6 + k * 2);
            sCen.set([cx, cy, 0], t * 9 + k * 3);
            sRnd.set(r, t * 12 + k * 4);
          }
          t++;
        }
      }
    const shardGeo = new THREE.BufferGeometry();
    shardGeo.setAttribute("position", new THREE.BufferAttribute(sPos, 3));
    shardGeo.setAttribute("uv", new THREE.BufferAttribute(sUv, 2));
    shardGeo.setAttribute("aCenter", new THREE.BufferAttribute(sCen, 3));
    shardGeo.setAttribute("aRnd", new THREE.BufferAttribute(sRnd, 4));
    const shardMat = new THREE.ShaderMaterial({
      vertexShader: SH.shardsVS,
      fragmentShader: SH.shardsFS,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      uniforms: { uMap: { value: reportTexture() }, uShatter: { value: 0 }, uOpacity: { value: 0 }, uGlow: { value: 0 } },
    });
    const report = new THREE.Mesh(shardGeo, shardMat);
    report.position.set(0, -1.1, 0);
    report.frustumCulled = false;
    scene.add(report);

    // ---------------- the tunnel of records ----------------
    const TN = mobile ? 700 : 1500;
    const tGeo = new THREE.PlaneGeometry(1.6, 1.0);
    const tMat = new THREE.ShaderMaterial({
      vertexShader: SH.tunnelVS,
      fragmentShader: SH.tunnelFS,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: { uCamZ: { value: 0 }, uTime: { value: 0 }, uOpacity: { value: 0 } },
    });
    const tunnel = new THREE.InstancedMesh(tGeo, tMat, TN);
    const seeds = new Float32Array(TN * 4);
    const tz: number[] = [];
    const dummy = new THREE.Object3D();
    const pal = [COLOR.concern, COLOR.test, COLOR.result, COLOR.followup, COLOR.barrier, COLOR.missed].map(col);
    for (let i = 0; i < TN; i++) {
      const z = Z.tunnelStart - (i / TN) * (Z.tunnelStart - Z.tunnelEnd) - Math.random() * 1.5;
      const a = Math.random() * Math.PI * 2;
      const r = 4.6 + Math.random() * 4.5;
      dummy.position.set(Math.cos(a) * r, Math.sin(a) * r, z);
      dummy.lookAt(0, 0, z);
      dummy.rotateZ((Math.random() - 0.5) * 0.5);
      dummy.updateMatrix();
      tunnel.setMatrixAt(i, dummy.matrix);
      const c = pal[(Math.random() * pal.length) | 0];
      seeds.set([c.r, c.g, c.b, Math.random()], i * 4);
      tz.push(z);
    }
    tGeo.setAttribute("aSeed", new THREE.InstancedBufferAttribute(seeds, 4));
    tunnel.frustumCulled = false;
    scene.add(tunnel);

    // ---------------- Rosa's records ----------------
    const cardGeo = new THREE.PlaneGeometry(2.56, 1.6);
    const pathPos: THREE.Vector3[] = [];
    const circlePos: THREE.Vector3[] = [];
    CARDS.forEach((_, i) => {
      const side = i % 2 ? 1 : -1;
      pathPos.push(new THREE.Vector3(side * (mobile ? 1.3 : 2.9), Math.sin(i * 1.7) * 1.1, Z.path0 - i * Z.pathStep));
      const a = Math.PI / 2 - (i / CARDS.length) * Math.PI * 2;
      circlePos.push(new THREE.Vector3(Math.cos(a) * CIRCLE_R, Math.sin(a) * CIRCLE_R * 0.78, Z.C - 0.5));
    });
    // the evidence card (last) arrives from deep space in the proof chapter
    pathPos[7] = new THREE.Vector3(0, 0, Z.C - 90);
    const cards = CARDS.map((d, i) => {
      const m = new THREE.ShaderMaterial({
        vertexShader: SH.cardVS,
        fragmentShader: SH.cardFS,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        uniforms: {
          uCold: { value: cardTexture(d, false) },
          uLit: { value: cardTexture(d, true) },
          uLitMix: { value: 0 },
          uOpacity: { value: 0 },
          uGlow: { value: 0 },
          uColor: { value: col(d.color) },
        },
      });
      const mesh = new THREE.Mesh(cardGeo, m);
      mesh.position.copy(pathPos[i]);
      scene.add(mesh);
      return mesh;
    });

    // ---------------- the thread (unravel) ----------------
    const threadPts: THREE.Vector3[] = [new THREE.Vector3(-4.5, -2.2, Z.path0 + 3)];
    pathPos.slice(0, 7).forEach((p, i) => {
      threadPts.push(p.clone().add(new THREE.Vector3(0, -0.85, 0.05)));
      if (i < 6) {
        const n = pathPos[i + 1];
        threadPts.push(new THREE.Vector3((p.x + n.x) * 0.5 + (i % 2 ? 1.2 : -1.2), Math.min(p.y, n.y) - 2.1, (p.z + n.z) / 2));
      }
    });
    const threadCurve = new THREE.CatmullRomCurve3(threadPts, false, "catmullrom", 0.4);
    // arc-length fraction where the thread touches each card
    const lens_ = threadCurve.getLengths(2000);
    const total = lens_[lens_.length - 1];
    const cardU = pathPos.slice(0, 7).map((_, i) => {
      const tParam = (1 + i * 2) / (threadPts.length - 1);
      return lens_[Math.round(tParam * 2000)] / total;
    });
    // arc-length u → z, so the drawing tip can be kept a fixed distance ahead of the camera
    const uZ: number[] = [];
    for (let i = 0; i <= 400; i++) uZ.push(threadCurve.getPointAt(i / 400).z);
    const uAheadOf = (z: number) => {
      for (let i = 0; i <= 400; i++) if (uZ[i] < z) return i / 400;
      return 1;
    };
    const threadMat = new THREE.ShaderMaterial({
      vertexShader: SH.threadVS,
      fragmentShader: SH.threadFS,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uDraw: { value: 0 },
        uGapA: { value: cardU[3] + 0.015 },
        uGapB: { value: (cardU[3] + cardU[4]) / 2 + 0.02 },
        uTime: { value: 0 },
        uOpacity: { value: 0 },
        uDash: { value: 90 },
        uColA: { value: col(COLOR.concern) },
        uColB: { value: col(COLOR.followup) },
        uColC: { value: col("#7d8aa8") },
      },
    });
    const thread = new THREE.Mesh(new THREE.TubeGeometry(threadCurve, 900, mobile ? 0.04 : 0.032, 8, false), threadMat);
    thread.frustumCulled = false;
    scene.add(thread);

    // sparks at the two frayed ends of the break
    const glow = glowTexture();
    const sparkMat = new THREE.SpriteMaterial({ map: glow, color: col(COLOR.missed), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: false });
    const sparks = [threadMat.uniforms.uGapA.value, threadMat.uniforms.uGapB.value].map((u: number) => {
      const s = new THREE.Sprite(sparkMat.clone());
      s.position.copy(threadCurve.getPointAt(u));
      s.scale.setScalar(0.01);
      scene.add(s);
      return s;
    });

    // ---------------- the proof thread: one closed loop through all eight ----------------
    const loopCurve = new THREE.CatmullRomCurve3(
      circlePos.map((p) => p.clone().add(new THREE.Vector3(0, -0.95, 0.05))),
      true,
      "catmullrom",
      0.5,
    );
    const loopMat = threadMat.clone();
    loopMat.uniforms = THREE.UniformsUtils.clone(threadMat.uniforms);
    loopMat.uniforms.uGapA.value = 2;
    loopMat.uniforms.uGapB.value = 2;
    loopMat.uniforms.uColA.value = col(COLOR.result);
    loopMat.uniforms.uColB.value = col(COLOR.verified);
    const loop = new THREE.Mesh(new THREE.TubeGeometry(loopCurve, 600, 0.04, 8, true), loopMat);
    loop.frustumCulled = false;
    scene.add(loop);

    // ---------------- the dial ----------------
    const SEG = 72;
    const segGeo = new THREE.BoxGeometry(0.3, 0.13, 0.22);
    const ringMat = new THREE.ShaderMaterial({
      vertexShader: SH.ringVS,
      fragmentShader: SH.ringFS,
      transparent: true,
      uniforms: {
        uAssemble: { value: 0 },
        uFill: { value: 0 },
        uTime: { value: 0 },
        uOpacity: { value: 0 },
        uMono: { value: 0 },
        uMonoCol: { value: col(COLOR.verified) },
        uC0: { value: col(COLOR.test) },
        uC1: { value: col(COLOR.concern) },
        uC2: { value: col(COLOR.followup) },
        uC3: { value: col(COLOR.barrier) },
        uC4: { value: col(COLOR.verified) },
      },
    });
    const ring = new THREE.InstancedMesh(segGeo, ringMat, SEG);
    const segAttr = new Float32Array(SEG * 4);
    for (let i = 0; i < SEG; i++) {
      // start at 12 o'clock, go clockwise
      const a = Math.PI / 2 - ((i + 0.5) / SEG) * Math.PI * 2;
      dummy.position.set(Math.cos(a) * RING_R, Math.sin(a) * RING_R, 0);
      dummy.rotation.set(0, 0, a + Math.PI / 2);
      dummy.updateMatrix();
      ring.setMatrixAt(i, dummy.matrix);
      segAttr.set([i / SEG, Math.random(), Math.random(), Math.random()], i * 4);
    }
    segGeo.setAttribute("aSeg", new THREE.InstancedBufferAttribute(segAttr, 4));
    ring.position.copy(C);
    ring.frustumCulled = false;
    scene.add(ring);
    // thin outer and inner guide rings
    const guideMat = new THREE.MeshBasicMaterial({ color: col("#5a6c96"), transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    const guides = [RING_R + 0.42, RING_R - 0.4].map((r) => {
      const g = new THREE.Mesh(new THREE.TorusGeometry(r, 0.008, 6, 200), guideMat);
      g.position.copy(C);
      scene.add(g);
      return g;
    });
    // glowing core
    const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: col(COLOR.test), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    core.position.copy(C).add(new THREE.Vector3(0, 0, -1));
    core.scale.setScalar(0.01);
    scene.add(core);

    // ---------------- resize / visibility ----------------
    const resize = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      renderer.setSize(w, h);
      composer.setSize(w, h);
      camera.aspect = w / h;
      camera.fov = w < 768 ? 62 : 50;
      camera.updateProjectionMatrix();
      lens.uniforms.uRes.value.set(w, h);
    };
    resize();
    window.addEventListener("resize", resize);
    let hidden = false;
    const vis = () => (hidden = document.hidden);
    document.addEventListener("visibilitychange", vis);

    // ---------------- the frame ----------------
    let last = performance.now();
    let time = 0;
    const camPos = new THREE.Vector3();
    const camLook = new THREE.Vector3();
    const look = new THREE.Vector3(0, 0, -6);
    const tmp = new THREE.Vector3();
    let raf = 0;
    W.ready = true;

    const frame = () => {
      raf = requestAnimationFrame(frame);
      const now = performance.now();
      const dt = Math.min((now - last) / 1000, 0.05);
      last = now;
      if (hidden) return;
      time += dt * motion;
      const S = W.Ss;
      const T = W.t;
      const ch = (k: keyof typeof T) => clamp(T[k]);

      // ---------- camera path ----------
      const hook = ch("hook");
      const sc = ch("scatter");
      const gap = ch("gap");
      const unr = ch("unravel");
      const rev = ch("reveal");
      const proof = ch("proof");
      const cta = ch("cta");
      let roll = 0;
      let fov = (W.mobile ? 62 : 50) + Math.min(1, Math.abs(W.vel) / 60) * 5 * motion;

      if (S < 1) {
        camPos.set(0, lerp(0.8, -0.9, smooth(0.25, 0.8, hook)), lerp(18, 9.5, smooth(0.15, 0.85, hook)));
        camLook.set(0, lerp(0.6, -1.0, smooth(0.25, 0.8, hook)), -4);
      } else if (S < 2) {
        const fly = smooth(0.22, 1, sc);
        const z = lerp(9.5, Z.tunnelEnd + 6, fly);
        camPos.set(Math.sin(fly * 9) * 0.5 * motion, lerp(-0.9, 0, smooth(0, 0.3, sc)), z);
        camLook.set(0, 0, z - 12);
        roll = Math.sin(fly * Math.PI) * 0.5 * motion; // unwinds back to level
        fov += Math.sin(fly * Math.PI) * 14 * motion;
      } else if (S < 3) {
        const z = lerp(Z.tunnelEnd + 6, Z.gap + 16, smooth(0, 1, gap));
        camPos.set(0, 0, z);
        camLook.set(W.mobile ? 0 : 2.5, 0, Z.gap);
      } else if (S < 4) {
        const approach = smooth(0, 0.08, unr);
        const travel = smooth(0.06, 1, unr);
        const z = lerp(lerp(Z.gap + 16, Z.path0 + 8.5, approach), Z.path0 - 6 * Z.pathStep - 4, travel);
        // drift toward whichever card is nearest ahead
        const k = clamp((Z.path0 + 8 - z) / Z.pathStep, 0, 6);
        const i0 = Math.floor(k);
        const i1 = Math.min(6, i0 + 1);
        const nx = lerp(pathPos[i0].x, pathPos[i1].x, k - i0);
        camPos.set(nx * 0.35, 0.4, z);
        camLook.set(nx * 0.55, -0.2, z - 10);
      } else if (S < 5) {
        const k = smooth(0, 0.75, rev);
        tmp.set(0, 0.4, Z.path0 - 6 * Z.pathStep - 4);
        camPos.lerpVectors(tmp, new THREE.Vector3(0, 0, Z.C + 19), k);
        camLook.lerpVectors(new THREE.Vector3(0, -0.2, tmp.z - 10), C, k);
      } else {
        // the dial chapters: hold in front of the ring, breathing with the pointer
        const push = S > 9 ? smooth(0, 1, cta) * 2.5 : 0;
        const near = S > 5.05 && S < 6 ? smooth(5.05, 5.2, S) * (1 - smooth(5.9, 6, S)) * 3.2 : 0;
        camPos.set(W.mx * 0.6 * motion, -W.my * 0.35 * motion, Z.C + 19 - near - push - (S > 7 && S < 8 ? Math.sin(proof * Math.PI) * 1.5 : 0));
        camLook.copy(C);
      }
      camera.position.lerp(camPos, W.calm ? 0.3 : 0.14);
      look.lerp(camLook, W.calm ? 0.3 : 0.14);
      camera.lookAt(look);
      camera.rotateZ(roll);
      if (Math.abs(camera.fov - fov) > 0.05) {
        camera.fov += (fov - camera.fov) * 0.1;
        camera.updateProjectionMatrix();
      }

      // ---------- particles ----------
      let k = 0;
      while (k < SEQ.length - 2 && S >= SEQ[k + 1][0]) k++;
      const [s0, shA, cA] = SEQ[k];
      const [s1, shB, cB] = SEQ[k + 1];
      const key = shA + ">" + shB;
      if (key !== seqKey) {
        aFrom.array.set(shapes[shA]);
        aTo.array.set(shapes[shB]);
        aFrom.needsUpdate = true;
        aTo.needsUpdate = true;
        pMat.uniforms.uColA.value.set(cA);
        pMat.uniforms.uColB.value.set(cB);
        const BR: Record<string, number> = { cloud: 0.5, journey: 0.36, halo: 0.55, follow: 1.9, pct: 1.9, cta: 2.0 };
        pMat.uniforms.uBrA.value = BR[shA];
        pMat.uniforms.uBrB.value = BR[shB];
        pMat.uniforms.uArc.value = shA === shB ? 0 : 1;
        seqKey = key;
      }
      pMat.uniforms.uMix.value = clamp((S - s0) / Math.max(0.0001, s1 - s0));
      pMat.uniforms.uTime.value = time;
      // the world goes completely still for "no alert"
      pMat.uniforms.uStill.value = lerp(pMat.uniforms.uStill.value, S > 7 ? band(T.proof, 0.68, 0.76, 0.98, 1.2) : 0, 0.06);
      pMat.uniforms.uOpacity.value = 1 - W.dim * 0.2;

      // ---------- report + shatter ----------
      shardMat.uniforms.uOpacity.value = band(S, 0.3, 0.55, 1.5, 1.7);
      shardMat.uniforms.uGlow.value = band(hook, 0.5, 0.7, 1.2, 1.5) * (0.75 + 0.25 * Math.sin(time * 3));
      shardMat.uniforms.uShatter.value = smooth(0.0, 0.38, sc) * (S >= 1 ? 1 : 0);
      report.visible = S < 1.8;
      report.rotation.y = W.mx * 0.08 * motion;
      report.rotation.x = W.my * 0.05 * motion;

      // ---------- tunnel ----------
      tMat.uniforms.uCamZ.value = camera.position.z;
      tMat.uniforms.uTime.value = time;
      tMat.uniforms.uOpacity.value = band(S, 1.1, 1.3, 2.05, 2.3);
      tunnel.visible = S > 1.05 && S < 2.4;
      if (tunnel.visible) {
        let passed = 0;
        for (let i = 0; i < TN; i++) if (tz[i] > camera.position.z) passed++;
        W.passed = passed;
      }

      // ---------- cards ----------
      const assemble = smooth(0.05, 0.6, rev);
      cards.forEach((m, i) => {
        const u = m.material.uniforms;
        let target: THREE.Vector3;
        if (i === 7) {
          const arrive = smooth(0.05, 0.35, proof);
          target = tmp.lerpVectors(pathPos[7], circlePos[7], arrive).clone();
          if (S < 7) target.copy(pathPos[7]);
        } else if (S < 4) {
          target = pathPos[i];
        } else {
          const mid = pathPos[i].clone().lerp(circlePos[i], assemble);
          mid.z += Math.sin(assemble * Math.PI) * 6 * (i % 2 ? 1 : -1);
          target = mid;
        }
        // orbiting slowly once assembled
        if (S > 5 && i !== 7) {
          const a = Math.atan2(circlePos[i].y / 0.78, circlePos[i].x) + Math.sin(time * 0.1) * 0.04;
          target = new THREE.Vector3(Math.cos(a) * CIRCLE_R, Math.sin(a) * CIRCLE_R * 0.78, Z.C - 0.5);
        }
        m.position.lerp(target, 0.12);
        m.position.y += Math.sin(time * 0.8 + i) * 0.003 * motion;
        m.lookAt(camera.position.x * 0.5, m.position.y * 0.6, camera.position.z + 30);

        // lit when the thread reaches it in the unravel; everything lights at the reveal
        let lit = 0;
        let op = 0;
        if (i < 7) {
          op = band(S, 2.85, 3.1, 9.05, 9.3);
          const reach = clamp((threadMat.uniforms.uDraw.value - cardU[i] + 0.02) / 0.05);
          const partial = i === 5 || i === 6 ? 0.55 : i === 4 ? 0.0 : 1;
          lit = S < 4 ? reach * (i <= 3 ? 1 : partial) : Math.max(reach * (i <= 3 ? 1 : partial), assemble);
        } else {
          op = band(S, 7.0, 7.08, 9.05, 9.3);
          lit = smooth(0.25, 0.5, proof);
        }
        // during reading chapters the cards step back
        // while reading, the records step back; in How it works the dial is the star, so they nearly vanish
        const readDim = S > 5.05 && S < 6 ? 0.07 : S >= 6 && S < 7 ? 0.22 : S > 7.7 && S < 8 ? 0.5 : 1;
        u.uOpacity.value = op * readDim;
        u.uLitMix.value = lit;
        u.uGlow.value = lit * (i === 5 && S < 4.2 ? 0.8 + Math.sin(time * 6) * 0.3 : 0.45);
      });

      // ---------- thread ----------
      threadMat.uniforms.uTime.value = time;
      threadMat.uniforms.uDraw.value = S < 3 ? 0 : S >= 4 ? 1.02 : Math.max(0, uAheadOf(camera.position.z - 9) * smooth(0.02, 0.08, unr));
      threadMat.uniforms.uOpacity.value = band(S, 3.0, 3.08, 4.15, 4.4);
      thread.visible = S > 2.95 && S < 4.5;
      const sparkOn = S > 3 && S < 4.3 && threadMat.uniforms.uDraw.value > threadMat.uniforms.uGapA.value;
      sparks.forEach((s, i) => {
        // fixed on-screen size: a crackle, not a ball, however close the camera gets
        const f = sparkOn ? (0.022 + Math.abs(Math.sin(time * 7 + i * 2)) * 0.02 + (Math.random() > 0.93 ? 0.02 : 0)) * (0.6 + 0.4 * motion) : 0.0001;
        s.scale.setScalar(f);
        s.material.opacity = sparkOn ? 0.9 : 0;
      });

      loopMat.uniforms.uTime.value = time;
      loopMat.uniforms.uDraw.value = S > 7 ? smooth(0.12, 0.6, proof) * 1.01 : 0;
      loopMat.uniforms.uOpacity.value = band(S, 7.05, 7.15, 9.05, 9.3);
      loop.visible = S > 7 && S < 9.4;

      // ---------- dial ----------
      const how = ch("how");
      ringMat.uniforms.uAssemble.value = smooth(0.25, 0.85, rev);
      ringMat.uniforms.uTime.value = time;
      // under the stacked (narrow) How-it-works layout the ring would sit behind text, so it fades way down
      const stackedHow = window.innerWidth < 1280 && S > 5.05 && S < 6 ? 1 - smooth(5.05, 5.15, S) * (1 - smooth(5.9, 6, S)) * 0.8 : 1;
      ringMat.uniforms.uOpacity.value = band(S, 4.1, 4.3, 9.1, 9.4) * stackedHow;
      const fillHow = S < 6 ? smooth(0.04, 0.96, how) : 1;
      const proofFill = smooth(0.12, 0.6, proof);
      ringMat.uniforms.uFill.value = S < 5 ? 0 : S < 7 ? fillHow : Math.max(0.0, proofFill * 1.0001);
      ringMat.uniforms.uMono.value = S > 7 ? 1 : 0;
      ring.visible = S > 4 && S < 9.5;
      ring.rotation.z = S > 6 && S < 7 ? time * 0.03 : 0;
      guideMat.opacity = band(S, 4.3, 4.6, 9.0, 9.3) * 0.5 * stackedHow;
      guides.forEach((g, i) => (g.rotation.z = time * (i ? -0.05 : 0.04)));
      const coreAmt = band(S, 4.2, 4.7, 9.0, 9.3) * (0.6 + 0.4 * Math.sin(time * 1.5)) + (S > 7 && S < 8 ? band(proof, 0.55, 0.6, 0.64, 0.75) * 1.6 : 0);
      core.scale.setScalar(0.01 + coreAmt * (S < 5 ? 2.6 : S > 7 ? 3 : 4.2) * stackedHow);
      core.material.color.set(S > 7 ? COLOR.verified : COLOR.test);

      // ---------- lens ----------
      lens.uniforms.uTime.value = time;
      // the lens splits wider when you scroll hard, then settles
      const speed = Math.min(1, Math.abs(W.vel) / 60);
      lens.uniforms.uAberr.value = (W.mobile ? 0.012 : 0.022) + speed * 0.05;
      lens.uniforms.uDim.value = W.dim;
      lens.uniforms.uFlash.value = W.flash * 0.85;
      bloom.strength = 0.7 + W.flash * 1.2;

      // ---------- anchors for HTML callouts ----------
      cards.forEach((m, i) => {
        tmp.copy(m.position).project(camera);
        W.anchors["c" + i] = { x: (tmp.x * 0.5 + 0.5) * window.innerWidth, y: (-tmp.y * 0.5 + 0.5) * window.innerHeight, visible: tmp.z < 1 && Math.abs(tmp.x) < 1.1 && Math.abs(tmp.y) < 1.1, d: camera.position.z - m.position.z };
      });

      composer.render();
    };
    frame();

    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
      document.removeEventListener("visibilitychange", vis);
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose?.();
        const mats = (Array.isArray(m.material) ? m.material : m.material ? [m.material] : []) as THREE.Material[];
        mats.forEach((x) => x.dispose());
      });
      composer.dispose();
      renderer.dispose();
      el.removeChild(renderer.domElement);
    };
  }, []);

  return (
    <div
      ref={host}
      className="fixed inset-0 -z-0"
      aria-hidden
      style={fallback ? { background: "radial-gradient(1200px 700px at 70% 20%, #12305a 0%, #071427 55%, #030a16 100%)" } : undefined}
    />
  );
}
