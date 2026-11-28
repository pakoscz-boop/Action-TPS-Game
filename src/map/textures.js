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
