import * as THREE from 'three';

// Procedural canvas textures, so the map needs no image assets.
// Each texture covers TEXTURE_TILE meters of world space (see buildArena).

const SIZE = 256;

function canvasTexture(draw, { color = true } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SIZE;
  draw(canvas.getContext('2d'), SIZE);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  if (color) tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

// 4x4 grid of 1 m cells with a heavier line every 4 m.
export function gridTexture(base = '#ffffff', line = '#c4cad3', major = '#9aa3b0') {
  return canvasTexture((g, s) => {
    g.fillStyle = base;
    g.fillRect(0, 0, s, s);
    g.strokeStyle = line;
    g.lineWidth = 2;
    for (let i = 1; i < 4; i++) {
      const p = (i * s) / 4;
      g.beginPath();
      g.moveTo(p, 0);
      g.lineTo(p, s);
      g.moveTo(0, p);
      g.lineTo(s, p);
      g.stroke();
    }
    g.strokeStyle = major;
    g.lineWidth = 4;
    g.strokeRect(0, 0, s, s);
  });
}

// Large panels with seams, for perimeter walls and structures.
export function panelTexture(base = '#ffffff', seam = '#aab1bb') {
  return canvasTexture((g, s) => {
    g.fillStyle = base;
    g.fillRect(0, 0, s, s);
    g.strokeStyle = seam;
    g.lineWidth = 3;
    g.strokeRect(1.5, 1.5, s - 3, s / 2 - 3);
    g.strokeRect(1.5, s / 2 + 1.5, s - 3, s / 2 - 3);
    g.fillStyle = seam;
    for (const [x, y] of [[12, 12], [s - 12, 12], [12, s - 12], [s - 12, s - 12]]) {
      g.beginPath();
      g.arc(x, y, 3, 0, Math.PI * 2);
      g.fill();
    }
  });
}

// Wall-run surface: dark panel with a glowing band and chevrons so these
// walls read instantly from across the map.
function drawWallRun(g, s, glowOnly) {
  g.fillStyle = glowOnly ? '#000000' : '#3a4758';
  g.fillRect(0, 0, s, s);
  if (!glowOnly) {
    g.strokeStyle = '#526175';
    g.lineWidth = 3;
    g.strokeRect(1.5, 1.5, s - 3, s - 3);
  }
  g.fillStyle = '#ffffff';
  g.fillRect(0, s * 0.46, s, s * 0.08);
  g.lineWidth = 10;
  g.strokeStyle = '#ffffff';
  for (let i = 0; i < 2; i++) {
    const x = s * (0.25 + i * 0.5);
    g.beginPath();
    g.moveTo(x - 18, s * 0.3);
    g.lineTo(x + 6, s * 0.38);
    g.lineTo(x - 18, s * 0.46 - 4);
    g.stroke();
  }
}

export function wallRunTextures() {
  return {
    map: canvasTexture((g, s) => drawWallRun(g, s, false)),
    emissiveMap: canvasTexture((g, s) => drawWallRun(g, s, true)),
  };
}

// Jump pad top: concentric rings and an arrow.
export function padTexture() {
  return canvasTexture((g, s) => {
    g.fillStyle = '#000000';
    g.fillRect(0, 0, s, s);
    g.strokeStyle = '#ffffff';
    for (const [r, w] of [[0.46, 10], [0.32, 6], [0.18, 4]]) {
      g.lineWidth = w;
      g.beginPath();
      g.arc(s / 2, s / 2, s * r, 0, Math.PI * 2);
      g.stroke();
    }
  }, { color: false });
}

// Building facade: two windows per 4 m tile with frames and a floor band.
export function facadeTexture(wall = '#eef0f2', glass = '#7f9bb5', frame = '#c9ced5') {
  return canvasTexture((g, s) => {
    g.fillStyle = wall;
    g.fillRect(0, 0, s, s);
    g.fillStyle = frame;
    g.fillRect(0, s * 0.9, s, s * 0.1); // floor band
    for (const x0 of [0.12, 0.58]) {
      const x = x0 * s;
      const y = 0.18 * s;
      const w = 0.3 * s;
      const h = 0.55 * s;
      g.fillStyle = frame;
      g.fillRect(x - 4, y - 4, w + 8, h + 8);
      const grad = g.createLinearGradient(0, y, 0, y + h);
      grad.addColorStop(0, '#a9c1d6');
      grad.addColorStop(1, glass);
      g.fillStyle = grad;
      g.fillRect(x, y, w, h);
      g.fillStyle = 'rgba(255,255,255,0.35)';
      g.beginPath();
      g.moveTo(x, y + h * 0.55);
      g.lineTo(x + w * 0.45, y);
      g.lineTo(x + w * 0.65, y);
      g.lineTo(x, y + h * 0.85);
      g.fill();
      g.fillStyle = frame;
      g.fillRect(x + w / 2 - 2, y, 4, h); // mullion
    }
  });
}

// Asphalt: dark, slightly mottled, with a dashed center line along X at the
// tile edge (the road is centered on z = 0, a tile boundary).
export function asphaltTexture() {
  return canvasTexture((g, s) => {
    g.fillStyle = '#4a4f57';
    g.fillRect(0, 0, s, s);
    for (let i = 0; i < 900; i++) {
      g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '0,0,0'},${Math.random() * 0.06})`;
      g.fillRect(Math.random() * s, Math.random() * s, 3, 3);
    }
    g.fillStyle = '#e8e2c8';
    g.fillRect(0, 0, s * 0.5, 5); // half of a 4 m tile: 2 m dash, 2 m gap
  });
}
