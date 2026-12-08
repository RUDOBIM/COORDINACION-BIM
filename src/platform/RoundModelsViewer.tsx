import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { ClashItem, ClashResult } from '../types';
import type { RoundModel } from './types';
import { Viewer3D, boxToFrame } from './three/Viewer3D';
import { SectionTool, SectionBar, SECTION_INITIAL, sectionCfg, applySectionDrag, type SectionState } from './SectionTool';
import { disposeModel, fetchWithProgress, loadModelBuffer, MODEL_ACCEPT, type LoadedElement, type LoadedModel } from './three/modelLoaders';
import { nwToScene } from './three/clashEngine';
import { generateClashSnapshotSvg } from '../utils/imageMatcher';
import { ensurePermission, getLinkedFolder } from './archive';
import { supabase } from './supabase';
import { ModelTransformControl } from './ModelTransformControl';
import { getClashLevel } from '../components/IFCViewerPanel';
import { useProject } from './ProjectShell';
import { listTracking } from './api';
import { clashMatchKey } from './clashKey';
import { memberKey, memberLabel, PRIORITY_LABEL, TRACKING_COLOR, TRACKING_LABEL, type Tracking, type TrackingStatus } from './types';
import { densities, levelColorMap, PALETTES, samplePalette, type PaletteId } from './levelColors';
import {
  AlertTriangle,
  Box,
  Building,
  CircleDot,
  CloudDownload,
  Crosshair,
  Eye,
  EyeOff,
  Flame,
  FolderOpen,
  Globe2,
  Layers,
  ListFilter,
  Loader2,
  Maximize,
  PanelRightClose,
  PanelRightOpen,
  Plus,
  Search,
  MessageSquare,
  ChevronDown,
  ChevronRight,
  Swords,
  UserCheck,
  FolderTree,
  UserPlus,
  BadgeCheck,
  Flag,
  ListChecks,
  CalendarClock,
} from 'lucide-react';

export interface ModelsViewerProps {
  projectId: string;
  roundId: string;
  roundModels: RoundModel[];
  clashes: ClashResult[];
  selectedClash: ClashResult | null;
  onSelectClash: (c: ClashResult) => void;
  units?: string;
  /** vista dividida: panel de fichas oculto al inicio */
  compact?: boolean;
  /** botones extra al final de la barra (p. ej. Modelos / Dividido) */
  toolbarExtra?: React.ReactNode;
  /** abre la ventana de comentarios de la interferencia (la misma de la tabla) */
  onOpenComments?: (c: ClashResult) => void;
  /** grupo de Navisworks mostrado en el modelo (compartido con la tabla Clash Results List) */
  focusGroup?: string;
  onFocusGroup?: (g: string) => void;
}

import { sessionCache, overviewShown, elementKeys, itemKeys, pickElement, cameraState } from './roundModelStore';

const UNIT_TO_M: Record<string, number> = { m: 1, cm: 0.01, mm: 0.001, ft: 0.3048, in: 0.0254, feet: 0.3048, inches: 0.0254 };
const STATUS: Record<string, { label: string; color: string }> = {
  new: { label: 'New', color: '#ef4444' },
  active: { label: 'Active', color: '#0ea5e9' },
  reviewed: { label: 'Reviewed', color: '#f97316' },
  approved: { label: 'Approved', color: '#22c55e' },
  resolved: { label: 'Resolved', color: '#eab308' },
};

const hex = (c: THREE.Color) => `#${c.getHexString()}`;

type AttrMode = 'grupo' | 'responsable' | 'asignado' | 'aprobo' | 'prioridad' | 'seguimiento' | 'compromiso';
type ColorMode = 'niveles' | 'estatus' | 'calor' | 'elementos' | AttrMode;
const ATTR_MODES: AttrMode[] = ['grupo', 'responsable', 'asignado', 'aprobo', 'prioridad', 'seguimiento', 'compromiso'];
const ATTR_PALETTE = ['#2563eb', '#f97316', '#16a34a', '#a855f7', '#0ea5e9', '#e11d48', '#ca8a04', '#14b8a6', '#7c3aed', '#db2777'];
const COLOR_MODES: { k: Exclude<ColorMode, 'calor'>; label: string; icon: React.ReactNode }[] = [
  { k: 'elementos', label: 'Elemento 1 / 2', icon: <Swords className="w-3.5 h-3.5" /> },
  { k: 'niveles', label: 'Nivel', icon: <Building className="w-3.5 h-3.5" /> },
  { k: 'estatus', label: 'Estatus', icon: <CircleDot className="w-3.5 h-3.5" /> },
  { k: 'grupo', label: 'Grupo', icon: <FolderTree className="w-3.5 h-3.5" /> },
  { k: 'responsable', label: 'Responsable', icon: <UserCheck className="w-3.5 h-3.5" /> },
  { k: 'asignado', label: 'Asignado', icon: <UserPlus className="w-3.5 h-3.5" /> },
  { k: 'aprobo', label: 'Aprobó', icon: <BadgeCheck className="w-3.5 h-3.5" /> },
  { k: 'prioridad', label: 'Prioridad', icon: <Flag className="w-3.5 h-3.5" /> },
  { k: 'seguimiento', label: 'Seguimiento', icon: <ListChecks className="w-3.5 h-3.5" /> },
  { k: 'compromiso', label: 'Compromiso', icon: <CalendarClock className="w-3.5 h-3.5" /> },
];

