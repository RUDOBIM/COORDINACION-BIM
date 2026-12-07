import * as THREE from 'three';
import { computeBoundsTree, disposeBoundsTree, acceleratedRaycast } from 'three-mesh-bvh';

// selección rápida en modelos grandes: árbol BVH por geometría (se construye en segundo plano)
(THREE.BufferGeometry.prototype as any).computeBoundsTree = computeBoundsTree;
(THREE.BufferGeometry.prototype as any).disposeBoundsTree = disposeBoundsTree;
THREE.Mesh.prototype.raycast = acceleratedRaycast;
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { LoadedElement, LoadedModel } from './modelLoaders';

/** Configuración de la sección: un plano en el eje (0=X, 1=altura, 2=Y de Navisworks) o una caja. */
export type SectionCfg =
  | { kind: 'plane'; axis: number; pos: number; flip: boolean; bounds: THREE.Box3; rot?: number }
  | { kind: 'box'; box: THREE.Box3; bounds: THREE.Box3; rot?: number };
/** Las cajas y posiciones de la sección van en el marco del modelo: girado `rot` rad alrededor del eje vertical. */
/** Pintar de naranja las caras interiores de los elementos cortados por la sección. */
const CUT_FILL: boolean = false;

export function boxToFrame(box: THREE.Box3, rot: number): THREE.Box3 {
  if (!rot || box.isEmpty()) return box.clone();
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -rot);
  const out = new THREE.Box3();
  for (const x of [box.min.x, box.max.x]) for (const y of [box.min.y, box.max.y]) for (const z of [box.min.z, box.max.z]) out.expandByPoint(new THREE.Vector3(x, y, z).applyQuaternion(q));
  return out;
}

/** Visor three.js ligero para modelos GLB/IFC cargados por la plataforma. */
export class Viewer3D {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  controls: OrbitControls;
  models = new Map<string, LoadedModel>();
  private ro: ResizeObserver;
  private raf = 0;
  dirty = true;
  private markers = new THREE.Group();
  private ghostMats = new Map<THREE.Material, THREE.Material>();
  private highlighted: THREE.Mesh[] = [];
  private fullRatio = 1;
  private lowRes = false;
  private idleTimer = 0;
  /** Mientras la cámara se mueve en un modelo pesado se dibuja a menor resolución; al detenerse, a resolución completa. */
  private moving() {
    if (this.triCount < 1_500_000) return;
    if (!this.lowRes) {
      this.lowRes = true;
      this.renderer.setPixelRatio(Math.min(1, this.fullRatio) * (this.triCount > 6_000_000 ? 0.6 : 0.8));
    }
    clearTimeout(this.idleTimer);
    this.idleTimer = window.setTimeout(() => {
      this.lowRes = false;
      this.renderer.setPixelRatio(this.fullRatio);
      this.dirty = true;
    }, 180);
  }
  private triCount = 0;
  private ghosted = false;
  onPick?: (el: LoadedElement | null) => void;

