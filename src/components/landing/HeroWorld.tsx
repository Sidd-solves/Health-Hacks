"use client";

import { useEffect, useRef } from "react";
import * as THREE from "three";

/**
 * The hero "world": medical records floating in deep space like a constellation.
 * Glowing threads link them into one case, light pulses travel along the threads,
 * and one thread is broken: the follow-up nobody did. Scroll flies the camera in.
 */

type Kind = "concern" | "test" | "result" | "followup" | "barrier" | "verified" | "missed";

const COLOR: Record<Kind, string> = {
  concern: "#a08cff",
  test: "#4cc9ff",
  result: "#2de2c3",
  followup: "#ffb547",
  barrier: "#ff8a3d",
  verified: "#3be48b",
  missed: "#ff5c7a",
};

const RECORDS: { title: string; sub: string; kind: Kind; chip: string }[] = [
  { title: "VISIT NOTE", sub: "Cough · 3 weeks", kind: "concern", chip: "Evaluate for" },
  { title: "CT CHEST", sub: "Ordered Mar 2", kind: "test", chip: "Requested" },
  { title: "CBC PANEL", sub: "Lab · Mar 4", kind: "result", chip: "Resulted" },
  { title: "CT REPORT", sub: "8 mm nodule · RUL", kind: "result", chip: "Incidental" },
  { title: "FOLLOW-UP CT", sub: "6–12 months", kind: "followup", chip: "Not done" },
  { title: "ORTHO VISIT", sub: "Knee pain · May 20", kind: "missed", chip: "Unrelated" },
  { title: "PORTAL MSG", sub: "“No ride to the scan”", kind: "barrier", chip: "Barrier" },
  { title: "REFERRAL", sub: "Pulmonology", kind: "test", chip: "Sent" },
  { title: "DISCHARGE", sub: "Instructions", kind: "concern", chip: "Documented" },
  { title: "OUTSIDE RECORD", sub: "Faxed · Oct 2", kind: "result", chip: "Matched" },
  { title: "FHIR · ENCOUNTER", sub: "Sandbox", kind: "test", chip: "Read-only" },
  { title: "CT · 10/20", sub: "Nodule stable", kind: "verified", chip: "Evidence" },
  { title: "LIPID PANEL", sub: "Lab · Jan 8", kind: "result", chip: "Reviewed" },
  { title: "MRI ABDOMEN", sub: "Liver lesion", kind: "verified", chip: "Complete" },
  { title: "CONSULT NOTE", sub: "Cardiology", kind: "concern", chip: "Opinion" },
  { title: "APPOINTMENT", sub: "Canceled", kind: "missed", chip: "Did not occur" },
  { title: "ECHO REPORT", sub: "EF 55%", kind: "result", chip: "Resulted" },
  { title: "TASK", sub: "Owner not confirmed", kind: "followup", chip: "Unowned" },
];

