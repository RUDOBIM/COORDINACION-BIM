import * as THREE from 'three';

/** Colores BIM Loading por nivel (hasta 3 niveles). */
export const LEVEL_BASE = {
  baja: new THREE.Color(0 / 255, 255 / 255, 255 / 255), // RGB 0,255,255  · Planta baja
  primer: new THREE.Color(127 / 255, 255 / 255, 212 / 255), // RGB 127,255,212 · Primer nivel
  azotea: new THREE.Color(255 / 255, 105 / 255, 180 / 255), // RGB 255,105,180 · Azotea
};

export type PaletteId = 'bimloading' | 'viridis' | 'arcoiris' | 'termico' | 'oceano';

export const PALETTES: Record<PaletteId, { label: string; stops: string[] }> = {
  bimloading: { label: 'BIM Loading (cian → aqua → rosa)', stops: ['#00ffff', '#7fffd4', '#ff69b4'] },
  viridis: { label: 'Viridis', stops: ['#440154', '#3b528b', '#21918c', '#5ec962', '#fde725'] },
  arcoiris: { label: 'Arcoíris', stops: ['#3b82f6', '#06b6d4', '#22c55e', '#eab308', '#f97316', '#ef4444'] },
  termico: { label: 'Térmico', stops: ['#1e3a8a', '#0ea5e9', '#fde047', '#f97316', '#dc2626'] },
  oceano: { label: 'Océano', stops: ['#e0f2fe', '#38bdf8', '#0284c7', '#1e3a8a'] },
};

export function samplePalette(stops: string[], t: number): THREE.Color {
  const x = Math.min(1, Math.max(0, t)) * (stops.length - 1);
  const i = Math.min(stops.length - 2, Math.floor(x));
  return new THREE.Color(stops[i]).lerp(new THREE.Color(stops[i + 1]), x - i);
}

/** Orden "constructivo" de un nivel: cimentación/sótano < planta baja < niveles numerados < azotea. */
function levelRank(name: string): number {
  const n = name.toLowerCase();
  if (/s[oó]tano|basement|cimentaci|subterr/.test(n)) return -10;
  if (/baja|ground|\bpb\b|planta\s*0\b/.test(n)) return 0;
  if (/azotea|roof|cubierta|techo/.test(n)) return 1000;
  const num = n.match(/(\d+)/);
  if (num) return 10 + parseInt(num[1], 10);
  if (/primer|first|1er/.test(n)) return 11;
  if (/segund|second|2do/.test(n)) return 12;
  if (/tercer|third|3er/.test(n)) return 13;
  return 500; // sin pista en el nombre: se ordena por altura
}

/** Asigna color a cada nivel. ≤3 niveles: colores BIM Loading; >3: degradado de la paleta elegida. */
export function levelColorMap(levels: { name: string; elevation: number }[], palette: PaletteId): Map<string, THREE.Color> {
  const sorted = [...levels].sort((a, b) => levelRank(a.name) - levelRank(b.name) || a.elevation - b.elevation);
  const out = new Map<string, THREE.Color>();
  if (sorted.length <= 3 && palette === 'bimloading') {
    const seq =
      sorted.length === 1 ? [LEVEL_BASE.baja] : sorted.length === 2 ? [LEVEL_BASE.baja, LEVEL_BASE.azotea] : [LEVEL_BASE.baja, LEVEL_BASE.primer, LEVEL_BASE.azotea];
    sorted.forEach((l, i) => out.set(l.name, seq[i].clone()));
    return out;
  }
  const stops = PALETTES[palette].stops;
  sorted.forEach((l, i) => out.set(l.name, samplePalette(stops, sorted.length === 1 ? 0 : i / (sorted.length - 1))));
  return out;
}

/** Densidad: número de interferencias dentro del radio r alrededor de cada punto. */
export function densities(points: THREE.Vector3[], r: number): number[] {
  const r2 = r * r;
  // rejilla espacial para no hacer N² con miles de puntos
  const cell = (v: THREE.Vector3) => `${Math.floor(v.x / r)},${Math.floor(v.y / r)},${Math.floor(v.z / r)}`;
  const grid = new Map<string, number[]>();
  points.forEach((p, i) => {
    const k = cell(p);
    if (!grid.has(k)) grid.set(k, []);
    grid.get(k)!.push(i);
  });
  return points.map((p) => {
    const cx = Math.floor(p.x / r), cy = Math.floor(p.y / r), cz = Math.floor(p.z / r);
    let n = 0;
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++)
        for (let dz = -1; dz <= 1; dz++)
          for (const j of grid.get(`${cx + dx},${cy + dy},${cz + dz}`) ?? []) if (points[j].distanceToSquared(p) <= r2) n++;
    return n;
  });
}

/** Plano horizontal con el mapa de calor (vista en planta) bajo las interferencias. */
export function heatPlane(points: THREE.Vector3[], radius: number, stops: string[]): THREE.Mesh | null {
  if (!points.length) return null;
  const box = new THREE.Box3().setFromPoints(points);
  const floorY = box.min.y - 0.05;
  box.expandByScalar(radius * 2);
  const size = box.getSize(new THREE.Vector3());
  const res = 256;
  const w = Math.max(size.x, 0.1), d = Math.max(size.z, 0.1);
  const grid = new Float32Array(res * res);
  const rx = (radius / w) * res, rz = (radius / d) * res;
  points.forEach((p) => {
    const u = ((p.x - box.min.x) / w) * res, v = ((p.z - box.min.z) / d) * res;
    const x0 = Math.max(0, Math.floor(u - 3 * rx)), x1 = Math.min(res - 1, Math.ceil(u + 3 * rx));
    const z0 = Math.max(0, Math.floor(v - 3 * rz)), z1 = Math.min(res - 1, Math.ceil(v + 3 * rz));
    for (let z = z0; z <= z1; z++)
      for (let x = x0; x <= x1; x++) {
        const g = Math.exp(-(((x - u) / rx) ** 2 + ((z - v) / rz) ** 2) / 2);
        grid[z * res + x] += g;
      }
  });
  let max = 0;
  grid.forEach((g) => (max = Math.max(max, g)));
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = res;
  const ctx = canvas.getContext('2d')!;
  const img = ctx.createImageData(res, res);
  for (let i = 0; i < grid.length; i++) {
    const t = max ? grid[i] / max : 0;
    if (t < 0.06) continue; // sin densidad relevante: transparente
    const c = samplePalette(stops, t);
    img.data[i * 4] = c.r * 255;
    img.data[i * 4 + 1] = c.g * 255;
    img.data[i * 4 + 2] = c.b * 255;
    img.data[i * 4 + 3] = Math.min(225, Math.pow(t, 0.6) * 225);
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(w, d),
    new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide })
  );
  mesh.rotation.x = -Math.PI / 2; // (x,y,0) → (x,0,-y): la fila 0 del lienzo (arriba) queda en z mínimo
  mesh.position.set(box.min.x + w / 2, floorY, box.min.z + d / 2);
  mesh.renderOrder = 5;
  return mesh;
}
