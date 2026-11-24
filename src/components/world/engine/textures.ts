import * as THREE from "three";
import { COLOR } from "../chapters";

export type CardDef = { title: string; date: string; line: string; tag: string; color: string; kind: string };

/** Rosa Delgado's fictional records, in the order the thread visits them. */
export const CARDS: CardDef[] = [
  { title: "VISIT NOTE", date: "MAR 02", line: "“Will evaluate for pneumonia.”", tag: "CONCERN", color: COLOR.concern, kind: "concern" },
  { title: "CT CHEST ORDER", date: "MAR 02", line: "Reason: evaluate for pneumonia", tag: "REQUESTED", color: COLOR.test, kind: "test" },
  { title: "CBC PANEL", date: "MAR 04", line: "WBC 9.8 ×10³/µL  ref 4.0–11.0", tag: "RESULTED", color: COLOR.result, kind: "result" },
  { title: "CT CHEST REPORT", date: "MAR 09", line: "8 mm nodule · follow-up CT 6–12 mo", tag: "INCIDENTAL", color: COLOR.followup, kind: "followup" },
  { title: "FOLLOW-UP NOTE", date: "MAR 12", line: "“CT negative for pneumonia.”", tag: "NO MENTION", color: COLOR.result, kind: "result" },
  { title: "ORTHO VISIT", date: "MAY 20", line: "Right knee pain · attended", tag: "NOT A MATCH", color: COLOR.missed, kind: "missed" },
  { title: "PORTAL MESSAGE", date: "SEP 15", line: "“No ride to the imaging center.”", tag: "BARRIER", color: COLOR.barrier, kind: "barrier" },
  { title: "CHEST CT", date: "OCT 20", line: "Nodule 8 mm, unchanged", tag: "EVIDENCE", color: COLOR.verified, kind: "verified" },
];

const FONT = "ui-sans-serif, system-ui, -apple-system, Segoe UI, sans-serif";
const MONO = "ui-monospace, SFMono-Regular, Menlo, monospace";

function rr(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** Bloom blows out bright pixels, so keep everything at or under ~#dddddd except the accent. */
function tex(c: HTMLCanvasElement) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.generateMipmaps = true;
  return t;
}

export function cardTexture(d: CardDef, lit: boolean) {
  const W = 640;
  const H = 400;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  const acc = lit ? d.color : "#8a97b2";
  // frosted slab
  const grad = g.createLinearGradient(0, 0, W, H);
  grad.addColorStop(0, lit ? "rgba(30,40,78,0.97)" : "rgba(38,44,60,0.92)");
  grad.addColorStop(1, lit ? "rgba(12,17,40,0.97)" : "rgba(20,24,34,0.92)");
  rr(g, 6, 6, W - 12, H - 12, 30);
  g.fillStyle = grad;
  g.fill();
  g.lineWidth = lit ? 4 : 2;
  g.strokeStyle = lit ? acc : "rgba(170,185,215,0.35)";
  g.stroke();
  // header
  g.fillStyle = lit ? acc : "rgba(170,185,215,0.5)";
  g.font = `600 22px ${MONO}`;
  g.fillText(d.date + " · 2026", 40, 58);
  g.fillText("FICTIONAL", W - 170, 58);
  g.fillStyle = lit ? "#dde3f5" : "#a8b2c8";
  g.font = `700 46px ${FONT}`;
  g.fillText(d.title, 40, 124);
  g.fillStyle = lit ? "#c4cbe0" : "#7f8aa3";
  g.font = `500 28px ${FONT}`;
  g.fillText(d.line, 40, 174);
  // body lines
  g.fillStyle = lit ? "rgba(180,195,240,0.18)" : "rgba(170,185,215,0.12)";
  [214, 244, 274].forEach((y, i) => {
    rr(g, 40, y, W - 80 - i * 90, 12, 6);
    g.fill();
  });
  // tag
  g.font = `700 22px ${MONO}`;
  const tw = g.measureText(d.tag).width;
  rr(g, 40, 312, tw + 56, 46, 23);
  g.fillStyle = lit ? acc + "33" : "rgba(170,185,215,0.08)";
  g.fill();
  g.strokeStyle = lit ? acc : "rgba(170,185,215,0.3)";
  g.lineWidth = 2;
  g.stroke();
  g.beginPath();
  g.arc(62, 335, 7, 0, Math.PI * 2);
  g.fillStyle = acc;
  g.fill();
  g.fillStyle = lit ? acc : "#8a97b2";
  g.fillText(d.tag, 80, 343);
  return tex(c);
}

