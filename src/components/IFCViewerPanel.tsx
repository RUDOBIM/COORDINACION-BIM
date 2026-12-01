import React, { useEffect, useRef, useState, useCallback, useMemo } from 'react';
import { IfcViewerAPI } from 'web-ifc-viewer';
import * as WEBIFC from 'web-ifc';
import * as THREE from 'three';
import { ClashItem, ClashResult, ClashStatus, ClashTest } from '../types';
import { ifcModelCache } from '../services/ifcModelCache';
import {
  UploadCloud,
  Box,
  Eye,
  EyeOff,
  Crosshair,
  Layers,
  AlertCircle,
  CheckCircle2,
  Maximize2,
  RotateCcw,
  Sliders,
  FileCode2,
  Trash2,
  Info,
  Sparkles,
  MapPin,
  Target,
  Compass,
  Settings2,
  RefreshCw,
  Move,
  Check,
  ChevronDown,
  Flame,
  CircleDot,
  Radio,
  Zap,
  LocateFixed,
  Focus,
  Search,
  ListFilter,
  Filter,
  SlidersHorizontal,
  ChevronRight,
  ChevronLeft,
  X,
  Building,
  PanelRightClose,
  PanelRightOpen,
  MessageSquare,
  User,
  FolderGit2,
} from 'lucide-react';

// Tipos de transformación de ejes de coordenadas (Navisworks / Revit / IFC -> Three.js)
export type AxisTransformMode =
  | 'auto' // Detección automática óptima según modelo IFC y elementos
  | 'z_up_cad' // Navisworks / Revit estándar: (X, Z, -Y) -> Three.js Y es elevación
  | 'z_up_pos' // Navisworks Z-Up profundidad positiva: (X, Z, Y)
  | 'direct_xyz' // Coordenadas directas brutas: (X, Y, Z)
  | 'swapped_yx_z' // Ejes intercambiados: (Y, Z, -X)
  | 'inv_x_z_up'; // Eje X invertido: (-X, Z, -Y)

export type UnitScaleMode = 'auto' | '1.0' | '0.001' | '0.3048' | '0.0254';

// Función para transformar un punto 3D según el modo de ejes especificado
export function transformCoordsByAxis(
  x: number,
  y: number,
  z: number,
  mode: Exclude<AxisTransformMode, 'auto'>
): THREE.Vector3 {
  switch (mode) {
    case 'z_up_cad':
      return new THREE.Vector3(x, z, -y);
    case 'z_up_pos':
      return new THREE.Vector3(x, z, y);
    case 'direct_xyz':
      return new THREE.Vector3(x, y, z);
    case 'swapped_yx_z':
      return new THREE.Vector3(y, z, -x);
    case 'inv_x_z_up':
      return new THREE.Vector3(-x, z, -y);
    default:
      return new THREE.Vector3(x, z, -y);
  }
}

