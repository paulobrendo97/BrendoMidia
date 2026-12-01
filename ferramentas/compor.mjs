#!/usr/bin/env node
// Compõe uma trilha original de academia (phonk/trap), sem direitos autorais, direto em WAV.
// Uso: node ferramentas/compor.mjs --bpm 130 --duracao 20 --saida musicas/x.wav [--estilo phonk|trap] [--semente 7] [--tom 0]
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const opc = (n, p) => { const i = args.indexOf(`--${n}`); return i >= 0 ? args[i + 1] : p; };
const BPM = Number(opc('bpm', 130));
const DUR = Number(opc('duracao', 20));
const SAIDA = path.resolve(opc('saida', 'musicas/trilha.wav'));
const ESTILO = opc('estilo', 'phonk');
const TOM = Number(opc('tom', 0)); // semitons
let semente = Number(opc('semente', 7));
const rand = () => ((semente = (semente * 1664525 + 1013904223) >>> 0) / 4294967296);

const SR = 44100;
const N = Math.ceil(DUR * SR);
const L = new Float32Array(N), R = new Float32Array(N);
const batida = 60 / BPM, passo = batida / 4, compasso = batida * 4;
const hz = (semi) => 440 * 2 ** ((semi + TOM) / 12);
const add = (t0, buf, ganho = 1, pan = 0) => {
  const i0 = Math.round(t0 * SR);
  const gl = ganho * Math.min(1, 1 - pan), gr = ganho * Math.min(1, 1 + pan);
  for (let i = 0; i < buf.length && i0 + i < N; i++) { if (i0 + i < 0) continue; L[i0 + i] += buf[i] * gl; R[i0 + i] += buf[i] * gr; }
};

function bumbo() {
  const n = Math.round(0.35 * SR), b = new Float32Array(n);
  let fase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const f = 48 + 140 * Math.exp(-t * 32);
    fase += (2 * Math.PI * f) / SR;
    b[i] = Math.tanh(1.8 * Math.sin(fase) * Math.exp(-t * 9)) + (i < 60 ? (rand() - 0.5) * 0.6 * (1 - i / 60) : 0);
  }
  return b;
}
function oitoOito(semi, dur) {
  const n = Math.round(dur * SR), b = new Float32Array(n);
  const f = hz(semi - 48);
  let fase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const glide = 1 + 0.5 * Math.exp(-t * 40);
    fase += (2 * Math.PI * f * glide) / SR;
    const env = Math.min(1, t * 200) * Math.min(1, (dur - t) * 30) * (0.75 + 0.25 * Math.exp(-t * 3));
    b[i] = Math.tanh(2.6 * Math.sin(fase)) * env; // saturação: harmônicos aparecem em alto-falante de celular
  }
  return b;
}
function ruido(dur, decai, passaAlta, passaBaixa = 1) {
  const n = Math.round(dur * SR), b = new Float32Array(n);
  let lp = 0, hpPrev = 0, hpOut = 0;
  for (let i = 0; i < n; i++) {
    const x = (rand() * 2 - 1) * Math.exp(-(i / SR) * decai);
    hpOut = passaAlta * (hpOut + x - hpPrev); hpPrev = x;
    lp += passaBaixa * (hpOut - lp);
    b[i] = lp;
  }
  return b;
}
function palma() {
  const b = new Float32Array(Math.round(0.25 * SR));
  for (const [atraso, g] of [[0, 0.7], [0.011, 0.8], [0.022, 1]]) {
    const r = ruido(0.22, 16, 0.92, 0.5);
    const i0 = Math.round(atraso * SR);
    for (let i = 0; i + i0 < b.length; i++) b[i + i0] += r[i] * g;
  }
  return b;
}
function sino(semi, dur = 0.2) { // cowbell do phonk
  const n = Math.round(dur * SR), b = new Float32Array(n);
  const f1 = hz(semi + 2), f2 = f1 * 1.4836;
  let lp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    const q = Math.sign(Math.sin(2 * Math.PI * f1 * t)) + Math.sign(Math.sin(2 * Math.PI * f2 * t));
    lp += 0.35 * (q - lp);
    b[i] = lp * Math.exp(-t * 14) * 0.5;
  }
  return b;
}
function subida(dur) {
  const n = Math.round(dur * SR), b = new Float32Array(n);
  let hpPrev = 0, hp = 0;
  for (let i = 0; i < n; i++) {
    const x = rand() * 2 - 1;
    hp = 0.97 * (hp + x - hpPrev); hpPrev = x;
    b[i] = hp * (i / n) ** 2;
  }
  return b;
}

