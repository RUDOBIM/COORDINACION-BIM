/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { ClashComment, ClashResult, ClashStatus, ClashTest, FilterState } from './types';
import { getCurrentUserName } from './platform/session';
import { parseNavisworksXML } from './utils/xmlParser';
import { buildImageMap, resolveClashImage, ImageMap } from './utils/imageMatcher';
import { SAMPLE_HVAC_XML, SAMPLE_ARC_MEP_XML } from './data/defaultClashData';
import { ExecutiveKpiBar } from './components/ExecutiveKpiBar';
import { FiltersBar } from './components/FiltersBar';
import { SummaryTestTable } from './components/SummaryTestTable';
import { ClashStatusPieChart } from './components/ClashStatusPieChart';
import { GeneralTestPieChart } from './components/GeneralTestPieChart';
import { MainClashTable, CommentsEditor } from './components/MainClashTable';
import { ItemInspectionPanel } from './components/ItemInspectionPanel';
import { CommentsPanel } from './components/CommentsPanel';
import { ClashViewpointPanel } from './components/ClashViewpointPanel';
import { ClashVolume3DModal } from './components/ClashVolume3DModal';
import { HelpModal } from './components/HelpModal';
import { PdfReportModal } from './components/PdfReportModal';
import { VersionComparePanel } from './components/VersionComparePanel';
import IFCViewerPanel from './components/IFCViewerPanel';
import {
  UploadCloud,
  FolderOpen,
  FileSpreadsheet,
  AlertTriangle,
  CheckCircle2,
  Layers,
  Sparkles,
  Info,
  X,
  Camera,
  Columns,
  PieChart as PieChartIcon,
  GitCompare,
  LayoutDashboard,
  Box,
  ChevronUp,
  ChevronDown,
} from 'lucide-react';

// Status Color Palette (Consistently applied across tables, chips, 3D markers and badges)
export const STATUS_COLORS: Record<ClashStatus, { bg: string; text: string; hex: string; dot: string }> = {
  new: {
    bg: 'bg-red-600',
    text: 'text-white',
    hex: '#ef4444',
    dot: 'bg-red-500',
  },
  active: {
    bg: 'bg-sky-500',
    text: 'text-white',
    hex: '#0ea5e9',
    dot: 'bg-sky-500',
  },
  reviewed: {
    bg: 'bg-orange-500',
    text: 'text-white',
    hex: '#f97316',
    dot: 'bg-orange-500',
  },
  approved: {
    bg: 'bg-emerald-600',
    text: 'text-white',
    hex: '#16a34a',
    dot: 'bg-emerald-500',
  },
  resolved: {
    bg: 'bg-amber-400',
    text: 'text-slate-950',
    hex: '#eab308',
    dot: 'bg-amber-400',
  },
};

export interface DetectiveWorkspaceProps {
  /** Tests precargados desde una ronda guardada en la plataforma */
  initialTests?: ClashTest[];
  /** Interferencia a enfocar al abrir (id de ClashResult) */
  initialSelectedClashId?: string;
  /** Persistir comentario en la nube */
  onPersistComment?: (clash: ClashResult, comment: ClashComment) => void | Promise<void>;
  /** plataforma: equipo y edición de celdas de la tabla */
  teamMembers?: string[];
  canEditFields?: boolean;
  canEditComments?: boolean;
  onPersistClashEdit?: (clash: ClashResult, patch: Partial<ClashResult>) => void | Promise<void>;
  onPersistCommentEdit?: (clash: ClashResult, comment: ClashComment, body: string) => void | Promise<void>;
  /** Visor de los modelos de la ronda (IFC/GLB/FBX) provisto por la plataforma */
  /** Geometría real de la interferencia para la ventana «Intersección 3D» */
  renderClashGeometry?: (clash: ClashResult, snapRef: React.MutableRefObject<((o?: { blob?: boolean; w?: number; h?: number }) => any) | undefined>) => React.ReactNode | null;
  /** guarda el snapshot anotado de «Intersección 3D» como Extraordinario (devuelve su clave, p. ej. EXT-003) */
  reviewStore?: { load: (clash: ClashResult) => Promise<import('./components/ClashVolume3DModal').ReviewData | null>; save: (clash: ClashResult, r: import('./components/ClashVolume3DModal').ReviewData) => Promise<void> };
  onSaveExtraordinary?: (clash: ClashResult, p: { image: Blob; annotations: import('./components/AnnotationLayer').Annotation[]; fileHandle?: any }) => Promise<string | void>;
  /** nombre del usuario para las anotaciones */
  authorName?: string;
  renderModelsViewer?: (p: { clashes: ClashResult[]; selectedClash: ClashResult | null; onSelectClash: (c: ClashResult) => void; units?: string; compact?: boolean; toolbarExtra?: React.ReactNode; onOpenComments?: (c: ClashResult) => void; focusGroup?: string; onFocusGroup?: (g: string) => void }) => React.ReactNode;
}