  constructor(private host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, logarithmicDepthBuffer: true });
    this.fullRatio = Math.min(window.devicePixelRatio, 2);
    this.renderer.setPixelRatio(this.fullRatio);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';
    // el botón de la rueda es paneo: evita el desplazamiento automático del navegador (mueve toda la página)
    const noAutoScroll = (e: MouseEvent) => {
      if (e.button === 1) e.preventDefault();
    };
    this.renderer.domElement.addEventListener('mousedown', noAutoScroll);
    this.renderer.domElement.addEventListener('auxclick', noAutoScroll);
    this.scene.background = new THREE.Color('#e8edf3');
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.05, 50000);
    this.camera.position.set(30, 25, 30);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.addEventListener('change', () => {
      this.dirty = true;
      this.moving();
    });
    // Navegación (como Navisworks): rueda = acercar hacia el cursor · botón de la rueda = paneo ·
    // botón derecho = orbitar alrededor del punto donde se presionó (pivote) · izquierdo = orbitar / seleccionar
    this.controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: -1 as any };
    this.controls.zoomToCursor = true;
    this.installPivotOrbit();
    this.initSectionGizmo();
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0x8899aa, 1.6));
    const sun = new THREE.DirectionalLight(0xffffff, 1.4);
    sun.position.set(50, 100, 40);
    this.scene.add(sun);
    this.scene.add(this.markers);
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.resize();
    let down = { x: 0, y: 0 };
    this.renderer.domElement.addEventListener('pointerdown', (e) => (down = { x: e.clientX, y: e.clientY }));
    this.renderer.domElement.addEventListener('pointerup', (e) => {
      if (e.button !== 0 || this.gzDragged) return;
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return;
      const mk = this.onMarkerPick ? this.pickMarker(e.clientX, e.clientY) : null;
      if (mk) return this.onMarkerPick!(mk);
      this.onPick?.(this.pick(e.clientX, e.clientY));
    });
    const loop = () => {
      this.raf = requestAnimationFrame(loop);
      this.controls.update();
      if (this.dirty) {
        this.draw();
        this.dirty = false;
      }
    };
    loop();
  }

  /** Órbita con el botón derecho alrededor del punto del modelo donde se presionó. */
  private installPivotOrbit() {
    const el = this.renderer.domElement;
    const pivotMark = new THREE.Mesh(
      new THREE.SphereGeometry(1, 16, 12),
      new THREE.MeshBasicMaterial({ color: 0xf97316, depthTest: false, transparent: true, opacity: 0.9 })
    );
    pivotMark.renderOrder = 1000;
    pivotMark.visible = false;
    this.scene.add(pivotMark);
    let drag: { x: number; y: number; pivot: THREE.Vector3; id: number } | null = null;
    el.addEventListener('contextmenu', (e) => e.preventDefault());
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 2) return;
      const pivot = this.pickPoint(e.clientX, e.clientY) ?? this.controls.target.clone();
      drag = { x: e.clientX, y: e.clientY, pivot, id: e.pointerId };
      el.setPointerCapture(e.pointerId);
      const d = this.camera.position.distanceTo(pivot);
      pivotMark.position.copy(pivot);
      pivotMark.scale.setScalar(Math.max(0.02, d * 0.006));
      pivotMark.visible = true;
      this.dirty = true;
    });
    el.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x;
      const dy = e.clientY - drag.y;
      drag.x = e.clientX;
      drag.y = e.clientY;
      const k = 0.006;
      const up = new THREE.Vector3(0, 1, 0);
      const right = new THREE.Vector3().subVectors(this.controls.target, this.camera.position).cross(up).normalize();
      const qYaw = new THREE.Quaternion().setFromAxisAngle(up, -dx * k);
      const qPitch = new THREE.Quaternion().setFromAxisAngle(right, -dy * k);
      const q = qYaw.clone().multiply(qPitch);
      const rot = (v: THREE.Vector3, qq: THREE.Quaternion) => v.sub(drag!.pivot).applyQuaternion(qq).add(drag!.pivot);
      const pos = rot(this.camera.position.clone(), q);
      const tgt = rot(this.controls.target.clone(), q);
      // no pasar por encima/debajo de la vertical (evita voltear la vista)
      const fwd = new THREE.Vector3().subVectors(tgt, pos).normalize();
      if (Math.abs(fwd.dot(up)) > 0.995) {
        const pos2 = rot(this.camera.position.clone(), qYaw);
        const tgt2 = rot(this.controls.target.clone(), qYaw);
        this.camera.position.copy(pos2);
        this.controls.target.copy(tgt2);
      } else {
        this.camera.position.copy(pos);
        this.controls.target.copy(tgt);
      }
      this.controls.update();
      this.dirty = true;
    });
    const end = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.id) return;
      drag = null;
      pivotMark.visible = false;
      this.dirty = true;
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }

  /** Punto 3D del modelo (o de una esfera) bajo el cursor. */
  pickPoint(cx: number, cy: number): THREE.Vector3 | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    const rc = new THREE.Raycaster();
    (rc as any).firstHitOnly = true;
    rc.setFromCamera(ndc, this.camera);
    const roots = [...this.models.values()].filter((m) => m.root.visible).map((m) => m.root);
    const hit = rc.intersectObjects([...roots, this.markers], true).find((h) => (h.object as THREE.Mesh).isMesh && (h.object.visible || h.object.userData.__proxied));
    return hit ? hit.point.clone() : null;
  }

  resize() {
    const w = this.host.clientWidth || 1;
    const h = this.host.clientHeight || 1;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.dirty = true;
  }

  render() {
    this.draw();
  }

  addModel(m: LoadedModel) {
    this.models.set(m.id, m);
    this.scene.add(m.root);
    // los elementos del modelo no se mueven: matrices fijas (menos trabajo por cuadro)
    m.root.updateMatrixWorld(true);
    const meshes: THREE.Mesh[] = [];
    m.root.traverse((o) => {
      if (o !== m.root) o.matrixAutoUpdate = false;
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && mesh.geometry) {
        meshes.push(mesh);
        const g = mesh.geometry;
        this.triCount += (g.index ? g.index.count : g.getAttribute('position')?.count ?? 0) / 3;
      }
    });
    this.buildBvh(meshes);
    if (meshes.length > 1500) this.buildProxy(m, meshes);
    this.dirty = true;
  }

  /**
   * Vista fusionada: en modelos con miles de elementos, las geometrías se juntan por material en pocos
   * bloques (de miles de dibujos por cuadro a unas decenas). Los elementos originales quedan ocultos y se
   * siguen usando para seleccionar, resaltar y aislar.
   */
  private async buildProxy(m: LoadedModel, meshes: THREE.Mesh[]) {
    // matrices de cada elemento respecto a la raíz, tomadas al inicio (por si la raíz se mueve mientras se fusiona)
    m.root.updateMatrixWorld(true);
    const rootInv = new THREE.Matrix4().copy(m.root.matrixWorld).invert();
    const rel = new Map<THREE.Mesh, THREE.Matrix4>();
    meshes.forEach((mesh) => rel.set(mesh, new THREE.Matrix4().multiplyMatrices(rootInv, mesh.matrixWorld)));
    type Grp = { mat: THREE.Material; normal: boolean; list: THREE.Mesh[]; verts: number };
    const groups = new Map<string, Grp>();
    const ids = new Map<THREE.Material, number>();
    for (const mesh of meshes) {
      const mat = mesh.userData.__baseMaterial ?? mesh.material;
      const g = mesh.geometry;
      const pos = g.getAttribute('position');
      if (!mat || Array.isArray(mat) || !pos || pos.itemSize !== 3) continue;
      const mm = mat as any;
      if (mm.map || mm.vertexColors) continue; // texturas / multimaterial: se dibujan aparte
      if (!ids.has(mat)) ids.set(mat, ids.size);
      const normal = !!g.getAttribute('normal');
      const k = ids.get(mat) + (normal ? 'n' : 'f');
      let gr = groups.get(k);
      if (!gr) groups.set(k, (gr = { mat, normal, list: [], verts: 0 }));
      gr.list.push(mesh);
    }
    const proxy = new THREE.Group();
    proxy.name = '__proxy';
    proxy.userData.__proxy = true;
    const LIMIT = 3_000_000; // vértices por bloque
    const mtx = new THREE.Matrix4(), nmx = new THREE.Matrix3(), v = new THREE.Vector3();
    let work = 0;
    const flush = (gr: Grp, list: THREE.Mesh[]) => {
      let nv = 0, ni = 0;
      list.forEach((mesh) => {
        const g = mesh.geometry;
        const c = g.getAttribute('position').count;
        nv += c;
        ni += g.index ? g.index.count : c;
      });
      // centro del bloque (en doble precisión): las posiciones se guardan relativas a él para no perder
      // precisión con coordenadas georreferenciadas grandes (Float32 ≈ 7 cifras)
      const ctr = new THREE.Vector3();
      const bb = new THREE.Box3();
      list.forEach((mesh) => {
        const g = mesh.geometry;
        if (!g.boundingBox) g.computeBoundingBox();
        mtx.copy(rel.get(mesh)!);
        bb.union(g.boundingBox!.clone().applyMatrix4(mtx));
      });
      bb.getCenter(ctr);
      const P = new Float32Array(nv * 3);
      const N = gr.normal ? new Float32Array(nv * 3) : null;
      const I = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
      let vo = 0, io = 0;
      list.forEach((mesh) => {
        const g = mesh.geometry;
        const pa = g.getAttribute('position') as THREE.BufferAttribute;
        const na = g.getAttribute('normal') as THREE.BufferAttribute | undefined;
        mtx.copy(rel.get(mesh)!);
        nmx.getNormalMatrix(mtx);
        for (let i = 0; i < pa.count; i++) {
          v.fromBufferAttribute(pa, i).applyMatrix4(mtx);
          P[(vo + i) * 3] = v.x - ctr.x;
          P[(vo + i) * 3 + 1] = v.y - ctr.y;
          P[(vo + i) * 3 + 2] = v.z - ctr.z;
          if (N && na) {
            v.fromBufferAttribute(na, i).applyMatrix3(nmx).normalize();
            N[(vo + i) * 3] = v.x;
            N[(vo + i) * 3 + 1] = v.y;
            N[(vo + i) * 3 + 2] = v.z;
          }
        }
        if (g.index) {
          const ia = g.index;
          for (let i = 0; i < ia.count; i++) I[io + i] = ia.getX(i) + vo;
          io += ia.count;
        } else {
          for (let i = 0; i < pa.count; i++) I[io + i] = vo + i;
          io += pa.count;
        }
        vo += pa.count;
        mesh.visible = false;
        mesh.userData.__proxied = true;
      });
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(P, 3));
      if (N) geo.setAttribute('normal', new THREE.BufferAttribute(N, 3));
      geo.setIndex(new THREE.BufferAttribute(I, 1));
      geo.computeBoundingSphere();
      geo.computeBoundingBox();
      const pm = new THREE.Mesh(geo, gr.mat);
      pm.userData.__baseMaterial = gr.mat;
      pm.userData.__proxyMesh = true;
      pm.position.copy(ctr);
      pm.updateMatrix();
      pm.matrixAutoUpdate = false;
      pm.raycast = () => {}; // la selección usa los elementos originales
      proxy.add(pm);
    };
    for (const gr of groups.values()) {
      if (gr.list.length < 2) continue;
      let chunk: THREE.Mesh[] = [];
      let cv = 0;
      for (const mesh of gr.list) {
        const c = mesh.geometry.getAttribute('position').count;
        if (cv + c > LIMIT && chunk.length) {
          flush(gr, chunk);
          chunk = [];
          cv = 0;
        }
        chunk.push(mesh);
        cv += c;
        work += c;
        if (work > 400_000) {
          work = 0;
          await new Promise((r) => setTimeout(r, 0)); // deja respirar la página
          if (!this.models.has(m.id)) return;
        }
      }
      if (chunk.length) flush(gr, chunk);
    }
    if (!this.models.has(m.id)) return;
    m.root.add(proxy);
    proxy.updateMatrixWorld(true);
    // si había atenuación o corte activos, los bloques los toman también
    if (this.ghosted) proxy.children.forEach((c) => ((c as THREE.Mesh).material = this.ghostOf((c as THREE.Mesh).userData.__baseMaterial)));
    this.dirty = true;
  }

  /** Construye los árboles BVH por partes en momentos libres, sin congelar la página. */
  private buildBvh(meshes: THREE.Mesh[]) {
    const seen = new Set<THREE.BufferGeometry>();
    let i = 0;
    const step = (deadline?: { timeRemaining(): number }) => {
      const t0 = performance.now();
      while (i < meshes.length && (deadline ? deadline.timeRemaining() > 2 : performance.now() - t0 < 12)) {
        const g = meshes[i++].geometry as any;
        if (seen.has(g) || g.boundsTree || !g.getAttribute('position')) continue;
        seen.add(g);
        try {
          g.computeBoundsTree();
        } catch {
          /* geometría sin índice válido: se usa la selección normal */
        }
      }
      if (i < meshes.length) idle(step);
    };
    const idle = (cb: any) => ((window as any).requestIdleCallback ? (window as any).requestIdleCallback(cb, { timeout: 500 }) : setTimeout(cb, 16));
    idle(step);
  }

  removeModel(id: string) {
    const m = this.models.get(id);
    if (m)
      m.root.traverse((o) => {
        const g = (o as THREE.Mesh).geometry;
        if (g) this.triCount -= (g.index ? g.index.count : g.getAttribute('position')?.count ?? 0) / 3;
      });
    if (m) m.root.removeFromParent();
    this.models.delete(id);
    this.dirty = true;
  }

  setModelVisible(id: string, v: boolean) {
    const m = this.models.get(id);
    if (m) m.root.visible = v;
    this.dirty = true;
  }

  fitBox(box: THREE.Box3, pad = 1.4) {
    if (box.isEmpty()) return;
    const c = box.getCenter(new THREE.Vector3());
    const r = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 0.5) * pad;
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    if (dir.lengthSq() < 0.1) dir.set(1, 0.8, 1).normalize();
    const dist = r / Math.sin(THREE.MathUtils.degToRad(this.camera.fov / 2));
    this.controls.target.copy(c);
    this.camera.position.copy(c).addScaledVector(dir, dist);
    this.camera.near = Math.max(0.01, dist / 1000);
    this.camera.far = dist * 50 + 1000;
    this.camera.updateProjectionMatrix();
    this.dirty = true;
  }

  // ------------------------------------------------------------------ sección (plano X/Y/Z o caja) con pines
  /** Escena auxiliar de la sección (plano, caja y pines): se dibuja encima, sin recortarse. */
  private gz = new THREE.Scene();
  private gzPlane!: THREE.Mesh;
  private gzPlaneEdge!: THREE.LineSegments;
  private gzBox!: THREE.LineSegments;
  private gzCones: THREE.Mesh[] = [];
  private gzFrame = new THREE.Group();
  private secCfg: SectionCfg | null = null;
  private clipArr: THREE.Plane[] = [];
  private cutOn = false;
  private gzDrag: { cone: number; axis: number; sign: number; s0: number; v0: number; id: number; p0: THREE.Vector3 } | null = null;
  private gzHover = -1;
  private gzDragged = false;
  /** Se llama mientras el usuario arrastra un pin (nueva posición del plano o de la caja). */
  onSectionChange?: (cfg: SectionCfg) => void;

  private initSectionGizmo() {
    this.gz.add(new THREE.HemisphereLight(0xffffff, 0x667788, 1.8));
    const sun = new THREE.DirectionalLight(0xffffff, 1.2);
    sun.position.set(40, 80, 30);
    this.gz.add(sun);
    this.gzPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ color: 0xe9dfb8, transparent: true, opacity: 0.3, side: THREE.DoubleSide, depthWrite: false })
    );
    this.gzPlaneEdge = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.PlaneGeometry(1, 1)),
      new THREE.LineBasicMaterial({ color: 0xd6bc6a, transparent: true, opacity: 0.95, depthTest: false })
    );
    this.gzPlane.add(this.gzPlaneEdge);
    this.gzBox = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1, 1, 1)),
      new THREE.LineBasicMaterial({ color: 0xd6bc6a, transparent: true, opacity: 0.95, depthTest: false })
    );
    this.gzBox.renderOrder = 997;
    const coneGeo = new THREE.ConeGeometry(0.42, 1.15, 28);
    coneGeo.translate(0, 0.575, 0); // la base del cono queda en el plano / la cara
    for (let i = 0; i < 6; i++) {
      const c = new THREE.Mesh(coneGeo, new THREE.MeshLambertMaterial({ color: 0x4a90d9, emissive: 0x0b2a4a, depthTest: false, transparent: true, opacity: 0.95 }));
      c.renderOrder = 999;
      c.userData.cone = i;
      this.gzCones.push(c);
    }
    this.gzFrame.add(this.gzPlane, this.gzBox, ...this.gzCones);
    this.gz.add(this.gzFrame);
    this.gz.visible = false;

    const el = this.renderer.domElement;
    const ndcOf = (e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      return new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    };
    const coneAt = (e: PointerEvent) => {
      if (!this.secCfg) return -1;
      const rc = new THREE.Raycaster();
      rc.setFromCamera(ndcOf(e), this.camera);
      const hit = rc.intersectObjects(this.gzCones.filter((c) => c.visible), false)[0];
      return hit ? (hit.object.userData.cone as number) : -1;
    };
    // posición (parámetro s) sobre el eje del pin más cercana al rayo del ratón
    const axisParam = (e: PointerEvent, p0: THREE.Vector3, d: THREE.Vector3) => {
      const rc = new THREE.Raycaster();
      rc.setFromCamera(ndcOf(e), this.camera);
      const o = rc.ray.origin, r = rc.ray.direction;
      const w0 = p0.clone().sub(o);
      const b = d.dot(r), dd = d.dot(w0), ee = r.dot(w0);
      const den = 1 - b * b;
      if (den < 1e-4) return null;
      return (b * ee - dd) / den;
    };
    el.addEventListener(
      'pointerdown',
      (e) => {
        this.gzDragged = false;
        if (e.button !== 0) return;
        const i = coneAt(e);
        if (i < 0) return;
        e.stopImmediatePropagation();
        e.preventDefault();
        const cone = this.gzCones[i];
        const axis = cone.userData.axis as number, sign = cone.userData.sign as number;
        const d = new THREE.Vector3().setComponent(axis, sign).applyQuaternion(this.gzFrame.quaternion);
        const p0 = cone.getWorldPosition(new THREE.Vector3());
        const s0 = axisParam(e, p0, d);
        if (s0 === null) return;
        this.gzDrag = { cone: i, axis, sign, s0, v0: cone.position.getComponent(axis), id: e.pointerId, p0 };
        this.gzDragged = true;
        this.controls.enabled = false;
        el.setPointerCapture(e.pointerId);
        el.style.cursor = 'grabbing';
      },
      { capture: true }
    );
    el.addEventListener('pointermove', (e) => {
      if (this.gzDrag && e.pointerId === this.gzDrag.id && this.secCfg) {
        const g = this.gzDrag;
        const d = new THREE.Vector3().setComponent(g.axis, g.sign).applyQuaternion(this.gzFrame.quaternion);
        const s = axisParam(e, g.p0, d);
        if (s === null) return;
        const val = g.v0 + (s - g.s0) * g.sign;
        const cfg = this.secCfg;
        const b = cfg.bounds;
        const lo = b.min.getComponent(g.axis), hi = b.max.getComponent(g.axis);
        const pad = Math.max((hi - lo) * 0.25, 1);
        if (cfg.kind === 'plane') {
          cfg.pos = THREE.MathUtils.clamp(val, lo - pad, hi + pad);
        } else {
          const minGap = 0.05;
          if (g.sign < 0) cfg.box.min.setComponent(g.axis, THREE.MathUtils.clamp(val, lo - pad, cfg.box.max.getComponent(g.axis) - minGap));
          else cfg.box.max.setComponent(g.axis, THREE.MathUtils.clamp(val, cfg.box.min.getComponent(g.axis) + minGap, hi + pad));
        }
        this.updateSection();
        this.onSectionChange?.(cfg);
        return;
      }
      if (e.buttons) return;
      const i = coneAt(e);
      if (i !== this.gzHover) {
        if (this.gzHover >= 0) (this.gzCones[this.gzHover].material as THREE.MeshLambertMaterial).color.setHex(0x4a90d9);
        if (i >= 0) (this.gzCones[i].material as THREE.MeshLambertMaterial).color.setHex(0x7cc0ff);
        this.gzHover = i;
        el.style.cursor = i >= 0 ? 'grab' : '';
        this.dirty = true;
      }
    });
    const end = (e: PointerEvent) => {
      if (!this.gzDrag || e.pointerId !== this.gzDrag.id) return;
      this.gzDrag = null;
      this.controls.enabled = true;
      el.style.cursor = this.gzHover >= 0 ? 'grab' : '';
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }

  /** Caja de todos los modelos visibles (para los rangos de la herramienta de sección). */
  modelsBox(): THREE.Box3 {
    const box = new THREE.Box3();
    this.models.forEach((m) => m.root.visible && box.expandByObject(m.root));
    return box;
  }

  /** Activa la sección: un plano por eje (X, Y o Z) o una caja; null la quita. */
  setSectionTool(cfg: SectionCfg | null) {
    this.secCfg = cfg
      ? cfg.kind === 'plane'
        ? { ...cfg, bounds: cfg.bounds.clone() }
        : { ...cfg, box: cfg.box.clone(), bounds: cfg.bounds.clone() }
      : null;
    if (this.secCfg && this.secCfg.bounds.isEmpty()) this.secCfg = null;
    this.setCutStyle(!!this.secCfg);
    this.updateSection();
  }

  /** Compatibilidad: planos de corte sueltos (sin pines). */
  setSection(planes: THREE.Plane[]) {
    this.secCfg = null;
    this.gz.visible = false;
    this.renderer.clippingPlanes = planes;
    this.setCutStyle(planes.length > 0);
    this.dirty = true;
  }

  private updateSection() {
    const cfg = this.secCfg;
    if (!cfg) {
      this.gz.visible = false;
      this.clipArr = [];
      this.renderer.clippingPlanes = this.clipArr;
      this.dirty = true;
      return;
    }
    this.gz.visible = true;
    const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), cfg.rot ?? 0);
    this.gzFrame.quaternion.copy(q);
    const unit = (i: number, s: number) => new THREE.Vector3().setComponent(i, s);
    // plano en el marco del modelo -> plano en el mundo
    const wPlane = (nLocal: THREE.Vector3, pLocal: THREE.Vector3) =>
      new THREE.Plane().setFromNormalAndCoplanarPoint(nLocal.clone().applyQuaternion(q), pLocal.clone().applyQuaternion(q));
    this.gzCones.forEach((c) => (c.visible = false));
    if (cfg.kind === 'plane') {
      const a = cfg.axis;
      const sign = cfg.flip ? -1 : 1; // el pin apunta hacia el lado que se recorta
      const b = cfg.bounds;
      const size = b.getSize(new THREE.Vector3()).multiplyScalar(1.08);
      const c = b.getCenter(new THREE.Vector3()).setComponent(a, cfg.pos);
      this.clipArr = [wPlane(unit(a, -sign), c)];
      this.gzPlane.visible = true;
      this.gzBox.visible = false;
      this.gzPlane.position.copy(c);
      this.gzPlane.rotation.set(0, 0, 0);
      if (a === 0) {
        this.gzPlane.rotation.y = Math.PI / 2;
        this.gzPlane.scale.set(size.z, size.y, 1);
      } else if (a === 1) {
        this.gzPlane.rotation.x = -Math.PI / 2;
        this.gzPlane.scale.set(size.x, size.z, 1);
      } else this.gzPlane.scale.set(size.x, size.y, 1);
      const cone = this.gzCones[0];
      cone.visible = true;
      cone.position.copy(c);
      cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), unit(a, sign));
      cone.userData.axis = a;
      cone.userData.sign = sign;
    } else {
      const { min, max } = cfg.box;
      this.clipArr = [0, 1, 2].flatMap((i) => [wPlane(unit(i, 1), min.clone()), wPlane(unit(i, -1), max.clone())]);
      this.gzPlane.visible = false;
      this.gzBox.visible = true;
      const c = cfg.box.getCenter(new THREE.Vector3());
      const sz = cfg.box.getSize(new THREE.Vector3());
      this.gzBox.position.copy(c);
      this.gzBox.scale.set(Math.max(sz.x, 1e-3), Math.max(sz.y, 1e-3), Math.max(sz.z, 1e-3));
      let k = 0;
      for (const i of [0, 1, 2])
        for (const s of [-1, 1]) {
          const cone = this.gzCones[k++];
          cone.visible = true;
          cone.position.copy(c).setComponent(i, s < 0 ? min.getComponent(i) : max.getComponent(i));
          cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), unit(i, s));
          cone.userData.axis = i;
          cone.userData.sign = s;
        }
    }
    this.gz.updateMatrixWorld(true);
    this.renderer.clippingPlanes = this.clipArr;
    this.dirty = true;
  }

  /** Orientación dominante del modelo en planta (rad, 0..90°): según el área de sus caras verticales. */
  modelYaw(): number {
    const bins = new Float64Array(180); // medio grado
    const tris: { mesh: THREE.Mesh; n: number }[] = [];
    let total = 0;
    this.models.forEach((m) =>
      m.root.visible &&
      m.root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        const pos = mesh.isMesh ? mesh.geometry?.getAttribute('position') : null;
        if (!pos) return;
        const n = mesh.geometry.index ? mesh.geometry.index.count / 3 : pos.count / 3;
        tris.push({ mesh, n });
        total += n;
      })
    );
    if (!total) return 0;
    const stride = Math.max(1, Math.floor(total / 300000));
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
    for (const { mesh, n } of tris) {
      mesh.updateWorldMatrix(true, false);
      const pos = mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
      const idx = mesh.geometry.index;
      for (let t = 0; t < n; t += stride) {
        const i0 = idx ? idx.getX(t * 3) : t * 3, i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1, i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
        a.fromBufferAttribute(pos, i0).applyMatrix4(mesh.matrixWorld);
        b.fromBufferAttribute(pos, i1).applyMatrix4(mesh.matrixWorld);
        c.fromBufferAttribute(pos, i2).applyMatrix4(mesh.matrixWorld);
        e1.subVectors(b, a).cross(e2.subVectors(c, a));
        const area = e1.length();
        if (area < 1e-9) continue;
        const ny = e1.y / area;
        if (Math.abs(ny) > 0.3) continue; // solo caras verticales (muros, columnas, fachadas)
        let ang = Math.atan2(e1.z, e1.x) * (180 / Math.PI);
        ang = ((ang % 90) + 90) % 90;
        bins[Math.floor(ang * 2) % 180] += area;
      }
    }
    let best = 0, bestV = -1;
    for (let i = 0; i < 180; i++) {
      let v = 0;
      for (let k = -2; k <= 2; k++) v += bins[(i + k + 180) % 180] * (3 - Math.abs(k));
      if (v > bestV) (bestV = v), (best = i);
    }
    let deg = (best + 0.5) / 2;
    if (deg > 45) deg -= 90; // el giro más pequeño
    if (Math.abs(deg) < 0.6) deg = 0; // ya está a escuadra
    // atan2(z, x) mide desde +X hacia +Z; el giro alrededor de Y es el contrario
    return -deg * (Math.PI / 180);
  }

  /** Caja de los modelos visibles en el marco del modelo (girado `rot`), ajustada elemento por elemento. */
  modelsBoxInFrame(rot: number): THREE.Box3 {
    if (!rot) return this.modelsBox();
    const out = new THREE.Box3();
    const qi = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -rot);
    const p = new THREE.Vector3();
    this.models.forEach((m) =>
      m.root.visible &&
      m.root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh || !mesh.geometry) return;
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        mesh.updateWorldMatrix(true, false);
        const bb = mesh.geometry.boundingBox!;
        for (const x of [bb.min.x, bb.max.x]) for (const y of [bb.min.y, bb.max.y]) for (const z of [bb.min.z, bb.max.z])
          out.expandByPoint(p.set(x, y, z).applyMatrix4(mesh.matrixWorld).applyQuaternion(qi));
      })
    );
    return out;
  }

  /** Cara del corte en naranja: las caras interiores de los elementos cortados se pintan de color. */
  private setCutStyle(on: boolean) {
    // sin relleno de color en el corte: se ve solo el modelo (a petición del usuario)
    if (CUT_FILL === false) return;
    if (!on && !this.cutOn) return;
    this.cutOn = on;
    const seen = new Set<THREE.Material>();
    this.models.forEach((m) =>
      m.root.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const base = (mesh.userData.__baseMaterial ?? mesh.material) as THREE.Material | THREE.Material[];
        (Array.isArray(base) ? base : [base]).forEach((mat) => {
          if (!mat || seen.has(mat)) return;
          seen.add(mat);
          if (mat.transparent && mat.opacity < 0.99) return; // vidrios: sin color de corte
          if (on) {
            if (!mat.userData.__cutPatched) {
              mat.userData.__cutPatched = true;
              const prev = mat.onBeforeCompile;
              mat.onBeforeCompile = (sh, r) => {
                prev?.call(mat, sh, r);
                sh.fragmentShader = sh.fragmentShader.replace(
                  '#include <dithering_fragment>',
                  '#include <dithering_fragment>\n\tif (!gl_FrontFacing) gl_FragColor = vec4(0.93, 0.56, 0.22, 1.0);'
                );
              };
              const key = mat.customProgramCacheKey?.bind(mat);
              mat.customProgramCacheKey = () => (key ? key() : '') + '|cut';
            }
            if (mat.userData.__side0 !== undefined) return; // ya preparado
            mat.userData.__side0 = mat.side;
            mat.side = THREE.DoubleSide;
          } else if (mat.userData.__side0 !== undefined) {
            mat.side = mat.userData.__side0;
            delete mat.userData.__side0;
          } else return;
          mat.needsUpdate = true;
        });
      })
    );
    this.dirty = true;
  }

  /** Dibuja la escena y, encima, la herramienta de sección (sin recortar). */
  private draw() {
    if (this.gz.visible) {
      const k = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * 0.07;
      const wp = new THREE.Vector3();
      this.gzCones.forEach((c) => c.visible && c.scale.setScalar(Math.max(0.01, this.camera.position.distanceTo(c.getWorldPosition(wp)) * k)));
    }
    this.renderer.render(this.scene, this.camera);
    if (this.gz.visible) {
      const clip = this.renderer.clippingPlanes;
      this.renderer.clippingPlanes = [];
      this.renderer.autoClear = false;
      this.renderer.render(this.gz, this.camera);
      this.renderer.autoClear = true;
      this.renderer.clippingPlanes = clip;
    }
  }

  fitAll() {
    const box = new THREE.Box3();
    this.models.forEach((m) => m.root.visible && box.expandByObject(m.root));
    this.fitBox(box, 1.1);
  }

  pick(cx: number, cy: number): LoadedElement | null {
    const r = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    const rc = new THREE.Raycaster();
    (rc as any).firstHitOnly = true;
    rc.setFromCamera(ndc, this.camera);
    const roots = [...this.models.values()].filter((m) => m.root.visible).map((m) => m.root);
    const hit = rc.intersectObjects(roots, true).find((h) => (h.object as THREE.Mesh).isMesh && (h.object.visible || h.object.userData.__proxied));
    const uid = hit?.object.userData.__uid as string | undefined;
    if (!uid) return null;
    for (const m of this.models.values()) {
      const el = m.byUid.get(uid);
      if (el) return el;
    }
    return null;
  }

  private ghostOf(mat: THREE.Material) {
    let g = this.ghostMats.get(mat);
    if (!g) {
      g = new THREE.MeshBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.16, depthWrite: false });
      this.ghostMats.set(mat, g);
    }
    return g;
  }

  /** Resalta elementos (rojo/verde) y opcionalmente atenúa el resto. */
  highlight(groups: { el: LoadedElement; color: number }[], ghostOthers: boolean) {
    // ghostOthers sin grupos = atenuar todo el modelo (vista general de esferas)
    this.clearHighlight();
    if (ghostOthers) {
      this.ghosted = true;
      this.models.forEach((m) =>
        m.root.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (mesh.isMesh) mesh.material = this.ghostOf(mesh.userData.__baseMaterial);
        })
      );
    }
    // un material por color (compartido): con «todos los clashes» pueden ser miles de elementos
    const mats = new Map<string, THREE.Material>();
    groups.forEach(({ el, color }) =>
      el.meshes.forEach((mesh) => {
        const flat = !mesh.geometry.getAttribute('normal');
        const k = color + (flat ? 'f' : '');
        let mat = mats.get(k);
        if (!mat)
          mats.set(
            k,
            (mat = new THREE.MeshStandardMaterial({
              color,
              emissive: color,
              emissiveIntensity: 0.35,
              side: THREE.DoubleSide,
              flatShading: flat,
              // por encima de la vista fusionada del modelo
              polygonOffset: true,
              polygonOffsetFactor: -2,
              polygonOffsetUnits: -2,
            }))
          );
        mesh.material = mat;
        if (mesh.userData.__proxied) mesh.visible = true;
        this.highlighted.push(mesh);
      })
    );
    this.dirty = true;
  }

  clearHighlight() {
    new Set(this.highlighted.map((m) => m.material as THREE.Material)).forEach((m) => m.dispose());
    this.highlighted.forEach((m) => m.userData.__proxied && (m.visible = false));
    this.highlighted = [];
    {
      this.models.forEach((m) =>
        m.root.traverse((o) => {
          const mesh = o as THREE.Mesh;
          if (mesh.isMesh && mesh.userData.__baseMaterial) mesh.material = mesh.userData.__baseMaterial;
        })
      );
    }
    this.ghosted = false;
    this.dirty = true;
  }

  /**
   * Esferas de interferencias: sombreadas (3D), translúcidas y con su tamaño en metros.
   * Se dibujan como instancias (una sola llamada de dibujo por grupo), para miles de esferas.
   */
  setMarkers(
    points: { p: THREE.Vector3; color: number; active?: boolean; size?: number; opacity?: number; id?: string }[],
    size = 0.15,
    alwaysOnTop = false
  ) {
    this.markers.children.forEach((c: any) => {
      c.material?.dispose?.();
      if (c.isInstancedMesh) c.dispose?.();
    });
    this.markers.clear();
    const many = points.length > 3000;
    const geo = many
      ? (this.sphereGeoLow ?? (this.sphereGeoLow = new THREE.SphereGeometry(1, 14, 9)))
      : (this.sphereGeo ?? (this.sphereGeo = new THREE.SphereGeometry(1, 32, 20)));
    const mat = (opacity: number, active: boolean) =>
      new THREE.MeshStandardMaterial({
        color: 0xffffff,
        emissive: 0xffffff,
        emissiveIntensity: active ? 0.45 : 0.25,
        roughness: 0.35,
        metalness: 0.1,
        transparent: true,
        opacity,
        depthWrite: false,
        depthTest: !alwaysOnTop,
      });
    // grupos por (activa, opacidad): normalmente uno solo
    const groups = new Map<string, typeof points>();
    points.forEach((pt) => {
      const k = (pt.active ? 'a' : 'n') + (pt.opacity ?? 0.75).toFixed(2);
      const l = groups.get(k);
      if (l) l.push(pt);
      else groups.set(k, [pt]);
    });
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), col = new THREE.Color();
    groups.forEach((list, k) => {
      const active = k[0] === 'a';
      const material = mat(list[0].opacity ?? 0.75, active);
      // el emisivo toma el color de cada instancia
      material.onBeforeCompile = (sh) => {
        sh.fragmentShader = sh.fragmentShader.replace('vec3 totalEmissiveRadiance = emissive;', 'vec3 totalEmissiveRadiance = emissive * vColor;');
      };
      const im = new THREE.InstancedMesh(geo, material, list.length);
      list.forEach((pt, i) => {
        sc.setScalar((pt.size ?? size) * (active ? 1.5 : 1));
        m4.compose(pt.p, q, sc);
        im.setMatrixAt(i, m4);
        im.setColorAt(i, col.setHex(pt.color));
      });
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
      im.computeBoundingSphere();
      im.renderOrder = active ? 999 : 10;
      im.userData.markerIds = list.map((pt) => pt.id);
      this.markers.add(im);
    });
    this.dirty = true;
  }

  private sphereGeoLow?: THREE.SphereGeometry;
  private sphereGeo?: THREE.SphereGeometry;
  private overlay: THREE.Object3D | null = null;
  onMarkerPick?: (id: string) => void;

  /** Objeto auxiliar (p. ej. plano del mapa de calor). */
  setOverlay(o: THREE.Object3D | null) {
    if (this.overlay) {
      this.scene.remove(this.overlay);
      this.overlay.traverse((x: any) => {
        x.geometry?.dispose?.();
        x.material?.map?.dispose?.();
        x.material?.dispose?.();
      });
    }
    this.overlay = o;
    if (o) this.scene.add(o);
    this.dirty = true;
  }

  pickMarker(cx: number, cy: number): string | null {
    if (!this.markers.children.length) return null;
    const r = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1);
    const rc = new THREE.Raycaster();
    rc.setFromCamera(ndc, this.camera);
    const hit = rc.intersectObjects(this.markers.children, false).find((h) => h.instanceId !== undefined && h.object.userData.markerIds?.[h.instanceId]);
    return hit ? (hit.object.userData.markerIds[hit.instanceId!] as string) : null;
  }

  snapshot(w = 800, h = 500, type = 'image/jpeg'): Promise<Blob> {
    const prev = new THREE.Vector2();
    this.renderer.getSize(prev);
    const prevAspect = this.camera.aspect;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.draw();
    return new Promise((res) =>
      this.renderer.domElement.toBlob(
        (b) => {
          this.renderer.setSize(prev.x, prev.y);
          this.camera.aspect = prevAspect;
          this.camera.updateProjectionMatrix();
          this.dirty = true;
          res(b!);
        },
        type,
        0.82
      )
    );
  }

  dispose() {
    cancelAnimationFrame(this.raf);
    this.ro.disconnect();
    this.controls.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