// Padrões (16 passos por compasso).
const kicks = ESTILO === 'trap' ? [0, 7, 10] : [0, 3, 8, 10];
const palmas = [4, 12];
const progressao = [0, 0, -4, -2]; // um grau por compasso
const melodias = [
  [0, null, 0, null, 3, null, 0, 5, null, 3, null, 0, 7, null, 5, 3],
  [0, null, 0, null, 3, null, 7, null, 5, null, 3, null, 0, 3, null, 5],
];
const K = bumbo(), P = palma();
const compassos = Math.ceil(DUR / compasso);

// Estilo dark (darkwave): pad sombrio + arpejo com eco; bateria entra em --entrada compassos;
// --silencio a,b deixa um buraco (em segundos) para o "apagão" antes do drop.
function serra(f, dur, { ataque = 0.01, decai = 0, corte = 0.2, detune = [0] } = {}) {
  const n = Math.round(dur * SR), b = new Float32Array(n);
  const fases = detune.map(() => rand());
  let lp = 0;
  for (let i = 0; i < n; i++) {
    const t = i / SR;
    let x = 0;
    detune.forEach((d, k) => { fases[k] = (fases[k] + (f * (1 + d)) / SR) % 1; x += 2 * fases[k] - 1; });
    lp += corte * (x / detune.length - lp);
    const env = Math.min(1, t / ataque) * (decai ? Math.exp(-t * decai) : 1) * Math.min(1, (dur - t) * 8);
    b[i] = lp * env;
  }
  return b;
}
function seno(f, dur, decai = 0) {
  const n = Math.round(dur * SR), b = new Float32Array(n);
  for (let i = 0; i < n; i++) { const t = i / SR; b[i] = Math.sin(2 * Math.PI * f * t) * Math.min(1, t * 80) * Math.min(1, (dur - t) * 10) * (decai ? Math.exp(-t * decai) : 1); }
  return b;
}
if (ESTILO === 'dark') {
  const entrada = Number(opc('entrada', 3));
  const acordes = [[-12, -9, -5], [-16, -12, -9], [-9, -5, -2], [-14, -10, -7]]; // Am F C G (relativo a A4)
  for (let c = 0; c < compassos; c++) {
    const t0 = c * compasso;
    const ac = acordes[c % 4];
    const g = c < entrada ? 2 : 1; // intro mais presente, sem bateria
    // Pad: 3 serras desafinadas por nota, ataque lento.
    for (const nota of ac) add(t0, serra(hz(nota - 12), compasso + 0.3, { ataque: 0.35, corte: 0.035, detune: [-0.006, 0, 0.007] }), 0.16 * g, nota % 2 ? 0.25 : -0.25);
    // Arpejo em colcheias com eco (3/16).
    for (let s = 0; s < 8; s++) {
      const nota = ac[[0, 1, 2, 1, 0, 2, 1, 2][s]] + 12;
      const tt = t0 + s * passo * 2;
      add(tt, serra(hz(nota), 0.35, { decai: 9, corte: 0.12, detune: [0, 0.004] }), 0.22 * g, -0.2);
      add(tt + passo * 3, serra(hz(nota), 0.35, { decai: 9, corte: 0.08, detune: [0] }), 0.08 * g, 0.4);
    }
    if (c < entrada) { if (c === entrada - 1) add(t0, subida(compasso), 0.25); continue; }
    // Bateria: bumbo nos tempos 1 e 3, caixa longa no 2 e 4, chimbal no contratempo; sub no tom do acorde.
    [0, 8].forEach((s) => { add(t0 + s * passo, K, 0.9); add(t0 + s * passo, seno(hz(ac[0] - 24), passo * 8, 1.2), 0.5); });
    [4, 12].forEach((s) => add(t0 + s * passo, ruido(0.5, 7, 0.9, 0.35), 0.5));
    for (let s = 2; s < 16; s += 4) add(t0 + s * passo, ruido(0.06, 45, 0.98), 0.14, 0.35);
  }
  const sil = opc('silencio');
  if (sil) {
    const [a, b] = sil.split(',').map(Number);
    for (let i = Math.round(a * SR); i < Math.min(N, Math.round(b * SR)); i++) { L[i] = 0; R[i] = 0; }
  }
}

