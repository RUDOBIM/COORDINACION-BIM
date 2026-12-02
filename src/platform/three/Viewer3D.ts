import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { LoadedElement, LoadedModel } from './modelLoaders';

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
  private ghosted = false;
  onPick?: (el: LoadedElement | null) => void;

  constructor(private host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, logarithmicDepthBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    host.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = 'block';
    this.scene.background = new THREE.Color('#e8edf3');
    this.camera = new THREE.PerspectiveCamera(50, 1, 0.05, 50000);
    this.camera.position.set(30, 25, 30);
    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.addEventListener('change', () => (this.dirty = true));
    // Navegación (como Navisworks): rueda = acercar hacia el cursor · botón de la rueda = paneo ·
    // botón derecho = orbitar alrededor del punto donde se presionó (pivote) · izquierdo = orbitar / seleccionar
    this.controls.mouseButtons = { LEFT: THREE.MOUSE.ROTATE, MIDDLE: THREE.MOUSE.PAN, RIGHT: -1 as any };
    this.controls.zoomToCursor = true;
    this.installPivotOrbit();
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
      if (e.button !== 0) return;
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 4) return;
      const mk = this.onMarkerPick ? this.pickMarker(e.clientX, e.clientY) : null;
      if (mk) return this.onMarkerPick!(mk);
      this.onPick?.(this.pick(e.clientX, e.clientY));
    });
    const loop = () => {
      this.raf = requestAnimationFrame(loop);
      this.controls.update();
      if (this.dirty) {
        this.renderer.render(this.scene, this.camera);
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
    rc.setFromCamera(ndc, this.camera);
    const roots = [...this.models.values()].filter((m) => m.root.visible).map((m) => m.root);
    const hit = rc.intersectObjects([...roots, this.markers], true).find((h) => (h.object as THREE.Mesh).isMesh && h.object.visible);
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
    this.renderer.render(this.scene, this.camera);
  }

  addModel(m: LoadedModel) {
    this.models.set(m.id, m);
    this.scene.add(m.root);
    this.dirty = true;
  }

  removeModel(id: string) {
    const m = this.models.get(id);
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

  // ------------------------------------------------------------------ sección (planos / caja)
  private sectionHelper: THREE.Box3Helper | null = null;

  /** Caja de todos los modelos visibles (para los rangos de la herramienta de sección). */
  modelsBox(): THREE.Box3 {
    const box = new THREE.Box3();
    this.models.forEach((m) => m.root.visible && box.expandByObject(m.root));
    return box;
  }

  /** Planos de corte globales (se oculta lo que queda del lado negativo de cualquiera de ellos). */
  setSection(planes: THREE.Plane[], helperBox?: THREE.Box3 | null) {
    this.renderer.clippingPlanes = planes;
    if (this.sectionHelper) {
      this.scene.remove(this.sectionHelper);
      this.sectionHelper.geometry.dispose();
      (this.sectionHelper.material as THREE.Material).dispose();
      this.sectionHelper = null;
    }
    if (helperBox && !helperBox.isEmpty()) {
      this.sectionHelper = new THREE.Box3Helper(helperBox.clone(), new THREE.Color(0xf97316));
      (this.sectionHelper.material as THREE.LineBasicMaterial).clippingPlanes = [];
      (this.sectionHelper.material as THREE.LineBasicMaterial).depthTest = false;
      this.sectionHelper.renderOrder = 998;
      this.scene.add(this.sectionHelper);
    }
    this.dirty = true;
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
    rc.setFromCamera(ndc, this.camera);
    const roots = [...this.models.values()].filter((m) => m.root.visible).map((m) => m.root);
    const hit = rc.intersectObjects(roots, true).find((h) => (h.object as THREE.Mesh).isMesh && h.object.visible);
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
        if (!mat) mats.set(k, (mat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.35, side: THREE.DoubleSide, flatShading: flat })));
        mesh.material = mat;
        this.highlighted.push(mesh);
      })
    );
    this.dirty = true;
  }

  clearHighlight() {
    new Set(this.highlighted.map((m) => m.material as THREE.Material)).forEach((m) => m.dispose());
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

  /** Esferas de interferencias: sombreadas (3D), translúcidas y con su tamaño en metros. */
  setMarkers(
    points: { p: THREE.Vector3; color: number; active?: boolean; size?: number; opacity?: number; id?: string }[],
    size = 0.15,
    alwaysOnTop = false
  ) {
    this.markers.children.forEach((c: any) => c.material?.dispose?.());
    this.markers.clear();
    const geo = this.sphereGeo ?? (this.sphereGeo = new THREE.SphereGeometry(1, 32, 20));
    points.forEach(({ p, color, active, size: s, opacity, id }) => {
      const m = new THREE.Mesh(
        geo,
        new THREE.MeshStandardMaterial({
          color,
          emissive: color,
          emissiveIntensity: active ? 0.45 : 0.25,
          roughness: 0.35,
          metalness: 0.1,
          transparent: true,
          opacity: opacity ?? 0.75,
          depthWrite: false,
          depthTest: !alwaysOnTop,
        })
      );
      m.position.copy(p);
      m.scale.setScalar((s ?? size) * (active ? 1.5 : 1));
      m.renderOrder = active ? 999 : 10;
      m.userData.markerId = id;
      this.markers.add(m);
    });
    this.dirty = true;
  }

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
    const hit = rc.intersectObjects(this.markers.children, false).find((h) => h.object.userData.markerId);
    return (hit?.object.userData.markerId as string) ?? null;
  }

  snapshot(w = 800, h = 500, type = 'image/jpeg'): Promise<Blob> {
    const prev = new THREE.Vector2();
    this.renderer.getSize(prev);
    const prevAspect = this.camera.aspect;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.render(this.scene, this.camera);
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