/** The CT report. One sentence in the middle is the whole story. */
export function reportTexture() {
  const W = 900;
  const H = 1200;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  const grad = g.createLinearGradient(0, 0, 0, H);
  grad.addColorStop(0, "rgba(34,42,66,0.96)");
  grad.addColorStop(1, "rgba(16,20,34,0.96)");
  rr(g, 8, 8, W - 16, H - 16, 36);
  g.fillStyle = grad;
  g.fill();
  g.strokeStyle = "rgba(190,205,235,0.35)";
  g.lineWidth = 3;
  g.stroke();

  g.fillStyle = "#9fb0d2";
  g.font = `600 26px ${MONO}`;
  g.fillText("RADIOLOGY · FICTIONAL RECORD", 60, 90);
  g.fillText("MAR 09 2026", W - 250, 90);
  g.fillStyle = "#d8def0";
  g.font = `700 64px ${FONT}`;
  g.fillText("CT CHEST", 60, 180);
  g.fillStyle = "#8f9bb8";
  g.font = `500 30px ${FONT}`;
  g.fillText("Indication: evaluate for pneumonia", 60, 232);

  const para = (y: number, lines: string[], color = "#7d89a6") => {
    g.fillStyle = color;
    g.font = `400 29px ${MONO}`;
    lines.forEach((l, i) => g.fillText(l, 60, y + i * 44));
  };
  g.fillStyle = "#b9c3dc";
  g.font = `700 28px ${MONO}`;
  g.fillText("FINDINGS", 60, 320);
  para(370, ["Lungs: no consolidation.", "No pleural effusion.", "Heart size normal.", "Mediastinum unremarkable."]);
  g.fillStyle = "#b9c3dc";
  g.font = `700 28px ${MONO}`;
  g.fillText("ADDITIONAL", 60, 580);
  para(630, ["8 mm solid nodule,", "right upper lobe."]);
  // THE sentence
  rr(g, 44, 708, W - 88, 112, 18);
  g.fillStyle = "rgba(255,181,71,0.16)";
  g.fill();
  g.strokeStyle = "rgba(255,181,71,0.9)";
  g.lineWidth = 3;
  g.stroke();
  g.fillStyle = "#ffcf85";
  g.font = `700 31px ${MONO}`;
  g.fillText("Recommend follow-up chest CT", 70, 756);
  g.fillText("in 6–12 months.", 70, 798);
  g.fillStyle = "#b9c3dc";
  g.font = `700 28px ${MONO}`;
  g.fillText("IMPRESSION", 60, 900);
  para(950, ["No evidence of pneumonia."], "#9aa6c2");
  g.fillStyle = "rgba(170,185,215,0.12)";
  [1030, 1070, 1110].forEach((y, i) => {
    rr(g, 60, y, W - 120 - i * 140, 14, 7);
    g.fill();
  });
  return tex(c);
}

/** Soft round sprite for glows and sparks. */
export function glowTexture() {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  const grd = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  grd.addColorStop(0, "rgba(255,255,255,1)");
  grd.addColorStop(0.2, "rgba(255,255,255,0.55)");
  grd.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grd;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

/** Sample filled pixels of text into points (x, y in world units, centered). */
export function textPoints(lines: string[], count: number, width: number, weight = 800) {
  const W = 1400;
  const lineH = 300;
  const H = lineH * lines.length;
  const c = document.createElement("canvas");
  c.width = W;
  c.height = H;
  const g = c.getContext("2d")!;
  g.fillStyle = "#fff";
  g.textAlign = "center";
  g.textBaseline = "middle";
  lines.forEach((l, i) => {
    let size = 250;
    g.font = `${weight} ${size}px ${FONT}`;
    while (g.measureText(l).width > W * 0.94 && size > 40) {
      size -= 6;
      g.font = `${weight} ${size}px ${FONT}`;
    }
    g.fillText(l, W / 2, lineH * i + lineH / 2);
  });
  const data = g.getImageData(0, 0, W, H).data;
  const pts: number[] = [];
  for (let y = 0; y < H; y += 3) for (let x = 0; x < W; x += 3) if (data[(y * W + x) * 4 + 3] > 128) pts.push(x, y);
  const out = new Float32Array(count * 3);
  const s = width / W;
  for (let i = 0; i < count; i++) {
    const k = ((Math.random() * (pts.length / 2)) | 0) * 2;
    out[i * 3] = (pts[k] - W / 2) * s + (Math.random() - 0.5) * s * 3;
    out[i * 3 + 1] = -(pts[k + 1] - H / 2) * s + (Math.random() - 0.5) * s * 3;
    out[i * 3 + 2] = (Math.random() - 0.5) * 0.35;
  }
  return out;
}