for (let c = 0; ESTILO !== 'dark' && ESTILO !== 'edm' && c < compassos; c++) {
  const t0 = c * compasso;
  const intro = c === 0;
  const raiz = progressao[c % progressao.length];
  const ultimo = c === compassos - 1;
  if (intro) add(t0, subida(compasso), 0.35);
  // Cowbell em toda a música (no intro, sozinho).
  melodias[c % 2].forEach((nota, s) => { if (nota !== null) add(t0 + s * passo, sino(nota + raiz + 12), intro ? 0.5 : 0.36, s % 2 ? 0.3 : -0.3); });
  // Chimbal: colcheias, com rufo no fim dos compassos pares.
  for (let s = 0; s < 16; s++) {
    const rufo = c % 2 === 1 && s >= 12;
    if (s % 2 === 0 || rufo) add(t0 + s * passo, ruido(0.05, 60, 0.98), (s % 4 === 0 ? 0.2 : 0.12) * (intro ? 0.6 : 1), 0.4);
  }
  if (intro) continue;
  kicks.forEach((s, k) => {
    const prox = kicks[k + 1] ?? 16;
    add(t0 + s * passo, K, 0.95);
    add(t0 + s * passo, oitoOito(raiz, (prox - s) * passo), 0.55);
  });
  if (!ultimo || true) palmas.forEach((s) => add(t0 + s * passo, P, 0.45));
}