// Función para mapear índice de calor térmico t [0, 1] a color (Frío -> Cálido -> Crítico)
export function getThermalColor(t: number): { hex: string; threeColor: THREE.Color; label: string } {
  const clamped = Math.max(0, Math.min(1, t));
  let r = 0, g = 0, b = 0;
  let label = 'Bajo (Aislado)';

  if (clamped < 0.2) {
    const factor = clamped / 0.2;
    r = Math.round(2 + factor * (6 - 2));
    g = Math.round(132 + factor * (182 - 132));
    b = Math.round(199 + factor * (212 - 199));
    label = 'Bajo (Aislado)';
  } else if (clamped < 0.4) {
    const factor = (clamped - 0.2) / 0.2;
    r = Math.round(6 + factor * (16 - 6));
    g = Math.round(182 + factor * (185 - 182));
    b = Math.round(212 + factor * (129 - 212));
    label = 'Moderado';
  } else if (clamped < 0.65) {
    const factor = (clamped - 0.4) / 0.25;
    r = Math.round(16 + factor * (234 - 16));
    g = Math.round(185 + factor * (179 - 185));
    b = Math.round(129 + factor * (8 - 129));
    label = 'Medio-Alto (Cúmulo)';
  } else if (clamped < 0.85) {
    const factor = (clamped - 0.65) / 0.2;
    r = Math.round(234 + factor * (249 - 234));
    g = Math.round(179 + factor * (115 - 179));
    b = Math.round(8 + factor * (22 - 8));
    label = 'Alto (Densidad Elevada)';
  } else {
    const factor = (clamped - 0.85) / 0.15;
    r = Math.round(249 + factor * (220 - 249));
    g = Math.round(115 - factor * (115 - 38));
    b = Math.round(22 + factor * (38 - 22));
    label = 'Crítico (Hotspot Principal)';
  }
  const hex = `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
  return { hex, threeColor: new THREE.Color(hex), label };
}

// Colores usados para resaltar item1 / item2 de un clash
const HIGHLIGHT_COLOR_1 = new THREE.Color('#e11d48'); // rojo (#e11d48)
const HIGHLIGHT_COLOR_2 = new THREE.Color('#16a34a'); // verde (#16a34a)

const DEFAULT_STATUS_HEX: Record<ClashStatus, string> = {
  new: '#ef4444',
  active: '#0ea5e9',
  reviewed: '#f97316',
  approved: '#16a34a',
  resolved: '#eab308',
};

// Función auxiliar para sanitizar y extraer exclusivamente nombres de niveles de proyecto
function cleanLevelString(str: string | undefined | null): string | null {
  if (!str) return null;
  const trimmed = str.trim();
  if (!trimmed) return null;

  // Si el texto es puramente un eje/grid (ej: "Grid A:1", "Eje 4", "Grid A-1/B-2", "Eje B-2", "A:1"), se descarta
  if (/^(grid|eje|axis)\s*[:#\-\/]?\s*[\w\-.:\/]+$/i.test(trimmed)) {
    return null;
  }

  // Buscar coincidencia explícita de nivel (ej: "Nivel 1", "Level 2", "Piso 3", "Planta Baja", "Sótano 1", "Floor 4", "Roof", "Cubierta")
  const matchLevel = trimmed.match(
    /(nivel\s*[\w\d\+\.\-]+|level\s*[\w\d\+\.\-]+|piso\s*[\w\d\+\.\-]+|planta\s*[\w\d\+\.\-]+|floor\s*[\w\d\+\.\-]+|storey\s*[\w\d\+\.\-]+|sótano\s*[\w\d\+\.\-]*|basement\s*[\w\d\+\.\-]*|roof|cubierta|azotea|planta baja|ground floor)/i
  );
  if (matchLevel) {
    const raw = matchLevel[0].trim();
    return raw.charAt(0).toUpperCase() + raw.slice(1);
  }

  // Si contiene palabras clave de nivel pero con sufijo de grid (ej: "Level 1 - Grid A:2"), remover la parte del grid
  if (/level|nivel|piso|floor|planta|storey|sótano|basement|roof|cubierta|azotea/i.test(trimmed)) {
    const cleaned = trimmed
      .replace(/[\s\/:|\-]+(grid|eje|axis)[\s\w\d\-.:\/]*/i, '')
      .replace(/\(.*?\)/g, '')
      .trim();
    if (cleaned && !/^(grid|eje|axis)/i.test(cleaned)) {
      return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
    }
  }

  return null;
}

// Función para extraer exclusivamente el nivel de proyecto de un conflicto (omitiendo grids)
export function getClashLevel(clash: ClashResult): string {
  // 1. Buscar en propiedades de los elementos IFC / Revit / Navisworks (prioridad alta: Nivel exacto de elemento)
  const props = [...(clash.item1?.properties || []), ...(clash.item2?.properties || [])];

  const primaryLevelProp = props.find((p) =>
    /^(level|nivel|reference level|schedule level|base constraint|building storey|storey|piso|floor|planta|nivel base)$/i.test(
      p.name.trim()
    ) && p.value?.trim()
  );
  if (primaryLevelProp) {
    const cleaned = cleanLevelString(primaryLevelProp.value);
    if (cleaned) return cleaned;
    if (!/^(grid|eje|axis)/i.test(primaryLevelProp.value.trim())) {
      return primaryLevelProp.value.trim();
    }
  }

  const genericLevelProp = props.find(
    (p) => /level|nivel|piso|floor|planta|storey/i.test(p.name) && p.value?.trim()
  );
  if (genericLevelProp) {
    const cleaned = cleanLevelString(genericLevelProp.value);
    if (cleaned) return cleaned;
  }

  // 2. Buscar en la jerarquía de paths de los elementos (ej. ['Edificio', 'Nivel 2', 'Muros'])
  const allPaths = [...(clash.item1?.path || []), ...(clash.item2?.path || [])];
  for (const pathSegment of allPaths) {
    const cleaned = cleanLevelString(pathSegment);
    if (cleaned) return cleaned;
  }

  // 3. Buscar en nombres de capas (layers) de los elementos
  const layers = [clash.item1?.layer, clash.item2?.layer];
  for (const layer of layers) {
    if (layer) {
      const cleaned = cleanLevelString(layer);
      if (cleaned) return cleaned;
    }
  }

  // 4. Si clashGroup o gridLocation contiene información de nivel, extraer solo el nivel y descartar el grid
  if (clash.clashGroup) {
    const cleaned = cleanLevelString(clash.clashGroup);
    if (cleaned) return cleaned;
  }

  if (clash.gridLocation) {
    const cleaned = cleanLevelString(clash.gridLocation);
    if (cleaned) return cleaned;
  }

  // 5. Elevación Z del punto de choque si está disponible (Nivel por cota redondeada a 0.5m)
  if (clash.clashPoint && typeof clash.clashPoint.z === 'number') {
    const z = clash.clashPoint.z;
    const roundedZ = Math.round(z * 2) / 2;
    return `Nivel Z (${roundedZ >= 0 ? '+' : ''}${roundedZ.toFixed(1)}m)`;
  }

  return 'Nivel General del Proyecto';
}

export interface GuidIndexEntry {
  modelID: number;
  expressID: number;
}

export interface IFCViewerPanelProps {
  tests?: ClashTest[];
  activeTestName?: string;
  onTestChange?: (testName: string) => void;
  clashes?: ClashResult[];
  selectedClash?: ClashResult | null;
  onSelectClash?: (clash: ClashResult) => void;
  statusColors?: Record<ClashStatus, { bg: string; text: string; hex: string; dot: string }>;
  onModelsLoaded?: (guidIndex: Map<string, GuidIndexEntry>) => void;
  onElementNotFound?: (missing: { guid1: string | null; guid2: string | null }) => void;
}

declare global {
  interface Window {
    __ifcViewerControls?: {
      loadFiles: (fileList: FileList | File[]) => Promise<void>;
      highlightClash: (
        item1?: ClashItem | string | null,
        item2?: ClashItem | string | null
      ) => Promise<boolean | undefined>;
      focusBeacon?: (clash: ClashResult | null | undefined, animate?: boolean) => void;
      isolateSelection: () => void;
      showAll: () => void;
      setOpacity: (value: number) => void;
    };
  }
}

export default function IFCViewerPanel({
  tests,
  activeTestName,
  onTestChange,
  clashes = [],
  selectedClash,
  onSelectClash,
  statusColors,
  onModelsLoaded,
  onElementNotFound,
}: IFCViewerPanelProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewerRef = useRef<IfcViewerAPI | null>(null);

  // guid -> { modelID, expressID } — se reconstruye cada vez que se carga un modelo
  const guidIndexRef = useRef<Map<string, GuidIndexEntry>>(new Map());
  // Subconjuntos actualmente resaltados, para poder "despintarlos" al seleccionar un clash distinto
  const highlightedRef = useRef<GuidIndexEntry[]>([]);
  // Grupo Three.js que contiene los puntos/marcadores espaciales 3D de los clashes
  const clashPointsGroupRef = useRef<THREE.Group | null>(null);

  const [loadedFiles, setLoadedFiles] = useState<Array<{ name: string; modelID: number; guidCount: number }>>([]);
  const [loading, setLoading] = useState<boolean>(false);
  const [loadingText, setLoadingText] = useState<string>('Cargando modelo IFC...');
  const [loadError, setLoadError] = useState<string>('');
  const [opacity, setOpacity] = useState<number>(0.45); // Opacidad al 45% por defecto
  const [statusNotification, setStatusNotification] = useState<string | null>(null);
  const [totalIndexedGuids, setTotalIndexedGuids] = useState<number>(0);
  const [showClashPoints, setShowClashPoints] = useState<boolean>(true);
  const [hoveredClash, setHoveredClash] = useState<ClashResult | null>(null);
  const [tooltipPos, setTooltipPos] = useState<{ x: number; y: number } | null>(null);

  // Estados para la Lista de Conflictos integrada y sus Filtros (Estatus, Nivel, Búsqueda y Prueba)
  const [showClashListPanel, setShowClashListPanel] = useState<boolean>(true);
  const [selectedTestFilter, setSelectedTestFilter] = useState<string>(activeTestName || 'ALL');
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<ClashStatus | 'ALL'>('ALL');
  const [selectedLevelFilter, setSelectedLevelFilter] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Sincronizar filtro de prueba con prop activo si cambia desde fuera
  useEffect(() => {
    if (activeTestName) {
      setSelectedTestFilter(activeTestName);
    }
  }, [activeTestName]);

  // Conjunto de todos los conflictos disponibles según la prueba seleccionada
  const allAvailableClashes = useMemo(() => {
    if (tests && tests.length > 0) {
      if (selectedTestFilter !== 'ALL') {
        const found = tests.find((t) => t.name === selectedTestFilter);
        return found ? found.results : [];
      }
      return tests.flatMap((t) => t.results);
    }
    return clashes || [];
  }, [tests, selectedTestFilter, clashes]);

  // Lista de niveles detectados dinámicamente en los conflictos
  const availableLevels = useMemo(() => {
    const set = new Set<string>();
    allAvailableClashes.forEach((c) => {
      const lvl = getClashLevel(c);
      if (lvl) set.add(lvl);
    });
    return Array.from(set).sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
    );
  }, [allAvailableClashes]);

  // Lista de conflictos filtrados en tiempo real por Estatus, Nivel, Búsqueda y Prueba
  const filteredPanelClashes = useMemo(() => {
    return allAvailableClashes.filter((clash) => {
      // 1. Filtro de Estatus
      if (selectedStatusFilter !== 'ALL') {
        if (clash.status.toLowerCase() !== selectedStatusFilter.toLowerCase()) {
          return false;
        }
      }

      // 2. Filtro de Nivel
      if (selectedLevelFilter !== 'ALL') {
        const lvl = getClashLevel(clash);
        if (lvl !== selectedLevelFilter) {
          return false;
        }
      }

      // 3. Filtro de Búsqueda
      if (searchQuery.trim() !== '') {
        const q = searchQuery.toLowerCase().trim();
        const matchName = clash.name?.toLowerCase().includes(q) || false;
        const matchGuid =
          clash.guid?.toLowerCase().includes(q) ||
          (clash.item1?.guid && clash.item1.guid.toLowerCase().includes(q)) ||
          (clash.item2?.guid && clash.item2.guid.toLowerCase().includes(q)) ||
          false;
        const matchDesc = clash.description?.toLowerCase().includes(q) || false;
        const matchAssigned = clash.assignedTo?.toLowerCase().includes(q) || false;
        const matchLocation = clash.gridLocation?.toLowerCase().includes(q) || false;
        const matchGroup = clash.clashGroup?.toLowerCase().includes(q) || false;
        const matchTest = clash.testName?.toLowerCase().includes(q) || false;
        const matchItem1 =
          (clash.item1?.itemName && clash.item1.itemName.toLowerCase().includes(q)) ||
          (clash.item1?.layer && clash.item1.layer.toLowerCase().includes(q)) ||
          false;
        const matchItem2 =
          (clash.item2?.itemName && clash.item2.itemName.toLowerCase().includes(q)) ||
          (clash.item2?.layer && clash.item2.layer.toLowerCase().includes(q)) ||
          false;
        const matchComments =
          clash.comments &&
          clash.comments.some(
            (c) => c.body.toLowerCase().includes(q) || c.author.toLowerCase().includes(q)
          );

        if (
          !matchName &&
          !matchGuid &&
          !matchDesc &&
          !matchAssigned &&
          !matchLocation &&
          !matchGroup &&
          !matchTest &&
          !matchItem1 &&
          !matchItem2 &&
          !matchComments
        ) {
          return false;
        }
      }

      return true;
    });
  }, [allAvailableClashes, selectedStatusFilter, selectedLevelFilter, searchQuery]);

  // Contadores por estatus para las píldoras de filtro
  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = {
      ALL: allAvailableClashes.length,
      new: 0,
      active: 0,
      reviewed: 0,
      approved: 0,
      resolved: 0,
    };
    allAvailableClashes.forEach((c) => {
      const s = c.status.toLowerCase();
      if (counts[s] !== undefined) {
        counts[s]++;
      }
    });
    return counts;
  }, [allAvailableClashes]);

  // Restablecer filtros a valores iniciales
  const handleResetListFilters = () => {
    setSelectedStatusFilter('ALL');
    setSelectedLevelFilter('ALL');
    setSearchQuery('');
    if (activeTestName) {
      setSelectedTestFilter(activeTestName);
    } else {
      setSelectedTestFilter('ALL');
    }
  };

  // Control de tamaño de baliza 3D (Beacon Size Scale)
  const [beaconScale, setBeaconScale] = useState<number>(1.0);
  const [showBeaconScaleModal, setShowBeaconScaleModal] = useState<boolean>(false);

  // Diagrama de Calor Espacial 3D (Thermal Clash Heatmap)
  const [isHeatmapMode, setIsHeatmapMode] = useState<boolean>(false);
  const [heatmapRadius, setHeatmapRadius] = useState<number>(5.0); // Radio térmico en metros
  const [isolateHotspots, setIsolateHotspots] = useState<boolean>(false);
  const [showHeatmapModal, setShowHeatmapModal] = useState<boolean>(false);
  const [maxClashDensity, setMaxClashDensity] = useState<{ maxCount: number; maxScore: number }>({ maxCount: 1, maxScore: 1 });

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // --------------------------------------------------------------------
  // Inicialización del visor (una sola vez) y restauración automática de caché
  // --------------------------------------------------------------------
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    // Limpia contenedor si tenía hijos previos
    while (container.firstChild) {
      container.removeChild(container.firstChild);
    }

    let isDisposed = false;

    const initViewer = async () => {
      try {
        const viewer = new IfcViewerAPI({
          container,
          backgroundColor: new THREE.Color('#0f172a'), // Fondo slate-900 oscuro AEC
        });

        if (isDisposed) {
          viewer.dispose();
          return;
        }

        viewer.axes.setAxes();
        viewer.grid.setGrid();

        // Configurar grupo de puntos de colisión en la escena 3D
        const scene = viewer.context.getScene();
        const clashGroup = new THREE.Group();
        clashGroup.name = 'ClashPointsGroup';
        scene.add(clashGroup);
        clashPointsGroupRef.current = clashGroup;

        // Configurar la ruta WASM idéntica a la versión de web-ifc@0.0.39
        await viewer.IFC.setWasmPath(import.meta.env.BASE_URL + 'wasm/');

        viewerRef.current = viewer;

        // RESTAURACIÓN AUTOMÁTICA DE MODELOS IFC CONSERVADOS EN MEMORIA
        const cachedFiles = ifcModelCache.getFiles();
        if (cachedFiles.length > 0 && !isDisposed) {
          setLoading(true);
          setLoadingText(`Restaurando ${cachedFiles.length} modelo(s) IFC conservados en memoria...`);
          const restoredList: Array<{ name: string; modelID: number; guidCount: number }> = [];

          for (let i = 0; i < cachedFiles.length; i++) {
            const cf = cachedFiles[i];
            try {
              const fileObj = new File([cf.buffer], cf.name, { type: 'application/octet-stream' });
              const model = await viewer.IFC.loadIfc(fileObj, true);
              if (model && typeof model.modelID === 'number') {
                const count = await indexModelByGuid(model.modelID);
                restoredList.push({ name: cf.name, modelID: model.modelID, guidCount: count });
              }
            } catch (err) {
              console.warn('Error restaurando modelo desde cache en memoria:', cf.name, err);
            }
          }

          if (restoredList.length > 0) {
            setLoadedFiles(restoredList);
            applyModelOpacity(0.45);
            setTotalIndexedGuids(guidIndexRef.current.size);
            onModelsLoaded?.(guidIndexRef.current);
            setStatusNotification(
              `¡${restoredList.length} modelo(s) IFC restaurados desde memoria! (${guidIndexRef.current.size} elementos indexados)`
            );
          }
          setLoading(false);
        }
      } catch (err: any) {
        console.error('Error inicializando IFC Viewer:', err);
        setLoadError(`No se pudo inicializar el motor 3D WebGL: ${err?.message || 'Error de contexto gráfico'}`);
      }
    };

    initViewer();

    return () => {
      isDisposed = true;
      if (viewerRef.current) {
        try {
          viewerRef.current.dispose();
        } catch (e) {
          console.warn('Error al desmontar viewer:', e);
        }
        viewerRef.current = null;
      }
    };
  }, []);

  // --------------------------------------------------------------------
  // Construye el índice exhaustivo (GUID, Element ID, Tag, Name, Psets)
  // --------------------------------------------------------------------
  const indexModelByGuid = useCallback(async (modelID: number): Promise<number> => {
    const viewer = viewerRef.current;
    if (!viewer || typeof modelID !== 'number') return 0;
    const ifcManager = viewer.IFC.loader.ifcManager;
    const ifcAPI = (ifcManager as any).state?.api || (ifcManager as any).ifcAPI;

    if (!ifcAPI) return 0;

    let indexedCount = 0;

    const registerKey = (key: any, entry: GuidIndexEntry) => {
      if (!key) return;
      const str = String(key).trim();
      if (!str) return;

      guidIndexRef.current.set(str, entry);
      guidIndexRef.current.set(str.toLowerCase(), entry);

      const digits = str.replace(/[^0-9]/g, '');
      if (digits && digits.length >= 3 && !guidIndexRef.current.has(digits)) {
        guidIndexRef.current.set(digits, entry);
      }
    };

    try {
      // IFCPRODUCT es un tipo abstracto: web-ifc no devuelve nada al consultarlo.
      // Se indexan los elementos que realmente tienen geometría (atributo expressID de la malla del modelo).
      const ids = new Set<number>();
      const mesh = (ifcManager as any).state?.models?.[modelID]?.mesh;
      const attr = mesh?.geometry?.getAttribute?.('expressID');
      if (attr?.array) for (let k = 0; k < attr.array.length; k++) ids.add(attr.array[k]);
      if (ids.size === 0) {
        // respaldo: tipos concretos más comunes
        const types = [WEBIFC.IFCWALL, WEBIFC.IFCWALLSTANDARDCASE, WEBIFC.IFCSLAB, WEBIFC.IFCBEAM, WEBIFC.IFCCOLUMN, WEBIFC.IFCFOOTING, WEBIFC.IFCMEMBER, WEBIFC.IFCPLATE, WEBIFC.IFCDOOR, WEBIFC.IFCWINDOW, WEBIFC.IFCROOF, WEBIFC.IFCSTAIR, WEBIFC.IFCRAILING, WEBIFC.IFCCOVERING, WEBIFC.IFCFLOWSEGMENT, WEBIFC.IFCFLOWFITTING, WEBIFC.IFCFLOWTERMINAL, WEBIFC.IFCFLOWCONTROLLER, WEBIFC.IFCFLOWMOVINGDEVICE, WEBIFC.IFCENERGYCONVERSIONDEVICE, WEBIFC.IFCDISTRIBUTIONCONTROLELEMENT, WEBIFC.IFCBUILDINGELEMENTPROXY, WEBIFC.IFCFURNISHINGELEMENT].filter((t: any) => typeof t === 'number');
        for (const t of types) {
          const v = ifcAPI.GetLineIDsWithType(modelID, t);
          for (let k = 0; k < (v?.size?.() ?? 0); k++) ids.add(v.get(k));
        }
      }
      const expressIDList = [...ids];
      const size = expressIDList.length;
      for (let i = 0; i < size; i++) {
        const expressID = expressIDList[i];
        const entry: GuidIndexEntry = { modelID, expressID };

        try {
          const props = await ifcManager.getItemProperties(modelID, expressID, false);
          let wasIndexed = false;

          if (props) {
            // 1. GlobalId (GUID IFC)
            if (props.GlobalId?.value) {
              registerKey(props.GlobalId.value, entry);
              wasIndexed = true;
            }

            // 2. Tag (Revit Element ID)
            if (props.Tag?.value) {
              registerKey(props.Tag.value, entry);
              wasIndexed = true;
            }

            // 3. Name (Nombre del elemento)
            if (props.Name?.value) {
              registerKey(props.Name.value, entry);
            }

            // 4. Express ID interno
            registerKey(String(expressID), entry);

            // 5. Lectura de Property Sets (Psets) para buscar Element ID, GUID, etc.
            //    Solo si el elemento no trae Tag (Revit exporta el Element ID en Tag); evita miles de lecturas lentas.
            if (!props.Tag?.value) try {
              const psets = await ifcManager.getPropertySets(modelID, expressID, false);
              if (Array.isArray(psets)) {
                for (const pset of psets) {
                  if (pset?.HasProperties && Array.isArray(pset.HasProperties)) {
                    for (const prop of pset.HasProperties) {
                      const pName = prop?.Name?.value || prop?.NominalValue?.value || '';
                      const pVal = prop?.NominalValue?.value || prop?.value || '';
                      if (pVal) {
                        const lower = String(pName).toLowerCase();
                        if (
                          lower === 'element id' ||
                          lower === 'elementid' ||
                          lower === 'element_id' ||
                          lower === 'id' ||
                          lower === 'guid' ||
                          lower === 'globalid' ||
                          lower === 'ifcguid' ||
                          lower === 'tag' ||
                          lower === 'mark'
                        ) {
                          registerKey(pVal, entry);
                          wasIndexed = true;
                        }
                      }
                    }
                  }
                }
              }
            } catch {
              // Psets opcionales
            }

            if (wasIndexed) {
              indexedCount++;
            }
          }
        } catch {
          // Elemento sin propiedades legibles: se ignora
        }
      }
    } catch (err) {
      console.warn('No se pudo indexar completamente por GUID/Element ID:', err);
    }
    return indexedCount;
  }, []);

  // --------------------------------------------------------------------
  // Carga de uno o varios archivos IFC seleccionados por el usuario
  // Con fallback automático a ArrayBuffer / Uint8Array si loadIfc retorna null
  // --------------------------------------------------------------------
  const handleFilesSelected = useCallback(
    async (fileList: FileList | File[] | null) => {
      const viewer = viewerRef.current;
      if (!viewer || !fileList || fileList.length === 0) return;

      setLoading(true);
      setLoadError('');
      setStatusNotification(null);

      const files = Array.from(fileList);
      let newlyIndexedTotal = 0;

      try {
        for (let i = 0; i < files.length; i++) {
          const file = files[i];
          setLoadingText(`Cargando geometría: ${file.name} (${i + 1}/${files.length})...`);

          let loadErrorOccurred: any = null;
          let model: any = null;

          try {
            model = await viewer.IFC.loadIfc(file, true /* fitToFrame */, (err: any) => {
              console.warn('Error en callback onError de loadIfc:', err);
              loadErrorOccurred = err;
            });
          } catch (err: any) {
            loadErrorOccurred = err;
          }

          if (loadErrorOccurred) {
            throw loadErrorOccurred;
          }

          if (!model || typeof model.modelID !== 'number') {
            throw new Error(`El archivo "${file.name}" no devolvió un modelo 3D con geometría válida.`);
          }

          setLoadingText(`Indexando elementos GUID y Element ID de ${file.name}...`);
          const count = await indexModelByGuid(model.modelID);
          newlyIndexedTotal += count;

          // Guardar en cache global en memoria para persistir al cambiar de ventana o pestaña
          await ifcModelCache.addFile(file, count);

          setLoadedFiles((prev) => [
            ...prev,
            { name: file.name, modelID: model.modelID, guidCount: count },
          ]);
        }

        // Aplicar opacidad al 15% por defecto a todos los modelos cargados
        applyModelOpacity(0.45);

        setTotalIndexedGuids(guidIndexRef.current.size);
        onModelsLoaded?.(guidIndexRef.current);
        setStatusNotification(
          `¡${files.length} modelo(s) IFC cargado(s) y guardado(s) en memoria! (${guidIndexRef.current.size} elementos indexados, opacidad al 15%)`
        );
      } catch (err: any) {
        console.error('Error al cargar IFC:', err);
        setLoadError(
          `No se pudo cargar el archivo IFC: ${err?.message || 'Error desconocido'}. ` +
            `Asegúrate de que sea un archivo .ifc válido (IFC2X3 / IFC4).`
        );
      } finally {
        setLoading(false);
      }
    },
    [indexModelByGuid, onModelsLoaded]
  );

  // Liberar memoria caché de modelos IFC
  const clearCacheAndModels = useCallback(() => {
    ifcModelCache.clear();
    setLoadedFiles([]);
    guidIndexRef.current.clear();
    setTotalIndexedGuids(0);
    const viewer = viewerRef.current;
    if (viewer) {
      try {
        const scene = viewer.context.getScene();
        const ifcModels = (viewer as any).context?.items?.ifcModels || [];
        ifcModels.forEach((m: any) => {
          if (m) scene.remove(m);
        });
        (viewer as any).context.items.ifcModels = [];
      } catch (e) {
        console.warn(e);
      }
    }
    setStatusNotification('Memoria de modelos IFC liberada correctamente.');
  }, []);

  // --------------------------------------------------------------------
  // Aplicar opacidad en tiempo real a los modelos base
  // --------------------------------------------------------------------
  const applyModelOpacity = useCallback((value: number) => {
    setOpacity(value);
    const viewer = viewerRef.current;
    if (!viewer) return;
    try {
      const ifcModels = (viewer as any).context?.items?.ifcModels || [];
      ifcModels.forEach((mesh: any) => {
        if (mesh && mesh.material) {
          if (Array.isArray(mesh.material)) {
            mesh.material.forEach((mat: any) => {
              mat.transparent = true;
              mat.opacity = value;
              mat.depthWrite = value >= 0.85;
              mat.needsUpdate = true;
            });
          } else {
            mesh.material.transparent = true;
            mesh.material.opacity = value;
            mesh.material.depthWrite = value >= 0.85;
            mesh.material.needsUpdate = true;
          }
        }
      });
    } catch (err) {
      console.warn('Error ajustando opacidad:', err);
    }
  }, []);

  // --------------------------------------------------------------------
  // Búsqueda inteligente de elemento por ClashItem, Element ID o GUID
  // --------------------------------------------------------------------
  const findModelEntry = useCallback((target: ClashItem | string | null | undefined): GuidIndexEntry | undefined => {
    if (!target) return undefined;

    if (typeof target === 'string') {
      const clean = target.trim();
      if (!clean) return undefined;
      return (
        guidIndexRef.current.get(clean) ||
        guidIndexRef.current.get(clean.toLowerCase()) ||
        (clean.length >= 3 ? guidIndexRef.current.get(clean.replace(/[^0-9]/g, '')) : undefined)
      );
    }

    // Si es objeto ClashItem completo: probar exhaustivamente
    const candidates: string[] = [];
    if (target.elementId) candidates.push(target.elementId);
    if (target.guid) candidates.push(target.guid);
    if (target.id) candidates.push(target.id);
    if (target.itemName) candidates.push(target.itemName);

    if (target.properties && Array.isArray(target.properties)) {
      for (const p of target.properties) {
        const lower = p.name.toLowerCase();
        if (
          lower === 'element id' ||
          lower === 'elementid' ||
          lower === 'item guid' ||
          lower === 'guid' ||
          lower === 'globalid' ||
          lower === 'ifcguid' ||
          lower === 'tag'
        ) {
          if (p.value) candidates.push(p.value);
        }
      }
    }

    for (const cand of candidates) {
      const clean = cand.trim();
      if (!clean) continue;
      const found =
        guidIndexRef.current.get(clean) ||
        guidIndexRef.current.get(clean.toLowerCase()) ||
        (clean.length >= 3 ? guidIndexRef.current.get(clean.replace(/[^0-9]/g, '')) : undefined);
      if (found) return found;
    }

    return undefined;
  }, []);

  // --------------------------------------------------------------------
  // Resalta los dos elementos de un clash por Element ID / GUID y ZOOM automático
  // --------------------------------------------------------------------
  const highlightClash = useCallback(
    async (item1?: ClashItem | string | null, item2?: ClashItem | string | null) => {
      const viewer = viewerRef.current;
      if (!viewer) return;

      // Limpia el resaltado anterior
      try {
        viewer.IFC.selector.unpickIfcItems();
        viewer.IFC.selector.unPrepickIfcItems();
        viewer.IFC.selector.unHighlightIfcItems();
      } catch (e) {
        console.warn(e);
      }
      highlightedRef.current = [];

      if (!item1 && !item2) return;

      const entry1 = findModelEntry(item1);
      const entry2 = findModelEntry(item2);

      const label1 = typeof item1 === 'object' ? item1?.elementId || item1?.guid || item1?.itemName || 'N/A' : item1 || 'N/A';
      const label2 = typeof item2 === 'object' ? item2?.elementId || item2?.guid || item2?.itemName || 'N/A' : item2 || 'N/A';

      if (!entry1 && !entry2) {
        onElementNotFound?.({
          guid1: typeof item1 === 'string' ? item1 : item1?.guid || item1?.elementId || null,
          guid2: typeof item2 === 'string' ? item2 : item2?.guid || item2?.elementId || null,
        });
        setStatusNotification(
          `Aviso: Element ID / GUID (${label1}, ${label2}) no se encontraron en los IFCs cargados. Asegúrate de haber cargado los modelos correspondientes.`
        );
        return;
      }

      setStatusNotification(null);

      const box = new THREE.Box3();
      const scene = viewer.context.getScene();

      // Materiales sólidos y visibles de alto contraste para los elementos en conflicto
      const mat1 = new THREE.MeshLambertMaterial({
        color: 0xef4444, // Rojo intenso para Elemento 1
        transparent: false,
        opacity: 1.0,
        depthTest: false,
        side: THREE.DoubleSide,
      });

      const mat2 = new THREE.MeshLambertMaterial({
        color: 0x10b981, // Verde esmeralda para Elemento 2
        transparent: false,
        opacity: 1.0,
        depthTest: false,
        side: THREE.DoubleSide,
      });

      // Resalta item1 en rojo (#ef4444)
      if (entry1) {
        try {
          const mesh1 = viewer.IFC.loader.ifcManager.createSubset({
            modelID: entry1.modelID,
            ids: [entry1.expressID],
            scene,
            removePrevious: true,
            material: mat1,
          });
          if (mesh1) {
            mesh1.renderOrder = 999;
            mesh1.geometry?.computeBoundingBox();
            box.expandByObject(mesh1);
          }
          highlightedRef.current.push(entry1);
        } catch (err) {
          console.warn('Error resaltando item1:', err);
        }
      }

      // Resalta item2 en verde (#10b981)
      if (entry2) {
        try {
          const mesh2 = viewer.IFC.loader.ifcManager.createSubset({
            modelID: entry2.modelID,
            ids: [entry2.expressID],
            scene,
            removePrevious: true,
            material: mat2,
          });
          if (mesh2) {
            mesh2.renderOrder = 999;
            mesh2.geometry?.computeBoundingBox();
            box.expandByObject(mesh2);
          }
          highlightedRef.current.push(entry2);
        } catch (err) {
          console.warn('Error resaltando item2:', err);
        }
      }

      // AUTOMATIC ZOOM: Centrar y hacer zoom directo a los elementos del conflicto
      try {
        if (!box.isEmpty() && (viewer as any).context?.ifcCamera?.cameraControls) {
          await (viewer as any).context.ifcCamera.cameraControls.fitToBox(box, true, {
            paddingTop: 0.6,
            paddingBottom: 0.6,
            paddingLeft: 0.6,
            paddingRight: 0.6,
          });
        }
      } catch (err) {
        console.warn('No se pudo centrar la cámara automáticamente:', err);
      }
    },
    [findModelEntry, onElementNotFound]
  );

  // --------------------------------------------------------------------
  // Cache de centros 3D de elementos IFC y cálculo de posición de colisiones
  // alineada al modelo (Least-Squares Regression / Bounding Box / Element Snap)
  // --------------------------------------------------------------------
  const elementCentersCacheRef = useRef<Map<string, THREE.Vector3>>(new Map());
  const [axisMode, setAxisMode] = useState<AxisTransformMode>('auto');
  const [unitScaleMode, setUnitScaleMode] = useState<UnitScaleMode>('auto');
  const [manualOffset, setManualOffset] = useState<{ x: number; y: number; z: number }>({ x: 0, y: 0, z: 0 });
  const [showCoordModal, setShowCoordModal] = useState<boolean>(false);
  const [alignedCount, setAlignedCount] = useState<number>(0);
  const [calibrationInfo, setCalibrationInfo] = useState<{
    activeAxis: Exclude<AxisTransformMode, 'auto'>;
    activeScale: number;
    calculatedOffset: THREE.Vector3;
    elementMatchCount: number;
    avgResidualMeters: number;
    source: 'element_snap' | 'regression' | 'bbox_centering' | 'raw';
  } | null>(null);

  // Calcula el centroide 3D de un elemento en el modelo IFC cargado en coordenadas de escena Three.js
  const getElement3DCenter = useCallback((entry: GuidIndexEntry): THREE.Vector3 | null => {
    const viewer = viewerRef.current;
    if (!viewer) return null;
    const key = `${entry.modelID}_${entry.expressID}`;
    if (elementCentersCacheRef.current.has(key)) {
      return elementCentersCacheRef.current.get(key)!.clone();
    }
    try {
      const subset = viewer.IFC.loader.ifcManager.createSubset({
        modelID: entry.modelID,
        ids: [entry.expressID],
        scene: undefined,
        removePrevious: false,
      });
      if (subset && subset.geometry) {
        subset.geometry.computeBoundingBox();
        const b = subset.geometry.boundingBox;
        if (b && !b.isEmpty()) {
          const center = new THREE.Vector3();
          b.getCenter(center);

          // Si el modelo IFC tiene una matriz de transformación de escena, aplicarla
          const ifcModels = (viewer as any).context?.items?.ifcModels || [];
          const modelObj = ifcModels.find((m: any) => m && m.modelID === entry.modelID);
          if (modelObj && modelObj.matrixWorld) {
            center.applyMatrix4(modelObj.matrixWorld);
          }

          elementCentersCacheRef.current.set(key, center);
          return center.clone();
        }
      }
    } catch {
      // Ignorar fallback silencioso
    }
    return null;
  }, []);

  // --------------------------------------------------------------------
  // Generación y actualización de los PUNTOS ESPACIALES 3D de colisiones
  // Alineados automáticamente a la posición del modelo IFC con precisión matemática
  // --------------------------------------------------------------------
  useEffect(() => {
    const clashGroup = clashPointsGroupRef.current;
    const viewer = viewerRef.current;
    if (!clashGroup) return;

    // Limpia marcadores anteriores
    while (clashGroup.children.length > 0) {
      const child = clashGroup.children[0] as any;
      if (child.geometry) child.geometry.dispose();
      if (child.material) {
        if (Array.isArray(child.material)) {
          child.material.forEach((m: any) => m.dispose());
        } else {
          child.material.dispose();
        }
      }
      clashGroup.remove(child);
    }

    if (!showClashPoints || !clashes || clashes.length === 0) {
      clashGroup.visible = false;
      return;
    }

    clashGroup.visible = true;
    const allPointsBox = new THREE.Box3();

    // 1. Obtener la caja delimitadora de los modelos IFC cargados
    const ifcModelBox = new THREE.Box3();
    let hasIfcModel = false;
    if (viewer && loadedFiles.length > 0) {
      try {
        const ifcModels = (viewer as any).context?.items?.ifcModels || [];
        ifcModels.forEach((m: any) => {
          if (m) {
            ifcModelBox.expandByObject(m);
            hasIfcModel = true;
          }
        });
      } catch (err) {
        console.warn('Error obteniendo límites de modelos IFC:', err);
      }
    }

    // 2. Determinar la escala de unidades (Metros, Milímetros, Pies)
    let effectiveScale = 1.0;
    if (unitScaleMode === 'auto') {
      // Auto-detección: si las coordenadas de choque son > 500 y el edificio mide < 200, es mm
      let maxCoordMag = 0;
      clashes.forEach((c) => {
        if (c.clashPoint) {
          maxCoordMag = Math.max(
            maxCoordMag,
            Math.abs(c.clashPoint.x),
            Math.abs(c.clashPoint.y),
            Math.abs(c.clashPoint.z)
          );
        }
      });
      const modelSize = hasIfcModel && !ifcModelBox.isEmpty()
        ? Math.max(
            ifcModelBox.max.x - ifcModelBox.min.x,
            ifcModelBox.max.y - ifcModelBox.min.y,
            ifcModelBox.max.z - ifcModelBox.min.z
          )
        : 50;

      if (maxCoordMag > 500 && modelSize < 200) {
        effectiveScale = 0.001; // Milímetros a Metros
      } else {
        effectiveScale = 1.0;
      }
    } else {
      effectiveScale = parseFloat(unitScaleMode);
    }

    // 3. Recopilar elementos emparejados (GUID / Element ID) con centro 3D conocido
    interface MatchedPair {
      clash: ClashResult;
      rawPoint: THREE.Vector3;
      elementCenter: THREE.Vector3;
    }
    const matchedPairs: MatchedPair[] = [];
    const elementCenterMap = new Map<string, THREE.Vector3>();

    if (hasIfcModel) {
      clashes.forEach((clash) => {
        const entry1 = findModelEntry(clash.item1);
        const entry2 = findModelEntry(clash.item2);

        const center1 = entry1 ? getElement3DCenter(entry1) : null;
        const center2 = entry2 ? getElement3DCenter(entry2) : null;

        let bestCenter: THREE.Vector3 | null = null;
        if (center1 && center2) {
          bestCenter = new THREE.Vector3().addVectors(center1, center2).multiplyScalar(0.5);
        } else if (center1) {
          bestCenter = center1;
        } else if (center2) {
          bestCenter = center2;
        }

        if (bestCenter) {
          elementCenterMap.set(clash.id, bestCenter);
          if (clash.clashPoint) {
            matchedPairs.push({
              clash,
              rawPoint: new THREE.Vector3(clash.clashPoint.x, clash.clashPoint.y, clash.clashPoint.z),
              elementCenter: bestCenter,
            });
          }
        }
      });
    }

    // 4. Resolver modo de ejes óptimo y offset de traslación
    let activeAxis: Exclude<AxisTransformMode, 'auto'> = 'z_up_cad';
    let calculatedOffset = new THREE.Vector3();
    let avgResidual = 0;
    let calibSource: 'element_snap' | 'regression' | 'bbox_centering' | 'raw' = 'raw';

    const candidateAxes: Exclude<AxisTransformMode, 'auto'>[] = [
      'z_up_cad',
      'z_up_pos',
      'direct_xyz',
      'swapped_yx_z',
      'inv_x_z_up',
    ];

    if (axisMode === 'auto') {
      if (matchedPairs.length >= 1) {
        // Regresión de mínimos cuadrados entre los modos de eje candidatos
        let bestAxis: Exclude<AxisTransformMode, 'auto'> = 'z_up_cad';
        let bestOffset = new THREE.Vector3();
        let minResidual = Infinity;

        candidateAxes.forEach((axisCand) => {
          // Calcular el offset medio para este candidato
          const candOffset = new THREE.Vector3();
          matchedPairs.forEach((pair) => {
            const mappedRaw = transformCoordsByAxis(
              pair.rawPoint.x * effectiveScale,
              pair.rawPoint.y * effectiveScale,
              pair.rawPoint.z * effectiveScale,
              axisCand
            );
            candOffset.add(new THREE.Vector3().subVectors(pair.elementCenter, mappedRaw));
          });
          candOffset.divideScalar(matchedPairs.length);

          // Calcular error cuadrático medio
          let sumSqDist = 0;
          matchedPairs.forEach((pair) => {
            const mappedRaw = transformCoordsByAxis(
              pair.rawPoint.x * effectiveScale,
              pair.rawPoint.y * effectiveScale,
              pair.rawPoint.z * effectiveScale,
              axisCand
            ).add(candOffset);
            sumSqDist += mappedRaw.distanceToSquared(pair.elementCenter);
          });
          const residual = Math.sqrt(sumSqDist / matchedPairs.length);

          if (residual < minResidual) {
            minResidual = residual;
            bestAxis = axisCand;
            bestOffset.copy(candOffset);
          }
        });

        activeAxis = bestAxis;
        calculatedOffset.copy(bestOffset);
        avgResidual = minResidual;
        calibSource = matchedPairs.length > 0 ? 'element_snap' : 'regression';
      } else if (hasIfcModel && !ifcModelBox.isEmpty()) {
        // En ausencia de elementos emparejados, alinear centro de nubes con Z-Up estándar
        activeAxis = 'z_up_cad';
        const rawClashesBox = new THREE.Box3();
        clashes.forEach((c) => {
          if (c.clashPoint) {
            const mapped = transformCoordsByAxis(
              c.clashPoint.x * effectiveScale,
              c.clashPoint.y * effectiveScale,
              c.clashPoint.z * effectiveScale,
              'z_up_cad'
            );
            rawClashesBox.expandByPoint(mapped);
          }
        });

        if (!rawClashesBox.isEmpty()) {
          const rawCenter = new THREE.Vector3();
          const modelCenter = new THREE.Vector3();
          rawClashesBox.getCenter(rawCenter);
          ifcModelBox.getCenter(modelCenter);
          calculatedOffset.subVectors(modelCenter, rawCenter);
          calibSource = 'bbox_centering';
        }
      } else {
        activeAxis = 'z_up_cad';
        calibSource = 'raw';
      }
    } else {
      activeAxis = axisMode;
      if (matchedPairs.length >= 1) {
        const candOffset = new THREE.Vector3();
        matchedPairs.forEach((pair) => {
          const mappedRaw = transformCoordsByAxis(
            pair.rawPoint.x * effectiveScale,
            pair.rawPoint.y * effectiveScale,
            pair.rawPoint.z * effectiveScale,
            activeAxis
          );
          candOffset.add(new THREE.Vector3().subVectors(pair.elementCenter, mappedRaw));
        });
        candOffset.divideScalar(matchedPairs.length);
        calculatedOffset.copy(candOffset);
        calibSource = 'regression';
      } else if (hasIfcModel && !ifcModelBox.isEmpty()) {
        const rawClashesBox = new THREE.Box3();
        clashes.forEach((c) => {
          if (c.clashPoint) {
            const mapped = transformCoordsByAxis(
              c.clashPoint.x * effectiveScale,
              c.clashPoint.y * effectiveScale,
              c.clashPoint.z * effectiveScale,
              activeAxis
            );
            rawClashesBox.expandByPoint(mapped);
          }
        });
        if (!rawClashesBox.isEmpty()) {
          const rawCenter = new THREE.Vector3();
          const modelCenter = new THREE.Vector3();
          rawClashesBox.getCenter(rawCenter);
          ifcModelBox.getCenter(modelCenter);
          calculatedOffset.subVectors(modelCenter, rawCenter);
          calibSource = 'bbox_centering';
        }
      }
    }

    setCalibrationInfo({
      activeAxis,
      activeScale: effectiveScale,
      calculatedOffset: calculatedOffset.clone(),
      elementMatchCount: matchedPairs.length,
      avgResidualMeters: avgResidual,
      source: calibSource,
    });

    let alignedElementCount = 0;

    // Determinar conjunto de colisiones a graficar en la escena (respetando filtros activos)
    const isFiltered =
      selectedStatusFilter !== 'ALL' ||
      selectedLevelFilter !== 'ALL' ||
      searchQuery.trim() !== '' ||
      (tests && selectedTestFilter !== 'ALL');
    const clashesToRender = isFiltered
      ? filteredPanelClashes
      : clashes.length > 0
      ? clashes
      : allAvailableClashes;

    // 5. Precalcular todas las posiciones finales para cálculo de densidad térmica y bounding box
    const computedClashes: Array<{
      clash: ClashResult;
      finalPos: THREE.Vector3;
      sourceTag: 'element' | 'offset' | 'bbox' | 'raw';
    }> = [];

    clashesToRender.forEach((clash) => {
      const p = clash.clashPoint;
      const elemCenter = elementCenterMap.get(clash.id);

      if (!p && !elemCenter) return;

      let finalPos = new THREE.Vector3();
      let sourceTag: 'element' | 'offset' | 'bbox' | 'raw' = 'raw';

      if (elemCenter && (axisMode === 'auto' || calibSource === 'element_snap')) {
        // Posición exacta en la geometría del elemento IFC
        finalPos.copy(elemCenter);
        sourceTag = 'element';
        alignedElementCount++;
      } else if (p) {
        // Coordenadas calculadas según el eje, escala y offset activo
        const mapped = transformCoordsByAxis(
          p.x * effectiveScale,
          p.y * effectiveScale,
          p.z * effectiveScale,
          activeAxis
        );
        finalPos.copy(mapped).add(calculatedOffset).add(
          new THREE.Vector3(manualOffset.x, manualOffset.y, manualOffset.z)
        );

        sourceTag =
          calibSource === 'element_snap' || calibSource === 'regression'
            ? 'offset'
            : calibSource === 'bbox_centering'
            ? 'bbox'
            : 'raw';
      }

      computedClashes.push({ clash, finalPos, sourceTag });
    });

    // 6. Cálculo de Densidad Espacial para el Diagrama de Calor (KDE 3D Gaussiano)
    const thermalDataMap = new Map<string, { count: number; score: number; heatT: number }>();
    let maxDensityScore = 1;
    let maxDensityCount = 1;

    const effectiveRadius = Math.max(1.0, heatmapRadius);
    const sigma = effectiveRadius * 0.45;
    const twoSigmaSq = 2 * sigma * sigma;

    computedClashes.forEach((itemA) => {
      let countInRadius = 0;
      let score = 1.0;
      computedClashes.forEach((itemB) => {
        if (itemA.clash.id !== itemB.clash.id) {
          const d = itemA.finalPos.distanceTo(itemB.finalPos);
          if (d <= effectiveRadius) {
            countInRadius++;
          }
          score += Math.exp(-(d * d) / twoSigmaSq);
        }
      });
      if (score > maxDensityScore) maxDensityScore = score;
      if (countInRadius > maxDensityCount) maxDensityCount = countInRadius;
      thermalDataMap.set(itemA.clash.id, { count: countInRadius, score, heatT: 0 });
    });

    // Normalizar calor térmico heatT [0.0 a 1.0]
    computedClashes.forEach((item) => {
      const data = thermalDataMap.get(item.clash.id);
      if (data) {
        const t = maxDensityScore > 1.05 ? (data.score - 1) / (maxDensityScore - 1) : 0;
        data.heatT = Math.max(0, Math.min(1, t));
      }
    });

    setMaxClashDensity({ maxCount: maxDensityCount, maxScore: maxDensityScore });

    // 7. Renderizar cada punto de choque y baliza 3D en la posición calculada
    computedClashes.forEach(({ clash, finalPos, sourceTag }) => {
      const isSelected = selectedClash?.id === clash.id;
      const thermalData = thermalDataMap.get(clash.id) || { count: 0, score: 1, heatT: 0 };
      const heatT = thermalData.heatT;

      // Si está activo el filtro de aislar solo hotspots y el calor es bajo, omitir
      if (isHeatmapMode && isolateHotspots && heatT < 0.4 && !isSelected) {
        return;
      }

      // Color térmico en modo Diagrama de Calor o color de estado estándar
      const colorHex = isHeatmapMode
        ? getThermalColor(heatT).hex
        : statusColors?.[clash.status]?.hex ||
          DEFAULT_STATUS_HEX[clash.status] ||
          '#ef4444';
      const threeColor = new THREE.Color(colorHex);

      const markerGroup = new THREE.Group();
      markerGroup.position.copy(finalPos);

      // Aplicar escala de baliza 3D configurable por el usuario
      markerGroup.scale.set(beaconScale, beaconScale, beaconScale);

      markerGroup.userData = {
        clash,
        id: clash.id,
        isClashMarker: true,
        sourceTag,
        computedPos: finalPos,
        thermalData,
      };

      // 1. Esfera central del conflicto (Beacon Sphere)
      const sphereRadius = isSelected ? 0.45 : isHeatmapMode ? 0.32 : 0.26;
      const sphereGeo = new THREE.SphereGeometry(sphereRadius, 16, 16);
      const sphereMat = new THREE.MeshStandardMaterial({
        color: threeColor,
        roughness: 0.2,
        metalness: 0.1,
        emissive: threeColor,
        emissiveIntensity: isSelected ? 0.9 : isHeatmapMode ? 0.7 : 0.3,
      });
      const sphereMesh = new THREE.Mesh(sphereGeo, sphereMat);
      sphereMesh.userData = markerGroup.userData;
      markerGroup.add(sphereMesh);

      // Modo Diagrama de Calor (Heatmap 3D): Aura térmica volumétrica y anillos de choque
      if (isHeatmapMode) {
        // Volumetric Glow Aura
        const auraRadius = (0.7 + 0.9 * heatT) * (isSelected ? 1.4 : 1.0);
        const auraGeo = new THREE.SphereGeometry(auraRadius, 16, 16);
        const auraMat = new THREE.MeshBasicMaterial({
          color: threeColor,
          transparent: true,
          opacity: Math.min(0.75, 0.25 + 0.45 * heatT),
          depthWrite: false,
        });
        const auraMesh = new THREE.Mesh(auraGeo, auraMat);
        auraMesh.userData = markerGroup.userData;
        markerGroup.add(auraMesh);

        // Radiant Hotspot Ring para zonas de alta concentración
        if (heatT >= 0.45 || isSelected) {
          const waveGeo = new THREE.TorusGeometry(auraRadius * 1.25, 0.04, 8, 24);
          const waveMat = new THREE.MeshBasicMaterial({
            color: threeColor,
            transparent: true,
            opacity: 0.85,
          });
          const waveMesh = new THREE.Mesh(waveGeo, waveMat);
          waveMesh.rotation.x = Math.PI / 2;
          waveMesh.userData = markerGroup.userData;
          markerGroup.add(waveMesh);
        }
      } else {
        // Modo Estándar: Anillos de baliza orbitales y cono indicador de precisión
        const ringRadius = isSelected ? 0.75 : 0.38;
        const ringTube = isSelected ? 0.055 : 0.03;
        const ringGeo = new THREE.TorusGeometry(ringRadius, ringTube, 16, 32);
        const ringMat = new THREE.MeshBasicMaterial({
          color: isSelected ? 0xffffff : threeColor,
          transparent: true,
          opacity: isSelected ? 0.98 : 0.65,
        });
        const ringMesh = new THREE.Mesh(ringGeo, ringMat);
        ringMesh.rotation.x = Math.PI / 2;
        ringMesh.userData = markerGroup.userData;
        markerGroup.add(ringMesh);

        // Si está seleccionado, segundo anillo exterior pulsante (Sonar Ring)
        if (isSelected) {
          const outerRingGeo = new THREE.TorusGeometry(1.25, 0.035, 12, 32);
          const outerRingMat = new THREE.MeshBasicMaterial({
            color: threeColor,
            transparent: true,
            opacity: 0.85,
          });
          const outerRingMesh = new THREE.Mesh(outerRingGeo, outerRingMat);
          outerRingMesh.rotation.x = Math.PI / 2;
          outerRingMesh.userData = markerGroup.userData;
          markerGroup.add(outerRingMesh);
        }

        // Puntero / Cono de anclaje hacia el punto exacto de colisión
        const coneGeo = new THREE.ConeGeometry(isSelected ? 0.22 : 0.11, isSelected ? 0.55 : 0.3, 16);
        const coneMat = new THREE.MeshBasicMaterial({ color: isSelected ? 0xffffff : threeColor });
        const coneMesh = new THREE.Mesh(coneGeo, coneMat);
        coneMesh.rotation.x = Math.PI; // Apunta hacia el punto exacto
        coneMesh.position.y = isSelected ? -0.38 : -0.22;
        coneMesh.userData = markerGroup.userData;
        markerGroup.add(coneMesh);
      }

      // 4. Haz de luz vertical / columna láser para el conflicto seleccionado o hotspot crítico
      if (isSelected || (isHeatmapMode && heatT >= 0.85)) {
        const beamGeo = new THREE.CylinderGeometry(0.04, isSelected ? 0.35 : 0.25, isSelected ? 4.8 : 3.5, 16, 1, true);
        const beamMat = new THREE.MeshBasicMaterial({
          color: isSelected ? 0xffffff : threeColor,
          transparent: true,
          opacity: isSelected ? 0.65 : 0.3,
          side: THREE.DoubleSide,
        });
        const beamMesh = new THREE.Mesh(beamGeo, beamMat);
        beamMesh.position.y = isSelected ? 2.4 : 1.75;
        markerGroup.add(beamMesh);
      }

      clashGroup.add(markerGroup);
      allPointsBox.expandByPoint(finalPos);
    });

    setAlignedCount(alignedElementCount);

    // Si aún no hay archivo IFC cargado y tenemos puntos de choque, centrar cámara en la nube de colisiones
    if (
      viewer &&
      loadedFiles.length === 0 &&
      !allPointsBox.isEmpty() &&
      (viewer as any).context?.ifcCamera?.cameraControls
    ) {
      try {
        (viewer as any).context.ifcCamera.cameraControls.fitToBox(allPointsBox, true, {
          paddingTop: 1.2,
          paddingBottom: 1.2,
          paddingLeft: 1.2,
          paddingRight: 1.2,
        });
      } catch (err) {
        console.warn('Error centrando cámara en puntos 3D:', err);
      }
    }
  }, [
    clashes,
    allAvailableClashes,
    filteredPanelClashes,
    selectedStatusFilter,
    selectedLevelFilter,
    searchQuery,
    selectedTestFilter,
    tests,
    selectedClash,
    showClashPoints,
    statusColors,
    loadedFiles.length,
    axisMode,
    unitScaleMode,
    manualOffset,
    beaconScale,
    isHeatmapMode,
    heatmapRadius,
    isolateHotspots,
    findModelEntry,
    getElement3DCenter,
  ]);

  // Estado extendido de colisión hovered con metadatos de posición
  const [hoveredClashMeta, setHoveredClashMeta] = useState<{
    clash: ClashResult;
    pos?: THREE.Vector3;
    sourceTag?: string;
  } | null>(null);

  // --------------------------------------------------------------------
  // ENFOCAR BALIZA DE CONFLICTO VINCULADO (Focus / Zoom directly on Beacon)
  // --------------------------------------------------------------------
  const focusBeacon = useCallback(
    (clash: ClashResult | null | undefined, animate = true) => {
      if (!clash) return;
      const viewer = viewerRef.current;
      if (!viewer) return;

      // 1. Buscar en el grupo de marcadores 3D ya renderizados
      let targetPos: THREE.Vector3 | null = null;
      const clashGroup = clashPointsGroupRef.current;
      if (clashGroup && clashGroup.children.length > 0) {
        for (const child of clashGroup.children) {
          const u = child.userData;
          if (
            u?.id === clash.id ||
            (u?.clash && (u.clash.id === clash.id || u.clash.guid === clash.guid || u.clash.name === clash.name))
          ) {
            targetPos = child.position.clone();
            break;
          }
        }
      }

      // 2. Si no se encontró en los hijos de la escena, calcular posición matemática según calibración activa
      if (!targetPos) {
        if (clash.clashPoint) {
          const scale = calibrationInfo?.activeScale || 1.0;
          const axis = calibrationInfo?.activeAxis || 'xyz';
          const mapped = transformCoordsByAxis(
            clash.clashPoint.x * scale,
            clash.clashPoint.y * scale,
            clash.clashPoint.z * scale,
            axis as any
          );
          const baseOffset = calibrationInfo?.calculatedOffset || new THREE.Vector3();
          targetPos = mapped
            .add(baseOffset)
            .add(new THREE.Vector3(manualOffset.x, manualOffset.y, manualOffset.z));
        }
      }

      if (!targetPos) return;

      try {
        const cameraControls = (viewer as any).context?.ifcCamera?.cameraControls;
        if (cameraControls) {
          // Bounding Box para encuadre óptimo de la baliza y su entorno tridimensional
          const beaconBox = new THREE.Box3();
          const frameSize = 2.8; // 2.8m proporciona una vista idónea de la baliza y las tuberías/estructuras
          beaconBox.setFromCenterAndSize(targetPos, new THREE.Vector3(frameSize, frameSize, frameSize));

          cameraControls.fitToBox(beaconBox, animate, {
            paddingTop: 0.5,
            paddingBottom: 0.5,
            paddingLeft: 0.5,
            paddingRight: 0.5,
          });
        }
      } catch (err) {
        console.warn('Error enfocando baliza de colisión 3D:', err);
      }
    },
    [calibrationInfo, manualOffset]
  );

  // --------------------------------------------------------------------
  // Interacción táctil / ratón: Raycasting sobre los puntos 3D de colisión
  // --------------------------------------------------------------------
  useEffect(() => {
    const container = containerRef.current;
    const viewer = viewerRef.current;
    if (!container || !viewer) return;

    const raycaster = new THREE.Raycaster();
    const mouse = new THREE.Vector2();

    const getMarkerDataFromHit = (
      hit: any
    ): { clash: ClashResult; pos?: THREE.Vector3; sourceTag?: string } | null => {
      let curr = hit.object;
      while (curr) {
        if (curr.userData && curr.userData.isClashMarker && curr.userData.clash) {
          return {
            clash: curr.userData.clash,
            pos: curr.userData.computedPos,
            sourceTag: curr.userData.sourceTag,
          };
        }
        curr = curr.parent;
      }
      return null;
    };

    const handlePointerMove = (e: MouseEvent) => {
      const clashGroup = clashPointsGroupRef.current;
      if (!clashGroup || !clashGroup.visible || clashGroup.children.length === 0) {
        if (hoveredClashMeta) {
          setHoveredClashMeta(null);
          setHoveredClash(null);
          setTooltipPos(null);
        }
        return;
      }

      const rect = container.getBoundingClientRect();
      mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      try {
        const camera = viewer.context.getCamera();
        raycaster.setFromCamera(mouse, camera);
        const intersects = raycaster.intersectObjects(clashGroup.children, true);

        if (intersects.length > 0) {
          const hitData = getMarkerDataFromHit(intersects[0]);
          if (hitData) {
            container.style.cursor = 'pointer';
            setHoveredClash(hitData.clash);
            setHoveredClashMeta(hitData);
            setTooltipPos({ x: e.clientX - rect.left, y: e.clientY - rect.top });
            return;
          }
        }
      } catch {
        // Fallback silencioso
      }

      container.style.cursor = '';
      setHoveredClash(null);
      setHoveredClashMeta(null);
      setTooltipPos(null);
    };

    const handleClick = (e: MouseEvent) => {
      const clashGroup = clashPointsGroupRef.current;
      if (!clashGroup || !clashGroup.visible || clashGroup.children.length === 0) return;

      const rect = container.getBoundingClientRect();
      mouse.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      mouse.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      try {
        const camera = viewer.context.getCamera();
        raycaster.setFromCamera(mouse, camera);
        const intersects = raycaster.intersectObjects(clashGroup.children, true);

        if (intersects.length > 0) {
          const hitData = getMarkerDataFromHit(intersects[0]);
          if (hitData) {
            onSelectClash?.(hitData.clash);
            highlightClash(hitData.clash.item1, hitData.clash.item2);
            focusBeacon(hitData.clash, true);
          }
        }
      } catch (err) {
        console.warn('Error procesando click en punto 3D:', err);
      }
    };

    const handlePointerLeave = () => {
      container.style.cursor = '';
      setHoveredClash(null);
      setHoveredClashMeta(null);
      setTooltipPos(null);
    };

    container.addEventListener('mousemove', handlePointerMove);
    container.addEventListener('click', handleClick);
    container.addEventListener('mouseleave', handlePointerLeave);

    return () => {
      container.removeEventListener('mousemove', handlePointerMove);
      container.removeEventListener('click', handleClick);
      container.removeEventListener('mouseleave', handlePointerLeave);
    };
  }, [hoveredClashMeta, onSelectClash, highlightClash, focusBeacon]);

  // Auto highlight and auto-focus beacon when selectedClash prop updates
  useEffect(() => {
    if (selectedClash) {
      if (loadedFiles.length > 0) {
        highlightClash(selectedClash.item1, selectedClash.item2);
      }
      // Enfocar automáticamente la baliza del conflicto seleccionado
      const timer = setTimeout(() => {
        focusBeacon(selectedClash, true);
      }, 50);
      return () => clearTimeout(timer);
    }
  }, [selectedClash, loadedFiles.length, highlightClash, focusBeacon]);

  // --------------------------------------------------------------------
  // Controles auxiliares
  // --------------------------------------------------------------------
  const isolateSelection = useCallback(() => {
    const viewer = viewerRef.current;
    if (!viewer || highlightedRef.current.length === 0) return;
    const ids = highlightedRef.current.map((e) => e.expressID);
    const modelID = highlightedRef.current[0].modelID;
    try {
      viewer.IFC.selector.pickIfcItemsByID(modelID, ids, true, true);
    } catch (err) {
      console.warn('Error en isolateSelection:', err);
    }
  }, []);

  const showAll = useCallback(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    try {
      loadedFiles.forEach(({ modelID }) => {
        const subset = (viewer.IFC.loader.ifcManager as any).getSubset(modelID);
        if (subset) subset.visible = true;
      });
      viewer.IFC.selector.unpickIfcItems();
    } catch (err) {
      console.warn('Error en showAll:', err);
    }
  }, [loadedFiles]);

  const handleOpacityChange = useCallback(
    (value: number) => {
      applyModelOpacity(value);
    },
    [applyModelOpacity]
  );

  const resetCamera = useCallback(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    try {
      const ifcCamera = (viewer as any).context?.ifcCamera;
      if (ifcCamera?.cameraControls) {
        ifcCamera.cameraControls.reset(true);
      }
    } catch (e) {
      console.warn(e);
    }
  }, []);

  // --------------------------------------------------------------------
  // API expuesta globalmente via window.__ifcViewerControls
  // --------------------------------------------------------------------
  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.__ifcViewerControls = {
        loadFiles: handleFilesSelected,
        highlightClash,
        focusBeacon,
        isolateSelection,
        showAll,
        setOpacity: handleOpacityChange,
      };
    }
  }, [handleFilesSelected, highlightClash, focusBeacon, isolateSelection, showAll, handleOpacityChange]);

  return (
    <div className="w-full h-full flex flex-col bg-slate-950 rounded-xl overflow-hidden border border-slate-800 shadow-md">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 bg-slate-900 border-b border-slate-800 text-white text-xs">
        {/* Left: Upload and loaded models info */}
        <div className="flex items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept=".ifc"
            multiple
            onChange={(e) => handleFilesSelected(e.target.files)}
            className="hidden"
          />

          <button
            onClick={() => fileInputRef.current?.click()}
            disabled={loading}
            className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 disabled:bg-blue-800 text-white font-semibold rounded-lg transition flex items-center gap-1.5 shadow-xs cursor-pointer"
            title="Cargar uno o varios archivos IFC (Arquitectura, Estructura, MEP)"
          >
            <UploadCloud className="w-3.5 h-3.5" />
            <span>Cargar IFC 3D</span>
          </button>

          {loading ? (
            <div className="flex items-center gap-1.5 text-blue-400 font-mono text-[11px]">
              <span className="w-2 h-2 rounded-full bg-blue-400 animate-ping"></span>
              <span>{loadingText}</span>
            </div>
          ) : loadedFiles.length > 0 ? (
            <div className="flex items-center gap-1.5 text-slate-300 font-mono text-[11px] bg-slate-800 px-2.5 py-1 rounded-md border border-slate-700">
              <Box className="w-3 h-3 text-emerald-400" />
              <span>{loadedFiles.length} IFC(s)</span>
              <span className="text-slate-500">•</span>
              <span className="text-emerald-400 font-semibold">{totalIndexedGuids} GUIDs</span>
            </div>
          ) : (
            <span className="text-slate-400 text-[11px] hidden sm:inline">
              Sube tus modelos .IFC para coordinar y resaltar los elementos del conflicto
            </span>
          )}
        </div>

        {/* Right: Controls (Clash List Toggle, Clash Points Toggle, Focus Beacon, Alignment Mode, Beacon Scale, Heatmap, Opacity, Isolate, Show All, Reset Camera) */}
        <div className="flex items-center gap-1.5 flex-wrap">
          {/* BOTÓN TOGGLE DE LISTA Y FILTROS DE CONFLICTOS */}
          <button
            id="btn-toggle-clash-list"
            onClick={() => setShowClashListPanel((prev) => !prev)}
            className={`px-2.5 py-1 rounded-md transition text-[11px] font-semibold border flex items-center gap-1.5 cursor-pointer ${
              showClashListPanel
                ? 'bg-blue-600 hover:bg-blue-500 text-white border-blue-400 shadow-xs font-bold'
                : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700'
            }`}
            title={showClashListPanel ? 'Ocultar panel lateral derecho de lista y filtros' : 'Mostrar panel lateral derecho de lista y filtros de conflictos'}
          >
            {showClashListPanel ? <PanelRightClose className="w-3.5 h-3.5" /> : <PanelRightOpen className="w-3.5 h-3.5" />}
            <span>Lista ({filteredPanelClashes.length})</span>
            {filteredPanelClashes.length !== allAvailableClashes.length && (
              <span className="w-1.5 h-1.5 rounded-full bg-amber-400"></span>
            )}
          </button>

          {/* BOTÓN ENFOCAR BALIZA DE CONFLICTO SELECCIONADO */}
          {selectedClash && (
            <button
              id="btn-focus-clash-beacon"
              onClick={() => {
                if (loadedFiles.length > 0) {
                  highlightClash(selectedClash.item1, selectedClash.item2);
                }
                focusBeacon(selectedClash, true);
              }}
              className="px-2.5 py-1 bg-amber-600 hover:bg-amber-500 text-white rounded-md transition text-[11px] font-bold border border-amber-400 shadow-sm flex items-center gap-1.5 cursor-pointer animate-pulse"
              title={`Enfocar directamente la baliza 3D del conflicto "${selectedClash.name}"`}
            >
              <LocateFixed className="w-3.5 h-3.5 text-amber-200" />
              <span>Enfocar Baliza</span>
            </button>
          )}

          {/* 3D Clash Points Toggle */}
          {clashes.length > 0 && (
            <button
              onClick={() => setShowClashPoints((prev) => !prev)}
              className={`px-2.5 py-1 rounded-md transition text-[11px] font-semibold border flex items-center gap-1.5 cursor-pointer ${
                showClashPoints
                  ? 'bg-amber-600 hover:bg-amber-500 text-white border-amber-500 shadow-xs'
                  : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700'
              }`}
              title={showClashPoints ? 'Ocultar puntos 3D de colisiones' : 'Mostrar puntos 3D de colisiones en el espacio'}
            >
              <Sparkles className={`w-3.5 h-3.5 ${showClashPoints ? 'text-amber-200 animate-pulse' : 'text-slate-400'}`} />
              <span>Puntos 3D ({clashes.length})</span>
            </button>
          )}

          {/* DIAGRAMA DE CALOR 3D (HEATMAP) TOGGLE */}
          {clashes.length > 0 && showClashPoints && (
            <div className="relative">
              <button
                onClick={() => {
                  setIsHeatmapMode((prev) => {
                    const next = !prev;
                    if (next) setShowHeatmapModal(true);
                    return next;
                  });
                }}
                className={`px-2.5 py-1 rounded-md transition text-[11px] font-semibold border flex items-center gap-1.5 cursor-pointer ${
                  isHeatmapMode
                    ? 'bg-gradient-to-r from-orange-600 to-rose-600 text-white border-rose-500 shadow-sm'
                    : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700'
                }`}
                title="Activar / Desactivar Diagrama de Calor Espacial (Visualización térmica de densidad de colisiones)"
              >
                <Flame className={`w-3.5 h-3.5 ${isHeatmapMode ? 'text-amber-200 animate-bounce' : 'text-orange-400'}`} />
                <span>Mapa de Calor</span>
                {isHeatmapMode && (
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-300 animate-ping"></span>
                )}
              </button>
            </div>
          )}

          {/* CONTROL DE TAMAÑO DE BALIZA 3D (BEACON SCALE) */}
          {clashes.length > 0 && showClashPoints && (
            <div className="relative">
              <button
                onClick={() => setShowBeaconScaleModal((prev) => !prev)}
                className={`px-2.5 py-1 rounded-md transition text-[11px] font-semibold border flex items-center gap-1.5 cursor-pointer ${
                  showBeaconScaleModal || beaconScale !== 1.0
                    ? 'bg-indigo-600 hover:bg-indigo-500 text-white border-indigo-500'
                    : 'bg-slate-800 hover:bg-slate-700 text-slate-300 border-slate-700'
                }`}
                title="Ajustar tamaño y escala de las balizas 3D de colisión"
              >
                <CircleDot className="w-3.5 h-3.5 text-indigo-300" />
                <span>Baliza: {beaconScale.toFixed(1)}x</span>
                <ChevronDown className="w-3 h-3 text-slate-400" />
              </button>

              {/* Popover de Ajuste de Tamaño de Baliza */}
              {showBeaconScaleModal && (
                <div className="absolute top-full right-0 mt-2 z-50 w-72 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl p-3 text-xs text-slate-200 backdrop-blur-md animate-in fade-in slide-in-from-top-2">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2 mb-2.5">
                    <div className="flex items-center gap-1.5 font-bold text-white">
                      <CircleDot className="w-4 h-4 text-indigo-400" />
                      <span>Tamaño de Balizas 3D</span>
                    </div>
                    <button
                      onClick={() => setShowBeaconScaleModal(false)}
                      className="text-slate-400 hover:text-white text-xs font-mono px-1 rounded hover:bg-slate-800"
                    >
                      ✕
                    </button>
                  </div>

                  <div className="flex flex-col gap-3">
                    <div>
                      <div className="flex justify-between text-[11px] text-slate-300 font-semibold mb-1">
                        <span>Escala de visualización:</span>
                        <span className="font-mono text-indigo-400 font-bold">{beaconScale.toFixed(1)}x</span>
                      </div>
                      <input
                        type="range"
                        min="0.2"
                        max="3.5"
                        step="0.1"
                        value={beaconScale}
                        onChange={(e) => setBeaconScale(parseFloat(e.target.value))}
                        className="w-full h-2 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-indigo-500"
                      />
                      <div className="flex justify-between text-[10px] text-slate-500 font-mono mt-1">
                        <span>0.2x (Mini)</span>
                        <span>1.0x (Normal)</span>
                        <span>3.5x (Gigante)</span>
                      </div>
                    </div>

                    {/* Preajustes rápidos */}
                    <div>
                      <span className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider block mb-1.5">
                        Preajustes rápidos:
                      </span>
                      <div className="grid grid-cols-4 gap-1">
                        {[
                          { label: '0.5x', val: 0.5, desc: 'Pequeño' },
                          { label: '1.0x', val: 1.0, desc: 'Estándar' },
                          { label: '1.8x', val: 1.8, desc: 'Grande' },
                          { label: '2.8x', val: 2.8, desc: 'Gigante' },
                        ].map((preset) => (
                          <button
                            key={preset.val}
                            onClick={() => setBeaconScale(preset.val)}
                            className={`py-1 px-1.5 rounded text-[10px] font-semibold text-center transition ${
                              Math.abs(beaconScale - preset.val) < 0.05
                                ? 'bg-indigo-600 text-white font-bold'
                                : 'bg-slate-800 hover:bg-slate-700 text-slate-300'
                            }`}
                          >
                            {preset.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {beaconScale !== 1.0 && (
                      <button
                        onClick={() => setBeaconScale(1.0)}
                        className="w-full py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded text-[11px] font-medium flex items-center justify-center gap-1 transition"
                      >
                        <RotateCcw className="w-3 h-3 text-slate-400" />
                        Restablecer a 1.0x
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Posicionamiento y Alineación con el Modelo */}
          {clashes.length > 0 && showClashPoints && (
            <div className="relative flex items-center gap-1">
              <div className="flex items-center gap-1.5 bg-slate-800 px-2 py-1 rounded-md border border-slate-700 text-[11px] text-slate-300">
                <Target className="w-3 h-3 text-amber-400 shrink-0" />
                <span className="text-slate-400 hidden lg:inline">Alineación:</span>
                <select
                  value={axisMode}
                  onChange={(e) => setAxisMode(e.target.value as any)}
                  className="bg-slate-900 text-white font-medium rounded px-1.5 py-0.5 border border-slate-700 text-[11px] outline-none cursor-pointer"
                  title="Ajustar la transformación de ejes para alinear los puntos de colisión con el modelo IFC"
                >
                  <option value="auto">
                    {alignedCount > 0
                      ? `🎯 Auto (${alignedCount} exactos en IFC)`
                      : loadedFiles.length > 0
                      ? '🎯 Auto (Alineado al Modelo)'
                      : '🎯 Auto-Calibración XYZ'}
                  </option>
                  <option value="z_up_cad">📐 Navisworks CAD (X, Z, -Y)</option>
                  <option value="z_up_pos">🔄 Z-Up Positivo (X, Z, Y)</option>
                  <option value="direct_xyz">🌐 Directo XYZ (X, Y, Z)</option>
                  <option value="swapped_yx_z">🔀 Ejes (Y, Z, -X)</option>
                  <option value="inv_x_z_up">↔️ Eje (-X, Z, -Y)</option>
                </select>

                <button
                  onClick={() => setShowCoordModal((prev) => !prev)}
                  className={`p-1 rounded transition cursor-pointer ${
                    showCoordModal || (manualOffset.x !== 0 || manualOffset.y !== 0 || manualOffset.z !== 0)
                      ? 'bg-amber-600 text-white'
                      : 'text-slate-400 hover:text-white hover:bg-slate-700'
                  }`}
                  title="Abrir panel de calibración de coordenadas y ajuste fino XYZ"
                >
                  <Settings2 className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Popover de Calibración y Ajuste de Coordenadas XYZ */}
              {showCoordModal && (
                <div className="absolute top-full right-0 mt-2 z-50 w-80 sm:w-96 bg-slate-900 border border-slate-700 rounded-xl shadow-2xl p-3.5 text-xs text-slate-200 backdrop-blur-md animate-in fade-in slide-in-from-top-2">
                  <div className="flex items-center justify-between border-b border-slate-800 pb-2 mb-3">
                    <div className="flex items-center gap-1.5 font-bold text-white">
                      <Compass className="w-4 h-4 text-amber-400" />
                      <span>Calibración de Coordenadas 3D</span>
                    </div>
                    <button
                      onClick={() => setShowCoordModal(false)}
                      className="text-slate-400 hover:text-white text-xs font-mono px-1 rounded hover:bg-slate-800"
                    >
                      ✕
                    </button>
                  </div>

                  <div className="flex flex-col gap-3">
                    {/* Ejes y Proyección */}
                    <div>
                      <label className="text-[11px] font-semibold text-slate-300 block mb-1">
                        Orientación de Ejes Vertical / Profundidad
                      </label>
                      <select
                        value={axisMode}
                        onChange={(e) => setAxisMode(e.target.value as any)}
                        className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-slate-200 outline-none"
                      >
                        <option value="auto">🎯 Auto-Detección Óptima (Mínimos Cuadrados)</option>
                        <option value="z_up_cad">📐 Navisworks / Revit CAD: (X, Z, -Y)</option>
                        <option value="z_up_pos">🔄 Navisworks Z-Up: (X, Z, Y)</option>
                        <option value="direct_xyz">🌐 Directo Tres Dimensiones: (X, Y, Z)</option>
                        <option value="swapped_yx_z">🔀 Ejes Invertidos: (Y, Z, -X)</option>
                        <option value="inv_x_z_up">↔️ Eje X Espejado: (-X, Z, -Y)</option>
                      </select>
                    </div>

                    {/* Escala de Unidades */}
                    <div>
                      <label className="text-[11px] font-semibold text-slate-300 block mb-1">
                        Escala de Unidades (Navisworks / XML)
                      </label>
                      <select
                        value={unitScaleMode}
                        onChange={(e) => setUnitScaleMode(e.target.value as any)}
                        className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2 py-1.5 text-xs text-slate-200 outline-none"
                      >
                        <option value="auto">Auto-Detección de Unidades (m / mm)</option>
                        <option value="1.0">1.0x — Metros (m)</option>
                        <option value="0.001">0.001x — Milímetros a Metros (mm)</option>
                        <option value="0.3048">0.3048x — Pies a Metros (ft)</option>
                        <option value="0.0254">0.0254x — Pulgadas a Metros (in)</option>
                      </select>
                    </div>

                    {/* Ajuste Manual XYZ */}
                    <div>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-[11px] font-semibold text-slate-300">
                          Ajuste Fino de Desfase Manual (Metros)
                        </label>
                        {(manualOffset.x !== 0 || manualOffset.y !== 0 || manualOffset.z !== 0) && (
                          <button
                            onClick={() => setManualOffset({ x: 0, y: 0, z: 0 })}
                            className="text-[10px] text-amber-400 hover:text-amber-300 flex items-center gap-1"
                          >
                            <RotateCcw className="w-2.5 h-2.5" />
                            Restablecer (0,0,0)
                          </button>
                        )}
                      </div>

                      <div className="grid grid-cols-3 gap-2">
                        {(['x', 'y', 'z'] as const).map((axis) => (
                          <div key={axis} className="flex flex-col gap-1 bg-slate-950 p-2 rounded-lg border border-slate-800">
                            <span className="text-[10px] font-bold uppercase text-slate-400">
                              Eje {axis.toUpperCase()}
                            </span>
                            <div className="flex items-center gap-1">
                              <button
                                onClick={() =>
                                  setManualOffset((prev) => ({ ...prev, [axis]: +(prev[axis] - 1).toFixed(2) }))
                                }
                                className="w-5 h-5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded font-mono text-xs flex items-center justify-center"
                                title="-1 metro"
                              >
                                -
                              </button>
                              <input
                                type="number"
                                step="0.5"
                                value={manualOffset[axis]}
                                onChange={(e) =>
                                  setManualOffset((prev) => ({
                                    ...prev,
                                    [axis]: parseFloat(e.target.value) || 0,
                                  }))
                                }
                                className="w-full bg-slate-900 border border-slate-700 rounded px-1 py-0.5 font-mono text-[11px] text-center text-white"
                              />
                              <button
                                onClick={() =>
                                  setManualOffset((prev) => ({ ...prev, [axis]: +(prev[axis] + 1).toFixed(2) }))
                                }
                                className="w-5 h-5 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded font-mono text-xs flex items-center justify-center"
                                title="+1 metro"
                              >
                                +
                              </button>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Información Diagnóstica en Vivo */}
                    {calibrationInfo && (
                      <div className="bg-slate-950 p-2.5 rounded-lg border border-slate-800 flex flex-col gap-1 text-[11px] text-slate-400">
                        <div className="flex justify-between items-center text-slate-300 font-semibold">
                          <span>Estado de Sincronización:</span>
                          <span className="text-emerald-400 flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                            {calibrationInfo.source === 'element_snap'
                              ? `${calibrationInfo.elementMatchCount} elementos vinculados`
                              : calibrationInfo.source === 'bbox_centering'
                              ? 'Centrado en Edificio IFC'
                              : 'Calculado'}
                          </span>
                        </div>
                        <div className="flex justify-between font-mono text-[10px]">
                          <span>Ejes activos:</span>
                          <span className="text-slate-200">{calibrationInfo.activeAxis}</span>
                        </div>
                        <div className="flex justify-between font-mono text-[10px]">
                          <span>Escala:</span>
                          <span className="text-slate-200">{calibrationInfo.activeScale}x</span>
                        </div>
                        <div className="flex justify-between font-mono text-[10px]">
                          <span>Offset base:</span>
                          <span className="text-slate-200">
                            [{calibrationInfo.calculatedOffset.x.toFixed(1)},{' '}
                            {calibrationInfo.calculatedOffset.y.toFixed(1)},{' '}
                            {calibrationInfo.calculatedOffset.z.toFixed(1)}] m
                          </span>
                        </div>
                      </div>
                    )}

                    <button
                      onClick={() => setShowCoordModal(false)}
                      className="w-full py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg font-semibold text-xs transition"
                    >
                      Aplicar y Cerrar
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Opacity slider */}
          <div className="flex items-center gap-1.5 bg-slate-800 px-2 py-1 rounded-md border border-slate-700 text-[11px] text-slate-300">
            <Sliders className="w-3 h-3 text-slate-400" />
            <span>Opacidad: {Math.round(opacity * 100)}%</span>
            <input
              type="range"
              min="0.05"
              max="1"
              step="0.05"
              value={opacity}
              onChange={(e) => handleOpacityChange(parseFloat(e.target.value))}
              className="w-14 h-1.5 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-blue-500"
              title="Ajustar transparencia del modelo para inspeccionar tuberías o elementos interiores"
            />
          </div>

          <button
            onClick={isolateSelection}
            disabled={highlightedRef.current.length === 0}
            className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 disabled:opacity-40 disabled:hover:bg-slate-800 text-slate-200 rounded-md transition text-[11px] font-semibold border border-slate-700 flex items-center gap-1 cursor-pointer"
            title="Aislar únicamente los elementos del conflicto seleccionado"
          >
            <Eye className="w-3 h-3 text-blue-400" />
            <span>Aislar</span>
          </button>

          <button
            onClick={showAll}
            className="px-2.5 py-1 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-md transition text-[11px] font-semibold border border-slate-700 flex items-center gap-1 cursor-pointer"
            title="Mostrar todo el modelo y deseleccionar"
          >
            <Layers className="w-3 h-3 text-slate-400" />
            <span>Ver Todo</span>
          </button>

          <button
            onClick={resetCamera}
            className="p-1 bg-slate-800 hover:bg-slate-700 text-slate-300 rounded-md transition border border-slate-700 cursor-pointer"
            title="Reiniciar perspectiva de cámara"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Notifications / Errors */}
      {loadError && (
        <div className="px-3 py-2 text-xs text-red-300 bg-red-950/80 border-b border-red-800 flex items-center gap-2 animate-in fade-in">
          <AlertCircle className="w-4 h-4 text-red-400 shrink-0" />
          <span>{loadError}</span>
        </div>
      )}

      {statusNotification && !loadError && (
        <div className="px-3 py-1.5 text-[11px] text-slate-300 bg-slate-900/90 border-b border-slate-800 flex items-center justify-between gap-2 animate-in fade-in">
          <div className="flex items-center gap-1.5">
            <Info className="w-3.5 h-3.5 text-blue-400 shrink-0" />
            <span>{statusNotification}</span>
          </div>
          <button
            onClick={() => setStatusNotification(null)}
            className="text-slate-400 hover:text-white text-xs font-mono"
          >
            ✕
          </button>
        </div>
      )}

      {/* Legend Bar when a clash is selected */}
      {selectedClash && (
        <div className="px-3 py-1.5 bg-slate-900/90 border-b border-slate-800 flex flex-wrap items-center justify-between gap-2 text-[11px]">
          <div className="flex items-center gap-3">
            <span className="font-bold text-slate-400 uppercase tracking-wider text-[10px]">
              Conflicto Activo:
            </span>
            <div className="flex items-center gap-1.5 font-medium">
              <span className="w-2.5 h-2.5 rounded-full bg-rose-600 shadow-xs"></span>
              <span className="text-slate-200">
                Item 1 (Rojo):{' '}
                <strong className="text-white">
                  {selectedClash.item1?.itemName || selectedClash.item1?.guid || 'Elemento 1'}
                </strong>
              </span>
            </div>
            <div className="flex items-center gap-1.5 font-medium">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-600 shadow-xs"></span>
              <span className="text-slate-200">
                Item 2 (Verde):{' '}
                <strong className="text-white">
                  {selectedClash.item2?.itemName || selectedClash.item2?.guid || 'Elemento 2'}
                </strong>
              </span>
            </div>
          </div>

          <button
            onClick={() => {
              if (loadedFiles.length > 0) {
                highlightClash(selectedClash.item1, selectedClash.item2);
              }
              focusBeacon(selectedClash, true);
            }}
            className="px-2.5 py-1 bg-amber-600 hover:bg-amber-500 text-white rounded text-[10px] font-bold flex items-center gap-1 transition shadow-xs cursor-pointer"
            title="Enfocar directamente la baliza 3D y centrar la cámara en este conflicto"
          >
            <LocateFixed className="w-3 h-3 text-amber-200" />
            <span>Enfocar Baliza 3D</span>
          </button>
        </div>
      )}

      {/* Main View Area: 3D Canvas Viewport (Left) + Integrated Clash List Panel (Right) */}
      <div className="flex-1 relative w-full h-full min-h-[400px] flex flex-row overflow-hidden">
        {/* CONTENEDOR PRINCIPAL DEL VIEWPORT 3D CANVAS */}
        <div className="flex-1 relative w-full h-full min-h-[400px]">
          <div ref={containerRef} className="absolute inset-0 w-full h-full" />

          {/* Botón flotante para reabrir panel si está cerrado (lado derecho) */}
          {!showClashListPanel && (
            <button
              onClick={() => setShowClashListPanel(true)}
              className="absolute top-3 right-3 z-30 px-3 py-1.5 bg-slate-900/90 hover:bg-blue-600 text-white border border-slate-700 hover:border-blue-400 rounded-lg shadow-xl backdrop-blur-md text-xs font-semibold flex items-center gap-2 transition cursor-pointer"
              title="Abrir panel lateral derecho de conflictos y filtros"
            >
              <ListFilter className="w-3.5 h-3.5 text-blue-400" />
              <span>Lista de Conflictos ({filteredPanelClashes.length})</span>
            </button>
          )}

          {/* Floating 3D Clash Point Tooltip on Hover */}
          {hoveredClash && tooltipPos && (
            <div
              className="absolute pointer-events-none z-30 transform -translate-x-1/2 -translate-y-full mb-3 bg-slate-900/95 border border-slate-700 text-white p-2.5 rounded-lg shadow-2xl backdrop-blur-md min-w-[220px] text-xs transition-all duration-75"
              style={{
                left: Math.min(Math.max(tooltipPos.x, 115), (containerRef.current?.clientWidth || 400) - 115),
                top: Math.max(tooltipPos.y - 12, 10),
              }}
            >
              <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-1.5 mb-1.5">
                <span className="font-bold text-slate-100 flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-rose-500" />
                  {hoveredClash.name}
                </span>
                <span
                  className="px-1.5 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider text-white"
                  style={{
                    backgroundColor:
                      statusColors?.[hoveredClash.status]?.hex ||
                      DEFAULT_STATUS_HEX[hoveredClash.status] ||
                      '#ef4444',
                  }}
                >
                  {hoveredClash.status}
                </span>
              </div>

              <div className="flex flex-col gap-1 text-[11px] text-slate-300">
                {/* Thermal Heatmap Info in Tooltip if Heatmap Mode active */}
                {isHeatmapMode && hoveredClashMeta?.thermalData && (
                  <div className="bg-slate-950/80 p-1.5 rounded border border-orange-500/30 flex flex-col gap-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] text-orange-400 font-semibold flex items-center gap-1">
                        <Flame className="w-3 h-3 text-orange-500" />
                        Densidad Térmica:
                      </span>
                      <span className="text-[10px] font-bold text-white font-mono">
                        {Math.round(hoveredClashMeta.thermalData.heatT * 100)}%
                      </span>
                    </div>
                    <div className="w-full bg-slate-800 h-1.5 rounded-full overflow-hidden">
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${Math.max(5, hoveredClashMeta.thermalData.heatT * 100)}%`,
                          backgroundColor: getThermalColor(hoveredClashMeta.thermalData.heatT).hex,
                        }}
                      />
                    </div>
                    <div className="flex justify-between text-[9px] text-slate-400">
                      <span>Hotspot:</span>
                      <span className="font-semibold text-slate-200">
                        {getThermalColor(hoveredClashMeta.thermalData.heatT).label}
                      </span>
                    </div>
                    <div className="flex justify-between text-[9px] text-slate-400">
                      <span>Vecinos en {heatmapRadius}m:</span>
                      <span className="font-semibold text-amber-300">
                        {hoveredClashMeta.thermalData.count} colisiones
                      </span>
                    </div>
                  </div>
                )}

                {hoveredClashMeta?.sourceTag && (
                  <div className="flex items-center gap-1 text-[10px] text-emerald-400 bg-emerald-950/50 px-1.5 py-0.5 rounded border border-emerald-800/40">
                    <Target className="w-3 h-3 text-emerald-400 shrink-0" />
                    <span>
                      {hoveredClashMeta.sourceTag === 'element'
                        ? 'Posición exacta en elemento IFC'
                        : hoveredClashMeta.sourceTag === 'offset'
                        ? 'Alineado a coordenadas de modelo IFC'
                        : hoveredClashMeta.sourceTag === 'bbox'
                        ? 'Centrado en límites del edificio IFC'
                        : 'Coordenadas directas Navisworks'}
                    </span>
                  </div>
                )}

                {hoveredClash.distance !== undefined && (
                  <div className="flex justify-between">
                    <span className="text-slate-400">Distancia:</span>
                    <span className="font-mono text-amber-400 font-semibold">
                      {hoveredClash.distance.toFixed(3)} m
                    </span>
                  </div>
                )}

                {hoveredClashMeta?.pos ? (
                  <div className="flex justify-between font-mono text-[10px] text-slate-400">
                    <span>Pos 3D Modelo:</span>
                    <span className="text-slate-200 font-semibold">
                      {hoveredClashMeta.pos.x.toFixed(2)}, {hoveredClashMeta.pos.y.toFixed(2)},{' '}
                      {hoveredClashMeta.pos.z.toFixed(2)}
                    </span>
                  </div>
                ) : hoveredClash.clashPoint ? (
                  <div className="flex justify-between font-mono text-[10px] text-slate-400">
                    <span>Coord XYZ:</span>
                    <span className="text-slate-300">
                      {hoveredClash.clashPoint.x.toFixed(2)}, {hoveredClash.clashPoint.y.toFixed(2)},{' '}
                      {hoveredClash.clashPoint.z.toFixed(2)}
                    </span>
                  </div>
                ) : null}

                <div className="text-[10px] text-blue-400 font-semibold mt-1 text-center bg-blue-950/60 py-0.5 rounded border border-blue-800/60">
                  Haz clic para seleccionar y hacer zoom
                </div>
              </div>
            </div>
          )}

          {/* FLOATING HEATMAP 3D CONTROL & THERMAL LEGEND OVERLAY */}
          {isHeatmapMode && (
            <div className="absolute top-3 right-3 z-20 max-w-xs w-72 bg-slate-900/95 border border-orange-500/40 rounded-xl p-3 shadow-2xl backdrop-blur-md text-xs text-white animate-in fade-in slide-in-from-top-2">
              <div className="flex items-center justify-between border-b border-slate-800 pb-1.5 mb-2">
                <div className="flex items-center gap-1.5 font-bold text-amber-400">
                  <Flame className="w-4 h-4 text-orange-500 animate-pulse" />
                  <span>Diagrama de Calor 3D</span>
                </div>
                <button
                  onClick={() => setIsHeatmapMode(false)}
                  className="text-slate-400 hover:text-white text-xs font-mono px-1 rounded hover:bg-slate-800 cursor-pointer"
                  title="Desactivar modo mapa de calor"
                >
                  ✕
                </button>
              </div>

              {/* Thermal Gradient Legend */}
              <div className="flex flex-col gap-1.5 mb-2.5">
                <div className="flex justify-between text-[10px] font-semibold text-slate-300">
                  <span className="text-sky-400">Baja densidad</span>
                  <span className="text-amber-400">Media</span>
                  <span className="text-rose-500 font-bold">Hotspot Crítico</span>
                </div>

                {/* Gradient Color Bar */}
                <div
                  className="h-2.5 w-full rounded-full border border-slate-700 shadow-inner"
                  style={{
                    background:
                      'linear-gradient(to right, #0284c7 0%, #06b6d4 25%, #10b981 45%, #eab308 65%, #f97316 85%, #dc2626 100%)',
                  }}
                />

                <div className="flex justify-between text-[9px] font-mono text-slate-400">
                  <span>0 colisiones/m³</span>
                  <span>Max: ~{maxClashDensity.maxCount} vecinos</span>
                </div>
              </div>

              {/* Parameters: Thermal Radius & Hotspot Filter */}
              <div className="flex flex-col gap-2 pt-2 border-t border-slate-800">
                <div>
                  <div className="flex justify-between text-[11px] text-slate-300 mb-1">
                    <span className="font-medium">Radio de Influencia Térmica:</span>
                    <span className="font-mono text-amber-400 font-bold">{heatmapRadius}m</span>
                  </div>
                  <input
                    type="range"
                    min="2"
                    max="15"
                    step="1"
                    value={heatmapRadius}
                    onChange={(e) => setHeatmapRadius(parseInt(e.target.value) || 5)}
                    className="w-full h-1.5 bg-slate-700 rounded-lg appearance-none cursor-pointer accent-orange-500"
                  />
                </div>

                <div className="flex items-center justify-between">
                  <label className="text-[11px] text-slate-300 cursor-pointer flex items-center gap-1.5">
                    <input
                      type="checkbox"
                      checked={isolateHotspots}
                      onChange={(e) => setIsolateHotspots(e.target.checked)}
                      className="rounded bg-slate-800 border-slate-700 text-orange-500 focus:ring-0 cursor-pointer"
                    />
                    <span>Aislar solo Hotspots ({'>'}40% calor)</span>
                  </label>
                </div>

                {/* Quick Preset: Semi-transparent Building for Heatmap inspection */}
                {loadedFiles.length > 0 && opacity > 0.25 && (
                  <button
                    onClick={() => handleOpacityChange(0.18)}
                    className="w-full py-1 px-2 bg-orange-950/40 hover:bg-orange-900/50 border border-orange-800/60 rounded text-[10px] text-orange-300 flex items-center justify-center gap-1 transition cursor-pointer"
                    title="Ajustar transparencia del IFC para visualizar los cúmulos de calor en el interior del edificio"
                  >
                    <Eye className="w-3 h-3 text-orange-400" />
                    <span>Atenuar Modelo IFC (Ver interior)</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* Empty state / IFC Upload Helper overlay */}
          {loadedFiles.length === 0 && !loading && (
            <div className="absolute top-3 left-3 pointer-events-none z-10">
              <div className="pointer-events-auto bg-slate-900/90 border border-slate-700/80 rounded-xl p-3 shadow-xl backdrop-blur-sm max-w-xs flex flex-col gap-2">
                <div className="flex items-center gap-2">
                  <Box className="w-4 h-4 text-blue-400" />
                  <span className="text-xs font-bold text-white">
                    {clashes.length > 0 ? 'Nube 3D de Colisiones Activa' : 'Visor IFC 3D'}
                  </span>
                </div>
                <p className="text-[11px] text-slate-300 leading-relaxed">
                  {clashes.length > 0
                    ? `Se muestran ${clashes.length} puntos de colisión en el espacio 3D. Carga los archivos .IFC para superponer la geometría del edificio.`
                    : 'Carga tus modelos IFC (Arquitectura, Estructuras, MEP) para visualizar la geometría en 3D.'}
                </p>
                <button
                  onClick={() => fileInputRef.current?.click()}
                  className="px-3 py-1.5 bg-blue-600 hover:bg-blue-500 text-white rounded-lg text-xs font-semibold shadow-xs transition flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <UploadCloud className="w-3.5 h-3.5" />
                  <span>Cargar Modelo .IFC</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* PANEL LATERAL DERECHO DE LISTA DE CONFLICTOS & FILTROS MULTI-DIMENSIONALES */}
        {showClashListPanel && (
          <aside className="w-80 md:w-96 shrink-0 h-full bg-slate-900 border-l border-slate-800 flex flex-col z-20 shadow-2xl animate-in slide-in-from-right duration-150">
            {/* Cabecera del Panel Lateral */}
            <div className="p-3 border-b border-slate-800 flex items-center justify-between bg-slate-950/70">
              <div className="flex items-center gap-2">
                <ListFilter className="w-4 h-4 text-blue-400" />
                <span className="font-bold text-white text-xs tracking-tight">Lista de Conflictos</span>
                <span className="text-[10px] font-mono font-semibold bg-blue-950 text-blue-300 px-2 py-0.5 rounded-full border border-blue-800/60">
                  {filteredPanelClashes.length} de {allAvailableClashes.length}
                </span>
              </div>

              <div className="flex items-center gap-1">
                {(selectedStatusFilter !== 'ALL' ||
                  selectedLevelFilter !== 'ALL' ||
                  searchQuery.trim() !== '' ||
                  (tests && selectedTestFilter !== 'ALL')) && (
                  <button
                    onClick={handleResetListFilters}
                    className="p-1 text-slate-400 hover:text-amber-300 hover:bg-slate-800 rounded transition text-[10px] flex items-center gap-1 cursor-pointer"
                    title="Limpiar todos los filtros"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span className="hidden sm:inline">Limpiar</span>
                  </button>
                )}
                <button
                  onClick={() => setShowClashListPanel(false)}
                  className="p-1 text-slate-400 hover:text-white hover:bg-slate-800 rounded transition cursor-pointer"
                  title="Colapsar panel derecho de conflictos"
                >
                  <PanelRightClose className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* SECCIÓN DE FILTROS: PRUEBA, BÚSQUEDA, NIVEL DE PROYECTO, ESTATUS */}
            <div className="p-3 border-b border-slate-800 bg-slate-900/90 flex flex-col gap-2.5">
              {/* 1. Filtro por Prueba (Clash Test) */}
              {tests && tests.length > 0 && (
                <div>
                  <div className="flex items-center justify-between text-[11px] text-slate-400 font-semibold mb-1">
                    <span className="flex items-center gap-1 text-slate-300">
                      <FolderGit2 className="w-3.5 h-3.5 text-blue-400" />
                      Prueba / Test:
                    </span>
                    <span className="text-[10px] font-mono text-slate-400">{tests.length} disponibles</span>
                  </div>
                  <select
                    value={selectedTestFilter}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSelectedTestFilter(val);
                      if (val !== 'ALL' && onTestChange) {
                        onTestChange(val);
                      }
                    }}
                    className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-blue-500 transition cursor-pointer"
                  >
                    <option value="ALL">Todas las Pruebas ({tests.reduce((acc, t) => acc + t.results.length, 0)} conflictos)</option>
                    {tests.map((t) => (
                      <option key={t.name} value={t.name}>
                        {t.name} ({t.results.length} colisiones)
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {/* 2. Filtro de Búsqueda de Texto (Search Query) */}
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-2.5 top-2.5 text-slate-400 pointer-events-none" />
                <input
                  type="text"
                  placeholder="Buscar por nombre, GUID, elemento, responsable..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg pl-8 pr-7 py-1.5 text-xs text-white placeholder-slate-500 outline-none focus:border-blue-500 transition"
                />
                {searchQuery && (
                  <button
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2 top-2 text-slate-400 hover:text-white p-0.5 rounded cursor-pointer"
                    title="Borrar búsqueda"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              {/* 3. Filtro por Nivel de Proyecto (excluyendo grids) */}
              <div>
                <div className="flex items-center justify-between text-[11px] text-slate-400 font-semibold mb-1">
                  <span className="flex items-center gap-1 text-slate-300">
                    <Building className="w-3.5 h-3.5 text-emerald-400" />
                    Nivel de Proyecto:
                  </span>
                  <span className="text-[10px] font-mono text-slate-400">
                    {availableLevels.length} niveles
                  </span>
                </div>
                <select
                  value={selectedLevelFilter}
                  onChange={(e) => setSelectedLevelFilter(e.target.value)}
                  className="w-full bg-slate-950 border border-slate-700 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-emerald-500 transition cursor-pointer"
                >
                  <option value="ALL">Todos los Niveles del Proyecto ({allAvailableClashes.length})</option>
                  {availableLevels.map((lvl) => (
                    <option key={lvl} value={lvl}>
                      {lvl}
                    </option>
                  ))}
                </select>
              </div>

              {/* 4. Filtro por Estatus (Chips interactivos con contadores) */}
              <div>
                <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider block mb-1.5">
                  Estatus de Conflicto:
                </span>
                <div className="flex flex-wrap gap-1">
                  <button
                    onClick={() => setSelectedStatusFilter('ALL')}
                    className={`px-2 py-1 rounded-md text-[10px] font-semibold transition cursor-pointer border ${
                      selectedStatusFilter === 'ALL'
                        ? 'bg-slate-200 text-slate-950 border-white font-bold shadow-xs'
                        : 'bg-slate-800/80 hover:bg-slate-700 text-slate-300 border-slate-700'
                    }`}
                  >
                    Todos ({statusCounts.ALL})
                  </button>

                  {(['new', 'active', 'reviewed', 'approved', 'resolved'] as ClashStatus[]).map((status) => {
                    const isSelected = selectedStatusFilter === status;
                    const hexColor = DEFAULT_STATUS_HEX[status];
                    const count = statusCounts[status] || 0;

                    return (
                      <button
                        key={status}
                        onClick={() => setSelectedStatusFilter(isSelected ? 'ALL' : status)}
                        className={`px-2 py-1 rounded-md text-[10px] font-semibold transition flex items-center gap-1 border cursor-pointer ${
                          isSelected
                            ? 'text-white shadow-sm ring-1 ring-white/40'
                            : 'bg-slate-800/80 hover:bg-slate-700 text-slate-300 border-slate-700'
                        }`}
                        style={{
                          backgroundColor: isSelected ? hexColor : undefined,
                          borderColor: isSelected ? hexColor : undefined,
                        }}
                      >
                        <span
                          className="w-1.5 h-1.5 rounded-full"
                          style={{ backgroundColor: isSelected ? '#ffffff' : hexColor }}
                        />
                        <span className="capitalize">{status}</span>
                        <span className="opacity-80 font-mono">({count})</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            {/* LISTA SCROLLABLE DE TARJETAS DE CONFLICTOS */}
            <div className="flex-1 overflow-y-auto p-2 space-y-1.5 custom-scrollbar">
              {filteredPanelClashes.length === 0 ? (
                <div className="p-6 text-center text-slate-400 flex flex-col items-center gap-2">
                  <AlertCircle className="w-8 h-8 text-slate-600" />
                  <p className="text-xs font-semibold text-slate-300">No se encontraron conflictos</p>
                  <p className="text-[11px] text-slate-500">
                    Ningún conflicto coincide con los filtros de estatus, nivel de proyecto o búsqueda aplicados.
                  </p>
                  <button
                    onClick={handleResetListFilters}
                    className="mt-2 px-3 py-1.5 bg-slate-800 hover:bg-slate-700 text-white rounded-lg text-xs font-medium transition cursor-pointer"
                  >
                    Restablecer Filtros
                  </button>
                </div>
              ) : (
                filteredPanelClashes.map((clash) => {
                  const isSelected = selectedClash?.id === clash.id;
                  const statusHex =
                    statusColors?.[clash.status]?.hex ||
                    DEFAULT_STATUS_HEX[clash.status] ||
                    '#ef4444';
                  const clashLvl = getClashLevel(clash);

                  return (
                    <div
                      key={clash.id}
                      onClick={() => {
                        onSelectClash?.(clash);
                        if (loadedFiles.length > 0) {
                          highlightClash(clash.item1, clash.item2);
                        }
                        focusBeacon(clash, true);
                      }}
                      className={`p-2.5 rounded-xl border transition-all cursor-pointer group text-left ${
                        isSelected
                          ? 'bg-blue-950/60 border-blue-500 shadow-md ring-1 ring-blue-500/60'
                          : 'bg-slate-950/50 hover:bg-slate-800/80 border-slate-800/80 hover:border-slate-700'
                      }`}
                    >
                      {/* Top Row: Name, Status & Focus Button */}
                      <div className="flex items-center justify-between gap-1.5 mb-1.5">
                        <div className="flex items-center gap-1.5 overflow-hidden">
                          <span
                            className="w-2 h-2 rounded-full shrink-0"
                            style={{ backgroundColor: statusHex }}
                          />
                          <span className={`font-bold text-xs truncate ${isSelected ? 'text-white' : 'text-slate-200 group-hover:text-white'}`}>
                            {clash.name}
                          </span>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <span
                            className="px-1.5 py-0.5 rounded text-[9px] font-bold uppercase tracking-wider text-white"
                            style={{ backgroundColor: statusHex }}
                          >
                            {clash.status}
                          </span>

                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              onSelectClash?.(clash);
                              if (loadedFiles.length > 0) {
                                highlightClash(clash.item1, clash.item2);
                              }
                              focusBeacon(clash, true);
                            }}
                            className="p-1 rounded bg-slate-800 hover:bg-amber-600 text-slate-300 hover:text-white transition"
                            title="Enfocar baliza 3D en el visor"
                          >
                            <LocateFixed className="w-3 h-3" />
                          </button>
                        </div>
                      </div>

                      {/* Middle Row: Project Level & Distance */}
                      <div className="flex items-center justify-between text-[10px] text-slate-400 mb-1.5 gap-2">
                        <span className="flex items-center gap-1 bg-slate-900 px-1.5 py-0.5 rounded border border-slate-800 text-slate-300 truncate">
                          <Building className="w-2.5 h-2.5 text-emerald-400 shrink-0" />
                          <span className="truncate">{clashLvl}</span>
                        </span>

                        {clash.distance !== undefined && (
                          <span className="font-mono text-amber-400 font-semibold shrink-0">
                            {clash.distance.toFixed(3)} m
                          </span>
                        )}
                      </div>

                      {/* Elements Row */}
                      <div className="flex flex-col gap-0.5 text-[10px] text-slate-400 bg-slate-950/70 p-1.5 rounded-lg border border-slate-850">
                        <div className="flex items-center gap-1.5 truncate">
                          <span className="w-1.5 h-1.5 rounded-full bg-rose-500 shrink-0"></span>
                          <span className="truncate text-slate-300">
                            {clash.item1?.itemName || clash.item1?.layer || clash.item1?.guid || 'Elemento 1'}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 truncate">
                          <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 shrink-0"></span>
                          <span className="truncate text-slate-300">
                            {clash.item2?.itemName || clash.item2?.layer || clash.item2?.guid || 'Elemento 2'}
                          </span>
                        </div>
                      </div>

                      {/* Footer tags: Assigned to & Comments count */}
                      {(clash.assignedTo || (clash.comments && clash.comments.length > 0)) && (
                        <div className="flex items-center justify-between text-[9px] text-slate-400 mt-1.5 pt-1 border-t border-slate-800/60">
                          {clash.assignedTo ? (
                            <span className="flex items-center gap-1 text-slate-300 truncate">
                              <User className="w-2.5 h-2.5 text-blue-400" />
                              <span className="truncate">{clash.assignedTo}</span>
                            </span>
                          ) : (
                            <span></span>
                          )}

                          {clash.comments && clash.comments.length > 0 && (
                            <span className="flex items-center gap-1 text-indigo-300 font-mono">
                              <MessageSquare className="w-2.5 h-2.5" />
                              <span>{clash.comments.length}</span>
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Loaded Files Footer Strip with Memory Persistence State */}
      {loadedFiles.length > 0 && (
        <div className="px-3 py-1.5 bg-slate-900 border-t border-slate-800 flex items-center justify-between text-[10px] text-slate-400 flex-wrap gap-2">
          <div className="flex items-center gap-2 overflow-x-auto py-0.5">
            <span className="font-semibold text-slate-400 flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400"></span>
              Modelos en Memoria:
            </span>
            {loadedFiles.map((f, i) => (
              <span
                key={i}
                className="bg-slate-800 px-2 py-0.5 rounded text-slate-300 border border-slate-700 flex items-center gap-1 shrink-0"
              >
                <FileCode2 className="w-2.5 h-2.5 text-blue-400" />
                <span>{f.name}</span>
                <span className="text-slate-500">({f.guidCount} GUIDs)</span>
              </span>
            ))}
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span className="font-mono text-emerald-400 flex items-center gap-1 text-[9px] bg-emerald-950/60 px-1.5 py-0.5 rounded border border-emerald-800/40">
              <CheckCircle2 className="w-2.5 h-2.5 text-emerald-400" />
              Persistencia Activa
            </span>
            <button
              onClick={clearCacheAndModels}
              className="text-slate-400 hover:text-red-400 flex items-center gap-1 transition text-[10px] cursor-pointer"
              title="Descargar modelos y liberar memoria del navegador"
            >
              <Trash2 className="w-3 h-3" />
              <span>Vaciar Modelos</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