export default function App({ initialTests, initialSelectedClashId, onPersistComment, renderModelsViewer, renderClashGeometry, teamMembers, canEditFields, canEditComments, onPersistClashEdit, onPersistCommentEdit, onSaveExtraordinary, authorName, reviewStore }: DetectiveWorkspaceProps = {}) {
  // State: Loaded Tests from XML
  const [tests, setTests] = useState<ClashTest[]>(initialTests ?? []);
  const pendingFocusRef = useRef<string | undefined>(initialSelectedClashId);
  const initialActive = initialSelectedClashId
    ? initialTests?.find((t) => t.results.some((r) => r.id === initialSelectedClashId))?.name
    : undefined;
  const [activeTestName, setActiveTestName] = useState<string>(initialActive ?? initialTests?.[0]?.name ?? '');
  const [selectedClash, setSelectedClash] = useState<ClashResult | null>(null);

  // State: Image Map from uploaded folders/files
  const [imageMap, setImageMap] = useState<ImageMap>({});

  // View Controls
  const [activeViewTab, setActiveViewTab] = useState<'items' | 'comments' | 'image'>('items');
  const [focusGroup, setFocusGroup] = useState(''); // grupo de Navisworks mostrado en el modelo
  const [visualMode, setVisualMode] = useState<'viewpoint' | 'ifc' | 'split' | 'models'>(renderModelsViewer ? 'models' : 'viewpoint');
  const [chartViewMode, setChartViewMode] = useState<'general' | 'status' | 'both'>(renderModelsViewer ? 'both' : 'general');
  const [showGeneralChart, setShowGeneralChart] = useState(true);
  const [showStatusChart, setShowStatusChart] = useState(true);
  /** botón para mostrar / ocultar una gráfica desde su propio encabezado */
  const chartToggle = (label: string, on: boolean, toggle: () => void, icon: React.ReactNode) => (
    <button
      onClick={toggle}
      className={`px-2.5 py-1 rounded-md border text-xs font-semibold flex items-center gap-1.5 transition ${on ? 'bg-white text-indigo-700 border-slate-300 shadow-xs' : 'bg-slate-100 text-slate-500 border-slate-200 hover:text-slate-800'}`}
      title={on ? 'Ocultar la gráfica' : 'Mostrar la gráfica'}
    >
      {icon}
      <span>{label}</span>
      {on ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
    </button>
  );
  const [workspaceMode, setWorkspaceMode] = useState<'detective' | 'ifc_viewer' | 'version_compare'>('detective');
  const [isImageModalOpen, setIsImageModalOpen] = useState<boolean>(false);
  const [isHelpModalOpen, setIsHelpModalOpen] = useState<boolean>(false);
  const [isPdfReportModalOpen, setIsPdfReportModalOpen] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [isDragOver, setIsDragOver] = useState<boolean>(false);

  const folderInputRef = useRef<HTMLInputElement | null>(null);

  // Helper: Process and resolve images for all tests
  const applyImagesToTests = useCallback(
    (testsList: ClashTest[], currentImageMap: ImageMap): ClashTest[] => {
      return testsList.map((t) => ({
        ...t,
        results: t.results.map((r, idx) => resolveClashImage(r, idx, currentImageMap)),
      }));
    },
    []
  );

  // Filters State
  const initialFilters: FilterState = {
    testName: '',
    clashGroup: 'All',
    clashName: 'All',
    clashStatus: 'All',
    assignedTo: 'All',
    approvedBy: 'All',
    searchQuery: '',
  };
  const [filters, setFilters] = useState<FilterState>(initialFilters);

  // Active Test Object
  const currentTest = useMemo(() => {
    return tests.find((t) => t.name === (filters.testName || activeTestName)) || tests[0] || null;
  }, [tests, filters.testName, activeTestName]);

  // Handle Clash Selection with automatic image resolution & IFC 3D highlight with zoom
  const handleSelectClash = useCallback(
    (clash: ClashResult) => {
      const indexInTest = currentTest ? currentTest.results.findIndex((r) => r.id === clash.id) : 0;
      const targetIdx = indexInTest >= 0 ? indexInTest : 0;
      // Si la interferencia ya trae su captura (p. ej. ronda guardada en la nube), se respeta;
      // solo se busca en las imágenes locales cuando no la tiene.
      const resolved = clash.hasCustomImage && clash.imageUrl ? clash : resolveClashImage(clash, targetIdx, imageMap);
      setSelectedClash(resolved);

      // Trigger IFC 3D Viewer highlight and automatic camera zoom directly to conflict elements
      if (typeof window !== 'undefined' && window.__ifcViewerControls?.highlightClash) {
        window.__ifcViewerControls.highlightClash(resolved.item1, resolved.item2);
      }
    },
    [currentTest, imageMap]
  );

  // Update selected clash if active test changes
  useEffect(() => {
    if (currentTest && currentTest.results.length > 0) {
      const focusId = pendingFocusRef.current;
      pendingFocusRef.current = undefined;
      const found = currentTest.results.find((r) => r.id === (focusId ?? selectedClash?.id));
      if (found) {
        setSelectedClash(found);
      } else {
        setSelectedClash(currentTest.results[0]);
      }
    } else {
      setSelectedClash(null);
    }
  }, [currentTest]);

  // Extract distinct filter option values for slicers
  const filterOptions = useMemo(() => {
    if (!currentTest) {
      return {
        tests: tests.map((t) => t.name),
        groups: [],
        names: [],
        assigned: [],
        approved: [],
      };
    }

    const groups = new Set<string>();
    const names = new Set<string>();
    const assigned = new Set<string>();
    const approved = new Set<string>();

    currentTest.results.forEach((c) => {
      if (c.clashGroup) groups.add(c.clashGroup);
      if (c.name) names.add(c.name);
      if (c.assignedTo) assigned.add(c.assignedTo);
      if (c.approvedBy) approved.add(c.approvedBy);
    });

    return {
      tests: tests.map((t) => t.name),
      groups: Array.from(groups).sort(),
      names: Array.from(names).sort((a, b) =>
        a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
      ),
      assigned: Array.from(assigned).sort(),
      approved: Array.from(approved).sort(),
    };
  }, [tests, currentTest]);

  // Filter handler
  const handleFilterChange = useCallback(<K extends keyof FilterState>(key: K, value: FilterState[K]) => {
    setFilters((prev) => {
      const next = { ...prev, [key]: value };
      if (key === 'testName') {
        setActiveTestName(value as string);
        // Reset sub-slicers on test change
        next.clashGroup = 'All';
        next.clashName = 'All';
        next.clashStatus = 'All';
        next.assignedTo = 'All';
        next.approvedBy = 'All';
      }
      return next;
    });
  }, []);

  // Reset Filters (Clear all slicers)
  const handleResetFilters = useCallback(() => {
    setFilters({
      testName: currentTest ? currentTest.name : '',
      clashGroup: 'All',
      clashName: 'All',
      clashStatus: 'All',
      assignedTo: 'All',
      approvedBy: 'All',
      searchQuery: '',
    });
  }, [currentTest]);

  // Filter Clashes according to active filters
  const filteredClashes = useMemo(() => {
    if (!currentTest) return [];

    return currentTest.results.filter((clash) => {
      if (filters.searchQuery.trim() !== '') {
        const query = filters.searchQuery.toLowerCase();
        const matchesName = clash.name.toLowerCase().includes(query);
        const matchesGuid =
          clash.guid.toLowerCase().includes(query) ||
          (clash.item1.guid && clash.item1.guid.toLowerCase().includes(query)) ||
          (clash.item2.guid && clash.item2.guid.toLowerCase().includes(query));
        const matchesLayer =
          (clash.item1.layer && clash.item1.layer.toLowerCase().includes(query)) ||
          (clash.item2.layer && clash.item2.layer.toLowerCase().includes(query));
        const matchesItem =
          (clash.item1.itemName && clash.item1.itemName.toLowerCase().includes(query)) ||
          (clash.item2.itemName && clash.item2.itemName.toLowerCase().includes(query));
        const matchesComments =
          clash.comments &&
          clash.comments.some((c) => c.body.toLowerCase().includes(query) || c.author.toLowerCase().includes(query));

        if (!matchesName && !matchesGuid && !matchesLayer && !matchesItem && !matchesComments) {
          return false;
        }
      }

      if (filters.clashStatus !== 'All' && clash.status !== filters.clashStatus) {
        return false;
      }
      if (filters.clashGroup !== 'All' && clash.clashGroup !== filters.clashGroup) {
        return false;
      }
      if (filters.clashName !== 'All' && clash.name !== filters.clashName) {
        return false;
      }
      if (filters.assignedTo !== 'All' && clash.assignedTo !== filters.assignedTo) {
        return false;
      }
      if (filters.approvedBy !== 'All' && clash.approvedBy !== filters.approvedBy) {
        return false;
      }
      return true;
    });
  }, [currentTest, filters]);

  // Handle Files / Folder Uploads (Mixed XML & Images)
  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    setErrorMessage(null);

    const filesArray = Array.from(fileList);
    const xmlFiles = filesArray.filter((f) => f.name.toLowerCase().endsWith('.xml') || f.type.includes('xml'));
    const imageFiles = filesArray.filter(
      (f) =>
        f.type.startsWith('image/') ||
        f.name.toLowerCase().match(/\.(jpg|jpeg|png|webp|bmp|gif|svg)$/i)
    );

    let updatedImageMap = { ...imageMap };

    // Process images if uploaded
    if (imageFiles.length > 0) {
      const newImagesMap = buildImageMap(imageFiles);
      updatedImageMap = { ...imageMap, ...newImagesMap };
      setImageMap(updatedImageMap);
    }

    const newTests: ClashTest[] = [];
    const errors: string[] = [];

    // Process XMLs if uploaded
    for (let i = 0; i < xmlFiles.length; i++) {
      const file = xmlFiles[i];
      try {
        const text = await file.text();
        const parseResult = parseNavisworksXML(text);
        if (parseResult.error) {
          errors.push(`${file.name}: ${parseResult.error}`);
        } else if (parseResult.tests.length === 0) {
          errors.push(`${file.name}: No se detectaron tests de interferencia.`);
        } else {
          newTests.push(...parseResult.tests);
        }
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`${file.name}: ${msg}`);
      }
    }

    // If new tests were found, resolve and merge
    if (newTests.length > 0) {
      const resolvedNewTests = applyImagesToTests(newTests, updatedImageMap);
      setTests((prev) => {
        const merged = [...resolvedNewTests];
        prev.forEach((p) => {
          if (!merged.some((m) => m.name === p.name)) {
            merged.push(p);
          }
        });
        return merged;
      });

      const firstLoaded = resolvedNewTests[0];
      setActiveTestName(firstLoaded.name);
      setFilters((prev) => ({
        ...prev,
        testName: firstLoaded.name,
        clashGroup: 'All',
        clashName: 'All',
        clashStatus: 'All',
        assignedTo: 'All',
        approvedBy: 'All',
      }));
      if (firstLoaded.results.length > 0) {
        setSelectedClash(firstLoaded.results[0]);
      }

      setSuccessMessage(
        `✓ ${newTests.length} test(s) XML cargado(s)` +
          (imageFiles.length > 0 ? ` y ${imageFiles.length} imagen(es) vinculadas con éxito.` : '.')
      );
    } else if (imageFiles.length > 0) {
      // Only images were uploaded
      setTests((prev) => applyImagesToTests(prev, updatedImageMap));
      if (selectedClash) {
        const updated = resolveClashImage(selectedClash, 0, updatedImageMap);
        setSelectedClash(updated);
      }
      setSuccessMessage(`✓ ${imageFiles.length} imágenes vinculadas con los conflictos del test.`);
    }

    if (errors.length > 0) {
      setErrorMessage(errors.join(' | '));
    }
  };

  // Drag & Drop handlers
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(true);
  };
  const handleDragLeave = () => setIsDragOver(false);
  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragOver(false);
    handleFiles(e.dataTransfer.files);
  };

  // Add Comment to selected clash
  const handleAddComment = (clashId: string, comment: ClashComment) => {
    if (onPersistComment) {
      const target = tests.flatMap((t) => t.results).find((r) => r.id === clashId);
      if (target) void onPersistComment(target, comment);
    }
    setTests((prevTests) =>
      prevTests.map((t) => ({
        ...t,
        results: t.results.map((r) => {
          if (r.id === clashId) {
            const updated = {
              ...r,
              comments: [...(r.comments || []), comment],
            };
            if (selectedClash?.id === clashId) {
              setSelectedClash(updated);
            }
            return updated;
          }
          return r;
        }),
      }))
    );
  };

  // ventana de comentarios abierta desde las tarjetas del visor (la misma de la tabla)
  const [commentsFor, setCommentsFor] = useState<string | null>(null);

  // Edición de celdas (plataforma): actualiza la tabla al instante y guarda en la nube
  const patchClash = (clashId: string, fn: (r: ClashResult) => ClashResult) =>
    setTests((prev) =>
      prev.map((t) => ({
        ...t,
        results: t.results.map((r) => {
          if (r.id !== clashId) return r;
          const u = fn(r);
          if (selectedClash?.id === clashId) setSelectedClash(u);
          return u;
        }),
      }))
    );
  const handleEditClash = (clash: ClashResult, patch: Partial<ClashResult>) => {
    // como en Navisworks: al resolver / aprobar se registra quién y cuándo (si aún no hay)
    const today = new Date().toISOString().slice(0, 10);
    if (patch.status === 'resolved' && !clash.resolvedBy) patch = { ...patch, resolvedBy: getCurrentUserName() || undefined, resolvedDate: clash.resolvedDate || today };
    if (patch.status === 'approved' && !clash.approvedBy) patch = { ...patch, approvedBy: getCurrentUserName() || undefined, approvedDate: clash.approvedDate || today };
    patchClash(clash.id, (r) => ({ ...r, ...patch }));
    void onPersistClashEdit?.(clash, patch);
  };
  const handleAddCommentText = (clash: ClashResult, body: string) => {
    handleAddComment(clash.id, {
      id: `c-${Date.now()}`,
      author: getCurrentUserName() || 'Coordinador BIM',
      date: new Date().toLocaleString('es-MX'),
      body,
    });
  };
  const handleEditComment = (clash: ClashResult, commentId: string, body: string) => {
    const cm = clash.comments?.find((c) => c.id === commentId);
    if (!cm) return;
    patchClash(clash.id, (r) => ({ ...r, comments: (r.comments ?? []).map((c) => (c.id === commentId ? { ...c, body } : c)) }));
    void onPersistCommentEdit?.(clash, cm, body);
  };

  // CSV Export Handler
  const handleExportCSV = () => {
    if (!currentTest || filteredClashes.length === 0) return;

    const headers = [
      'Test Name',
      'Clash Name',
      'Status',
      'Found Date',
      'Approved By',
      'Approved Date',
      'Assigned To',
      'Distance (m)',
      'Grid Location',
      'Image Name',
      'Item 1 GUID',
      'Item 1 Name',
      'Item 1 Layer',
      'Item 2 GUID',
      'Item 2 Name',
      'Item 2 Layer',
    ];

    const rows = filteredClashes.map((c) => [
      `"${c.testName}"`,
      `"${c.name}"`,
      `"${c.status}"`,
      `"${c.foundDate}"`,
      `"${c.approvedBy || ''}"`,
      `"${c.approvedDate || ''}"`,
      `"${c.assignedTo || ''}"`,
      c.distance.toFixed(3),
      `"${c.gridLocation || ''}"`,
      `"${c.imageName || ''}"`,
      `"${c.item1.guid || c.item1.id || ''}"`,
      `"${c.item1.itemName || ''}"`,
      `"${c.item1.layer || ''}"`,
      `"${c.item2.guid || c.item2.id || ''}"`,
      `"${c.item2.itemName || ''}"`,
      `"${c.item2.layer || ''}"`,
    ]);

    const csvContent = [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.setAttribute('href', url);
    link.setAttribute('download', `${currentTest.name}_Clashes_Export.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const linkedImagesCount = Object.keys(imageMap).length;


  // Botones Modelos / Dividido dentro de la barra del visor de la plataforma
  const viewerModeButtons = (compact: boolean) => (
    <div className="flex items-center gap-0.5 bg-slate-800 border border-slate-600 rounded p-0.5">
      <button
        onClick={() => setVisualMode('models')}
        className={`flex items-center gap-1 rounded px-2 py-1 font-semibold ${visualMode === 'models' ? 'bg-blue-600 text-white' : 'text-slate-300 hover:bg-slate-700'}`}
        title="Modelos de la ronda (IFC, GLB, FBX) con los elementos de cada interferencia resaltados"
      >
        <Box className="w-3.5 h-3.5" />
        {!compact && <span>Modelo</span>}
      </button>
      <button
        onClick={() => setVisualMode('split')}
        className={`flex items-center gap-1 rounded px-2 py-1 font-semibold ${visualMode === 'split' ? 'bg-blue-600 text-white' : 'text-slate-300 hover:bg-slate-700'}`}
        title="Modelos a la izquierda e imagen del clash a la derecha"
      >
        <Columns className="w-3.5 h-3.5" />
        {!compact && <span>Dividido</span>}
      </button>
    </div>
  );

  return (
    <div
      id="clash-dashboard-root"
      className="min-h-screen bg-[#f3f4f6] text-slate-800 font-sans flex flex-col relative antialiased selection:bg-blue-600 selection:text-white"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {/* Hidden Folder Picker */}
      <input
        ref={folderInputRef}
        type="file"
        {...({ webkitdirectory: '', directory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
        multiple
        className="hidden"
        onChange={(e) => handleFiles(e.target.files)}
      />

      {/* Drag & Drop Visual Overlay */}
      {isDragOver && (
        <div className="fixed inset-0 z-50 bg-slate-900/80 backdrop-blur-xs flex flex-col items-center justify-center text-white border-4 border-dashed border-blue-500 m-4 rounded-2xl pointer-events-none animate-pulse">
          <UploadCloud className="w-16 h-16 text-blue-400 mb-3" />
          <h2 className="text-2xl font-bold">Suelta aquí la carpeta o archivos XML e Imágenes</h2>
          <p className="text-sm text-blue-200 mt-1">Soporta reportes XML y fotos de punto de vista (.jpg, .png)</p>
        </div>
      )}

      {/* Error Message Banner */}
      {errorMessage && (
        <div className="bg-red-50 border-b border-red-200 px-4 py-2 text-xs text-red-700 flex items-center justify-between shadow-xs">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-red-600 shrink-0" />
            <span>{errorMessage}</span>
          </div>
          <button
            onClick={() => setErrorMessage(null)}
            className="p-1 text-red-500 hover:text-red-800 rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Success Notification Banner */}
      {successMessage && (
        <div className="bg-emerald-50 border-b border-emerald-200 px-4 py-2 text-xs text-emerald-800 flex items-center justify-between shadow-xs animate-in fade-in">
          <div className="flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span className="font-medium">{successMessage}</span>
          </div>
          <button
            onClick={() => setSuccessMessage(null)}
            className="p-1 text-emerald-600 hover:text-emerald-900 rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Dashboard Container - Bento Grid 12-column layout */}
      <main className="flex-1 w-full max-w-[1680px] mx-auto p-3 sm:p-4 lg:p-4.5 flex flex-col gap-3">
        {/* Executive KPI Bar & Global Actions */}
        <ExecutiveKpiBar
          platformMode={!!renderModelsViewer}
          currentTest={currentTest}
          tests={tests}
          totalFilteredClashes={filteredClashes.length}
          onFileUpload={handleFiles}
          onFolderUpload={handleFiles}
          onResetFilters={handleResetFilters}
          onExportCSV={handleExportCSV}
          onOpenPdfReport={() => setIsPdfReportModalOpen(true)}
          onOpenVersionCompare={() => setWorkspaceMode((m) => m === 'version_compare' ? 'detective' : 'version_compare')}
          isVersionCompareActive={workspaceMode === 'version_compare'}
          linkedImagesCount={linkedImagesCount}
          onLoadSampleHVAC={() => {
            const res = parseNavisworksXML(SAMPLE_HVAC_XML);
            if (res.tests.length > 0) {
              const resolved = applyImagesToTests([res.tests[0]], imageMap);
              setTests((prev) => [resolved[0], ...prev.filter((t) => t.name !== resolved[0].name)]);
              setActiveTestName(resolved[0].name);
              setFilters((f) => ({ ...f, testName: resolved[0].name }));
              setSelectedClash(resolved[0].results[0]);
            }
          }}
          onLoadSampleARC={() => {
            const res = parseNavisworksXML(SAMPLE_ARC_MEP_XML);
            if (res.tests.length > 0) {
              const resolved = applyImagesToTests([res.tests[0]], imageMap);
              setTests((prev) => [resolved[0], ...prev.filter((t) => t.name !== resolved[0].name)]);
              setActiveTestName(resolved[0].name);
              setFilters((f) => ({ ...f, testName: resolved[0].name }));
              setSelectedClash(resolved[0].results[0]);
            }
          }}
          onShowHelp={() => setIsHelpModalOpen(true)}
        />

        {/* Workspace Mode Switcher Tabs */}
        {!renderModelsViewer && (
        <div className="flex items-center justify-between bg-slate-900 text-white px-3 py-2 rounded-lg border border-slate-800 shadow-xs flex-wrap gap-2">
          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={() => setWorkspaceMode('detective')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition ${
                workspaceMode === 'detective'
                  ? 'bg-blue-600 text-white shadow-xs'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800'
              }`}
            >
              <LayoutDashboard className="w-3.5 h-3.5" />
              <span>Inspector Clash Detective (Principal)</span>
            </button>

            <button
              onClick={() => setWorkspaceMode('ifc_viewer')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition ${
                workspaceMode === 'ifc_viewer'
                  ? 'bg-emerald-600 text-white shadow-xs ring-1 ring-emerald-400'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800'
              }`}
            >
              <Box className="w-3.5 h-3.5 text-emerald-300" />
              <span>Visor IFC 3D (Completo)</span>
              <span className="bg-emerald-500/30 text-emerald-200 text-[10px] px-1.5 py-0.2 rounded-full border border-emerald-400/40 font-mono">
                BIM 3D
              </span>
            </button>

            {!renderModelsViewer && <button
              onClick={() => setWorkspaceMode('version_compare')}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-bold transition ${
                workspaceMode === 'version_compare'
                  ? 'bg-indigo-600 text-white shadow-xs ring-1 ring-indigo-400'
                  : 'text-slate-400 hover:text-white hover:bg-slate-800'
              }`}
            >
              <GitCompare className="w-3.5 h-3.5 text-indigo-300" />
              <span>Comparador de Versiones (Evolución BIM)</span>
              <span className="bg-indigo-500/40 text-indigo-200 text-[10px] px-1.5 py-0.2 rounded-full border border-indigo-400/40 font-mono">
                Rev A vs Rev B
              </span>
            </button>}
          </div>

          <div className="text-[11px] text-slate-400 font-mono hidden md:block">
            {workspaceMode === 'ifc_viewer'
              ? 'Modo: Visor IFC 3D WebGL / WASM'
              : workspaceMode === 'version_compare'
              ? 'Modo: Análisis Diferencial de Revisiones'
              : `Modo: Inspección de Prueba Activa (${currentTest?.name || 'General'})`}
          </div>
        </div>
        )}

        {/* WORKSPACE CONTENT: Version Comparison Panel OR Full IFC 3D Viewer OR Clash Detective Bento Grid */}
        {workspaceMode === 'version_compare' ? (
          <VersionComparePanel
            currentTests={tests}
            statusColors={STATUS_COLORS}
            onClose={() => setWorkspaceMode('detective')}
          />
        ) : workspaceMode === 'ifc_viewer' ? (
          <div className="h-[760px] w-full flex flex-col">
            <IFCViewerPanel
              clashes={filteredClashes.length > 0 ? filteredClashes : (currentTest?.results || [])}
              selectedClash={selectedClash}
              onSelectClash={handleSelectClash}
              statusColors={STATUS_COLORS}
              onElementNotFound={({ guid1, guid2 }) => {
                setErrorMessage(
                  `Elemento no encontrado en el IFC cargado (GUIDs: ${guid1 || 'N/A'}, ${guid2 || 'N/A'}). Verifica que el modelo IFC corresponda a la versión del reporte.`
                );
              }}
            />
          </div>
        ) : (
          /* Single column workspace: filtros + gráficas → visor a todo el ancho → resumen, lista e inspección */
          <div className="flex flex-col gap-3">
          <section className="flex flex-col gap-3">
            {tests.length === 0 && (
              <div className="bg-white rounded-lg border-2 border-dashed border-slate-300 p-6 text-center shadow-xs flex flex-col items-center justify-center">
                <div className="w-12 h-12 rounded-full bg-blue-50 border border-blue-200 flex items-center justify-center text-blue-600 mb-3 shadow-xs">
                  <UploadCloud className="w-6 h-6" />
                </div>
                <h3 className="text-base font-bold text-slate-800 mb-1">Ninguna prueba de colisión cargada</h3>
                <p className="text-xs text-slate-500 max-w-md mb-4">
                  Carga un archivo XML exportado desde <strong>Autodesk Navisworks Clash Detective</strong> o arrastra una carpeta completa con el XML y las fotos de los puntos de vista.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    onClick={() => {
                      const input = document.createElement('input');
                      input.type = 'file';
                      input.accept = '.xml,image/*';
                      input.multiple = true;
                      input.onchange = (e: any) => handleFiles(e.target.files);
                      input.click();
                    }}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-md text-xs font-bold transition shadow-xs flex items-center gap-2 cursor-pointer"
                  >
                    <UploadCloud className="w-4 h-4" />
                    <span>Cargar Archivo XML</span>
                  </button>
                  <button
                    onClick={() => folderInputRef.current?.click()}
                    className="px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white rounded-md text-xs font-bold transition shadow-xs flex items-center gap-2 cursor-pointer"
                  >
                    <FolderOpen className="w-4 h-4" />
                    <span>Cargar Carpeta Completa</span>
                  </button>
                </div>
              </div>
            )}

            {/* Selected Test Summary Breakdown Table (encima de Quick Slicers & Filters) */}
            {currentTest && (
              <SummaryTestTable
                summary={currentTest.summary}
                activeStatusFilter={filters.clashStatus}
                onSelectStatus={(status) => handleFilterChange('clashStatus', status)}
              />
            )}

            {/* Top Slicers Row */}
            <FiltersBar
              filters={filters}
              onFilterChange={handleFilterChange}
              onResetFilters={handleResetFilters}
              availableTests={filterOptions.tests}
              availableGroups={filterOptions.groups}
              availableNames={filterOptions.names}
              availableAssigned={filterOptions.assigned}
              availableApproved={filterOptions.approved}
            />

            {/* Interactive Analytics & Pie Charts Suite */}
            <div className="flex flex-col gap-2.5">
              {/* Chart Mode Switcher Header (en la plataforma cada gráfica lleva su propio botón) */}
              {!renderModelsViewer && (
              <div className="flex items-center justify-between bg-white px-3 py-2 rounded-lg border border-slate-200 shadow-xs">
                <div className="flex items-center gap-2">
                  <PieChartIcon className="w-4 h-4 text-blue-600" />
                  <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">
                    Panel de Gráficas Navisworks
                  </span>
                </div>

                {/* View Mode Buttons */}
                <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-md border border-slate-200 text-xs font-semibold">
                  <button
                    onClick={() => setChartViewMode('general')}
                    className={`px-2.5 py-1 rounded transition-all flex items-center gap-1.5 ${
                      chartViewMode === 'general'
                        ? 'bg-white text-indigo-700 shadow-xs font-bold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                    title="Ver cantidad de conflictos agrupados por cada test / suite"
                  >
                    <Layers className="w-3.5 h-3.5" />
                    <span>General (Por Test)</span>
                  </button>

                  <button
                    onClick={() => setChartViewMode('status')}
                    className={`px-2.5 py-1 rounded transition-all flex items-center gap-1.5 ${
                      chartViewMode === 'status'
                        ? 'bg-white text-blue-700 shadow-xs font-bold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                    title="Ver estatus (Nuevo, Activo, Revisado, Aprobado, Resuelto) del test seleccionado"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    <span>Por Estatus</span>
                  </button>

                  <button
                    onClick={() => setChartViewMode('both')}
                    className={`px-2.5 py-1 rounded transition-all flex items-center gap-1.5 hidden sm:flex ${
                      chartViewMode === 'both'
                        ? 'bg-white text-slate-900 shadow-xs font-bold'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                    title="Mostrar ambas gráficas simultáneamente"
                  >
                    <Columns className="w-3.5 h-3.5" />
                    <span>Ver Ambas</span>
                  </button>
                </div>
              </div>
              )}

              {/* Render Selected Chart(s) */}
              {(renderModelsViewer || chartViewMode === 'general' || chartViewMode === 'both') && tests.length > 0 && (
                <GeneralTestPieChart
                  collapsed={!!renderModelsViewer && !showGeneralChart}
                  headerButton={renderModelsViewer ? chartToggle('General (Por Test)', showGeneralChart, () => setShowGeneralChart((v) => !v), <Layers className="w-3.5 h-3.5" />) : undefined}
                  tests={tests}
                  selectedTestName={currentTest ? currentTest.name : ''}
                  onSelectTest={(testName) => handleFilterChange('testName', testName)}
                  onOpenPdfReport={renderModelsViewer ? undefined : () => setIsPdfReportModalOpen(true)}
                />
              )}

              {(renderModelsViewer || chartViewMode === 'status' || chartViewMode === 'both') && currentTest && (
                <ClashStatusPieChart
                  collapsed={!!renderModelsViewer && !showStatusChart}
                  headerButton={renderModelsViewer ? chartToggle('Por Estatus', showStatusChart, () => setShowStatusChart((v) => !v), <CheckCircle2 className="w-3.5 h-3.5" />) : undefined}
                  summary={currentTest.summary}
                  activeStatusFilter={filters.clashStatus}
                  onSelectStatus={(status) => handleFilterChange('clashStatus', status)}
                  statusColors={{
                    new: STATUS_COLORS.new.hex,
                    active: STATUS_COLORS.active.hex,
                    reviewed: STATUS_COLORS.reviewed.hex,
                    approved: STATUS_COLORS.approved.hex,
                    resolved: STATUS_COLORS.resolved.hex,
                  }}
                />
              )}

            </div>
          </section>

          {/* VISOR DE CONFLICTO a todo el ancho */}
          <section id="visor-conflicto" className="flex flex-col gap-2.5 scroll-mt-28">
            {/* Encabezado del visor: en la plataforma solo aparece fuera de Modelos / Dividido (para poder regresar) */}
            {(!renderModelsViewer || (visualMode !== 'models' && visualMode !== 'split')) && (
            <>
            {/* Bento Header for Visual View Switcher */}
            <div className="bg-white px-3.5 py-2.5 rounded-lg border border-slate-200 shadow-xs flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-blue-600"></span>
                <span className="text-xs font-bold text-slate-800 uppercase tracking-wide">
                  Visor de Conflicto
                </span>
                {selectedClash && (
                  <span className="text-[11px] font-mono text-slate-500 bg-slate-100 px-2 py-0.5 rounded border border-slate-200 truncate max-w-[260px]">
                    {selectedClash.name}
                  </span>
                )}
              </div>

              {/* Visual Mode Buttons (en la plataforma van dentro de la barra del visor) */}
              {(!renderModelsViewer || (visualMode !== 'models' && visualMode !== 'split')) && (
              <div className="flex items-center bg-slate-100 p-0.5 rounded-md border border-slate-200 flex-wrap gap-0.5">
                {renderModelsViewer && (
                  <button
                    id="btn-mode-models"
                    onClick={() => setVisualMode('models')}
                    className={`px-2.5 py-1 rounded text-[11px] font-semibold transition flex items-center gap-1.5 ${
                      visualMode === 'models' ? 'bg-blue-700 text-white shadow-xs' : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                    }`}
                    title="Modelos de la ronda (IFC, GLB, FBX) con los elementos de cada interferencia resaltados"
                  >
                    <Box className="w-3.5 h-3.5" />
                    <span>Modelo</span>
                  </button>
                )}
                {!renderModelsViewer && (
                <button
                  id="btn-mode-viewpoint"
                  onClick={() => setVisualMode('viewpoint')}
                  className={`px-2.5 py-1 rounded text-[11px] font-semibold transition flex items-center gap-1.5 ${
                    visualMode === 'viewpoint'
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                  }`}
                  title="Mostrar la imagen del punto de vista vinculada a la interferencia seleccionada"
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>Foto / Viewpoint</span>
                </button>
                )}

                {!renderModelsViewer && (
                <button
                  id="btn-mode-ifc"
                  onClick={() => setVisualMode('ifc')}
                  className={`px-2.5 py-1 rounded text-[11px] font-semibold transition flex items-center gap-1.5 ${
                    visualMode === 'ifc'
                      ? 'bg-emerald-700 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                  }`}
                  title="Visor 3D de modelos IFC y resaltado automático de elementos por GUID"
                >
                  <Box className="w-3.5 h-3.5 text-emerald-400" />
                  <span>Visor IFC 3D</span>
                </button>
                )}

                <button
                  id="btn-mode-split"
                  onClick={() => setVisualMode('split')}
                  className={`px-2.5 py-1 rounded text-[11px] font-semibold transition flex items-center gap-1.5 ${
                    visualMode === 'split'
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'text-slate-600 hover:text-slate-900 hover:bg-slate-200/60'
                  }`}
                  title="Ver imagen e interpolación 3D simultáneamente"
                >
                  <Columns className="w-3.5 h-3.5" />
                  <span>Dividido</span>
                </button>
              </div>
              )}
            </div>
            </>
            )}

            {/* View Containers based on visualMode */}
            {visualMode === 'models' && renderModelsViewer && (
              <div className="h-[78vh] min-h-[560px] w-full">
                {renderModelsViewer({
                  clashes: filteredClashes.length > 0 ? filteredClashes : currentTest?.results || [],
                  selectedClash,
                  onSelectClash: handleSelectClash,
                  units: currentTest?.units,
                  toolbarExtra: viewerModeButtons(false),
                  onOpenComments: onPersistClashEdit ? (c) => setCommentsFor(c.id) : undefined,
                  focusGroup,
                  onFocusGroup: setFocusGroup,
                })}
              </div>
            )}
            {visualMode === 'viewpoint' && (
              <div className="h-[78vh] min-h-[560px] w-full">
                <ClashViewpointPanel
                  clash={selectedClash}
                  statusColors={STATUS_COLORS}
                  onOpenFolderUpload={() => folderInputRef.current?.click()}
                  onOpenVolumeModal={() => setIsImageModalOpen(true)}
                />
              </div>
            )}

            {visualMode === 'ifc' && (
              <div className="h-[78vh] min-h-[560px] w-full">
                <IFCViewerPanel
                  tests={tests}
                  activeTestName={filters.testName || activeTestName}
                  onTestChange={(tName) => handleFilterChange('testName', tName)}
                  clashes={filteredClashes.length > 0 ? filteredClashes : (currentTest?.results || [])}
                  selectedClash={selectedClash}
                  onSelectClash={handleSelectClash}
                  statusColors={STATUS_COLORS}
                  onElementNotFound={({ guid1, guid2 }) => {
                    setErrorMessage(
                      `Elemento no encontrado en el modelo IFC cargado (GUIDs: ${guid1 || 'N/A'}, ${guid2 || 'N/A'}).`
                    );
                  }}
                />
              </div>
            )}

            {visualMode === 'split' && renderModelsViewer && (
              <div className="grid grid-cols-1 xl:grid-cols-[1.45fr_1fr] gap-3">
                <div className="h-[72vh] min-h-[520px] w-full min-w-0">
                  {renderModelsViewer({
                    clashes: filteredClashes.length > 0 ? filteredClashes : currentTest?.results || [],
                    selectedClash,
                    onSelectClash: handleSelectClash,
                    units: currentTest?.units,
                    compact: true,
                    toolbarExtra: viewerModeButtons(true),
                    onOpenComments: onPersistClashEdit ? (c) => setCommentsFor(c.id) : undefined,
                    focusGroup,
                    onFocusGroup: setFocusGroup,
                  })}
                </div>
                <div className="h-[72vh] min-h-[520px] w-full">
                  <ClashViewpointPanel
                    clash={selectedClash}
                    statusColors={STATUS_COLORS}
                    hideSource
                    onOpenFolderUpload={() => folderInputRef.current?.click()}
                    onOpenVolumeModal={() => setIsImageModalOpen(true)}
                  />
                </div>
              </div>
            )}

            {visualMode === 'split' && !renderModelsViewer && (
              <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">
                <div className="h-[70vh] min-h-[480px] w-full">
                  <ClashViewpointPanel
                    clash={selectedClash}
                    statusColors={STATUS_COLORS}
                    hideSource
                    onOpenFolderUpload={() => folderInputRef.current?.click()}
                    onOpenVolumeModal={() => setIsImageModalOpen(true)}
                  />
                </div>
                <div className="h-[70vh] min-h-[480px] w-full">
                  <IFCViewerPanel
                    tests={tests}
                    activeTestName={filters.testName || activeTestName}
                    onTestChange={(tName) => handleFilterChange('testName', tName)}
                    clashes={filteredClashes.length > 0 ? filteredClashes : (currentTest?.results || [])}
                    selectedClash={selectedClash}
                    onSelectClash={handleSelectClash}
                    statusColors={STATUS_COLORS}
                    onElementNotFound={({ guid1, guid2 }) => {
                      setErrorMessage(
                        `Elemento no encontrado en el IFC cargado (GUID: ${guid1 || guid2 || 'N/A'}).`
                      );
                    }}
                  />
                </div>
              </div>
            )}
          </section>

          {/* RESUMEN, LISTA DE INTERFERENCIAS E INSPECCIÓN */}
          <section className="flex flex-col gap-3">
            {/* Main Clash Table */}
            <MainClashTable
              hideListPdf={!!renderModelsViewer}
              hideViewTabs={!!renderModelsViewer}
              members={teamMembers}
              canEditFields={canEditFields}
              canEditComments={canEditComments}
              onEditClash={onPersistClashEdit ? handleEditClash : undefined}
              onAddCommentText={onPersistClashEdit ? handleAddCommentText : undefined}
              onEditComment={onPersistClashEdit ? handleEditComment : undefined}
              clashes={filteredClashes}
              selectedClash={selectedClash}
              onSelectClash={handleSelectClash}
              activeViewTab={activeViewTab}
              setActiveViewTab={setActiveViewTab}
              onOpenImageModal={() => setIsImageModalOpen(true)}
              statusColors={STATUS_COLORS}
              onSelectGroup={renderModelsViewer ? setFocusGroup : undefined}
              activeGroup={focusGroup}
            />

            {/* Bottom Inspection View: Item 1 & Item 2 OR Comments Panel OR Viewpoint Image */}
            {!renderModelsViewer && activeViewTab === 'items' && (
              <ItemInspectionPanel
                clash={selectedClash}
                onOpenImageModal={() => setIsImageModalOpen(true)}
                onShowViewpointTab={() => {
                  setActiveViewTab('image');
                  setVisualMode('viewpoint');
                }}
              />
            )}
            {!renderModelsViewer && activeViewTab === 'comments' && (
              <CommentsPanel clash={selectedClash} onAddComment={handleAddComment} />
            )}
            {!renderModelsViewer && activeViewTab === 'image' && (
              <div className="h-[460px]">
                <ClashViewpointPanel
                  clash={selectedClash}
                  statusColors={STATUS_COLORS}
                  onOpenFolderUpload={() => folderInputRef.current?.click()}
                  onOpenVolumeModal={() => setIsImageModalOpen(true)}
                />
              </div>
            )}
          </section>
        </div>
        )}
      </main>

      {/* Bento Grid Theme Footer */}
      <footer className="px-6 py-2.5 bg-slate-100 border-t border-slate-200 flex flex-wrap items-center justify-between text-[11px] text-slate-500 shrink-0 gap-2">
        <div className="flex items-center gap-2">
          <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
          <span>© 2025 AEC BIM Intelligence Engine | XML & Viewpoints Inspector</span>
        </div>
        <div className="flex items-center gap-3 font-mono text-[10px] text-slate-400">
          <span>
            Active Test: <strong className="text-slate-700 font-semibold">{currentTest?.name || 'Default'}</strong>
          </span>
          <span>•</span>
          <span>
            {linkedImagesCount > 0 ? `${linkedImagesCount} fotos cargadas` : 'Snapshots sintéticos activos'}
          </span>
        </div>
      </footer>

      {/* 3D Clash Intersection Volumetric Modal */}
      {isImageModalOpen && selectedClash && (
        <ClashVolume3DModal
          clash={selectedClash}
          renderRealGeometry={renderClashGeometry ? (snap) => renderClashGeometry(selectedClash, snap) : undefined}
          onSaveExtraordinary={onSaveExtraordinary ? (p) => onSaveExtraordinary(selectedClash, p) : undefined}
          reviewStore={reviewStore ? { load: () => reviewStore.load(selectedClash), save: (r) => reviewStore.save(selectedClash, r) } : undefined}
          authorName={authorName}
          onClose={() => setIsImageModalOpen(false)}
          statusColors={STATUS_COLORS}
        />
      )}

      {/* Help & XML Documentation Modal */}
      {isHelpModalOpen && <HelpModal onClose={() => setIsHelpModalOpen(false)} />}

      {/* Comentarios desde las tarjetas del visor (misma ventana y datos que la tabla) */}
      {commentsFor && (() => {
        const c = tests.flatMap((t) => t.results).find((x) => x.id === commentsFor);
        return c ? (
          <CommentsEditor
            clash={c}
            canEdit={!!canEditComments}
            onClose={() => setCommentsFor(null)}
            onAdd={(body) => handleAddCommentText(c, body)}
            onEdit={(id, body) => handleEditComment(c, id, body)}
          />
        ) : null;
      })()}

      {/* BIM Executive PDF Report Generator Modal */}
      <PdfReportModal
        isOpen={isPdfReportModalOpen}
        onClose={() => setIsPdfReportModalOpen(false)}
        tests={tests}
        currentTest={currentTest}
        statusColors={STATUS_COLORS}
      />
    </div>
  );
}