export function RoundModelsViewer({ projectId, roundId, roundModels, clashes, selectedClash, onSelectClash, units, compact, toolbarExtra, onOpenComments, focusGroup = '', onFocusGroup }: ModelsViewerProps) {
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(new Set());
  const hostRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<Viewer3D | null>(null);
  const [models, setModels] = useState<LoadedModel[]>(() => sessionCache.get(roundId) ?? []);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [onlyClash, setOnlyClash] = useState(false); // mostrar solo los modelos que participan en las interferencias
  const [modelsMenu, setModelsMenu] = useState(false);
  const [allClashes, setAllClashes] = useState(false); // resaltar los elementos de todas las interferencias
  type ViewSel = 'esferas' | 'todos' | 'clashes' | 'calor' | 'general' | 'modeloClashes' | 'modeloAtenuado';
  const [heatBy, setHeatBy] = useState<'todos' | 'nivel'>('todos'); // mapa de calor: de todos los clashes o de un nivel
  const [viewSel, setViewSel] = useState<ViewSel>('esferas'); // última vista general elegida en el menú
  const [sec, setSec] = useState<SectionState>(SECTION_INITIAL); // herramienta de sección
  const secBoxRef = useRef<{ key: string; box: THREE.Box3; rot: number }>({ key: '', box: new THREE.Box3(), rot: 0 });
  /** Marco de la sección (giro del edificio y su caja en ese marco), recalculado solo si cambian los modelos. */
  const secFrame = () => {
    const v = viewerRef.current;
    if (!v) return secBoxRef.current;
    const key = models.map((m) => m.id).join('|') + '#' + [...hidden].join('|') + '#' + (sec.align ? 'a' : 'n');
    if (secBoxRef.current.key !== key) {
      const rot = sec.align ? v.modelYaw() : 0;
      secBoxRef.current = { key, rot, box: v.modelsBoxInFrame(rot) };
    }
    return secBoxRef.current;
  };
  const [viewMenu, setViewMenu] = useState(false);
  const viewMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!viewMenu) return;
    const close = (e: MouseEvent) => {
      if (viewMenuRef.current && !viewMenuRef.current.contains(e.target as Node)) setViewMenu(false);
    };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [viewMenu]);
  const [colorMenu, setColorMenu] = useState(false);
  const colorMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!colorMenu) return;
    const close = (e: MouseEvent) => {
      if (colorMenuRef.current && !colorMenuRef.current.contains(e.target as Node)) setColorMenu(false);
    };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [colorMenu]);
  const [legendMenu, setLegendMenu] = useState(false);
  const legendMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!legendMenu) return;
    const close = (e: MouseEvent) => {
      if (legendMenuRef.current && !legendMenuRef.current.contains(e.target as Node)) setLegendMenu(false);
    };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [legendMenu]);
  const modelsMenuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!modelsMenu) return;
    const close = (e: MouseEvent) => {
      if (modelsMenuRef.current && !modelsMenuRef.current.contains(e.target as Node)) setModelsMenu(false);
    };
    window.addEventListener('mousedown', close);
    return () => window.removeEventListener('mousedown', close);
  }, [modelsMenu]);
  const [loading, setLoading] = useState<{ msg: string; pct: number } | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [ghost, setGhost] = useState(true);
  const [spheres, setSpheres] = useState(true);
  const [notFound, setNotFound] = useState('');
  const [panel, setPanel] = useState(true); // lista de conflictos (también en vista dividida)
  const [mode, setModeRaw] = useState<ColorMode>('niveles');
  const [attrFilter, setAttrFilter] = useState(''); // filtro por categoría del atributo (Responsable, Prioridad, …)
  const setMode = (m: ColorMode) => {
    if (m === mode) return;
    // al cambiar «Por:», se quita el filtro de la leyenda anterior (para no dejar filtros ocultos)
    if (mode === 'niveles') setLevel('');
    else if (mode === 'estatus') setStatus('');
    setAttrFilter('');
    setModeRaw(m);
  };
  const proj = useProject();
  const [tracking, setTracking] = useState<Map<string, Tracking>>(new Map());
  useEffect(() => {
    if (!['responsable', 'prioridad', 'seguimiento', 'compromiso'].includes(mode)) return;
    listTracking(projectId)
      .then((ts) => setTracking(new Map(ts.map((t) => [t.clash_key, t]))))
      .catch(() => {});
  }, [mode, projectId]);
  /** Categoría (clave, etiqueta y color) de cada interferencia según el atributo elegido. */
  const attrOf = useMemo(() => {
    if (!ATTR_MODES.includes(mode as AttrMode)) return null;
    const today = new Date().toISOString().slice(0, 10);
    const in7 = new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
    const names = new Map((proj?.members ?? []).map((m) => [memberKey(m).toLowerCase(), memberLabel(m)]));
    const dyn = new Map<string, string>(); // colores para valores libres (personas)
    const pal = (k: string) => {
      if (!dyn.has(k)) dyn.set(k, ATTR_PALETTE[dyn.size % ATTR_PALETTE.length]);
      return dyn.get(k)!;
    };
    const NONE = '#94a3b8';
    const fn = (c: ClashResult): { key: string; label: string; color: string } => {
      const t = tracking.get(clashMatchKey(c));
      const person = (v: string | null | undefined, none: string) => {
        const k = (v ?? '').trim();
        if (!k) return { key: '_none', label: none, color: NONE };
        return { key: k.toLowerCase(), label: names.get(k.toLowerCase()) ?? k, color: pal(k.toLowerCase()) };
      };
      switch (mode as AttrMode) {
        case 'responsable':
          return t?.responsible_email ? person(t.responsible_email, 'Sin responsable') : t?.responsible_discipline ? person(t.responsible_discipline, 'Sin responsable') : person('', 'Sin responsable');
        case 'grupo':
          return person(c.clashGroup, 'Sin grupo');
        case 'asignado':
          return person(c.assignedTo, 'Sin asignar');
        case 'aprobo':
          return person(c.approvedBy, 'Sin aprobar');
        case 'prioridad': {
          const p = t?.priority ?? 'media';
          return { key: p, label: PRIORITY_LABEL[p], color: p === 'alta' ? '#dc2626' : p === 'media' ? '#f59e0b' : '#22c55e' };
        }
        case 'seguimiento': {
          const st = (t?.tracking_status ?? 'abierta') as TrackingStatus;
          return { key: st, label: TRACKING_LABEL[st], color: TRACKING_COLOR[st] };
        }
        case 'compromiso': {
          const st = t?.tracking_status ?? 'abierta';
          if (!(st === 'abierta' || st === 'en_proceso')) return { key: 'cerrada', label: 'Cerrada', color: '#0ea5e9' };
          const d = t?.due_date;
          if (!d) return { key: 'sin_fecha', label: 'Sin fecha', color: NONE };
          if (d < today) return { key: 'vencida', label: 'Vencida', color: '#dc2626' };
          if (d <= in7) return { key: 'semana', label: 'Próximos 7 días', color: '#f59e0b' };
          return { key: 'posterior', label: 'En plazo', color: '#16a34a' };
        }
      }
    };
    const map = new Map<string, { key: string; label: string; color: string }>();
    clashes.forEach((c) => map.set(c.id, fn(c)));
    return map;
  }, [mode, clashes, tracking, proj?.members]);
  const [palette, setPalette] = useState<PaletteId>('bimloading');
  // vista general (todas las esferas) solo la primera vez que se abre la ronda; en la vista dividida
  // o al volver a esta vista se enfoca directamente la interferencia seleccionada
  const startOverview = !compact && !overviewShown.has(roundId);
  const [overview, setOverview] = useState(startOverview); // vista general: todas las interferencias como esferas
  const [level, setLevel] = useState('');
  const [status, setStatus] = useState('');
  const [q, setQ] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  const dirRef = useRef<HTMLInputElement>(null);
  const autoTried = useRef(false);
  const initialSel = useRef(selectedClash?.id);
  const listRef = useRef<HTMLDivElement>(null);

  // cámara guardada de esta ronda (al volver de otra visualización se conserva el zoom)
  const restored = useRef(false);
  const fittedFor = useRef<string | undefined>(cameraState.get(roundId)?.focus);
  useEffect(() => {
    const v = new Viewer3D(hostRef.current!);
    viewerRef.current = v;
    (sessionCache.get(roundId) ?? []).forEach((m) => v.addModel(m));
    const cam = cameraState.get(roundId);
    if (cam) {
      restored.current = true;
      setTimeout(() => {
        v.camera.position.set(...cam.pos);
        v.controls.target.set(...cam.target);
        const d = v.camera.position.distanceTo(v.controls.target);
        v.camera.near = Math.max(0.01, d / 1000);
        v.camera.far = d * 50 + 1000;
        v.camera.updateProjectionMatrix();
        v.controls.update();
        v.dirty = true;
      }, 40);
    } else if (sessionCache.get(roundId)?.length) setTimeout(() => v.fitAll(), 30);
    return () => {
      cameraState.set(roundId, {
        pos: v.camera.position.toArray() as [number, number, number],
        target: v.controls.target.toArray() as [number, number, number],
        focus: fittedFor.current,
      });
      v.setOverlay(null);
      v.dispose();
    };
  }, [roundId]);

  useEffect(() => {
    sessionCache.set(roundId, models);
  }, [models, roundId]);

  // al elegir otra interferencia desde la tabla del Detective se sale de la vista general
  // la primera selección es automática (el Detective elige la primera fila): se ignora
  const autoSel = useRef(startOverview);
  useEffect(() => {
    overviewShown.add(roundId);
  }, [roundId]);
  useEffect(() => {
    if (!selectedClash) return;
    if (autoSel.current && (initialSel.current === undefined || selectedClash.id === initialSel.current)) {
      autoSel.current = false;
      return;
    }
    autoSel.current = false;
    setOverview(false);
  }, [selectedClash?.id]);

  // ---------------- índice de elementos ----------------
  const index = useMemo(() => {
    // una llave puede tener varios elementos (el mismo Element ID en archivos distintos)
    const map = new Map<string, LoadedElement[]>();
    models.forEach((m) =>
      m.elements.forEach((e) =>
        elementKeys(e).forEach((k) => {
          const l = map.get(k);
          if (!l) map.set(k, [e]);
          else if (!l.includes(e)) l.push(e);
        })
      )
    );
    return map;
  }, [models, models.map((m) => m.transform?.scale).join()]);

  /** Puntos que vienen del punto de choque de Navisworks (no estimados): con ellos se valida la cercanía. */
  const posFromPoint = useMemo(() => new Set<THREE.Vector3>(), []);
  const find = (it?: ClashItem, near?: THREE.Vector3) => {
    // con punto de choque de Navisworks, el elemento debe estar a menos de 1.5 m de él
    const strict = near && posFromPoint.has(near) ? 1.5 : undefined;
    for (const k of itemKeys(it)) {
      const e = pickElement(index.get(k), models, it, near, strict);
      if (e) return e;
    }
    return undefined;
  };

  // ---------------- solo modelos en clash ----------------
  /** Modelos de los elementos en conflicto: del clash seleccionado, o de las interferencias filtradas en la vista general. */
  const clashModelIds = (list: ClashResult[]) => {
    const ids = new Set<string>();
    for (const c of list) {
      const a = find(c.item1), b = find(c.item2);
      if (a) ids.add(a.modelId);
      if (b) ids.add(b.modelId);
      if (ids.size === models.length) break;
    }
    return ids;
  };
  const applyVisibility = (h: Set<string>) => {
    setHidden(h);
    models.forEach((m) => viewerRef.current?.setModelVisible(m.id, !h.has(m.id)));
  };

  // ---------------- niveles, filtros, posiciones ----------------
  const factor = UNIT_TO_M[(units || 'm').toLowerCase()] ?? 1;
  const levelOf = useMemo(() => new Map(clashes.map((c) => [c.id, getClashLevel(c) || 'Sin nivel'])), [clashes]);

  /** Desfase entre coordenadas de Navisworks y de los modelos (mediana de elemento − punto). */
  const calibration = useMemo(() => {
    const d: THREE.Vector3[] = [];
    for (const c of clashes) {
      if (!c.clashPoint || d.length >= 200) continue;
      const a = find(c.item1), b = find(c.item2);
      if (!a && !b) continue;
      const box = new THREE.Box3();
      if (a && b) box.copy(a.box).intersect(b.box);
      if (box.isEmpty()) {
        box.makeEmpty();
        if (a) box.union(a.box);
        if (b) box.union(b.box);
      }
      const p = nwToScene({ x: c.clashPoint.x * factor, y: c.clashPoint.y * factor, z: c.clashPoint.z * factor });
      d.push(box.getCenter(new THREE.Vector3()).sub(p));
    }
    if (d.length < 2) return new THREE.Vector3();
    const med = (k: 'x' | 'y' | 'z') => d.map((v) => v[k]).sort((x, y) => x - y)[Math.floor(d.length / 2)];
    const v = new THREE.Vector3(med('x'), med('y'), med('z'));
    return v.length() > 0.5 ? v : new THREE.Vector3();
  }, [clashes, index, factor]);

  const posOf = useMemo(() => {
    const m = new Map<string, THREE.Vector3>();
    posFromPoint.clear();
    clashes.forEach((c) => {
      if (c.clashPoint) {
        const v = nwToScene({ x: c.clashPoint.x * factor, y: c.clashPoint.y * factor, z: c.clashPoint.z * factor }).add(calibration);
        posFromPoint.add(v);
        m.set(c.id, v);
      }
      else {
        const a = find(c.item1), b = find(c.item2);
        if (a || b) {
          const box = new THREE.Box3();
          if (a) box.union(a.box);
          if (b) box.union(b.box);
          m.set(c.id, box.getCenter(new THREE.Vector3()));
        }
      }
    });
    return m;
  }, [clashes, calibration, index]);

  const levels = useMemo(() => {
    const acc = new Map<string, { n: number; y: number }>();
    clashes.forEach((c) => {
      const l = levelOf.get(c.id)!;
      const a = acc.get(l) ?? { n: 0, y: 0 };
      a.n++;
      a.y += posOf.get(c.id)?.y ?? 0;
      acc.set(l, a);
    });
    return [...acc.entries()].map(([name, a]) => ({ name, count: a.n, elevation: a.y / a.n }));
  }, [clashes, levelOf, posOf]);

  const colors = useMemo(() => levelColorMap(levels, palette), [levels, palette]);

  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return clashes.filter((c) => {
      if (level && levelOf.get(c.id) !== level) return false;
      if (status && c.status !== status) return false;
      if (attrFilter && attrOf && attrOf.get(c.id)?.key !== attrFilter) return false;
      if (focusGroup && (c.clashGroup?.trim() || '') !== focusGroup) return false;
      if (s && ![c.name, c.item1?.itemName, c.item2?.itemName, c.guid, c.gridLocation, c.item1?.elementId, c.item2?.elementId].some((x) => String(x ?? '').toLowerCase().includes(s)))
        return false;
      return true;
    });
  }, [clashes, level, status, q, levelOf, attrFilter, attrOf, focusGroup]);

  const sceneSize = useMemo(() => {
    const box = new THREE.Box3();
    models.forEach((m) => m.root.visible && box.expandByObject(m.root));
    if (box.isEmpty()) filtered.forEach((c) => posOf.get(c.id) && box.expandByPoint(posOf.get(c.id)!));
    return box.isEmpty() ? 20 : box.getSize(new THREE.Vector3()).length();
  }, [models, filtered, posOf]);
  /** Radio de esfera: pequeño y proporcional al edificio (entre 8 y 30 cm). */
  const sphereR = Math.min(0.3, Math.max(0.08, sceneSize / 500));

  const heatRadius = Math.max(1.5, sceneSize / 30);
  const density = useMemo(() => {
    const pts = filtered.map((c) => posOf.get(c.id)).filter(Boolean) as THREE.Vector3[];
    const ds = densities(pts, heatRadius);
    const m = new Map<string, number>();
    let i = 0;
    filtered.forEach((c) => posOf.get(c.id) && m.set(c.id, ds[i++]));
    return { map: m, max: Math.max(1, ...ds) };
  }, [filtered, posOf, heatRadius]);

  // ---------------- interacción ----------------
  const select = (c: ClashResult) => {
    setOverview(false);
    onSelectClash(c);
  };
  // al seleccionar una interferencia las esferas se apagan solas (se pueden volver a prender con On)
  useEffect(() => {
    if (selectedClash && !overview) setSpheres(false);
  }, [selectedClash?.id]);

  useEffect(() => {
    const v = viewerRef.current;
    if (!v) return;
    v.onMarkerPick = (id) => {
      const c = clashes.find((x) => x.id === id);
      if (c) select(c);
    };
    v.onPick = (el) => {
      if (!el) return;
      const keys = new Set(elementKeys(el));
      const c = filtered.find((x) => itemKeys(x.item1).some((k) => keys.has(k)) || itemKeys(x.item2).some((k) => keys.has(k)));
      if (c) select(c);
    };
  }, [clashes, filtered, index]);

  // desplazar la lista a la ficha activa
  useEffect(() => {
    if (!selectedClash || overview) return;
    listRef.current?.querySelector(`[data-clash="${CSS.escape(selectedClash.id)}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }, [selectedClash?.id, overview]);

  // ---------------- carga de modelos ----------------
  const addModel = (m: LoadedModel) => {
    setModels((prev) => {
      const old = prev.find((p) => p.name === m.name);
      if (old && old.sizeBytes === m.sizeBytes) return prev;
      if (old) {
        // versión nueva del mismo archivo (se sustituyó el GLB en la ronda): reemplaza a la anterior
        viewerRef.current?.removeModel(old.id);
        disposeModel(old);
        prev = prev.filter((p) => p !== old);
      }
      m.id = m.name;
      m.elements.forEach((e) => (e.modelId = m.id));
      viewerRef.current?.addModel(m);
      if (prev.length === 0 && !restored.current) setTimeout(() => viewerRef.current?.fitAll(), 30);
      return [...prev, m];
    });
  };

  const loadBuffer = async (buf: ArrayBuffer, name: string, discipline = '') => {
    const m = await loadModelBuffer(buf, name, name, discipline, (msg, pct) => setLoading({ msg: `${name}: ${msg}`, pct: pct ?? 60 }));
    addModel(m);
  };

  const loadFiles = async (files: File[]) => {
    const errs: string[] = [];
    for (const f of files) {
      if (!/\.(ifc|glb|gltf|fbx|nwc|nwd)$/i.test(f.name)) continue;
      try {
        setLoading({ msg: `Leyendo ${f.name}…`, pct: 5 });
        await loadBuffer(await f.arrayBuffer(), f.name);
      } catch (e: any) {
        errs.push(`${f.name}: ${e.message}`);
      }
    }
    setErrors(errs);
    setLoading(null);
  };

  const viewable = roundModels.filter((m) => /^(ifc|glb|gltf|fbx)$/.test(m.format));
  // pendiente: no cargado, o cargado con otro tamaño (se sustituyó el archivo en la ronda)
  const pending = viewable.filter(
    (m) => !models.some((x) => x.name === m.name.replace(/\.[^.]+$/, '') && (!m.size || !x.sizeBytes || x.sizeBytes === m.size))
  );

  /** Carga los modelos registrados en la ronda: nube primero, luego carpeta de OneDrive vinculada. */
  const loadRoundModels = async (withGesture: boolean) => {
    const errs: string[] = [];
    let folder: any = null;
    for (const rm of pending) {
      try {
        let buf: ArrayBuffer | null = null;
        if (rm.storage_path) {
          setLoading({ msg: `Descargando ${rm.name}…`, pct: 5 });
          const { data, error } = await supabase.storage.from('models').createSignedUrl(rm.storage_path, 3600);
          if (error) throw error;
          buf = await fetchWithProgress(data.signedUrl, (msg, pct) => setLoading({ msg: `${rm.name}: ${msg}`, pct: pct ?? 20 }));
        } else if (rm.archive_path && withGesture) {
          if (!folder) {
            folder = await getLinkedFolder(projectId);
            if (!folder) throw new Error('vincula la carpeta de OneDrive del proyecto (pestaña Rondas) o elige la carpeta de modelos a mano.');
            if (!(await ensurePermission(folder, false))) throw new Error('no se concedió permiso para leer la carpeta de OneDrive.');
          }
          let dir = folder;
          const parts = rm.archive_path.split(/[\\/]/).filter(Boolean);
          for (const p of parts.slice(0, -1)) dir = await dir.getDirectoryHandle(p);
          const file: File = await (await dir.getFileHandle(parts[parts.length - 1])).getFile();
          setLoading({ msg: `Leyendo ${rm.name} desde OneDrive…`, pct: 10 });
          buf = await file.arrayBuffer();
        } else continue;
        await loadBuffer(buf, rm.name, rm.discipline ?? '');
      } catch (e: any) {
        errs.push(`${rm.name}: ${e.message}`);
      }
    }
    setErrors(errs);
    setLoading(null);
  };

  // carga automática de los modelos de la nube que falten: al abrir y también cuando la ronda cambia sus modelos
  // (p. ej. se sustituyeron los GLB) o llegan después de montar el visor. Cada archivo se intenta una vez.
  const triedPaths = useRef(new Set<string>());
  const pendingKey = pending.map((m) => `${m.storage_path}|${m.size}`).join(',');
  useEffect(() => {
    autoTried.current = true;
    const todo = pending.filter((m) => m.storage_path && !triedPaths.current.has(`${m.storage_path}|${m.size}`));
    if (!todo.length || loading) return;
    todo.forEach((m) => triedPaths.current.add(`${m.storage_path}|${m.size}`));
    loadRoundModels(false);
  }, [pendingKey]);

  // ---------------- dibujo ----------------
  /** Color de la categoría de una interferencia según «Por:» (nivel, estatus, responsable…, o densidad). */
  const catColor = (c: ClashResult): number => {
    if (mode === 'calor') {
      const t = density.max > 1 ? ((density.map.get(c.id) ?? 1) - 1) / (density.max - 1) : 0;
      return samplePalette(PALETTES.termico.stops, t).getHex();
    }
    if (mode === 'estatus') return new THREE.Color(STATUS[c.status]?.color ?? '#94a3b8').getHex();
    if (attrOf) return new THREE.Color(attrOf.get(c.id)?.color ?? '#94a3b8').getHex();
    return (colors.get(levelOf.get(c.id)!) ?? new THREE.Color('#94a3b8')).getHex();
  };
  const markerList = (activeId?: string) =>
    filtered
      .filter((c) => posOf.has(c.id))
      .map((c) => {
        if (mode === 'calor') {
          // el mapa de calor se expresa solo en el color de cada esfera
          const t = density.max > 1 ? ((density.map.get(c.id) ?? 1) - 1) / (density.max - 1) : 0;
          return { id: c.id, p: posOf.get(c.id)!, color: samplePalette(PALETTES.termico.stops, t).getHex(), size: sphereR, opacity: 0.75, active: c.id === activeId };
        }
        if (mode === 'estatus') {
          return { id: c.id, p: posOf.get(c.id)!, color: new THREE.Color(STATUS[c.status]?.color ?? '#94a3b8').getHex(), size: sphereR, opacity: 0.75, active: c.id === activeId };
        }
        if (attrOf) {
          return { id: c.id, p: posOf.get(c.id)!, color: new THREE.Color(attrOf.get(c.id)?.color ?? '#94a3b8').getHex(), size: sphereR, opacity: 0.75, active: c.id === activeId };
        }
        return { id: c.id, p: posOf.get(c.id)!, color: (colors.get(levelOf.get(c.id)!) ?? new THREE.Color('#94a3b8')).getHex(), size: sphereR, opacity: 0.75, active: c.id === activeId };
      });



  useEffect(() => {
    const v = viewerRef.current;
    if (!v) return;
    if (overview || !selectedClash) {
      setNotFound('');
      if (allClashes && models.length) {
        // todos los clashes (los filtrados): elemento 1 en rojo y elemento 2 en verde
        const g: { el: LoadedElement; color: number }[] = [];
        const seen = new Set<LoadedElement>();
        let miss = 0;
        filtered.forEach((c) => {
          const a = find(c.item1, posOf.get(c.id));
          const b = find(c.item2, posOf.get(c.id));
          if (!a && !b) miss++;
          // con «Por:» elegido en esta vista, ambos elementos toman el color de la categoría de la interferencia
          const ca = mode === 'elementos' ? 0xef4444 : catColor(c);
          const cb = mode === 'elementos' ? 0x22c55e : catColor(c);
          if (a && !seen.has(a)) { seen.add(a); g.push({ el: a, color: ca }); }
          if (b && !seen.has(b)) { seen.add(b); g.push({ el: b, color: cb }); }
        });
        v.highlight(g, ghost);
        if (miss) setNotFound(`${miss} de ${filtered.length} interferencias no tienen sus elementos en los modelos cargados.`);
      } else v.highlight([], models.length > 0 && ghost);
      // en «Todos los clashes» se ocultan las esferas (los elementos ya muestran las interferencias)
      v.setMarkers(spheres && !(allClashes && models.length) ? markerList() : []);
      return;
    }
    const a = find(selectedClash.item1, posOf.get(selectedClash.id));
    const b = find(selectedClash.item2, posOf.get(selectedClash.id));
    v.highlight([a && { el: a, color: 0xef4444 }, b && { el: b, color: 0x22c55e }].filter(Boolean) as any, ghost && !!(a || b));
    // con una ficha seleccionada las esferas se apagan solas; el botón On las vuelve a mostrar
    if (spheres) v.setMarkers(markerList(selectedClash.id));
    else v.setMarkers([]); // esferas apagadas: ninguna, ni la del clash seleccionado
    // encuadre: solo cuando cambia la interferencia (o llegan modelos), no al cambiar colores/esferas/atenuado
    const fitKey = `${selectedClash.id}|${models.length}`;
    const doFit = fittedFor.current !== fitKey;
    if (a || b) {
      if (doFit) v.fitBox(focusBox(selectedClash, a, b), 1.25);
      setNotFound(!a || !b ? `No se encontró ${!a ? `el elemento 1 (${selectedClash.item1?.itemName ?? ''})` : `el elemento 2 (${selectedClash.item2?.itemName ?? ''})`} en los modelos cargados.` : '');
    } else {
      setNotFound('Los elementos de esta interferencia no están en los modelos cargados (se buscan por Element ID / GUID). La cámara se centra en su punto de choque.');
      const p = posOf.get(selectedClash.id);
      if (p && doFit) v.fitBox(new THREE.Box3().setFromCenterAndSize(p, new THREE.Vector3(4, 4, 4)), 1.25);
    }
    fittedFor.current = fitKey;
  }, [selectedClash?.id, overview, models, index, ghost, mode, filtered, colors, posOf, density, spheres, allClashes, attrOf]);

  // sección: aplicar planos / caja
  useEffect(() => {
    const v = viewerRef.current;
    if (!v) return;
    const f = sec.mode === 'off' ? secBoxRef.current : secFrame();
    v.onSectionChange = (cfg) => setSec((s) => applySectionDrag(s, cfg));
    v.setSectionTool(sectionCfg(sec, f.box, f.rot));
  }, [sec, models, hidden]);

  // caja automática en el clash seleccionado (elemento más pequeño + margen)
  useEffect(() => {
    if (!sec.auto || overview || !selectedClash || !models.length) return;
    const a = find(selectedClash.item1, posOf.get(selectedClash.id));
    const b = find(selectedClash.item2, posOf.get(selectedClash.id));
    const vol = (bx: THREE.Box3) => {
      const s3 = bx.getSize(new THREE.Vector3());
      return s3.x * s3.y * s3.z;
    };
    let box: THREE.Box3 | null = null;
    if (a && b) box = (vol(a.box) <= vol(b.box) ? a.box : b.box).clone();
    else if (a || b) box = (a ?? b)!.box.clone();
    else {
      const p = posOf.get(selectedClash.id);
      if (p) box = new THREE.Box3().setFromCenterAndSize(p, new THREE.Vector3(1, 1, 1));
    }
    if (!box) return;
    box.expandByScalar(sec.margin);
    const fb = boxToFrame(box, secFrame().rot);
    setSec((s) => ({ ...s, mode: 'caja', box: { min: fb.min.toArray() as any, max: fb.max.toArray() as any } }));
    viewerRef.current?.fitBox(box, 1.3);
  }, [selectedClash?.id, sec.auto, sec.margin, overview, models.length, index]);

  /** Caja de enfoque del clash: la zona donde se cruzan los dos elementos (no los elementos completos). */
  const focusBox = (c: ClashResult, a?: LoadedElement | null, b?: LoadedElement | null) => {
    const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
    const size = (bx: THREE.Box3) => {
      const v = bx.getSize(new THREE.Vector3());
      return Math.max(v.x, v.y, v.z);
    };
    let center: THREE.Vector3;
    let s: number;
    const inter = a && b ? a.box.clone().intersect(b.box) : new THREE.Box3();
    const union = new THREE.Box3();
    if (a) union.union(a.box);
    if (b) union.union(b.box);
    const p = posOf.get(c.id);
    if (!inter.isEmpty()) {
      center = inter.getCenter(new THREE.Vector3());
      s = clamp(size(inter) * 2, 2.5, 10);
    } else if (p && union.clone().expandByScalar(2).containsPoint(p)) {
      center = p.clone();
      s = 4;
    } else {
      center = union.getCenter(new THREE.Vector3());
      s = clamp(Math.min(a ? size(a.box) : Infinity, b ? size(b.box) : Infinity), 2.5, 10);
    }
    return new THREE.Box3().setFromCenterAndSize(center, new THREE.Vector3(s, s, s));
  };

  /** Vista general por: esferas, clashes (todos resaltados), mapa de calor o modelo sin atenuar. */
  const viewBy = (k: ViewSel) => {
    setViewSel(k);
    const clashView = k === 'todos' || k === 'clashes' || k === 'modeloClashes' || k === 'modeloAtenuado';
    if (clashView) setModeRaw('elementos'); // rojo / verde hasta que se elija otro «Por:»
    else if (mode === 'elementos') setModeRaw('niveles');
    if (k === 'todos') {
      setLevel('');
      setStatus('');
      setQ('');
      setAttrFilter('');
      setAllClashes(true);
      goOverview(false);
      setSpheres(false);
      setGhost(true);
      return;
    }
    if (k === 'clashes' || k === 'modeloClashes' || k === 'modeloAtenuado') {
      setAllClashes(true);
      goOverview();
      setSpheres(false);
      setGhost(k !== 'modeloClashes');
      return;
    }
    setAllClashes(false);
    goOverview();
    if (k === 'esferas') {
      setGhost(true);
      if (mode === 'calor') setModeRaw('niveles');
    } else if (k === 'calor') {
      setGhost(true);
      setModeRaw('calor');
      setHeatBy('todos');
      setLevel('');
      setStatus('');
      setAttrFilter('');
    } else {
      // general sin atenuar: sin esferas, sin colores por categoría y sin filtros ocultos
      setGhost(false);
      setSpheres(false);
      if (mode === 'calor') setModeRaw('niveles');
      setLevel('');
      setStatus('');
      setAttrFilter('');
    }
  };

  const goOverview = (onlyPoints = !!(level || status || q || attrFilter), keepView = false) => {
    fittedFor.current = undefined;
    setOverview(true);
    if (!keepView) setSpheres(true);
    const v = viewerRef.current;
    if (!v) return;
    const box = new THREE.Box3();
    filtered.forEach((c) => posOf.get(c.id) && box.expandByPoint(posOf.get(c.id)!));
    if (!onlyPoints || box.isEmpty()) models.forEach((m) => m.root.visible && box.expandByObject(m.root));
    if (onlyPoints) box.expandByScalar(Math.max(1.5, sceneSize / 40));
    v.fitBox(box, 1.15);
  };

  // al filtrar por nivel / estatus se vuelve a la vista general encuadrando lo filtrado
  const firstFilter = useRef(true);
  useEffect(() => {
    if (firstFilter.current) {
      firstFilter.current = false;
      return;
    }
    // conserva el tipo de vista (clashes, general…): solo encuadra lo filtrado
    goOverview(!!(level || status || q || attrFilter || focusGroup), true);
  }, [level, status, attrFilter, focusGroup]);

  // al elegir un grupo: el modelo atenuado con los elementos de todos sus clashes resaltados (rojo / verde)
  useEffect(() => {
    if (!focusGroup) return;
    setViewSel('clashes');
    setAllClashes(true);
    setSpheres(false);
    setGhost(true);
    setModeRaw('elementos');
  }, [focusGroup]);

  // al elegir un grupo: encuadra TODOS los elementos que lo integran (no solo los puntos de choque)
  useEffect(() => {
    if (!focusGroup || !models.length) return;
    const v = viewerRef.current;
    if (!v) return;
    const box = new THREE.Box3();
    clashes.forEach((c) => {
      if ((c.clashGroup?.trim() || '') !== focusGroup) return;
      const p = posOf.get(c.id);
      const a = find(c.item1, p), b = find(c.item2, p);
      if (a) box.union(a.box);
      if (b) box.union(b.box);
      if (!a && !b && p) box.expandByPoint(p);
    });
    if (box.isEmpty()) return;
    const t = setTimeout(() => v.fitBox(box, 1.2), 30); // después del encuadre de la vista general
    return () => clearTimeout(t);
  }, [focusGroup, models.length, index]);

  // encuadre inicial en vista general cuando ya hay modelos
  useEffect(() => {
    if (overview && models.length && !restored.current) setTimeout(() => goOverview(), 60);
  }, [models.length]);

  const statusCounts = useMemo(() => {
    const m: Record<string, number> = {};
    clashes.forEach((c) => {
      if (level && levelOf.get(c.id) !== level) return;
      m[c.status] = (m[c.status] ?? 0) + 1;
    });
    return m;
  }, [clashes, level, levelOf]);

  /** Leyenda del atributo elegido: categorías con su color y cuántas interferencias tiene cada una. */
  const attrLegend = useMemo(() => {
    if (!attrOf) return [];
    const m = new Map<string, { key: string; label: string; color: string; count: number }>();
    clashes.forEach((c) => {
      if (level && levelOf.get(c.id) !== level) return;
      const a = attrOf.get(c.id)!;
      const e = m.get(a.key) ?? { ...a, count: 0 };
      e.count++;
      m.set(a.key, e);
    });
    return [...m.values()].sort((x, y) => (x.key === '_none' ? 1 : y.key === '_none' ? -1 : y.count - x.count));
  }, [attrOf, clashes, level, levelOf]);

  useEffect(() => {
    if (!onlyClash || !models.length) return;
    const ids = clashModelIds(selectedClash && !overview ? [selectedClash] : filtered);
    if (!ids.size) return; // sin elementos encontrados: se dejan los modelos como están
    applyVisibility(new Set(models.filter((m) => !ids.has(m.id)).map((m) => m.id)));
  }, [onlyClash, selectedClash?.id, overview, filtered, models, index]);

  const btn = 'flex items-center gap-1 rounded px-2 py-1';
  const seg = 'flex items-center gap-1 rounded px-2.5 py-1 border font-semibold transition';
  const segOn = 'bg-slate-100 text-slate-900 border-white';
  const segOff = 'border-slate-500 text-white hover:bg-slate-700';
  const viewOpts = [
                ['esferas', <CircleDot className="w-3.5 h-3.5 text-cyan-300" />, 'Esferas', 'Modelo atenuado con las esferas de las interferencias'],
                ['todos', <Swords className="w-3.5 h-3.5 text-amber-300" />, 'Todos los clashes', 'Quita los filtros (nivel, estatus, búsqueda) y resalta los elementos de todas las interferencias del proyecto'],
                ['clashes', <Swords className="w-3.5 h-3.5 text-red-400" />, 'Clashes', 'Elementos de las interferencias filtradas en rojo y verde'],
                ['calor', <Flame className="w-3.5 h-3.5 text-orange-400" />, 'Mapa de calor', 'Esferas coloreadas por densidad de interferencias'],
                ['general', <Box className="w-3.5 h-3.5 text-slate-300" />, 'General sin atenuar', 'Modelo completo con sus colores, sin esferas'],
                ['modeloClashes', <Swords className="w-3.5 h-3.5 text-green-400" />, 'Modelo con clashes', 'Modelo completo sin atenuar con los elementos de todas las interferencias en rojo y verde'],
                ['modeloAtenuado', <Swords className="w-3.5 h-3.5 text-slate-300" />, 'Modelo atenuado', 'Modelo atenuado (gris translúcido) con los elementos de las interferencias resaltados'],
              ] as const;
  /** Tipo de vista general activo (se muestra en el botón principal). */
  const viewOk: Record<string, boolean> = {
    todos: allClashes && ghost,
    clashes: allClashes && ghost,
    modeloClashes: allClashes && !ghost,
    modeloAtenuado: allClashes && ghost,
    general: !allClashes && !spheres && !ghost,
    calor: !allClashes && spheres && mode === 'calor',
    esferas: !allClashes && spheres && mode !== 'calor',
  };
  const viewKey: string | null = overview && viewOk[viewSel] ? viewSel : null;
  const viewCur = viewOpts.find((o) => o[0] === viewKey);
  /** Interferencias por grupo de Navisworks (para los encabezados de grupo de la lista). */
  const groupCounts = new Map<string, number>();
  filtered.forEach((c) => {
    const g = c.clashGroup?.trim();
    if (g) groupCounts.set(g, (groupCounts.get(g) ?? 0) + 1);
  });

  /** Lista de conflictos (dentro del visor, o como ventana aparte en la vista dividida). */
  const asidePanel = (panel || compact) && (

          <aside className={`${compact ? 'w-[250px] rounded-lg border border-slate-800 overflow-hidden' : 'w-[340px] border-l border-slate-800'} shrink-0 bg-slate-950 flex flex-col text-white text-xs`}>
            <div className="p-3 border-b border-slate-800 flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="font-bold flex items-center gap-1.5"><ListFilter className="w-4 h-4 text-cyan-300" /> Lista de conflictos</span>
                <span className="font-mono bg-blue-900/60 text-blue-200 rounded-full px-2">{filtered.length} de {clashes.length}</span>
              </div>
              {focusGroup && (
                <div className="flex items-center gap-1.5 rounded bg-amber-500/20 border border-amber-500/40 text-amber-100 px-2 py-1">
                  <FolderTree className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate flex-1">Grupo: <b>{focusGroup}</b></span>
                  <button onClick={() => onFocusGroup?.('')} className="text-amber-200 hover:text-white" title="Quitar el filtro de grupo">✕</button>
                </div>
              )}
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2 top-2 text-slate-500" />
                <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Buscar nombre, elemento, ID…" className="w-full bg-slate-900 border border-slate-700 rounded pl-7 pr-2 py-1.5" />
              </div>
              <div>
                <div className="text-slate-400 font-semibold mb-1 flex items-center gap-1"><Building className="w-3 h-3 text-emerald-400" /> Nivel de proyecto <span className="ml-auto font-mono">{levels.length} niveles</span></div>
                <select value={level} onChange={(e) => setLevel(e.target.value)} className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1.5">
                  <option value="">Todos los niveles ({clashes.length})</option>
                  {[...colors.keys()].map((l) => <option key={l} value={l}>{l} ({levels.find((x) => x.name === l)?.count})</option>)}
                </select>
              </div>
              <div>
                <div className="text-slate-400 font-semibold mb-1 flex items-center gap-1"><CircleDot className="w-3 h-3 text-sky-400" /> Estatus</div>
                <select value={status} onChange={(e) => setStatus(e.target.value)} className="w-full bg-slate-900 border border-slate-700 rounded px-2 py-1.5">
                  <option value="">Todos los estatus ({Object.values(statusCounts).reduce((a, b) => a + b, 0)})</option>
                  {Object.entries(STATUS).map(([k, st]) => <option key={k} value={k}>{st.label} ({statusCounts[k] ?? 0})</option>)}
                </select>
              </div>
            </div>
            <div ref={listRef} className="flex-1 overflow-y-auto p-2 flex flex-col gap-2">
              {filtered.slice(0, 600).map((c, i, arr) => {
                const grp = c.clashGroup?.trim() || '';
                const newGroup = grp && (i === 0 || (arr[i - 1].clashGroup?.trim() || '') !== grp);
                const lvl = levelOf.get(c.id)!;
                const col = colors.get(lvl);
                const active = !overview && selectedClash?.id === c.id;
                const st = STATUS[c.status] ?? { label: c.status, color: '#94a3b8' };
                return (
                  <React.Fragment key={c.id}>
                  {newGroup && (
                    <div className={`flex items-center gap-1 px-1 py-1 rounded text-[10px] font-bold uppercase tracking-wide ${focusGroup === grp ? 'bg-amber-500/25 text-amber-100' : 'text-amber-200'}`} title="Grupo de Navisworks">
                      <span
                        role="button"
                        onClick={() => {
                          const n = new Set(collapsedGroups);
                          if (n.has(grp)) n.delete(grp);
                          else n.add(grp);
                          setCollapsedGroups(n);
                        }}
                        className="p-0.5 rounded hover:bg-slate-800 cursor-pointer"
                        title={collapsedGroups.has(grp) ? 'Desplegar el grupo' : 'Plegar el grupo'}
                      >
                        {collapsedGroups.has(grp) ? <ChevronRight className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
                      </span>
                      <span
                        role="button"
                        onClick={() => onFocusGroup?.(focusGroup === grp ? '' : grp)}
                        className="flex items-center gap-1 flex-1 min-w-0 cursor-pointer hover:text-white"
                        title="Ver todos los clashes del grupo en el modelo"
                      >
                        <FolderTree className="w-3 h-3 shrink-0" /> <span className="truncate">{grp}</span>
                      </span>
                      <span className="text-slate-400 font-mono normal-case">{groupCounts.get(grp) ?? 0}</span>
                    </div>
                  )}
                  {!(grp && collapsedGroups.has(grp)) && (
                  <button
                    data-clash={c.id}
                    onClick={() => select(c)}
                    className={`text-left rounded-lg border p-2 transition flex gap-2 ${active ? 'border-blue-500 bg-blue-950/50 ring-1 ring-blue-500' : 'border-slate-800 bg-slate-900 hover:border-slate-600'}`}
                  >
                    {/* imagen del clash + botón de comentarios */}
                    <div className="shrink-0 flex flex-col gap-1 w-[92px]">
                    <img
                      src={c.imageUrl || generateClashSnapshotSvg(c)}
                      onError={(e) => {
                        const im = e.currentTarget;
                        if (im.dataset.fb !== '1') {
                          im.dataset.fb = '1';
                          im.src = generateClashSnapshotSvg(c);
                        }
                      }}
                      loading="lazy"
                      alt=""
                      className="w-[92px] h-[70px] shrink-0 rounded object-cover border border-slate-700 bg-slate-950"
                    />
                    {onOpenComments && (
                      <span
                        role="button"
                        tabIndex={0}
                        onClick={(e) => {
                          e.stopPropagation();
                          select(c);
                          onOpenComments(c);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.stopPropagation();
                            onOpenComments(c);
                          }
                        }}
                        className="flex items-center justify-center gap-1 rounded border border-slate-600 bg-slate-800 hover:bg-slate-700 hover:border-blue-400 text-[10px] font-semibold py-0.5 cursor-pointer"
                        title="Ver, agregar o editar comentarios de esta interferencia"
                      >
                        <MessageSquare className="w-3 h-3 text-blue-300" /> Comentario
                        {(c.comments?.length ?? 0) > 0 && <span className="rounded bg-blue-600 px-1 text-[9px]">{c.comments!.length}</span>}
                      </span>
                    )}
                    </div>
                    <div className="flex-1 min-w-0 flex flex-col gap-1">
                      <div className="flex items-center gap-1">
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ background: st.color }} />
                        <b className="flex-1 truncate">{c.name}</b>
                        <span className="text-[9px] font-bold rounded px-1 py-0.5 text-white shrink-0" style={{ background: st.color }}>{st.label.toUpperCase()}</span>
                      </div>
                      <div className="flex items-center justify-between gap-1">
                        <span className="flex items-center gap-1 text-[9px] rounded border border-slate-700 px-1 py-0.5 truncate">
                          <span className="w-1.5 h-1.5 rounded-full shrink-0" style={{ background: col ? hex(col) : '#94a3b8' }} /> <span className="truncate">{lvl}</span>
                        </span>
                        <span className="font-mono text-[10px] text-amber-300 shrink-0">{c.distance?.toFixed(3)} m</span>
                      </div>
                      <span className="truncate text-[10px]" title={c.item1?.itemName}><span className="inline-block w-1.5 h-1.5 rounded-full bg-red-500 mr-1" />{c.item1?.itemName}</span>
                      <span className="truncate text-[10px]" title={c.item2?.itemName}><span className="inline-block w-1.5 h-1.5 rounded-full bg-green-500 mr-1" />{c.item2?.itemName}</span>
                      {c.gridLocation && <span className="text-[9px] text-slate-500 truncate" title={c.gridLocation}>{c.gridLocation}</span>}
                      {grp && (
                        <span className="flex items-center gap-1 text-[9px] text-amber-200/90 truncate" title={`Grupo: ${grp}`}>
                          <FolderTree className="w-2.5 h-2.5 shrink-0" /> <span className="truncate">{grp}</span>
                        </span>
                      )}
                    </div>
                  </button>
                  )}
                  </React.Fragment>
                );
              })}
              {filtered.length > 600 && <div className="text-slate-500 p-2">Mostrando 600 de {filtered.length}. Usa los filtros.</div>}
              {filtered.length === 0 && <div className="text-slate-500 p-4 text-center">Sin interferencias con estos filtros.</div>}
            </div>
          </aside>
  );
  return (
    <div className={compact ? 'h-full w-full flex gap-3' : 'contents'}>
    <div className={`h-full ${compact ? 'flex-1 min-w-0' : 'w-full'} flex flex-col rounded-lg overflow-hidden border border-slate-800 bg-slate-900`}>
      {/* Barra superior */}
      <div className={`flex items-center ${compact ? 'flex-nowrap gap-1 px-2 min-h-[44px]' : 'flex-wrap gap-2 px-3'} py-2 bg-slate-900 text-white text-xs border-b border-slate-800`}>
        <div className="relative" ref={viewMenuRef}>
          <button onClick={() => setViewMenu(!viewMenu)} className={`${seg} ${overview ? segOn : segOff}`} title="Vista general del modelo: por esferas, clashes, mapa de calor o sin atenuar">
            {viewCur ? viewCur[1] : <Globe2 className="w-3.5 h-3.5" />}
            {!compact && (viewCur ? <span>Vista: <b>{viewCur[2]}</b></span> : ' Tipo de vista')}
            <ChevronDown className={`w-3.5 h-3.5 transition ${viewMenu ? 'rotate-180' : ''}`} />
          </button>
          {viewMenu && (
            <div className="absolute left-0 top-full mt-1 w-[230px] bg-slate-900 border border-slate-700 rounded-lg shadow-2xl z-50 text-white text-[11px] py-1">
              <div className="px-3 py-1 text-slate-400 font-semibold">Vista por:</div>
              {viewOpts.map(([k, icon, label, tip]) => {
                const active = k === viewKey;
                return (
                  <button key={k} title={tip} onClick={() => { setViewMenu(false); viewBy(k); }} className={`flex items-center gap-2 w-full text-left px-3 py-1.5 hover:bg-slate-800 ${active ? 'bg-slate-700' : ''}`}>
                    {icon}<span className="flex-1">{label}</span>
                  </button>
                );
              })}
            </div>
          )}
        </div>
        <input ref={fileRef} type="file" multiple accept={MODEL_ACCEPT} className="hidden" onChange={(e) => { const fl = Array.from(e.target.files ?? []); e.target.value = ''; loadFiles(fl); }} />
        <input ref={dirRef} type="file" multiple className="hidden" {...({ webkitdirectory: '', directory: '' } as any)} onChange={(e) => { const fl = Array.from(e.target.files ?? []); e.target.value = ''; loadFiles(fl); }} />
        {!compact && <span className="mx-1 h-5 w-px bg-slate-700" />}
        {viewKey !== 'general' && !compact && (
        <>
        {!compact && <span className="font-semibold text-slate-300">Esferas</span>}
        <button onClick={() => setSpheres(!spheres)} className={`${seg} ${spheres ? segOn : segOff}`} title={`Esferas: ${spheres ? 'encendidas' : 'apagadas'} (mostrar u ocultar)`}>
          {compact && <CircleDot className="w-3.5 h-3.5" />}{spheres ? 'On' : 'Off'}
        </button>
        <div className="relative" ref={colorMenuRef}>
          <button onClick={() => setColorMenu(!colorMenu)} className={`${seg} ${colorMenu ? segOn : segOff}`} title="Color de esferas por: nivel, estatus, responsable, asignado, aprobó, prioridad, seguimiento o compromiso">
            {mode === 'calor' ? (heatBy === 'nivel' ? <Building className="w-3.5 h-3.5" /> : <Swords className="w-3.5 h-3.5" />) : COLOR_MODES.find((o) => o.k === mode)?.icon ?? <Building className="w-3.5 h-3.5" />}
            <span className={compact ? 'max-w-[90px] truncate' : ''}>{!compact && 'Por: '}<b>{mode === 'calor' ? (heatBy === 'nivel' ? 'Nivel' : 'Todos los clashes') : COLOR_MODES.find((o) => o.k === mode)?.label}</b></span>
            <ChevronDown className={`w-3.5 h-3.5 transition ${colorMenu ? 'rotate-180' : ''}`} />
          </button>
          {colorMenu && (
            <div className="absolute left-0 top-full mt-1 w-[200px] bg-slate-900 border border-slate-700 rounded-lg shadow-2xl z-50 text-white text-[11px] py-1">
              <div className="px-3 py-1 text-slate-400 font-semibold">{mode === 'calor' ? 'Distribución de:' : 'Color de esferas por:'}</div>
              {mode === 'calor' && ([['todos', <Swords className="w-3.5 h-3.5" />, 'Todos los clashes'], ['nivel', <Building className="w-3.5 h-3.5" />, 'Nivel']] as const).map(([k, icon, label]) => (
                <button key={k} onClick={() => { setColorMenu(false); setHeatBy(k); if (k === 'todos') { setLevel(''); setStatus(''); setAttrFilter(''); } }} className={`flex items-center gap-2 w-full text-left px-3 py-1.5 hover:bg-slate-800 ${heatBy === k ? 'bg-slate-700' : ''}`}>
                  {icon}<span className="flex-1">{label}</span>
                </button>
              ))}
              {compact && mode === 'niveles' && !['todos', 'clashes', 'general', 'modeloClashes', 'modeloAtenuado'].includes(viewKey ?? '') && (
                <div className="px-3 py-1.5 border-b border-slate-700 flex items-center gap-2">
                  <span className="text-slate-400">Colores</span>
                  <select className="flex-1 bg-slate-800 border border-slate-600 rounded px-1 py-0.5" value={palette} onChange={(e) => setPalette(e.target.value as PaletteId)}>
                    {Object.entries(PALETTES).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}
                  </select>
                </div>
              )}
              {mode !== 'calor' && COLOR_MODES.filter((o) => o.k !== 'elementos' || allClashes).map((o) => (
                <button key={o.k} onClick={() => { setColorMenu(false); setMode(o.k); if (viewSel === 'calor' && overview) setViewSel('esferas'); }} className={`flex items-center gap-2 w-full text-left px-3 py-1.5 hover:bg-slate-800 ${mode === o.k ? 'bg-slate-700' : ''}`}>
                  {o.icon}<span className="flex-1">{o.label}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        </>
        )}
        {!compact && !['todos', 'clashes', 'general', 'modeloClashes', 'modeloAtenuado'].includes(viewKey ?? '') && mode !== 'calor' && (
        <select
          className={`bg-slate-800 border border-slate-600 rounded px-1.5 py-1 disabled:opacity-40 ${compact ? 'max-w-[110px]' : ''}`}
          value={palette}
          onChange={(e) => setPalette(e.target.value as PaletteId)}
          disabled={mode !== 'niveles'}
          title="Colores por nivel"
        >
          {Object.entries(PALETTES).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}
        </select>
        )}
        {viewKey !== 'general' && !compact && (mode !== 'calor' || heatBy === 'nivel') && (
        <div className="relative" ref={legendMenuRef}>
          <button onClick={() => setLegendMenu(!legendMenu)} className={`${seg} ${legendMenu ? segOn : segOff}`} title="Leyenda de las esferas: interferencias por nivel, por estatus o densidad">
            {COLOR_MODES.find((o) => o.k === mode)?.icon ?? <Flame className="w-3.5 h-3.5" />}
            {compact ? '' : mode === 'calor' ? ' Interferencias por nivel' : mode === 'elementos' ? ' Elementos en conflicto' : ` Interferencias por ${(COLOR_MODES.find((o) => o.k === mode)?.label ?? 'densidad').toLowerCase()}`}
            <ChevronDown className={`w-3.5 h-3.5 transition ${legendMenu ? 'rotate-180' : ''}`} />
          </button>
          {legendMenu && (
            <div className="absolute left-0 top-full mt-1 min-w-[240px] max-w-[300px] max-h-[60vh] overflow-auto bg-slate-900 border border-slate-700 rounded-lg shadow-2xl z-50 text-white text-[11px] px-2.5 py-2">
            {mode === 'niveles' || mode === 'calor' ? (
              <>
                <div className="font-bold mb-1 flex items-center gap-1"><Building className="w-3 h-3" /> Interferencias por nivel</div>
                <button onClick={() => setLevel('')} className={`flex items-center gap-1.5 w-full text-left rounded px-1 ${!level ? 'bg-slate-700' : ''}`}>
                  <Eye className="w-3 h-3 text-cyan-300" />
                  <span className="flex-1 font-semibold">Ver todo</span>
                  <span className="text-slate-400">{clashes.length}</span>
                </button>
                {[...colors.entries()].map(([name, c]) => (
                  <button key={name} onClick={() => setLevel(level === name ? '' : name)} className={`flex items-center gap-1.5 w-full text-left rounded px-1 ${level === name ? 'bg-slate-700' : ''}`}>
                    <span className="inline-block w-3 h-3 rounded-full border border-white/40" style={{ background: hex(c) }} />
                    <span className="truncate flex-1">{name}</span>
                    <span className="text-slate-400">{levels.find((l) => l.name === name)?.count}</span>
                  </button>
                ))}
              </>
            ) : mode === 'estatus' ? (
              <>
                <div className="font-bold mb-1 flex items-center gap-1"><CircleDot className="w-3 h-3" /> Interferencias por estatus</div>
                <button onClick={() => setStatus('')} className={`flex items-center gap-1.5 w-full text-left rounded px-1 ${!status ? 'bg-slate-700' : ''}`}>
                  <Eye className="w-3 h-3 text-cyan-300" />
                  <span className="flex-1 font-semibold">Ver todo</span>
                  <span className="text-slate-400 ml-3">{clashes.length}</span>
                </button>
                {Object.entries(STATUS).map(([k, st]) => (
                  <button key={k} onClick={() => setStatus(status === k ? '' : k)} className={`flex items-center gap-1.5 w-full text-left rounded px-1 ${status === k ? 'bg-slate-700' : ''}`}>
                    <span className="inline-block w-3 h-3 rounded-full border border-white/40" style={{ background: st.color }} />
                    <span className="flex-1">{st.label}</span>
                    <span className="text-slate-400 ml-3">{statusCounts[k] ?? 0}</span>
                  </button>
                ))}
              </>
            ) : mode === 'elementos' ? (
              <>
                <div className="font-bold mb-1 flex items-center gap-1"><Swords className="w-3 h-3" /> Elementos en conflicto</div>
                <div className="flex items-center gap-1.5 px-1"><span className="inline-block w-3 h-3 rounded-full border border-white/40 bg-red-500" /> Elemento 1</div>
                <div className="flex items-center gap-1.5 px-1"><span className="inline-block w-3 h-3 rounded-full border border-white/40 bg-green-500" /> Elemento 2</div>
                <div className="text-slate-400 mt-1 leading-snug">Elige otra opción en «Por:» para colorear y filtrar los elementos por nivel, estatus, responsable…</div>
              </>
            ) : attrOf ? (
              <>
                <div className="font-bold mb-1 flex items-center gap-1">{COLOR_MODES.find((o) => o.k === mode)?.icon} Interferencias por {COLOR_MODES.find((o) => o.k === mode)?.label.toLowerCase()}</div>
                <button onClick={() => setAttrFilter('')} className={`flex items-center gap-1.5 w-full text-left rounded px-1 ${!attrFilter ? 'bg-slate-700' : ''}`}>
                  <Eye className="w-3 h-3 text-cyan-300" />
                  <span className="flex-1 font-semibold">Ver todo</span>
                  <span className="text-slate-400 ml-3">{attrLegend.reduce((a, b) => a + b.count, 0)}</span>
                </button>
                {attrLegend.map((a) => (
                  <button key={a.key} onClick={() => setAttrFilter(attrFilter === a.key ? '' : a.key)} className={`flex items-center gap-1.5 w-full text-left rounded px-1 ${attrFilter === a.key ? 'bg-slate-700' : ''}`}>
                    <span className="inline-block w-3 h-3 rounded-full border border-white/40 shrink-0" style={{ background: a.color }} />
                    <span className="flex-1 truncate">{a.label}</span>
                    <span className="text-slate-400 ml-3">{a.count}</span>
                  </button>
                ))}
              </>
            ) : (
              <>
                <div className="font-bold mb-1 flex items-center gap-1"><Flame className="w-3 h-3 text-orange-400" /> Densidad de interferencias</div>
                <div className="h-2.5 w-48 rounded" style={{ background: `linear-gradient(90deg, ${PALETTES.termico.stops.join(',')})` }} />
                <div className="flex justify-between w-48 text-slate-400"><span>1</span><span>{density.max} en {heatRadius.toFixed(1)} m</span></div>
              </>
            )}
            </div>
          )}
        </div>
        )}
        {!compact && <span className="mx-1 h-5 w-px bg-slate-700" />}
        <button onClick={() => viewerRef.current?.fitAll()} className={`${btn} hover:bg-slate-700`} title="Ajustar a todo el modelo"><Maximize className="w-3.5 h-3.5" />{!compact && ' Ajustar'}</button>
        <label className="flex items-center gap-1" title="Atenuar modelo"><input type="checkbox" checked={ghost} onChange={(e) => { setGhost(e.target.checked); if (overview && allClashes && (viewSel === 'modeloClashes' || viewSel === 'modeloAtenuado' || viewSel === 'clashes' || viewSel === 'todos')) setViewSel(e.target.checked ? 'modeloAtenuado' : 'modeloClashes'); }} /> {compact ? 'Atenuar' : 'Atenuar modelo'}</label>
        <SectionTool sec={sec} setSec={setSec} compact={compact} />
        {models.length > 1 && (
          <button
            onClick={() => {
              const on = !onlyClash;
              setOnlyClash(on);
              if (!on) applyVisibility(new Set()); // apagar: se prenden todos los modelos
            }}
            className={`${seg} ${onlyClash ? 'bg-emerald-500 text-white border-emerald-400' : segOff}`}
            title={onlyClash ? 'Prender todos los modelos' : 'Dejar prendidos solo los modelos que tienen elementos en las interferencias (del clash seleccionado o de las filtradas)'}
          >
            <Layers className="w-3.5 h-3.5" /> {compact ? (onlyClash ? 'Clash' : 'Todos') : onlyClash ? 'Solo modelos en clash' : 'Todos los modelos'}
          </button>
        )}
        {(models.length > 0 || pending.length > 0) && (
          <div className="relative ml-auto" ref={modelsMenuRef}>
            <button onClick={() => setModelsMenu(!modelsMenu)} className={`${seg} ${modelsMenu ? segOn : segOff}`} title="Modelos que integran el proyecto (mostrar, ocultar o quitar)">
              <Layers className="w-3.5 h-3.5" /> {compact ? '' : 'Modelos del proyecto '}({models.length - hidden.size}/{models.length})
              <ChevronDown className={`w-3.5 h-3.5 transition ${modelsMenu ? 'rotate-180' : ''}`} />
            </button>
            {modelsMenu && (
              <div className="absolute right-0 top-full mt-1 w-[360px] max-h-[60vh] overflow-auto bg-slate-900 border border-slate-700 rounded-lg shadow-2xl z-50 text-[11px]">
                <div className="flex items-center gap-2 px-3 py-2 border-b border-slate-700 sticky top-0 bg-slate-900">
                  <span className="font-bold text-slate-200 flex-1">Modelos cargados</span>
                  {pending.length > 0 && !loading && (
                    <button className="text-amber-300 hover:underline flex items-center gap-1" title="Modelos archivados en la carpeta de OneDrive del proyecto (se leen con tu permiso)" onClick={() => loadRoundModels(true)}>
                      <CloudDownload className="w-3 h-3" /> Cargar pendientes ({pending.length})
                    </button>
                  )}
                  <button className="text-cyan-300 hover:underline" onClick={() => { setHidden(new Set()); models.forEach((m) => viewerRef.current?.setModelVisible(m.id, true)); }}>Mostrar todos</button>
                  <button className="text-slate-400 hover:underline" onClick={() => { setHidden(new Set(models.map((m) => m.id))); models.forEach((m) => viewerRef.current?.setModelVisible(m.id, false)); }}>Ocultar todos</button>
                </div>
                {models.map((m) => {
                  const off = hidden.has(m.id);
                  return (
                    <div key={m.id} className={`flex items-center gap-2 px-3 py-1.5 border-b border-slate-800 hover:bg-slate-800 ${off ? 'opacity-60' : ''}`}>
                      <button title={off ? 'Mostrar' : 'Ocultar'} onClick={() => {
                        const h = new Set(hidden);
                        h.has(m.id) ? h.delete(m.id) : h.add(m.id);
                        setHidden(h);
                        viewerRef.current?.setModelVisible(m.id, !h.has(m.id));
                      }}>
                        {off ? <EyeOff className="w-3.5 h-3.5 text-slate-500" /> : <Eye className="w-3.5 h-3.5 text-cyan-300" />}
                      </button>
                      <Box className="w-3.5 h-3.5 text-cyan-300 shrink-0" />
                      <span className="flex-1 min-w-0 truncate text-slate-100" title={m.name}>{m.name}</span>
                      {m.format === 'fbx' && <ModelTransformControl dark model={m} onChange={() => { setModels((p) => [...p]); viewerRef.current?.fitAll(); }} />}
                    </div>
                  );
                })}
                {calibration.length() > 0 && <div className="px-3 py-1.5 text-cyan-300">Esferas alineadas automáticamente a los modelos</div>}
              </div>
            )}
          </div>
        )}
        {toolbarExtra && <div className={models.length > 0 ? '' : 'ml-auto'}>{toolbarExtra}</div>}
        {!compact && (
        <button onClick={() => setPanel(!panel)} className={`${btn} hover:bg-slate-700 ${toolbarExtra || models.length ? '' : 'ml-auto'}`} title="Lista de conflictos">
          {panel ? <PanelRightClose className="w-4 h-4" /> : <PanelRightOpen className="w-4 h-4" />}
        </button>
        )}
      </div>

      {(errors.length > 0 || (notFound && models.length > 0)) && (
        <div className="px-3 py-1.5 bg-amber-950/60 text-amber-200 text-[11px] flex flex-col gap-0.5 border-b border-amber-900">
          {notFound && models.length > 0 && <span className="flex items-center gap-1"><AlertTriangle className="w-3 h-3" /> {notFound}</span>}
          {errors.map((e) => <span key={e}>{e}</span>)}
        </div>
      )}

      <div className="flex-1 min-h-0 flex">
        {/* Visor */}
        <div className="relative flex-1 min-w-0">
          <div ref={hostRef} className="absolute inset-0" />
          {mode === 'calor' && (
            <div className="absolute bottom-2 left-2 bg-slate-900/90 text-white text-[11px] rounded-lg px-2.5 py-2 z-10">
              <div className="font-bold mb-1 flex items-center gap-1"><Flame className="w-3 h-3 text-orange-400" /> Densidad de interferencias</div>
              <div className="h-2.5 w-48 rounded" style={{ background: `linear-gradient(90deg, ${PALETTES.termico.stops.join(',')})` }} />
              <div className="flex justify-between w-48 text-slate-400"><span>1</span><span>{density.max} en {heatRadius.toFixed(1)} m</span></div>
            </div>
          )}
          <SectionBar sec={sec} setSec={setSec} modelBox={() => secFrame().box} clashSelected={!!selectedClash && !overview} compact={compact} />
          {loading && (
            <div className="absolute top-3 left-1/2 -translate-x-1/2 bg-slate-900/90 text-white text-xs rounded-lg px-4 py-2 flex items-center gap-2 shadow z-10">
              <Loader2 className="w-4 h-4 animate-spin" /> {loading.msg}
            </div>
          )}
          {!models.length && !loading && !filtered.some((c) => posOf.has(c.id)) && (
            <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
              <div className="text-center text-slate-400 text-sm max-w-md px-6">
                <Box className="w-10 h-10 mx-auto mb-2 text-slate-500" />
                {viewable.length > 0
                  ? `Esta ronda tiene ${viewable.length} modelo(s) registrados. Si no cargan solos, ábrelos en «Modelos del proyecto» → «Cargar pendientes».`
                  : 'Esta ronda no tiene modelos registrados. Elige la carpeta de modelos (IFC, GLB o FBX) para verlos y resaltar las interferencias.'}
              </div>
            </div>
          )}
          {selectedClash && !overview && (
            <div className="absolute top-2 left-2 bg-slate-900/90 text-white text-[11px] rounded px-2 py-1 flex gap-3 z-10">
              <b>{selectedClash.name}</b>
              <span><span className="inline-block w-2 h-2 rounded-full bg-red-500 mr-1" />{selectedClash.item1?.itemName}</span>
              <span><span className="inline-block w-2 h-2 rounded-full bg-green-500 mr-1" />{selectedClash.item2?.itemName}</span>
            </div>
          )}
        </div>

        {!compact && asidePanel}
      </div>
    </div>
    {compact && asidePanel}
    </div>
  );
}