function recordTexture(r: (typeof RECORDS)[number]) {
  const W = 512;
  const H = 320;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  const col = COLOR[r.kind];
  const rr = (x: number, y: number, w: number, h: number, rad: number) => {
    g.beginPath();
    g.moveTo(x + rad, y);
    g.arcTo(x + w, y, x + w, y + h, rad);
    g.arcTo(x + w, y + h, x, y + h, rad);
    g.arcTo(x, y + h, x, y, rad);
    g.arcTo(x, y, x + w, y, rad);
    g.closePath();
  };
  // body
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, "rgba(26,36,80,0.96)");
  grad.addColorStop(1, "rgba(10,15,38,0.96)");
  rr(6, 6, W - 12, H - 12, 34);
  g.fillStyle = grad;
  g.fill();
  g.lineWidth = 3;
  g.strokeStyle = col + "99";
  g.stroke();
  // accent bar
  rr(30, 34, 10, 66, 5);
  g.fillStyle = col;
  g.fill();
  // title
  g.fillStyle = "#eef2ff";
  g.font = "700 40px ui-sans-serif, system-ui, sans-serif";
  g.fillText(r.title, 62, 74);
  g.fillStyle = "#9aa5d1";
  g.font = "500 28px ui-sans-serif, system-ui, sans-serif";
  g.fillText(r.sub, 62, 112);
  // text lines
  g.fillStyle = "rgba(160,180,255,0.16)";
  [150, 180, 210].forEach((y, i) => {
    rr(32, y, W - 64 - i * 70, 12, 6);
    g.fill();
  });
  // chip
  g.font = "700 24px ui-sans-serif, system-ui, sans-serif";
  const tw = g.measureText(r.chip.toUpperCase()).width;
  rr(32, 244, tw + 56, 46, 23);
  g.fillStyle = col + "2a";
  g.fill();
  g.strokeStyle = col + "88";
  g.lineWidth = 2;
  g.stroke();
  g.beginPath();
  g.arc(54, 267, 7, 0, Math.PI * 2);
  g.fillStyle = col;
  g.fill();
  g.fillStyle = col;
  g.fillText(r.chip.toUpperCase(), 72, 276);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function glowSprite(color: string) {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, "#ffffff");
  grd.addColorStop(0.18, color);
  grd.addColorStop(1, "rgba(0,0,0,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(c);
  return new THREE.SpriteMaterial({ map: t, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
}

export default function HeroWorld() {
  const mount = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = mount.current;
    if (!host) return;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const speed = calm ? 0.3 : 1;

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "high-performance" });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(host.clientWidth, host.clientHeight);
    renderer.setClearColor(0x000000, 0);
    host.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.fog = new THREE.FogExp2(0x060914, 0.045);
    const camera = new THREE.PerspectiveCamera(50, host.clientWidth / host.clientHeight, 0.1, 200);
    camera.position.set(0, 0, 16);

    const world = new THREE.Group();
    scene.add(world);

    // ---------- star dust ----------
    const N = 1800;
    const pos = new Float32Array(N * 3);
    const cols = new Float32Array(N * 3);
    const palette = ["#a08cff", "#4cc9ff", "#2de2c3", "#eef2ff", "#ffb547"].map((h) => new THREE.Color(h));
    for (let i = 0; i < N; i++) {
      const r = 14 + Math.random() * 40;
      const th = Math.random() * Math.PI * 2;
      const ph = Math.acos(2 * Math.random() - 1);
      pos[i * 3] = r * Math.sin(ph) * Math.cos(th);
      pos[i * 3 + 1] = r * Math.sin(ph) * Math.sin(th) * 0.6;
      pos[i * 3 + 2] = r * Math.cos(ph) - 10;
      const c = palette[(Math.random() * palette.length) | 0];
      cols.set([c.r, c.g, c.b], i * 3);
    }
    const dustGeo = new THREE.BufferGeometry();
    dustGeo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    dustGeo.setAttribute("color", new THREE.BufferAttribute(cols, 3));
    const dust = new THREE.Points(
      dustGeo,
      new THREE.PointsMaterial({ size: 0.06, vertexColors: true, transparent: true, opacity: 0.85, depthWrite: false, blending: THREE.AdditiveBlending }),
    );
    scene.add(dust);

    // ---------- record cards ----------
    const cardGeo = new THREE.PlaneGeometry(2.4, 1.5);
    const cards: { mesh: THREE.Mesh; base: THREE.Vector3; phase: number; kind: Kind }[] = [];
    const spots: [number, number, number][] = [
      [-5.6, 1.6, 0], [-2.2, 2.9, -2], [-6.6, -1.4, -3], [1.2, 0.6, 1.2], [4.9, 2.1, -0.5],
      [6.4, -1.8, -2.5], [2.6, -2.6, 0.4], [-1.6, -3.0, -1.5], [-8.8, 3.6, -6], [8.6, 3.9, -6],
      [-10, -3.2, -8], [9.8, -0.4, -4.5], [-3.8, 5.0, -7], [3.4, 5.2, -8], [-12, 0.4, -10],
      [12.5, -3.6, -10], [0.2, -5.6, -6], [-0.4, 4.3, -3.5],
    ];
    RECORDS.forEach((r, i) => {
      const mat = new THREE.MeshBasicMaterial({ map: recordTexture(r), transparent: true, side: THREE.DoubleSide, depthWrite: false });
      const m = new THREE.Mesh(cardGeo, mat);
      const [x, y, z] = spots[i % spots.length];
      m.position.set(x, y, z);
      m.rotation.set((Math.random() - 0.5) * 0.3, (Math.random() - 0.5) * 0.5, (Math.random() - 0.5) * 0.12);
      world.add(m);
      cards.push({ mesh: m, base: m.position.clone(), phase: Math.random() * Math.PI * 2, kind: r.kind });
      // halo behind each card in its meaning color
      const halo = new THREE.Sprite(glowSprite(COLOR[r.kind]));
      halo.scale.set(4.2, 3.2, 1);
      halo.material.opacity = 0.22;
      halo.position.z = -0.05;
      m.add(halo);
    });

    // ---------- threads ----------
    // Pairs of card indexes. The case: note -> CT order -> report -> follow-up -> (broken) -> stable CT
    const links: { a: number; b: number; color: string; broken?: boolean }[] = [
      { a: 0, b: 1, color: COLOR.concern },
      { a: 1, b: 3, color: COLOR.test },
      { a: 0, b: 2, color: COLOR.concern },
      { a: 3, b: 4, color: COLOR.followup },
      { a: 4, b: 11, color: COLOR.missed, broken: true },
      { a: 6, b: 4, color: COLOR.barrier },
      { a: 5, b: 4, color: COLOR.missed },
      { a: 7, b: 3, color: COLOR.test },
      { a: 9, b: 7, color: COLOR.result },
      { a: 10, b: 0, color: COLOR.test },
      { a: 12, b: 13, color: COLOR.verified },
      { a: 14, b: 16, color: COLOR.result },
      { a: 8, b: 0, color: COLOR.concern },
      { a: 17, b: 4, color: COLOR.followup },
      { a: 15, b: 14, color: COLOR.missed },
    ];
    const threads: { curve: THREE.CatmullRomCurve3; pulses: THREE.Sprite[]; speed: number; broken?: boolean; mat: THREE.MeshBasicMaterial }[] = [];
    const sparks: THREE.Sprite[] = [];
    for (const l of links) {
      const A = cards[l.a].base;
      const B = cards[l.b].base;
      const mid = A.clone().lerp(B, 0.5).add(new THREE.Vector3((Math.random() - 0.5) * 2, 1 + Math.random() * 1.2, 1.2));
      const curve = new THREE.CatmullRomCurve3([A.clone(), mid, B.clone()]);
      const mat = new THREE.MeshBasicMaterial({ color: l.color, transparent: true, opacity: l.broken ? 0.95 : 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
      if (l.broken) {
        // two frayed halves with a gap in the middle
        for (const [s, e] of [[0, 0.4], [0.6, 1]] as const) {
          const pts = curve.getPoints(60).slice(Math.round(s * 60), Math.round(e * 60) + 1);
          const tube = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.028, 6), mat);
          world.add(tube);
        }
        for (const t of [0.4, 0.6]) {
          const s = new THREE.Sprite(glowSprite(COLOR.missed));
          s.position.copy(curve.getPoint(t));
          s.scale.set(1.2, 1.2, 1);
          world.add(s);
          sparks.push(s);
        }
      } else {
        world.add(new THREE.Mesh(new THREE.TubeGeometry(curve, 64, 0.016, 6), mat));
      }
      const pulses: THREE.Sprite[] = [];
      const count = l.broken ? 0 : 1 + (Math.random() > 0.5 ? 1 : 0);
      for (let i = 0; i < count; i++) {
        const p = new THREE.Sprite(glowSprite(l.color));
        p.scale.set(0.55, 0.55, 1);
        p.userData.t = Math.random();
        world.add(p);
        pulses.push(p);
      }
      threads.push({ curve, pulses, speed: 0.08 + Math.random() * 0.1, broken: l.broken, mat });
    }

    // ---------- interaction ----------
    const mouse = { x: 0, y: 0, tx: 0, ty: 0 };
    const onMove = (e: PointerEvent) => {
      mouse.tx = (e.clientX / window.innerWidth - 0.5) * 2;
      mouse.ty = (e.clientY / window.innerHeight - 0.5) * 2;
    };
    window.addEventListener("pointermove", onMove);

    let scrollP = 0;
    const onScroll = () => {
      scrollP = Math.min(1, window.scrollY / (window.innerHeight * 1.1));
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });

    const onResize = () => {
      const w = host.clientWidth;
      const h = host.clientHeight;
      renderer.setSize(w, h);
      camera.aspect = w / h;
      camera.fov = w < 700 ? 66 : 50;
      camera.updateProjectionMatrix();
    };
    onResize();
    window.addEventListener("resize", onResize);

    let visible = true;
    const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting));
    io.observe(host);

    // ---------- loop ----------
    const clock = new THREE.Clock();
    let raf = 0;
    let t = 0;
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(clock.getDelta(), 0.05);
      if (!visible) return;
      t += dt * speed;
      mouse.x += (mouse.tx - mouse.x) * 0.04;
      mouse.y += (mouse.ty - mouse.y) * 0.04;

      // the world slowly turns and leans toward the cursor; scroll flies the camera in
      world.rotation.y = Math.sin(t * 0.08) * 0.18 + mouse.x * 0.16 + scrollP * 0.5;
      world.rotation.x = mouse.y * 0.08 - scrollP * 0.15;
      camera.position.z = 16 - scrollP * 9;
      camera.position.y = -scrollP * 1.5;
      camera.lookAt(0, -scrollP * 1.2, -4);
      dust.rotation.y = t * 0.012;

      for (const c of cards) {
        c.mesh.position.y = c.base.y + Math.sin(t * 0.7 + c.phase) * 0.18;
        c.mesh.position.x = c.base.x + Math.cos(t * 0.5 + c.phase) * 0.08;
        c.mesh.lookAt(camera.position.x * 0.3, c.mesh.position.y * 0.4, camera.position.z + 20);
      }
      for (const th of threads) {
        for (const p of th.pulses) {
          p.userData.t = (p.userData.t + dt * th.speed * speed * 2.4) % 1;
          p.position.copy(th.curve.getPoint(p.userData.t));
          const s = 0.35 + Math.sin(p.userData.t * Math.PI) * 0.45;
          p.scale.set(s, s, 1);
        }
      }
      sparks.forEach((s, i) => {
        const f = 0.8 + Math.abs(Math.sin(t * 5 + i * 1.7)) * 0.9 + (Math.random() > 0.94 ? 0.8 : 0);
        s.scale.set(f, f, 1);
        s.material.opacity = 0.55 + Math.sin(t * 7 + i) * 0.3;
      });
      renderer.render(scene, camera);
    };
    tick();

    return () => {
      cancelAnimationFrame(raf);
      io.disconnect();
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onResize);
      scene.traverse((o) => {
        const m = o as THREE.Mesh;
        m.geometry?.dispose?.();
        const mat = m.material as THREE.Material | THREE.Material[] | undefined;
        (Array.isArray(mat) ? mat : mat ? [mat] : []).forEach((x) => {
          (x as THREE.MeshBasicMaterial).map?.dispose();
          x.dispose();
        });
      });
      renderer.dispose();
      host.removeChild(renderer.domElement);
    };
  }, []);

  return <div ref={mount} className="absolute inset-0" aria-hidden />;
}