// Estilo edm (house/big room): bumbo 4x4, supersaw com sidechain, baixo no contratempo, lead pluck,
// virada com rufo + riser antes de cada drop e impacto no drop.
// --estrutura: uma letra por compasso — i (intro com bumbo), b (build/virada), d (drop), q (respiro).
if (ESTILO === 'edm') {
  const estrutura = opc('estrutura', 'ibddddqd').split('');
  const acordes = [[-12, -9, -5], [-16, -12, -9], [-9, -5, -2], [-14, -10, -7]]; // Am F C G
  const lead = [12, null, 7, 12, null, 15, 12, null, 10, null, 7, null, 12, 14, null, 15];
  const sinth = { L: new Float32Array(N), R: new Float32Array(N) };
  const addS = (t0, buf, g = 1, pan = 0) => {
    const i0 = Math.round(t0 * SR);
    for (let i = 0; i < buf.length && i0 + i < N; i++) { sinth.L[i0 + i] += buf[i] * g * (1 - pan); sinth.R[i0 + i] += buf[i] * g * (1 + pan); }
  };
  const bombar = new Float32Array(N).fill(1); // sidechain: abaixa os synths a cada bumbo
  const rufo = (t0, dur) => { // caixa acelerando: colcheias → semicolcheias → fusas
    const fim = t0 + dur;
    for (let t = t0; t < fim - 0.01;) {
      const p = (t - t0) / dur;
      add(t, ruido(0.09, 30, 0.9, 0.45), 0.18 + 0.35 * p, (rand() - 0.5) * 0.3);
      t += p < 0.5 ? passo * 2 : p < 0.75 ? passo : passo / 2;
    }
  };
  const impacto = (t0) => {
    add(t0, seno(hz(-36), 0.9, 4), 0.9);
    add(t0, ruido(1.6, 2.2, 0.85, 0.6), 0.32, -0.2);
    add(t0, ruido(1.6, 2.2, 0.85, 0.6), 0.32, 0.2);
  };
  estrutura.forEach((tipo, c) => {
    const t0 = c * compasso;
    if (t0 >= DUR) return;
    const ac = acordes[c % 4];
    const corte = tipo === 'd' ? 0.22 : tipo === 'i' ? 0.06 : 0.04;
    const ganhoPad = tipo === 'd' ? 0.13 : 0.11;
    // Supersaw (7 vozes) segurando o acorde.
    for (const nota of ac) addS(t0, serra(hz(nota), compasso + 0.05, { ataque: tipo === 'd' ? 0.005 : 0.2, corte, detune: [-0.012, -0.007, -0.003, 0, 0.003, 0.007, 0.012] }), ganhoPad, nota % 2 ? 0.3 : -0.3);
    if (tipo === 'b' || tipo === 'q') {
      if (tipo === 'b') { add(t0, subida(compasso), 0.55); rufo(t0, compasso); }
      else rufo(t0 + compasso / 2, compasso / 2);
      if (estrutura[c + 1] === 'd') impacto((c + 1) * compasso);
      return;
    }
    for (let s = 0; s < 16; s += 4) { // 4x4
      add(t0 + s * passo, K, 0.95);
      const i0 = Math.round((t0 + s * passo) * SR);
      for (let i = 0; i < Math.round(batida * SR) && i0 + i < N; i++) bombar[i0 + i] = Math.min(bombar[i0 + i], 0.25 + 0.75 * Math.min(1, i / SR / (batida * 0.55)));
    }
    [4, 12].forEach((s) => add(t0 + s * passo, P, 0.42));
    for (let s = 2; s < 16; s += 4) add(t0 + s * passo, ruido(0.16, 22, 0.97), 0.16, 0.35); // chimbal aberto
    for (let s = 0; s < 16; s += 1) if (s % 2) add(t0 + s * passo, ruido(0.04, 70, 0.98), 0.07, -0.35);
    if (tipo === 'd') {
      for (let s = 2; s < 16; s += 4) add(t0 + s * passo, serra(hz(ac[0] - 24), passo * 1.6, { corte: 0.09, detune: [0, 0.01] }), 0.42); // baixo no contratempo
      lead.forEach((n, s) => { if (n !== null) addS(t0 + s * passo, serra(hz(n + ac[0] + 12), 0.22, { decai: 14, corte: 0.3, detune: [-0.005, 0.005] }), 0.13, s % 2 ? 0.25 : -0.25); });
    }
  });
  for (let i = 0; i < N; i++) { L[i] += sinth.L[i] * bombar[i]; R[i] += sinth.R[i] * bombar[i]; }
}

// Master: limita, normaliza para -1 dBFS e grava WAV 16-bit estéreo.
let pico = 0;
for (let i = 0; i < N; i++) { L[i] = Math.tanh(L[i] * 1.1); R[i] = Math.tanh(R[i] * 1.1); pico = Math.max(pico, Math.abs(L[i]), Math.abs(R[i])); }
const g = 0.89 / (pico || 1);
const dados = Buffer.alloc(44 + N * 4);
dados.write('RIFF', 0); dados.writeUInt32LE(36 + N * 4, 4); dados.write('WAVE', 8);
dados.write('fmt ', 12); dados.writeUInt32LE(16, 16); dados.writeUInt16LE(1, 20); dados.writeUInt16LE(2, 22);
dados.writeUInt32LE(SR, 24); dados.writeUInt32LE(SR * 4, 28); dados.writeUInt16LE(4, 32); dados.writeUInt16LE(16, 34);
dados.write('data', 36); dados.writeUInt32LE(N * 4, 40);
for (let i = 0; i < N; i++) {
  dados.writeInt16LE(Math.round(Math.max(-1, Math.min(1, L[i] * g)) * 32767), 44 + i * 4);
  dados.writeInt16LE(Math.round(Math.max(-1, Math.min(1, R[i] * g)) * 32767), 46 + i * 4);
}
fs.mkdirSync(path.dirname(SAIDA), { recursive: true });
fs.writeFileSync(SAIDA, dados);
console.log(JSON.stringify({ arquivo: SAIDA, bpm: BPM, duracao: DUR, estilo: ESTILO, dropEm: +compasso.toFixed(3) }));
