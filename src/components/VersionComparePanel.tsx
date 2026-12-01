import React, { useState, useMemo, useRef, useEffect } from 'react';
import { ClashTest, ClashResult, ClashStatus } from '../types';
import { parseNavisworksXML } from '../utils/xmlParser';
import {
  compareNavisworksVersions,
  GlobalVersionComparison,
  VersionMetadata,
  ClashDiffRecord,
  ClashDiffType,
} from '../utils/versionComparator';
import { buildImageMap, resolveClashImage, applyImagesToTests, ImageMap } from '../utils/imageMatcher';
import { SAMPLE_VERSION_1_XML, SAMPLE_VERSION_2_XML } from '../data/versionCompareData';
import { generateSearchableVersionComparePdf } from '../utils/generateVersionComparePdf';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip as RechartsTooltip,
  ResponsiveContainer,
  Legend,
  PieChart,
  Pie,
  Cell,
} from 'recharts';
import {
  GitCompare,
  TrendingDown,
  TrendingUp,
  CheckCircle2,
  AlertTriangle,
  FileSpreadsheet,
  FileText,
  Upload,
  RefreshCw,
  ArrowRight,
  Search,
  Filter,
  Layers,
  ArrowUpDown,
  Download,
  Calendar,
  User,
  Tag,
  Check,
  XCircle,
  HelpCircle,
  Clock,
  Sparkles,
  Info,
  FolderOpen,
  Image as ImageIcon,
  ChevronLeft,
  ChevronRight,
  Maximize2,
  X,
  Split,
  Eye,
  Sliders,
  CheckCircle,
  ArrowLeftRight,
} from 'lucide-react';

interface VersionPreset {
  token: number; // cambia cada vez que se pide cargar
  tests: ClashTest[];
  meta: Partial<VersionMetadata>;
}

interface VersionComparePanelProps {
  currentTests: ClashTest[];
  statusColors: Record<string, { hex: string; bg: string; text: string; label?: string }>;
  onClose?: () => void;
  /** Precarga de la Versión 1 / Versión 2 desde rondas de la plataforma */
  presetV1?: VersionPreset | null;
  presetV2?: VersionPreset | null;
  /** Visor de modelos de la ronda de cada lado (plataforma). Devuelve null si ese lado no viene de una ronda. */
  renderModelViewer?: (p: {
    side: 'v1' | 'v2';
    tests: ClashTest[];
    clash: ClashResult | null;
    onSelectClash: (c: ClashResult) => void;
  }) => React.ReactNode | null;
}

export function VersionComparePanel({
  currentTests,
  statusColors,
  onClose,
  presetV1,
  presetV2,
  renderModelViewer,
}: VersionComparePanelProps) {
  // Version 1 (Base / Milestone A) State
  const [v1ImageMap, setV1ImageMap] = useState<ImageMap>({});
  const [v1Tests, setV1Tests] = useState<ClashTest[]>(() => {
    const res = parseNavisworksXML(SAMPLE_VERSION_1_XML);
    return res.tests.length > 0 ? applyImagesToTests(res.tests, {}) : currentTests;
  });

  const [v1Meta, setV1Meta] = useState<VersionMetadata>({
    id: 'v1',
    name: 'Hito 1 - Línea Base Inicial (Rev A)',
    versionTag: 'Revisión A',
    date: '2026-02-22',
    author: 'Coord. BIM R. Jordan',
    fileName: 'Navisworks_RevA_Baseline.xml',
  });

  // Version 2 (Revised / Milestone B) State
  const [v2ImageMap, setV2ImageMap] = useState<ImageMap>({});
  const [v2Tests, setV2Tests] = useState<ClashTest[]>(() => {
    const res = parseNavisworksXML(SAMPLE_VERSION_2_XML);
    return res.tests.length > 0 ? applyImagesToTests(res.tests, {}) : currentTests;
  });

  const [v2Meta, setV2Meta] = useState<VersionMetadata>({
    id: 'v2',
    name: 'Hito 2 - Coordinación Avanzada (Rev B)',
    versionTag: 'Revisión B',
    date: '2026-02-28',
    author: 'Ing. M. Torres / Coord. BIM',
    fileName: 'Navisworks_RevB_Coordination.xml',
  });

  // Precarga desde rondas de la plataforma
  useEffect(() => {
    if (!presetV1) return;
    setV1Tests(presetV1.tests);
    setV1Meta((prev) => ({ ...prev, ...presetV1.meta }));
  }, [presetV1?.token]);
  useEffect(() => {
    if (!presetV2) return;
    setV2Tests(presetV2.tests);
    setV2Meta((prev) => ({ ...prev, ...presetV2.meta }));
  }, [presetV2?.token]);

  // UI States & Filters
  const [selectedTestSuite, setSelectedTestSuite] = useState<string>('ALL');
  const [filterDiffType, setFilterDiffType] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedClashDetail, setSelectedClashDetail] = useState<ClashDiffRecord | null>(null);
  const [isGeneratingPdf, setIsGeneratingPdf] = useState<boolean>(false);
  const [activeTab, setActiveTab] = useState<'visual' | 'clashes' | 'matrix' | 'charts'>('visual');

  // Test Selection & Custom Pairing Controls
  const [testCompareMode, setTestCompareMode] = useState<'all' | 'custom_pair' | 'selected'>('all');
  const [selectedV1TestName, setSelectedV1TestName] = useState<string>('');
  const [selectedV2TestName, setSelectedV2TestName] = useState<string>('');
  const [selectedTestNames, setSelectedTestNames] = useState<string[]>([]);

  // All available unique test names across both versions
  const allAvailableTestNames = useMemo(() => {
    return Array.from(new Set([...v1Tests.map((t) => t.name), ...v2Tests.map((t) => t.name)]));
  }, [v1Tests, v2Tests]);

  // Keep test selections synced when tests change
  useEffect(() => {
    if (v1Tests.length > 0 && (!selectedV1TestName || !v1Tests.some((t) => t.name === selectedV1TestName))) {
      setSelectedV1TestName(v1Tests[0].name);
    }
  }, [v1Tests, selectedV1TestName]);

  useEffect(() => {
    if (v2Tests.length > 0 && (!selectedV2TestName || !v2Tests.some((t) => t.name === selectedV2TestName))) {
      const match = v2Tests.find((t) => t.name === selectedV1TestName);
      setSelectedV2TestName(match ? match.name : v2Tests[0].name);
    }
  }, [v2Tests, selectedV1TestName, selectedV2TestName]);

  useEffect(() => {
    if (allAvailableTestNames.length > 0 && selectedTestNames.length === 0) {
      setSelectedTestNames(allAvailableTestNames);
    }
  }, [allAvailableTestNames, selectedTestNames.length]);

  // Selected Clash for Visual Side-by-Side Comparison
  const [activeClashKey, setActiveClashKey] = useState<string>('');
  const [lightboxClash, setLightboxClash] = useState<ClashDiffRecord | null>(null);
  const [splitSliderPos, setSplitSliderPos] = useState<number>(50);
  const [isSliderMode, setIsSliderMode] = useState<boolean>(false);

  // Success / Status notifications
  const [uploadNotice, setUploadNotice] = useState<string | null>(null);

  // Hidden File / Folder Inputs
  const folderInputV1Ref = useRef<HTMLInputElement | null>(null);
  const fileInputV1Ref = useRef<HTMLInputElement | null>(null);
  const imagesInputV1Ref = useRef<HTMLInputElement | null>(null);

  const folderInputV2Ref = useRef<HTMLInputElement | null>(null);
  const fileInputV2Ref = useRef<HTMLInputElement | null>(null);
  const imagesInputV2Ref = useRef<HTMLInputElement | null>(null);

  // Per-test folder upload ref helper
  const perTestFolderRef = useRef<{ version: 'v1' | 'v2'; testName: string } | null>(null);
  const perTestFolderInputRef = useRef<HTMLInputElement | null>(null);

  // Compute Full Version Comparison respecting test selection/custom pairing
  const comparison: GlobalVersionComparison = useMemo(() => {
    if (testCompareMode === 'custom_pair' && selectedV1TestName && selectedV2TestName) {
      return compareNavisworksVersions(v1Tests, v2Tests, v1Meta, v2Meta, {
        customPairings: [
          {
            v1TestName: selectedV1TestName,
            v2TestName: selectedV2TestName,
            customLabel:
              selectedV1TestName === selectedV2TestName
                ? selectedV1TestName
                : `${selectedV1TestName} ➔ ${selectedV2TestName}`,
          },
        ],
      });
    } else if (testCompareMode === 'selected' && selectedTestNames.length > 0) {
      return compareNavisworksVersions(v1Tests, v2Tests, v1Meta, v2Meta, {
        selectedTestNames,
      });
    }
    return compareNavisworksVersions(v1Tests, v2Tests, v1Meta, v2Meta);
  }, [v1Tests, v2Tests, v1Meta, v2Meta, testCompareMode, selectedV1TestName, selectedV2TestName, selectedTestNames]);

  // Filter Clashes List
  const filteredClashes = useMemo(() => {
    return comparison.allClashesDiff.filter((c) => {
      if (selectedTestSuite !== 'ALL' && c.testName !== selectedTestSuite) {
        return false;
      }
      if (filterDiffType !== 'ALL' && c.diffType !== filterDiffType) {
        return false;
      }
      if (searchQuery.trim() !== '') {
        const q = searchQuery.toLowerCase();
        const matchName = c.name.toLowerCase().includes(q);
        const matchTest = c.testName.toLowerCase().includes(q);
        const matchItem1 = c.item1Name.toLowerCase().includes(q) || c.item1Id.includes(q);
        const matchItem2 = c.item2Name.toLowerCase().includes(q) || c.item2Id.includes(q);
        const matchGrid = c.gridLocation.toLowerCase().includes(q);
        const matchDesc = c.description.toLowerCase().includes(q);
        if (!matchName && !matchTest && !matchItem1 && !matchItem2 && !matchGrid && !matchDesc) {
          return false;
        }
      }
      return true;
    });
  }, [comparison, selectedTestSuite, filterDiffType, searchQuery]);

  // Set initial active clash for visual view
  useEffect(() => {
    if (filteredClashes.length > 0) {
      if (!activeClashKey || !filteredClashes.some((c) => c.key === activeClashKey)) {
        setActiveClashKey(filteredClashes[0].key);
      }
    }
  }, [filteredClashes, activeClashKey]);

  // Active visual clash record
  const currentVisualClash: ClashDiffRecord | null = useMemo(() => {
    if (!activeClashKey && filteredClashes.length > 0) {
      return filteredClashes[0];
    }
    return filteredClashes.find((c) => c.key === activeClashKey) || filteredClashes[0] || null;
  }, [filteredClashes, activeClashKey]);

  const currentVisualIndex = useMemo(() => {
    if (!currentVisualClash) return -1;
    return filteredClashes.findIndex((c) => c.key === currentVisualClash.key);
  }, [filteredClashes, currentVisualClash]);

  // selección desde el visor de modelos (clic en esfera / ficha)
  const handleSelectFromModel = (c: ClashResult) => {
    const rec =
      filteredClashes.find((r) => r.v1Clash?.id === c.id || r.v2Clash?.id === c.id) ||
      filteredClashes.find((r) => r.name === c.name && r.testName === c.testName);
    if (rec) setActiveClashKey(rec.key);
  };

  const handlePrevClash = () => {
    if (currentVisualIndex > 0) {
      setActiveClashKey(filteredClashes[currentVisualIndex - 1].key);
    }
  };

  const handleNextClash = () => {
    if (currentVisualIndex < filteredClashes.length - 1) {
      setActiveClashKey(filteredClashes[currentVisualIndex + 1].key);
    }
  };

  // Keyboard navigation for visual side-by-side view
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (activeTab !== 'visual') return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'ArrowLeft') {
        handlePrevClash();
      } else if (e.key === 'ArrowRight') {
        handleNextClash();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeTab, currentVisualIndex, filteredClashes]);

  // Generic Folder / Files Loader for Version 1
  const processFilesForVersion = async (
    filesList: FileList | File[] | null,
    targetVersion: 'v1' | 'v2',
    filterTestName?: string
  ) => {
    if (!filesList || filesList.length === 0) return;

    const filesArray = Array.from(filesList);
    const xmlFiles = filesArray.filter((f) => f.name.toLowerCase().endsWith('.xml') || f.type.includes('xml'));
    const imageFiles = filesArray.filter(
      (f) =>
        f.type.startsWith('image/') ||
        f.name.toLowerCase().match(/\.(jpg|jpeg|png|webp|bmp|gif|svg)$/i)
    );

    const isV1 = targetVersion === 'v1';
    let baseMap = isV1 ? { ...v1ImageMap } : { ...v2ImageMap };

    if (imageFiles.length > 0) {
      const newMap = buildImageMap(imageFiles);
      baseMap = { ...baseMap, ...newMap };
      if (isV1) {
        setV1ImageMap(baseMap);
      } else {
        setV2ImageMap(baseMap);
      }
    }

    let targetTests = isV1 ? [...v1Tests] : [...v2Tests];

    // If XMLs were uploaded, parse them
    if (xmlFiles.length > 0) {
      const parsedTestsList: ClashTest[] = [];
      for (const xmlFile of xmlFiles) {
        try {
          const text = await xmlFile.text();
          const parseResult = parseNavisworksXML(text);
          if (parseResult.tests.length > 0) {
            parsedTestsList.push(...parseResult.tests);
          }
        } catch (err) {
          console.error(`Error parsing XML for ${targetVersion}:`, err);
        }
      }

      if (parsedTestsList.length > 0) {
        targetTests = parsedTestsList;
        const firstFile = xmlFiles[0];
        const updateMeta = {
          id: targetVersion,
          name: firstFile.name.replace('.xml', ''),
          versionTag: isV1 ? 'Versión Base' : 'Versión Revisión',
          date: new Date(firstFile.lastModified).toISOString().split('T')[0],
          author: 'Usuario BIM',
          fileName: firstFile.name,
        };
        if (isV1) setV1Meta(updateMeta);
        else setV2Meta(updateMeta);
      }
    }

    // Apply images to target tests
    const resolvedTests = applyImagesToTests(targetTests, baseMap);

    if (isV1) {
      setV1Tests(resolvedTests);
    } else {
      setV2Tests(resolvedTests);
    }

    const imgCount = imageFiles.length;
    const xmlCount = xmlFiles.length;
    setUploadNotice(
      `✓ ${isV1 ? 'Versión 1 (Anterior)' : 'Versión 2 (Nueva)'}: ` +
        (xmlCount > 0 ? `${xmlCount} XML(s) cargado(s)` : '') +
        (xmlCount > 0 && imgCount > 0 ? ' y ' : '') +
        (imgCount > 0 ? `${imgCount} imagen(es) vinculadas` : '') +
        '.'
    );
    setTimeout(() => setUploadNotice(null), 5000);
  };

  // Preset Loaders
  const handleLoadSampleComparison = () => {
    const res1 = parseNavisworksXML(SAMPLE_VERSION_1_XML);
    const res2 = parseNavisworksXML(SAMPLE_VERSION_2_XML);
    if (res1.tests.length > 0 && res2.tests.length > 0) {
      setV1Tests(applyImagesToTests(res1.tests, {}));
      setV2Tests(applyImagesToTests(res2.tests, {}));
      setV1Meta({
        id: 'v1',
        name: 'Hito 1 - Línea Base Inicial (Rev A)',
        versionTag: 'Revisión A',
        date: '2026-02-22',
        author: 'Coord. BIM R. Jordan',
        fileName: 'Navisworks_RevA_Baseline.xml',
      });
      setV2Meta({
        id: 'v2',
        name: 'Hito 2 - Coordinación Avanzada (Rev B)',
        versionTag: 'Revisión B',
        date: '2026-02-28',
        author: 'Ing. M. Torres / Coord. BIM',
        fileName: 'Navisworks_RevB_Coordination.xml',
      });
      setUploadNotice('✓ Caso de estudio de ejemplo cargado (Rev A vs Rev B)');
      setTimeout(() => setUploadNotice(null), 4000);
    }
  };

  const handleUseCurrentAsV1 = () => {
    if (currentTests.length > 0) {
      setV1Tests(currentTests);
      setV1Meta((prev) => ({
        ...prev,
        name: 'Reporte Actual Cargado',
        versionTag: 'Versión Actual',
        date: new Date().toISOString().split('T')[0],
      }));
      setUploadNotice('✓ Datos del inspector principal asignados a Versión 1 (Anterior)');
      setTimeout(() => setUploadNotice(null), 4000);
    }
  };

  const handleUseCurrentAsV2 = () => {
    if (currentTests.length > 0) {
      setV2Tests(currentTests);
      setV2Meta((prev) => ({
        ...prev,
        name: 'Reporte Actual Cargado',
        versionTag: 'Versión Actual',
        date: new Date().toISOString().split('T')[0],
      }));
      setUploadNotice('✓ Datos del inspector principal asignados a Versión 2 (Nueva)');
      setTimeout(() => setUploadNotice(null), 4000);
    }
  };

  const handleSwapVersions = () => {
    const tempTests = v1Tests;
    const tempMeta = v1Meta;
    const tempImg = v1ImageMap;
    setV1Tests(v2Tests);
    setV1Meta(v2Meta);
    setV1ImageMap(v2ImageMap);
    setV2Tests(tempTests);
    setV2Meta(tempMeta);
    setV2ImageMap(tempImg);
    setUploadNotice('⇄ Versiones invertidas (V1 ↔ V2)');
    setTimeout(() => setUploadNotice(null), 3000);
  };

  // Export CSV Handler
  const handleExportCSV = () => {
    const headers = [
      'Nombre Conflicto',
      'Suite / Test',
      'Tipo de Cambio',
      'Estatus V1',
      'Estatus V2',
      'Distancia V1 (m)',
      'Distancia V2 (m)',
      'Ubicación / Grilla',
      'Elemento 1',
      'Element 1 ID',
      'Elemento 2',
      'Element 2 ID',
      'Descripción / Trazabilidad',
    ];

    const rows = filteredClashes.map((c) => [
      `"${c.name}"`,
      `"${c.testName}"`,
      `"${c.diffType}"`,
      `"${c.v1Status || '-'}"`,
      `"${c.v2Status || '-'}"`,
      c.distanceV1 !== undefined ? c.distanceV1 : '',
      c.distanceV2 !== undefined ? c.distanceV2 : '',
      `"${c.gridLocation}"`,
      `"${c.item1Name}"`,
      `"${c.item1Id}"`,
      `"${c.item2Name}"`,
      `"${c.item2Id}"`,
      `"${c.description}"`,
    ]);

    const csvContent = 'data:text/csv;charset=utf-8,\uFEFF' + [headers.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement('a');
    link.setAttribute('href', encodedUri);
    link.setAttribute('download', `Comparativa_${v1Meta.versionTag}_vs_${v2Meta.versionTag}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Export PDF Handler
  const handleExportPdf = async () => {
    setIsGeneratingPdf(true);
    try {
      await new Promise((r) => setTimeout(r, 60));
      const doc = generateSearchableVersionComparePdf(comparison);
      doc.save(`Reporte_Comparativo_${v1Meta.versionTag}_vs_${v2Meta.versionTag}.pdf`);
    } catch (err) {
      console.error('Error generating compare PDF:', err);
      alert('Hubo un error al generar el PDF comparativo.');
    } finally {
      setIsGeneratingPdf(false);
    }
  };

  // Chart Data: Status Breakdown Comparison (V1 vs V2)
  const statusChartData = [
    {
      status: 'Nuevo (New)',
      v1: comparison.v1GlobalStats.newCount,
      v2: comparison.v2GlobalStats.newCount,
    },
    {
      status: 'Activo (Active)',
      v1: comparison.v1GlobalStats.activeCount,
      v2: comparison.v2GlobalStats.activeCount,
    },
    {
      status: 'Revisado (Rev)',
      v1: comparison.v1GlobalStats.reviewedCount,
      v2: comparison.v2GlobalStats.reviewedCount,
    },
    {
      status: 'Aprobado (App)',
      v1: comparison.v1GlobalStats.approvedCount,
      v2: comparison.v2GlobalStats.approvedCount,
    },
    {
      status: 'Resuelto (Res)',
      v1: comparison.v1GlobalStats.resolvedCount,
      v2: comparison.v2GlobalStats.resolvedCount,
    },
  ];

  // Chart Data: Breakdown of Revision Changes
  const diffPieData = [
    { name: 'Solventados en V2', value: comparison.totalResolvedInV2, color: '#10b981' },
    { name: 'Nuevos en V2', value: comparison.totalNewInV2, color: '#ef4444' },
    { name: 'Cambio de Estatus', value: comparison.totalStatusChanged, color: '#f97316' },
    { name: 'Persistentes', value: comparison.totalPersistent, color: '#64748b' },
  ].filter((d) => d.value > 0);

  const getDiffBadge = (type: ClashDiffType) => {
    switch (type) {
      case 'resolved_in_v2':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300 shadow-2xs">
            <CheckCircle2 className="w-3 h-3 text-emerald-600" /> Solventado en V2
          </span>
        );
      case 'new_in_v2':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-red-100 text-red-800 border border-red-300 shadow-2xs">
            <AlertTriangle className="w-3 h-3 text-red-600" /> Nuevo en V2
          </span>
        );
      case 'status_changed':
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 border border-amber-300 shadow-2xs">
            <Sparkles className="w-3 h-3 text-amber-600" /> Cambio de Estatus
          </span>
        );
      case 'persistent':
      default:
        return (
          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-300 shadow-2xs">
            <Clock className="w-3 h-3 text-slate-500" /> Persistente
          </span>
        );
    }
  };

  // Count images matched
  const v1ImageCount = Object.keys(v1ImageMap).length;
  const v2ImageCount = Object.keys(v2ImageMap).length;

  return (
    <div className="bg-white rounded-xl shadow-xs border border-slate-200 overflow-hidden flex flex-col gap-4 p-4 sm:p-5">
      {/* Hidden File / Folder Inputs */}
      {/* Version 1 inputs */}
      <input
        ref={folderInputV1Ref}
        type="file"
        {...({ webkitdirectory: '', directory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files) processFilesForVersion(e.target.files, 'v1');
          e.target.value = '';
        }}
      />
      <input
        ref={fileInputV1Ref}
        type="file"
        accept=".xml"
        className="hidden"
        onChange={(e) => {
          if (e.target.files) processFilesForVersion(e.target.files, 'v1');
          e.target.value = '';
        }}
      />
      <input
        ref={imagesInputV1Ref}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files) processFilesForVersion(e.target.files, 'v1');
          e.target.value = '';
        }}
      />

      {/* Version 2 inputs */}
      <input
        ref={folderInputV2Ref}
        type="file"
        {...({ webkitdirectory: '', directory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files) processFilesForVersion(e.target.files, 'v2');
          e.target.value = '';
        }}
      />
      <input
        ref={fileInputV2Ref}
        type="file"
        accept=".xml"
        className="hidden"
        onChange={(e) => {
          if (e.target.files) processFilesForVersion(e.target.files, 'v2');
          e.target.value = '';
        }}
      />
      <input
        ref={imagesInputV2Ref}
        type="file"
        accept="image/*"
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files) processFilesForVersion(e.target.files, 'v2');
          e.target.value = '';
        }}
      />

      {/* Per-test folder input */}
      <input
        ref={perTestFolderInputRef}
        type="file"
        {...({ webkitdirectory: '', directory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
        multiple
        className="hidden"
        onChange={(e) => {
          if (e.target.files && perTestFolderRef.current) {
            processFilesForVersion(
              e.target.files,
              perTestFolderRef.current.version,
              perTestFolderRef.current.testName
            );
          }
          e.target.value = '';
        }}
      />

      {/* TOP NOTIFICATION BANNER */}
      {uploadNotice && (
        <div className="bg-emerald-50 border border-emerald-300 text-emerald-900 px-4 py-2 rounded-lg text-xs font-semibold flex items-center justify-between animate-in fade-in">
          <div className="flex items-center gap-2">
            <CheckCircle className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{uploadNotice}</span>
          </div>
          <button
            onClick={() => setUploadNotice(null)}
            className="text-emerald-700 hover:text-emerald-950 p-1"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* TOP HEADER & ACTION TOOLBAR */}
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-600 flex items-center justify-center text-white shadow-xs">
            <GitCompare className="w-5 h-5" />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold text-slate-900 tracking-tight">
                Comparador de Versiones Navisworks
              </h2>
              <span className="bg-indigo-100 text-indigo-800 text-[11px] font-bold px-2.5 py-0.5 rounded-full border border-indigo-200">
                Visual Lado a Lado
              </span>
            </div>
            <p className="text-xs text-slate-500">
              Carga carpetas con XML e imágenes para cada test. Compara la Versión Anterior (izquierda) con la Nueva Versión (derecha).
            </p>
          </div>
        </div>

        {/* Global Action Toolbar */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={handleLoadSampleComparison}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-50 hover:bg-indigo-100 text-indigo-700 border border-indigo-200 text-xs font-semibold transition shadow-xs"
            title="Cargar caso de estudio comparativo de dos revisiones (Rev A vs Rev B)"
          >
            <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
            <span>Ejemplo (Rev A vs Rev B)</span>
          </button>

          <button
            onClick={handleSwapVersions}
            className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 border border-slate-300 text-xs font-semibold transition"
            title="Intercambiar Versión Anterior con Nueva Versión"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Invertir V1 ↔ V2</span>
          </button>

          <button
            onClick={handleExportCSV}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 border border-slate-300 text-xs font-semibold transition"
            title="Descargar matriz de comparación en formato CSV"
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-700" />
            <span>Exportar CSV</span>
          </button>

          <button
            disabled={isGeneratingPdf}
            onClick={handleExportPdf}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold shadow-xs transition disabled:opacity-50"
            title="Generar reporte PDF con capacidad de búsqueda"
          >
            <FileText className="w-3.5 h-3.5" />
            <span>{isGeneratingPdf ? 'Generando PDF...' : 'Reporte PDF Comparativo'}</span>
          </button>
        </div>
      </div>

      {/* VERSION SOURCE SELECTORS & FOLDER UPLOADERS (SIDE BY SIDE) */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
        {/* VERSION 1 (BASE / ANTERIOR - LEFT SIDE) */}
        <div className="bg-slate-50 border-2 border-slate-300 rounded-xl p-3.5 flex flex-col justify-between gap-2.5 relative">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="w-7 h-7 rounded-lg bg-slate-800 text-white text-xs font-bold flex items-center justify-center shadow-xs">
                V1
              </span>
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-bold text-slate-600 uppercase tracking-wider">
                    Versión Anterior (Lado Izquierdo)
                  </span>
                  <span className="bg-slate-200 text-slate-800 text-[10px] font-mono px-1.5 py-0.2 rounded font-bold">
                    {v1Tests.length} tests | {v1ImageCount} fotos
                  </span>
                </div>
                <input
                  type="text"
                  value={v1Meta.name}
                  onChange={(e) => setV1Meta((m) => ({ ...m, name: e.target.value }))}
                  className="text-sm font-bold text-slate-900 bg-transparent border-b border-transparent hover:border-slate-300 focus:border-indigo-500 focus:bg-white px-1 -mx-1 rounded outline-hidden transition"
                />
              </div>
            </div>

            {/* Folder and File Upload Controls for V1 */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                onClick={() => folderInputV1Ref.current?.click()}
                className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition shadow-xs"
                title="Cargar carpeta completa con XML y subcarpeta de imágenes para Versión 1"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                <span>Cargar Carpeta V1</span>
              </button>

              <button
                onClick={() => fileInputV1Ref.current?.click()}
                className="flex items-center gap-1 px-2 py-1 rounded bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-[11px] font-semibold transition"
                title="Cargar archivo XML individual de Versión 1"
              >
                <Upload className="w-3 h-3 text-slate-600" />
                <span>XML</span>
              </button>

              <button
                onClick={() => imagesInputV1Ref.current?.click()}
                className="flex items-center gap-1 px-2 py-1 rounded bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-[11px] font-semibold transition"
                title="Cargar fotos adicionales para Versión 1"
              >
                <ImageIcon className="w-3 h-3 text-slate-600" />
                <span>Fotos</span>
              </button>

              <button
                onClick={handleUseCurrentAsV1}
                className="px-2 py-1 rounded bg-white hover:bg-slate-100 text-slate-600 border border-slate-300 text-[11px] font-medium transition"
                title="Usar las pruebas actualmente cargadas en el panel principal como V1"
              >
                Usar Actual
              </button>
            </div>
          </div>

          {/* V1 Summary Pill Stats */}
          <div className="grid grid-cols-4 gap-2 pt-2 border-t border-slate-200 text-xs">
            <div className="bg-white p-2 rounded-lg border border-slate-200 text-center">
              <span className="text-[10px] text-slate-500 block">Total</span>
              <strong className="text-slate-800 text-sm">{comparison.v1GlobalStats.total}</strong>
            </div>
            <div className="bg-white p-2 rounded-lg border border-slate-200 text-center">
              <span className="text-[10px] text-red-600 block">Nuevos+Activos</span>
              <strong className="text-red-700 text-sm">{comparison.v1GlobalStats.criticalCount}</strong>
            </div>
            <div className="bg-white p-2 rounded-lg border border-slate-200 text-center">
              <span className="text-[10px] text-emerald-600 block">Solventados</span>
              <strong className="text-emerald-700 text-sm">
                {comparison.v1GlobalStats.approvedCount + comparison.v1GlobalStats.resolvedCount}
              </strong>
            </div>
            <div className="bg-white p-2 rounded-lg border border-slate-200 text-center">
              <span className="text-[10px] text-blue-600 block">% Resolución</span>
              <strong className="text-blue-700 text-sm">{comparison.v1GlobalStats.resolutionRate}%</strong>
            </div>
          </div>
        </div>

        {/* VERSION 2 (REVISED / NUEVA - RIGHT SIDE) */}
        <div className="bg-blue-50/70 border-2 border-blue-300 rounded-xl p-3.5 flex flex-col justify-between gap-2.5 relative">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
            <div className="flex items-center gap-2">
              <span className="w-7 h-7 rounded-lg bg-blue-600 text-white text-xs font-bold flex items-center justify-center shadow-xs">
                V2
              </span>
              <div>
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-bold text-blue-700 uppercase tracking-wider">
                    Nueva Versión (Lado Derecho)
                  </span>
                  <span className="bg-blue-200 text-blue-900 text-[10px] font-mono px-1.5 py-0.2 rounded font-bold">
                    {v2Tests.length} tests | {v2ImageCount} fotos
                  </span>
                </div>
                <input
                  type="text"
                  value={v2Meta.name}
                  onChange={(e) => setV2Meta((m) => ({ ...m, name: e.target.value }))}
                  className="text-sm font-bold text-slate-900 bg-transparent border-b border-transparent hover:border-blue-300 focus:border-blue-500 focus:bg-white px-1 -mx-1 rounded outline-hidden transition"
                />
              </div>
            </div>

            {/* Folder and File Upload Controls for V2 */}
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                onClick={() => folderInputV2Ref.current?.click()}
                className="flex items-center gap-1 px-2.5 py-1 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition shadow-xs"
                title="Cargar carpeta completa con XML y subcarpeta de imágenes para Nueva Versión (V2)"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                <span>Cargar Carpeta V2</span>
              </button>

              <button
                onClick={() => fileInputV2Ref.current?.click()}
                className="flex items-center gap-1 px-2 py-1 rounded bg-white hover:bg-blue-100 text-blue-700 border border-blue-200 text-[11px] font-semibold transition"
                title="Cargar archivo XML individual de Versión 2"
              >
                <Upload className="w-3 h-3 text-blue-600" />
                <span>XML</span>
              </button>

              <button
                onClick={() => imagesInputV2Ref.current?.click()}
                className="flex items-center gap-1 px-2 py-1 rounded bg-white hover:bg-blue-100 text-blue-700 border border-blue-200 text-[11px] font-semibold transition"
                title="Cargar fotos adicionales para Versión 2"
              >
                <ImageIcon className="w-3 h-3 text-blue-600" />
                <span>Fotos</span>
              </button>

              <button
                onClick={handleUseCurrentAsV2}
                className="px-2 py-1 rounded bg-white hover:bg-blue-100 text-blue-700 border border-blue-200 text-[11px] font-medium transition"
                title="Usar las pruebas actualmente cargadas en el panel principal como V2"
              >
                Usar Actual
              </button>
            </div>
          </div>

          {/* V2 Summary Pill Stats */}
          <div className="grid grid-cols-4 gap-2 pt-2 border-t border-blue-200 text-xs">
            <div className="bg-white p-2 rounded-lg border border-blue-100 text-center">
              <span className="text-[10px] text-slate-500 block">Total</span>
              <strong className="text-slate-900 text-sm">{comparison.v2GlobalStats.total}</strong>
            </div>
            <div className="bg-white p-2 rounded-lg border border-blue-100 text-center">
              <span className="text-[10px] text-red-600 block">Nuevos+Activos</span>
              <strong className="text-red-700 text-sm">{comparison.v2GlobalStats.criticalCount}</strong>
            </div>
            <div className="bg-white p-2 rounded-lg border border-blue-100 text-center">
              <span className="text-[10px] text-emerald-600 block">Solventados</span>
              <strong className="text-emerald-700 text-sm">
                {comparison.v2GlobalStats.approvedCount + comparison.v2GlobalStats.resolvedCount}
              </strong>
            </div>
            <div className="bg-white p-2 rounded-lg border border-blue-100 text-center">
              <span className="text-[10px] text-blue-600 block">% Resolución</span>
              <strong className="text-blue-700 text-sm">{comparison.v2GlobalStats.resolutionRate}%</strong>
            </div>
          </div>
        </div>
      </div>

      {/* TEST COMPARISON SELECTOR & CUSTOM PAIRING CARD */}
      <div className="bg-slate-900 text-white rounded-xl p-3.5 sm:p-4 border border-slate-800 shadow-sm flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800 pb-2.5">
          <div className="flex items-center gap-2">
            <Sliders className="w-4 h-4 text-indigo-400" />
            <span className="text-xs font-bold uppercase tracking-wider text-slate-200">
              Selección y Emparejamiento de Pruebas (Clash Tests)
            </span>
          </div>

          {/* Mode Switcher */}
          <div className="flex items-center gap-1 bg-slate-800 p-0.5 rounded-lg border border-slate-700 text-xs">
            <button
              onClick={() => setTestCompareMode('all')}
              className={`px-3 py-1 rounded-md font-semibold transition ${
                testCompareMode === 'all'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-400 hover:text-white hover:bg-slate-700/60'
              }`}
              title="Comparar todas las pruebas que coincidan por nombre en ambas versiones"
            >
              <span>Todas las Pruebas ({allAvailableTestNames.length})</span>
            </button>

            <button
              onClick={() => setTestCompareMode('custom_pair')}
              className={`px-3 py-1 rounded-md font-semibold transition flex items-center gap-1.5 ${
                testCompareMode === 'custom_pair'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-400 hover:text-white hover:bg-slate-700/60'
              }`}
              title="Seleccionar un test específico de V1 y un test específico de V2 para comparar directamente"
            >
              <GitCompare className="w-3 h-3 text-indigo-300" />
              <span>Emparejamiento 1 a 1</span>
            </button>

            <button
              onClick={() => setTestCompareMode('selected')}
              className={`px-3 py-1 rounded-md font-semibold transition flex items-center gap-1.5 ${
                testCompareMode === 'selected'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-400 hover:text-white hover:bg-slate-700/60'
              }`}
              title="Seleccionar o deseleccionar qué pruebas incluir en la comparativa"
            >
              <CheckCircle className="w-3 h-3 text-emerald-400" />
              <span>Selección Múltiple</span>
            </button>
          </div>
        </div>

        {/* MODE: Custom 1-on-1 Test Pairing */}
        {testCompareMode === 'custom_pair' && (
          <div className="bg-slate-950/70 p-3 rounded-lg border border-slate-800 flex flex-col md:flex-row items-center justify-between gap-3 animate-in fade-in">
            {/* Left: V1 Test Selector */}
            <div className="w-full md:w-5/12 flex flex-col gap-1">
              <label className="text-[11px] font-bold text-slate-400 uppercase tracking-wider flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-slate-400"></span>
                  <span>Prueba en Versión 1 (Anterior / Rev A)</span>
                </span>
                <span className="text-[10px] text-slate-500 font-mono">
                  {v1Tests.find((t) => t.name === selectedV1TestName)?.results.length || 0} interferencias
                </span>
              </label>
              <select
                value={selectedV1TestName}
                onChange={(e) => {
                  const val = e.target.value;
                  setSelectedV1TestName(val);
                  // If V2 has matching name, suggest it
                  if (v2Tests.some((t) => t.name === val)) {
                    setSelectedV2TestName(val);
                  }
                }}
                className="w-full text-xs font-semibold bg-slate-900 border border-slate-700 rounded-lg px-3 py-2 text-white focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500"
              >
                {v1Tests.map((t) => (
                  <option key={t.name} value={t.name}>
                    {t.name} ({t.results.length} clashes)
                  </option>
                ))}
              </select>
            </div>

            {/* Center: Swap / Match indicator */}
            <div className="flex flex-col items-center justify-center gap-1 shrink-0 px-2 py-1">
              <div className="w-8 h-8 rounded-full bg-indigo-600/30 border border-indigo-500/50 flex items-center justify-center text-indigo-300">
                <ArrowRight className="w-4 h-4" />
              </div>
              <span className="text-[10px] text-slate-400 font-mono">VS</span>
            </div>

            {/* Right: V2 Test Selector */}
            <div className="w-full md:w-5/12 flex flex-col gap-1">
              <label className="text-[11px] font-bold text-blue-400 uppercase tracking-wider flex items-center justify-between">
                <span className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-blue-500"></span>
                  <span>Prueba en Versión 2 (Nueva / Rev B)</span>
                </span>
                <span className="text-[10px] text-blue-400 font-mono">
                  {v2Tests.find((t) => t.name === selectedV2TestName)?.results.length || 0} interferencias
                </span>
              </label>
              <select
                value={selectedV2TestName}
                onChange={(e) => setSelectedV2TestName(e.target.value)}
                className="w-full text-xs font-semibold bg-slate-900 border border-blue-900/80 rounded-lg px-3 py-2 text-white focus:ring-1 focus:ring-blue-500 focus:border-blue-500"
              >
                {v2Tests.map((t) => (
                  <option key={t.name} value={t.name}>
                    {t.name} ({t.results.length} clashes)
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {/* MODE: Multi-test selection checkboxes */}
        {testCompareMode === 'selected' && (
          <div className="bg-slate-950/70 p-3 rounded-lg border border-slate-800 flex flex-col gap-2.5 animate-in fade-in">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400">
                Marca las pruebas a incluir en la comparativa global ({selectedTestNames.length} de {allAvailableTestNames.length} activas):
              </span>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => setSelectedTestNames(allAvailableTestNames)}
                  className="text-[11px] text-indigo-400 hover:text-indigo-300 font-semibold hover:underline"
                >
                  Seleccionar Todas
                </button>
                <span className="text-slate-600">•</span>
                <button
                  onClick={() => setSelectedTestNames([])}
                  className="text-[11px] text-slate-400 hover:text-slate-300 font-semibold hover:underline"
                >
                  Deseleccionar Todas
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
              {allAvailableTestNames.map((testName) => {
                const isChecked = selectedTestNames.includes(testName);
                const v1T = v1Tests.find((t) => t.name === testName);
                const v2T = v2Tests.find((t) => t.name === testName);

                return (
                  <label
                    key={testName}
                    className={`flex items-center justify-between p-2 rounded-lg border cursor-pointer transition text-xs ${
                      isChecked
                        ? 'bg-indigo-950/40 border-indigo-500/70 text-white'
                        : 'bg-slate-900 border-slate-800 text-slate-400 hover:bg-slate-800/60'
                    }`}
                  >
                    <div className="flex items-center gap-2 min-w-0 pr-2">
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={(e) => {
                          if (e.target.checked) {
                            setSelectedTestNames((prev) => [...prev, testName]);
                          } else {
                            setSelectedTestNames((prev) => prev.filter((name) => name !== testName));
                          }
                        }}
                        className="rounded border-slate-700 text-indigo-600 focus:ring-indigo-500 bg-slate-800"
                      />
                      <span className="font-semibold truncate">{testName}</span>
                    </div>

                    <div className="flex items-center gap-1 font-mono text-[10px] shrink-0">
                      <span className="bg-slate-800 px-1.5 py-0.2 rounded text-slate-300">
                        V1: {v1T?.results.length || 0}
                      </span>
                      <span className="bg-blue-950 border border-blue-800 px-1.5 py-0.2 rounded text-blue-300">
                        V2: {v2T?.results.length || 0}
                      </span>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
        )}

        {/* Quick status summary tag */}
        <div className="flex flex-wrap items-center justify-between text-[11px] text-slate-400 bg-slate-800/60 px-3 py-1.5 rounded-md">
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
            <span>
              {testCompareMode === 'all' && `Comparando todas las suites coincidentes (${comparison.testComparisons.length} tests).`}
              {testCompareMode === 'custom_pair' && `Comparando emparejamiento directo: "${selectedV1TestName}" (V1) ↔ "${selectedV2TestName}" (V2).`}
              {testCompareMode === 'selected' && `Comparando ${selectedTestNames.length} prueba(s) seleccionada(s).`}
            </span>
          </div>
          <div className="font-mono text-slate-300">
            Total Conflictos: <strong className="text-white">V1 ({comparison.v1GlobalStats.total})</strong> vs <strong className="text-blue-300">V2 ({comparison.v2GlobalStats.total})</strong>
          </div>
        </div>
      </div>

      {/* EXECUTIVE EVOLUTION KPI STRIP */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        {/* Card 1: Delta Total */}
        <div className="bg-slate-50 p-3 rounded-xl border border-slate-200 flex flex-col justify-between">
          <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
            Variación Neta
          </span>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-2xl font-black text-slate-900">
              {comparison.deltaTotal > 0 ? `+${comparison.deltaTotal}` : comparison.deltaTotal}
            </span>
            <span className="text-xs font-semibold text-slate-500">conflictos</span>
          </div>
          <div className="flex items-center gap-1 mt-1 text-xs font-bold">
            {comparison.deltaTotal <= 0 ? (
              <span className="text-emerald-700 flex items-center gap-0.5">
                <TrendingDown className="w-3.5 h-3.5" />
                {comparison.deltaTotalPct}% Reducción
              </span>
            ) : (
              <span className="text-red-700 flex items-center gap-0.5">
                <TrendingUp className="w-3.5 h-3.5" />
                +{comparison.deltaTotalPct}% Aumento
              </span>
            )}
          </div>
        </div>

        {/* Card 2: Solventados en V2 */}
        <div className="bg-emerald-50/70 p-3 rounded-xl border border-emerald-200 flex flex-col justify-between">
          <span className="text-[11px] font-semibold text-emerald-800 uppercase tracking-wider">
            Solventados en V2
          </span>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-2xl font-black text-emerald-700">
              +{comparison.totalResolvedInV2}
            </span>
            <span className="text-xs font-semibold text-emerald-600">resueltos</span>
          </div>
          <div className="flex items-center gap-1 mt-1 text-xs font-bold text-emerald-800">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
            <span>Eliminados del modelo</span>
          </div>
        </div>

        {/* Card 3: Nuevos en V2 */}
        <div className="bg-red-50/70 p-3 rounded-xl border border-red-200 flex flex-col justify-between">
          <span className="text-[11px] font-semibold text-red-800 uppercase tracking-wider">
            Nuevos en V2
          </span>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-2xl font-black text-red-700">
              +{comparison.totalNewInV2}
            </span>
            <span className="text-xs font-semibold text-red-600">nuevos</span>
          </div>
          <div className="flex items-center gap-1 mt-1 text-xs font-bold text-red-800">
            <AlertTriangle className="w-3.5 h-3.5 text-red-600" />
            <span>Apariciones recientes</span>
          </div>
        </div>

        {/* Card 4: Tasa de Resolución */}
        <div className="bg-blue-50/70 p-3 rounded-xl border border-blue-200 flex flex-col justify-between">
          <span className="text-[11px] font-semibold text-blue-800 uppercase tracking-wider">
            Tasa de Resolución
          </span>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-xl font-black text-blue-800">
              {comparison.v1GlobalStats.resolutionRate}% → {comparison.v2GlobalStats.resolutionRate}%
            </span>
          </div>
          <div className="flex items-center gap-1 mt-1 text-xs font-bold text-emerald-700">
            <TrendingUp className="w-3.5 h-3.5 text-emerald-600" />
            <span>+{comparison.deltaResolutionRate}% Mejora</span>
          </div>
        </div>
      </div>

      {/* VIEW SELECTION TABS */}
      <div className="flex flex-wrap items-center justify-between border-b border-slate-200 pt-1 gap-2">
        <div className="flex flex-wrap items-center gap-1">
          {/* TAB 1: VISUAL SIDE BY SIDE */}
          <button
            onClick={() => setActiveTab('visual')}
            className={`px-3.5 py-2 text-xs font-bold border-b-2 transition-all flex items-center gap-1.5 ${
              activeTab === 'visual'
                ? 'border-indigo-600 text-indigo-600 bg-indigo-50/50 rounded-t-lg'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <Split className="w-4 h-4 text-indigo-600" />
            <span>Visual Lado a Lado (Imágenes & Tests)</span>
            <span className="bg-indigo-100 text-indigo-700 text-[10px] px-1.5 py-0.2 rounded-full font-mono font-bold">
              {filteredClashes.length}
            </span>
          </button>

          {/* TAB 2: DETAILED TABLE */}
          <button
            onClick={() => setActiveTab('clashes')}
            className={`px-3.5 py-2 text-xs font-bold border-b-2 transition-all flex items-center gap-1.5 ${
              activeTab === 'clashes'
                ? 'border-indigo-600 text-indigo-600 bg-indigo-50/50 rounded-t-lg'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Tabla Diferencial de Conflictos</span>
          </button>

          {/* TAB 3: MATRIX */}
          <button
            onClick={() => setActiveTab('matrix')}
            className={`px-3.5 py-2 text-xs font-bold border-b-2 transition-all flex items-center gap-1.5 ${
              activeTab === 'matrix'
                ? 'border-indigo-600 text-indigo-600 bg-indigo-50/50 rounded-t-lg'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <GitCompare className="w-3.5 h-3.5" />
            <span>Matriz por Suite de Pruebas</span>
          </button>

          {/* TAB 4: CHARTS */}
          <button
            onClick={() => setActiveTab('charts')}
            className={`px-3.5 py-2 text-xs font-bold border-b-2 transition-all flex items-center gap-1.5 ${
              activeTab === 'charts'
                ? 'border-indigo-600 text-indigo-600 bg-indigo-50/50 rounded-t-lg'
                : 'border-transparent text-slate-600 hover:text-slate-900'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Gráficos de Tendencia</span>
          </button>
        </div>

        <div className="text-[11px] text-slate-500 hidden sm:block">
          Mostrando <strong>{filteredClashes.length}</strong> de {comparison.allClashesDiff.length} registros
        </div>
      </div>

      {/* FILTER & SEARCH TOOLBAR (COMMON TO VISUAL & TABLE VIEWS) */}
      {(activeTab === 'visual' || activeTab === 'clashes') && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 bg-slate-50 p-2.5 rounded-lg border border-slate-200">
          <div className="flex flex-wrap items-center gap-2">
            {/* Search Bar */}
            <div className="relative min-w-[200px]">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                placeholder="Buscar por nombre, elemento, ID, grilla..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full pl-8 pr-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 focus:outline-hidden focus:ring-1 focus:ring-indigo-500 focus:border-indigo-500"
              />
            </div>

            {/* Suite Filter */}
            <select
              value={selectedTestSuite}
              onChange={(e) => setSelectedTestSuite(e.target.value)}
              className="px-2.5 py-1.5 text-xs bg-white border border-slate-200 rounded-lg text-slate-800 font-medium focus:outline-hidden focus:ring-1 focus:ring-indigo-500"
            >
              <option value="ALL">Todas las Suites de Prueba ({comparison.testComparisons.length})</option>
              {comparison.testComparisons.map((t) => (
                <option key={t.testName} value={t.testName}>
                  {t.testName} (V1: {t.v1Stats.total} | V2: {t.v2Stats.total})
                </option>
              ))}
            </select>

            {/* Change Type Filter Chips */}
            <div className="flex flex-wrap items-center gap-1 bg-white p-0.5 rounded-lg border border-slate-200 text-xs">
              <button
                onClick={() => setFilterDiffType('ALL')}
                className={`px-2 py-1 rounded transition text-[11px] font-semibold ${
                  filterDiffType === 'ALL'
                    ? 'bg-slate-900 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Todos ({comparison.allClashesDiff.length})
              </button>
              <button
                onClick={() => setFilterDiffType('resolved_in_v2')}
                className={`px-2 py-1 rounded transition text-[11px] font-semibold flex items-center gap-1 ${
                  filterDiffType === 'resolved_in_v2'
                    ? 'bg-emerald-600 text-white'
                    : 'text-emerald-700 hover:bg-emerald-50'
                }`}
              >
                <CheckCircle2 className="w-3 h-3" />
                <span>Solventados (+{comparison.totalResolvedInV2})</span>
              </button>
              <button
                onClick={() => setFilterDiffType('new_in_v2')}
                className={`px-2 py-1 rounded transition text-[11px] font-semibold flex items-center gap-1 ${
                  filterDiffType === 'new_in_v2'
                    ? 'bg-red-600 text-white'
                    : 'text-red-700 hover:bg-red-50'
                }`}
              >
                <AlertTriangle className="w-3 h-3" />
                <span>Nuevos (+{comparison.totalNewInV2})</span>
              </button>
              <button
                onClick={() => setFilterDiffType('status_changed')}
                className={`px-2 py-1 rounded transition text-[11px] font-semibold flex items-center gap-1 ${
                  filterDiffType === 'status_changed'
                    ? 'bg-amber-600 text-white'
                    : 'text-amber-700 hover:bg-amber-50'
                }`}
              >
                <Sparkles className="w-3 h-3" />
                <span>Cambio Estado ({comparison.totalStatusChanged})</span>
              </button>
              <button
                onClick={() => setFilterDiffType('persistent')}
                className={`px-2 py-1 rounded transition text-[11px] font-semibold ${
                  filterDiffType === 'persistent'
                    ? 'bg-slate-700 text-white'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Persistentes ({comparison.totalPersistent})
              </button>
            </div>
          </div>

          {(selectedTestSuite !== 'ALL' || filterDiffType !== 'ALL' || searchQuery !== '') && (
            <button
              onClick={() => {
                setSelectedTestSuite('ALL');
                setFilterDiffType('ALL');
                setSearchQuery('');
              }}
              className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-800 underline"
            >
              Limpiar filtros
            </button>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 1: VISUAL SIDE-BY-SIDE INSPECTOR (V1 LEFT vs V2 RIGHT)                */}
      {/* ========================================================================= */}
      {activeTab === 'visual' && (
        <div className="flex flex-col gap-4">
          {filteredClashes.length === 0 ? (
            <div className="py-12 text-center text-slate-400 bg-slate-50 rounded-xl border border-slate-200">
              <Info className="w-8 h-8 mx-auto mb-2 text-slate-300" />
              <p className="text-sm font-semibold text-slate-700">
                No hay interferencias que coincidan con los filtros seleccionados.
              </p>
              <p className="text-xs text-slate-500 mt-1">
                Ajusta la suite o el tipo de evolución para visualizar los resultados.
              </p>
            </div>
          ) : currentVisualClash ? (
            <div className="flex flex-col gap-3">
              {/* VISUAL NAVIGATION HEADER */}
              <div className="flex flex-wrap items-center justify-between gap-3 bg-slate-900 text-white p-3 rounded-xl shadow-md border border-slate-800">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-black text-indigo-300">
                    {currentVisualClash.name}
                  </span>
                  <span className="text-xs text-slate-400 font-mono">
                    | {currentVisualClash.testName}
                  </span>
                  {getDiffBadge(currentVisualClash.diffType)}
                </div>

                {/* Clash Selector & Stepper */}
                <div className="flex items-center gap-2">
                  <button
                    onClick={handlePrevClash}
                    disabled={currentVisualIndex <= 0}
                    className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white disabled:opacity-30 transition"
                    title="Conflicto anterior (Tecla ←)"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>

                  <select
                    value={currentVisualClash.key}
                    onChange={(e) => setActiveClashKey(e.target.value)}
                    className="bg-slate-800 border border-slate-700 text-white text-xs font-semibold rounded-lg px-2.5 py-1 max-w-[220px] sm:max-w-[320px] truncate"
                  >
                    {filteredClashes.map((c, idx) => (
                      <option key={c.key} value={c.key}>
                        {idx + 1}. {c.name} ({c.diffType.replace('_in_v2', '').toUpperCase()}) - {c.testName}
                      </option>
                    ))}
                  </select>

                  <span className="text-xs font-mono text-slate-400">
                    {currentVisualIndex + 1} / {filteredClashes.length}
                  </span>

                  <button
                    onClick={handleNextClash}
                    disabled={currentVisualIndex >= filteredClashes.length - 1}
                    className="p-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-white disabled:opacity-30 transition"
                    title="Siguiente conflicto (Tecla →)"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>

                  <button
                    onClick={() => setLightboxClash(currentVisualClash)}
                    className="flex items-center gap-1 px-2.5 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold transition shadow-xs ml-1"
                    title="Maximizar comparativa visual en pantalla completa"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">Pantalla Completa</span>
                  </button>
                </div>
              </div>

              {/* SIDE BY SIDE COMPARISON PANELS (LEFT = V1, RIGHT = V2) */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4 items-stretch">
                {/* ========================================================= */}
                {/* LEFT PANEL: VERSION ANTERIOR (V1)                         */}
                {/* ========================================================= */}
                <div className="bg-slate-900 text-white rounded-xl border-2 border-slate-700 overflow-hidden flex flex-col shadow-md">
                  {/* V1 Top Bar */}
                  <div className="bg-slate-950 px-3.5 py-2.5 border-b border-slate-800 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="w-6 h-6 rounded bg-slate-700 text-white text-xs font-black flex items-center justify-center">
                        V1
                      </span>
                      <div>
                        <span className="text-[11px] font-bold text-slate-300 block">
                          Versión Anterior: {v1Meta.name}
                        </span>
                        <span className="text-[10px] text-slate-400 font-mono">
                          {currentVisualClash.testName}
                        </span>
                      </div>
                    </div>

                    {currentVisualClash.v1Status ? (
                      <span
                        className={`px-2.5 py-0.5 rounded text-[11px] font-bold uppercase tracking-wider ${
                          statusColors[currentVisualClash.v1Status]?.bg || 'bg-slate-700'
                        } ${statusColors[currentVisualClash.v1Status]?.text || 'text-white'}`}
                      >
                        {currentVisualClash.v1Status}
                      </span>
                    ) : (
                      <span className="bg-slate-800 text-slate-400 text-[10px] font-semibold px-2 py-0.5 rounded">
                        No existía en V1
                      </span>
                    )}
                  </div>

                  {/* Visor de modelos de la ronda (V1) */}
                  {renderModelViewer && (() => {
                    const node = renderModelViewer({
                      side: 'v1',
                      tests: v1Tests,
                      clash: currentVisualClash.v1Clash || currentVisualClash.v2Clash || null,
                      onSelectClash: handleSelectFromModel,
                    });
                    return node ? (
                      <div className="h-[460px] border-b border-slate-800 bg-slate-950">{node}</div>
                    ) : null;
                  })()}

                  {/* V1 Image Viewport */}
                  <div className="relative bg-slate-950 flex items-center justify-center min-h-[280px] max-h-[360px] overflow-hidden border-b border-slate-800 group">
                    {currentVisualClash.v1Clash ? (
                      <>
                        <img
                          src={currentVisualClash.v1Clash.imageUrl}
                          alt={`V1 ${currentVisualClash.name}`}
                          className="w-full h-full object-contain max-h-[350px] transition duration-200"
                        />
                        {/* Overlay Tag */}
                        <div className="absolute top-2 left-2 bg-slate-900/90 text-white text-[10px] px-2 py-1 rounded font-mono border border-slate-700">
                          {currentVisualClash.v1Clash.hasCustomImage
                            ? `📷 ${currentVisualClash.v1Clash.imageName || 'Foto Real'}`
                            : `⚡ Snapshot 3D Navisworks`}
                        </div>
                        <button
                          onClick={() => setLightboxClash(currentVisualClash)}
                          className="absolute bottom-2 right-2 bg-slate-900/90 hover:bg-slate-800 text-white text-xs px-2.5 py-1 rounded font-semibold border border-slate-700 flex items-center gap-1 opacity-80 hover:opacity-100 transition"
                        >
                          <Maximize2 className="w-3 h-3" />
                          <span>Ampliar</span>
                        </button>
                      </>
                    ) : (
                      <div className="p-8 text-center text-slate-500">
                        <Info className="w-8 h-8 mx-auto mb-2 text-slate-600" />
                        <p className="text-sm font-bold text-slate-400">
                          No existía en la Versión Anterior (V1)
                        </p>
                        <p className="text-xs text-slate-500 mt-1 max-w-xs mx-auto">
                          Este conflicto surgió como un nuevo choque en la revisión posterior (V2).
                        </p>
                      </div>
                    )}
                  </div>

                  {/* V1 Metadata & Elements */}
                  {currentVisualClash.v1Clash ? (
                    <div className="p-3 flex flex-col gap-2.5 text-xs bg-slate-900/90">
                      <div className="grid grid-cols-2 gap-2 text-[11px]">
                        <div className="bg-slate-800/80 p-2 rounded-lg border border-slate-700">
                          <span className="text-[10px] text-slate-400 block font-bold uppercase">
                            Distancia / Grilla
                          </span>
                          <p className="font-bold text-slate-200 mt-0.5">
                            {currentVisualClash.v1Clash.distance !== undefined
                              ? `${currentVisualClash.v1Clash.distance.toFixed(3)} m`
                              : '0.000 m'}
                          </p>
                          <p className="text-slate-400 text-[10px]">
                            Grilla: {currentVisualClash.v1Clash.gridLocation || '-'}
                          </p>
                        </div>

                        <div className="bg-slate-800/80 p-2 rounded-lg border border-slate-700">
                          <span className="text-[10px] text-slate-400 block font-bold uppercase">
                            Coordenadas 3D (X, Y, Z)
                          </span>
                          <p className="font-mono text-slate-200 mt-0.5">
                            {currentVisualClash.v1Clash.clashPoint
                              ? `${currentVisualClash.v1Clash.clashPoint.x.toFixed(2)}, ${currentVisualClash.v1Clash.clashPoint.y.toFixed(2)}, ${currentVisualClash.v1Clash.clashPoint.z.toFixed(2)}`
                              : 'N/A'}
                          </p>
                          <p className="text-slate-400 text-[10px]">
                            Fecha: {currentVisualClash.v1Clash.foundDate || v1Meta.date}
                          </p>
                        </div>
                      </div>

                      {/* Element 1 & Element 2 in V1 */}
                      <div className="space-y-1.5">
                        <div className="bg-red-950/40 border border-red-900/50 p-2 rounded-lg">
                          <div className="flex items-center justify-between text-[10px] text-red-400 font-bold uppercase">
                            <span>Elemento 1 (Rojo)</span>
                            <span className="font-mono text-red-300">
                              ID: {currentVisualClash.v1Clash.item1?.id || '-'}
                            </span>
                          </div>
                          <p className="text-slate-200 font-semibold text-xs mt-0.5 truncate">
                            {currentVisualClash.v1Clash.item1?.itemName || 'Elemento 1'}
                          </p>
                          <p className="text-slate-400 text-[10px] truncate">
                            Capa: {currentVisualClash.v1Clash.item1?.layer || '-'}
                          </p>
                        </div>

                        <div className="bg-emerald-950/40 border border-emerald-900/50 p-2 rounded-lg">
                          <div className="flex items-center justify-between text-[10px] text-emerald-400 font-bold uppercase">
                            <span>Elemento 2 (Verde)</span>
                            <span className="font-mono text-emerald-300">
                              ID: {currentVisualClash.v1Clash.item2?.id || '-'}
                            </span>
                          </div>
                          <p className="text-slate-200 font-semibold text-xs mt-0.5 truncate">
                            {currentVisualClash.v1Clash.item2?.itemName || 'Elemento 2'}
                          </p>
                          <p className="text-slate-400 text-[10px] truncate">
                            Capa: {currentVisualClash.v1Clash.item2?.layer || '-'}
                          </p>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="p-4 bg-slate-900 text-center text-xs text-slate-500">
                      Sin datos en la versión anterior.
                    </div>
                  )}
                </div>

                {/* ========================================================= */}
                {/* RIGHT PANEL: NUEVA VERSION (V2)                           */}
                {/* ========================================================= */}
                <div className="bg-slate-900 text-white rounded-xl border-2 border-blue-600 overflow-hidden flex flex-col shadow-md">
                  {/* V2 Top Bar */}
                  <div className="bg-blue-950/80 px-3.5 py-2.5 border-b border-blue-900 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <span className="w-6 h-6 rounded bg-blue-600 text-white text-xs font-black flex items-center justify-center shadow-xs">
                        V2
                      </span>
                      <div>
                        <span className="text-[11px] font-bold text-blue-200 block">
                          Nueva Versión: {v2Meta.name}
                        </span>
                        <span className="text-[10px] text-blue-300 font-mono">
                          {currentVisualClash.testName}
                        </span>
                      </div>
                    </div>

                    {currentVisualClash.v2Status ? (
                      <span
                        className={`px-2.5 py-0.5 rounded text-[11px] font-bold uppercase tracking-wider ${
                          statusColors[currentVisualClash.v2Status]?.bg || 'bg-blue-600'
                        } ${statusColors[currentVisualClash.v2Status]?.text || 'text-white'}`}
                      >
                        {currentVisualClash.v2Status}
                      </span>
                    ) : (
                      <span className="bg-emerald-700 text-white text-[10px] font-bold px-2 py-0.5 rounded">
                        ✓ Solventado en V2
                      </span>
                    )}
                  </div>

                  {/* Visor de modelos de la ronda (V2) */}
                  {renderModelViewer && (() => {
                    const node = renderModelViewer({
                      side: 'v2',
                      tests: v2Tests,
                      clash: currentVisualClash.v2Clash || currentVisualClash.v1Clash || null,
                      onSelectClash: handleSelectFromModel,
                    });
                    return node ? (
                      <div className="h-[460px] border-b border-slate-800 bg-slate-950">{node}</div>
                    ) : null;
                  })()}

                  {/* V2 Image Viewport */}
                  <div className="relative bg-slate-950 flex items-center justify-center min-h-[280px] max-h-[360px] overflow-hidden border-b border-slate-800 group">
                    {currentVisualClash.diffType === 'resolved_in_v2' && !currentVisualClash.v2Clash ? (
                      <div className="p-8 text-center text-emerald-400 flex flex-col items-center justify-center">
                        <div className="w-14 h-14 rounded-full bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center mb-3">
                          <CheckCircle className="w-8 h-8 text-emerald-400" />
                        </div>
                        <p className="text-base font-black text-emerald-300">
                          ¡Interferencia Solventada en V2!
                        </p>
                        <p className="text-xs text-slate-300 mt-1 max-w-sm">
                          El conflicto fue corregido y ya no colisiona en el modelo BIM de la Nueva Versión.
                        </p>
                      </div>
                    ) : currentVisualClash.v2Clash ? (
                      <>
                        <img
                          src={currentVisualClash.v2Clash.imageUrl}
                          alt={`V2 ${currentVisualClash.name}`}
                          className="w-full h-full object-contain max-h-[350px] transition duration-200"
                        />
                        {/* Overlay Tag */}
                        <div className="absolute top-2 left-2 bg-blue-900/90 text-white text-[10px] px-2 py-1 rounded font-mono border border-blue-700">
                          {currentVisualClash.v2Clash.hasCustomImage
                            ? `📷 ${currentVisualClash.v2Clash.imageName || 'Foto Real'}`
                            : `⚡ Snapshot 3D Navisworks`}
                        </div>
                        <button
                          onClick={() => setLightboxClash(currentVisualClash)}
                          className="absolute bottom-2 right-2 bg-blue-900/90 hover:bg-blue-800 text-white text-xs px-2.5 py-1 rounded font-semibold border border-blue-700 flex items-center gap-1 opacity-80 hover:opacity-100 transition"
                        >
                          <Maximize2 className="w-3 h-3" />
                          <span>Ampliar</span>
                        </button>
                      </>
                    ) : (
                      <div className="p-8 text-center text-slate-500">
                        <Info className="w-8 h-8 mx-auto mb-2 text-slate-600" />
                        <p className="text-sm font-bold text-slate-400">
                          Sin imagen en Nueva Versión
                        </p>
                      </div>
                    )}
                  </div>

                  {/* V2 Metadata & Elements */}
                  {currentVisualClash.v2Clash ? (
                    <div className="p-3 flex flex-col gap-2.5 text-xs bg-slate-900/90">
                      <div className="grid grid-cols-2 gap-2 text-[11px]">
                        <div className="bg-slate-800/80 p-2 rounded-lg border border-slate-700">
                          <span className="text-[10px] text-slate-400 block font-bold uppercase">
                            Distancia / Grilla
                          </span>
                          <p className="font-bold text-slate-200 mt-0.5">
                            {currentVisualClash.v2Clash.distance !== undefined
                              ? `${currentVisualClash.v2Clash.distance.toFixed(3)} m`
                              : '0.000 m'}
                          </p>
                          <p className="text-slate-400 text-[10px]">
                            Grilla: {currentVisualClash.v2Clash.gridLocation || '-'}
                          </p>
                        </div>

                        <div className="bg-slate-800/80 p-2 rounded-lg border border-slate-700">
                          <span className="text-[10px] text-slate-400 block font-bold uppercase">
                            Coordenadas 3D (X, Y, Z)
                          </span>
                          <p className="font-mono text-slate-200 mt-0.5">
                            {currentVisualClash.v2Clash.clashPoint
                              ? `${currentVisualClash.v2Clash.clashPoint.x.toFixed(2)}, ${currentVisualClash.v2Clash.clashPoint.y.toFixed(2)}, ${currentVisualClash.v2Clash.clashPoint.z.toFixed(2)}`
                              : 'N/A'}
                          </p>
                          <p className="text-slate-400 text-[10px]">
                            Fecha: {currentVisualClash.v2Clash.foundDate || v2Meta.date}
                          </p>
                        </div>
                      </div>

                      {/* Element 1 & Element 2 in V2 */}
                      <div className="space-y-1.5">
                        <div className="bg-red-950/40 border border-red-900/50 p-2 rounded-lg">
                          <div className="flex items-center justify-between text-[10px] text-red-400 font-bold uppercase">
                            <span>Elemento 1 (Rojo)</span>
                            <span className="font-mono text-red-300">
                              ID: {currentVisualClash.v2Clash.item1?.id || '-'}
                            </span>
                          </div>
                          <p className="text-slate-200 font-semibold text-xs mt-0.5 truncate">
                            {currentVisualClash.v2Clash.item1?.itemName || 'Elemento 1'}
                          </p>
                          <p className="text-slate-400 text-[10px] truncate">
                            Capa: {currentVisualClash.v2Clash.item1?.layer || '-'}
                          </p>
                        </div>

                        <div className="bg-emerald-950/40 border border-emerald-900/50 p-2 rounded-lg">
                          <div className="flex items-center justify-between text-[10px] text-emerald-400 font-bold uppercase">
                            <span>Elemento 2 (Verde)</span>
                            <span className="font-mono text-emerald-300">
                              ID: {currentVisualClash.v2Clash.item2?.id || '-'}
                            </span>
                          </div>
                          <p className="text-slate-200 font-semibold text-xs mt-0.5 truncate">
                            {currentVisualClash.v2Clash.item2?.itemName || 'Elemento 2'}
                          </p>
                          <p className="text-slate-400 text-[10px] truncate">
                            Capa: {currentVisualClash.v2Clash.item2?.layer || '-'}
                          </p>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <div className="p-4 bg-slate-900 text-center text-xs text-emerald-400 font-bold">
                      ✓ Elementos coordinados sin interferencia en V2.
                    </div>
                  )}
                </div>
              </div>

              {/* HORIZONTAL CAROUSEL / FILMSTRIP OF CLASHES */}
              <div className="bg-slate-100 p-2.5 rounded-xl border border-slate-200 flex flex-col gap-1.5">
                <div className="flex items-center justify-between text-[11px] text-slate-600 font-bold">
                  <span>Galería de Conflictos para Inspección Rápida</span>
                  <span>{filteredClashes.length} elementos filtrados</span>
                </div>

                <div className="flex items-center gap-2 overflow-x-auto pb-1.5 pt-0.5">
                  {filteredClashes.map((c) => {
                    const isSelected = c.key === currentVisualClash.key;
                    const thumbUrl = c.v2Clash?.imageUrl || c.v1Clash?.imageUrl;
                    return (
                      <button
                        key={c.key}
                        onClick={() => setActiveClashKey(c.key)}
                        className={`flex flex-col items-center p-1.5 rounded-lg border text-left shrink-0 transition ${
                          isSelected
                            ? 'bg-indigo-600 text-white border-indigo-700 ring-2 ring-indigo-400'
                            : 'bg-white text-slate-800 border-slate-300 hover:border-indigo-400'
                        }`}
                        style={{ width: '130px' }}
                      >
                        <div className="w-full h-16 bg-slate-950 rounded overflow-hidden mb-1 flex items-center justify-center relative">
                          {thumbUrl ? (
                            <img src={thumbUrl} alt={c.name} className="w-full h-full object-cover" />
                          ) : (
                            <span className="text-[10px] text-slate-400">Sin foto</span>
                          )}
                          <span
                            className={`absolute top-1 right-1 w-2.5 h-2.5 rounded-full border border-white ${
                              c.diffType === 'resolved_in_v2'
                                ? 'bg-emerald-500'
                                : c.diffType === 'new_in_v2'
                                ? 'bg-red-500'
                                : c.diffType === 'status_changed'
                                ? 'bg-amber-500'
                                : 'bg-slate-400'
                            }`}
                          />
                        </div>
                        <span className="text-[11px] font-bold truncate w-full">{c.name}</span>
                        <span
                          className={`text-[9px] truncate w-full font-mono ${
                            isSelected ? 'text-indigo-200' : 'text-slate-500'
                          }`}
                        >
                          {c.diffType.replace('_in_v2', '').toUpperCase()}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 2: DETAILED CLASHES DIFF TABLE                                       */}
      {/* ========================================================================= */}
      {activeTab === 'clashes' && (
        <div className="flex flex-col gap-3">
          <div className="overflow-x-auto rounded-xl border border-slate-200 shadow-xs max-h-[520px]">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-900 text-white text-[11px] uppercase tracking-wider font-semibold sticky top-0 z-10">
                <tr>
                  <th className="py-2.5 px-3">Conflicto / Suite</th>
                  <th className="py-2.5 px-3">Tipo de Evolución</th>
                  <th className="py-2.5 px-3 text-center">Estatus V1</th>
                  <th className="py-2.5 px-1 text-center"></th>
                  <th className="py-2.5 px-3 text-center">Estatus V2</th>
                  <th className="py-2.5 px-3">Ubicación / Grilla</th>
                  <th className="py-2.5 px-3">Elementos Afectados</th>
                  <th className="py-2.5 px-3 text-center">Acción</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 font-normal text-slate-700 bg-white">
                {filteredClashes.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-400">
                      <Info className="w-6 h-6 mx-auto mb-1 text-slate-300" />
                      No se encontraron conflictos que coincidan con los filtros seleccionados.
                    </td>
                  </tr>
                ) : (
                  filteredClashes.map((c) => (
                    <tr
                      key={c.key}
                      className={`hover:bg-indigo-50/40 transition-colors ${
                        selectedClashDetail?.key === c.key ? 'bg-indigo-50/80 font-medium' : ''
                      }`}
                    >
                      <td className="py-2.5 px-3">
                        <div className="font-bold text-slate-900">{c.name}</div>
                        <div className="text-[10px] text-slate-500 font-mono truncate max-w-[170px]">
                          {c.testName}
                        </div>
                      </td>

                      <td className="py-2.5 px-3">{getDiffBadge(c.diffType)}</td>

                      {/* V1 Status */}
                      <td className="py-2.5 px-3 text-center">
                        {c.v1Status ? (
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                              statusColors[c.v1Status]?.bg || 'bg-slate-200'
                            } ${statusColors[c.v1Status]?.text || 'text-slate-800'}`}
                          >
                            {c.v1Status}
                          </span>
                        ) : (
                          <span className="text-slate-300 font-mono text-[10px]">—</span>
                        )}
                      </td>

                      {/* Transition Arrow */}
                      <td className="py-2.5 px-1 text-center">
                        <ArrowRight className="w-3 h-3 text-slate-400 inline" />
                      </td>

                      {/* V2 Status */}
                      <td className="py-2.5 px-3 text-center">
                        {c.v2Status ? (
                          <span
                            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase tracking-wider ${
                              statusColors[c.v2Status]?.bg || 'bg-slate-200'
                            } ${statusColors[c.v2Status]?.text || 'text-slate-800'}`}
                          >
                            {c.v2Status}
                          </span>
                        ) : (
                          <span className="text-slate-300 font-mono text-[10px]">—</span>
                        )}
                      </td>

                      {/* Grid / Level */}
                      <td className="py-2.5 px-3 text-slate-600 font-medium text-[11px]">
                        {c.gridLocation}
                      </td>

                      {/* Items */}
                      <td className="py-2.5 px-3 text-[11px] max-w-[260px]">
                        <div className="truncate text-slate-800 font-medium">
                          <strong>1:</strong> {c.item1Name}{' '}
                          <span className="text-[10px] text-slate-400 font-mono">[{c.item1Id}]</span>
                        </div>
                        <div className="truncate text-slate-600">
                          <strong>2:</strong> {c.item2Name}{' '}
                          <span className="text-[10px] text-slate-400 font-mono">[{c.item2Id}]</span>
                        </div>
                      </td>

                      {/* Inspector Button */}
                      <td className="py-2.5 px-3 text-center">
                        <div className="flex items-center justify-center gap-1">
                          <button
                            onClick={() => {
                              setActiveClashKey(c.key);
                              setActiveTab('visual');
                            }}
                            className="px-2 py-1 rounded bg-indigo-600 hover:bg-indigo-700 text-white text-[11px] font-semibold transition flex items-center gap-1 shadow-2xs"
                            title="Ver imágenes lado a lado"
                          >
                            <Eye className="w-3 h-3" />
                            <span>Visual</span>
                          </button>

                          <button
                            onClick={() => setSelectedClashDetail(c)}
                            className="px-2 py-1 rounded bg-slate-100 hover:bg-slate-200 text-slate-700 text-[11px] font-semibold transition"
                          >
                            Detalle
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Quick Inspector Modal / Drawer if a clash is selected */}
          {selectedClashDetail && (
            <div className="bg-slate-900 text-white p-4 rounded-xl shadow-lg border border-slate-700 flex flex-col gap-2.5 animate-in fade-in">
              <div className="flex items-center justify-between border-b border-slate-800 pb-2">
                <div className="flex items-center gap-2">
                  <span className="font-bold text-sm text-indigo-300">
                    Inspección de Evolución: {selectedClashDetail.name}
                  </span>
                  {getDiffBadge(selectedClashDetail.diffType)}
                </div>
                <button
                  onClick={() => setSelectedClashDetail(null)}
                  className="text-slate-400 hover:text-white text-xs font-bold px-2 py-1 bg-slate-800 rounded"
                >
                  Cerrar
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div className="bg-slate-800/80 p-2.5 rounded-lg border border-slate-700">
                  <span className="text-[10px] text-slate-400 block font-bold uppercase">
                    Suite & Ubicación
                  </span>
                  <p className="font-semibold text-slate-200 mt-0.5">{selectedClashDetail.testName}</p>
                  <p className="text-slate-400 text-[11px]">
                    Grilla: {selectedClashDetail.gridLocation}
                  </p>
                  <p className="text-slate-500 font-mono text-[10px] mt-1">
                    GUID: {selectedClashDetail.guid}
                  </p>
                </div>

                <div className="bg-slate-800/80 p-2.5 rounded-lg border border-slate-700">
                  <span className="text-[10px] text-slate-400 block font-bold uppercase">
                    Evolución de Estatus
                  </span>
                  <div className="flex items-center gap-2 mt-1">
                    <span className="bg-slate-700 px-2 py-0.5 rounded text-[11px] font-bold">
                      V1: {(selectedClashDetail.v1Status || 'No existía').toUpperCase()}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 text-indigo-400" />
                    <span className="bg-indigo-600 px-2 py-0.5 rounded text-[11px] font-bold">
                      V2: {(selectedClashDetail.v2Status || 'Eliminado').toUpperCase()}
                    </span>
                  </div>
                  <p className="text-slate-300 text-[11px] mt-1.5">{selectedClashDetail.description}</p>
                </div>

                <div className="bg-slate-800/80 p-2.5 rounded-lg border border-slate-700">
                  <span className="text-[10px] text-slate-400 block font-bold uppercase">
                    Elementos BIM
                  </span>
                  <p className="text-slate-300 text-[11px] truncate">
                    <strong>1:</strong> {selectedClashDetail.item1Name} (ID: {selectedClashDetail.item1Id})
                  </p>
                  <p className="text-slate-300 text-[11px] truncate mt-0.5">
                    <strong>2:</strong> {selectedClashDetail.item2Name} (ID: {selectedClashDetail.item2Id})
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 3: SUITES COMPARISON MATRIX (WITH PER-TEST FOLDER UPLOAD)             */}
      {/* ========================================================================= */}
      {activeTab === 'matrix' && (
        <div className="flex flex-col gap-3">
          <div className="overflow-x-auto rounded-xl border border-slate-200 shadow-xs">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-900 text-white text-[11px] uppercase tracking-wider font-semibold">
                <tr>
                  <th className="py-3 px-3.5">Suite / Test Name</th>
                  <th className="py-3 px-3 text-center">Total V1</th>
                  <th className="py-3 px-3 text-center">Total V2</th>
                  <th className="py-3 px-3 text-center">Delta Total</th>
                  <th className="py-3 px-3 text-center text-emerald-300">Solventados</th>
                  <th className="py-3 px-3 text-center text-red-300">Nuevos</th>
                  <th className="py-3 px-3 text-center">Resol. V1</th>
                  <th className="py-3 px-3 text-center">Resol. V2</th>
                  <th className="py-3 px-3.5 text-center text-emerald-300">Mejora %</th>
                  <th className="py-3 px-3 text-center">Cargar Carpeta</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-slate-700 bg-white">
                {comparison.testComparisons.map((t) => (
                  <tr key={t.testName} className="hover:bg-slate-50 transition">
                    <td className="py-3 px-3.5 font-bold text-slate-900">
                      <div>{t.testName}</div>
                      <div className="text-[10px] text-slate-400 font-normal">
                        Tol: {t.toleranceV2 ?? t.toleranceV1 ?? '0.001'} {t.units}
                      </div>
                    </td>

                    <td className="py-3 px-3 text-center font-mono text-slate-600">
                      {t.v1Stats.total}
                    </td>

                    <td className="py-3 px-3 text-center font-mono font-bold text-slate-900">
                      {t.v2Stats.total}
                    </td>

                    <td className="py-3 px-3 text-center font-bold">
                      {t.deltaTotal <= 0 ? (
                        <span className="text-emerald-700">
                          {t.deltaTotal} ({t.deltaTotalPct}%)
                        </span>
                      ) : (
                        <span className="text-red-700">
                          +{t.deltaTotal} (+{t.deltaTotalPct}%)
                        </span>
                      )}
                    </td>

                    <td className="py-3 px-3 text-center font-bold text-emerald-700">
                      +{t.resolvedCount}
                    </td>

                    <td className="py-3 px-3 text-center font-bold text-red-700">
                      +{t.newCount}
                    </td>

                    <td className="py-3 px-3 text-center font-mono text-slate-600">
                      {t.v1Stats.resolutionRate}%
                    </td>

                    <td className="py-3 px-3 text-center font-mono font-bold text-blue-700">
                      {t.v2Stats.resolutionRate}%
                    </td>

                    <td className="py-3 px-3.5 text-center font-bold">
                      {t.deltaResolutionRate >= 0 ? (
                        <span className="text-emerald-700">+{t.deltaResolutionRate}%</span>
                      ) : (
                        <span className="text-red-700">{t.deltaResolutionRate}%</span>
                      )}
                    </td>

                    {/* Per-Test Folder Upload Actions */}
                    <td className="py-3 px-3 text-center">
                      <div className="flex items-center justify-center gap-1.5">
                        <button
                          onClick={() => {
                            perTestFolderRef.current = { version: 'v1', testName: t.testName };
                            perTestFolderInputRef.current?.click();
                          }}
                          className="px-2 py-1 bg-slate-100 hover:bg-slate-200 text-slate-700 rounded text-[10px] font-bold flex items-center gap-1"
                          title="Cargar carpeta de imágenes para V1 en este test"
                        >
                          <FolderOpen className="w-3 h-3 text-slate-600" />
                          <span>V1</span>
                        </button>

                        <button
                          onClick={() => {
                            perTestFolderRef.current = { version: 'v2', testName: t.testName };
                            perTestFolderInputRef.current?.click();
                          }}
                          className="px-2 py-1 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 rounded text-[10px] font-bold flex items-center gap-1"
                          title="Cargar carpeta de imágenes para V2 en este test"
                        >
                          <FolderOpen className="w-3 h-3 text-blue-600" />
                          <span>V2</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}

                {/* Total Summary Row */}
                <tr className="bg-slate-100 font-bold text-slate-900 border-t-2 border-slate-300">
                  <td className="py-3 px-3.5">TOTAL PROYECTO</td>
                  <td className="py-3 px-3 text-center font-mono">{comparison.v1GlobalStats.total}</td>
                  <td className="py-3 px-3 text-center font-mono">{comparison.v2GlobalStats.total}</td>
                  <td className="py-3 px-3 text-center">
                    {comparison.deltaTotal <= 0 ? (
                      <span className="text-emerald-700">
                        {comparison.deltaTotal} ({comparison.deltaTotalPct}%)
                      </span>
                    ) : (
                      <span className="text-red-700">
                        +{comparison.deltaTotal} (+{comparison.deltaTotalPct}%)
                      </span>
                    )}
                  </td>
                  <td className="py-3 px-3 text-center text-emerald-700">
                    +{comparison.totalResolvedInV2}
                  </td>
                  <td className="py-3 px-3 text-center text-red-700">
                    +{comparison.totalNewInV2}
                  </td>
                  <td className="py-3 px-3 text-center font-mono">
                    {comparison.v1GlobalStats.resolutionRate}%
                  </td>
                  <td className="py-3 px-3 text-center font-mono text-blue-700">
                    {comparison.v2GlobalStats.resolutionRate}%
                  </td>
                  <td className="py-3 px-3.5 text-center text-emerald-700">
                    +{comparison.deltaResolutionRate}%
                  </td>
                  <td className="py-3 px-3 text-center"></td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* TAB 4: COMPARATIVE CHARTS                                                */}
      {/* ========================================================================= */}
      {activeTab === 'charts' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {/* Bar Chart: V1 vs V2 by Navisworks Status */}
          <div className="bg-slate-50 p-4 rounded-xl border border-slate-200">
            <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider mb-2 flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-indigo-600" />
              Comparativa por Estatus Navisworks (V1 vs V2)
            </h3>
            <div className="h-64 w-full">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={statusChartData} margin={{ top: 10, right: 10, left: -10, bottom: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                  <XAxis dataKey="status" tick={{ fontSize: 11, fill: '#475569' }} />
                  <YAxis tick={{ fontSize: 11, fill: '#475569' }} />
                  <RechartsTooltip />
                  <Legend wrapperStyle={{ fontSize: 11, paddingTop: 8 }} />
                  <Bar
                    dataKey="v1"
                    name={`V1: ${v1Meta.versionTag}`}
                    fill="#64748b"
                    radius={[4, 4, 0, 0]}
                  />
                  <Bar
                    dataKey="v2"
                    name={`V2: ${v2Meta.versionTag}`}
                    fill="#3b82f6"
                    radius={[4, 4, 0, 0]}
                  />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          {/* Donut Chart: Breakdown of Revision Changes */}
          <div className="bg-slate-50 p-4 rounded-xl border border-slate-200">
            <h3 className="text-xs font-bold text-slate-800 uppercase tracking-wider mb-2 flex items-center gap-1.5">
              <GitCompare className="w-3.5 h-3.5 text-indigo-600" />
              Distribución de Dinámica de la Revisión V2
            </h3>
            <div className="h-64 w-full flex items-center justify-center">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={diffPieData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={50}
                    outerRadius={80}
                    paddingAngle={3}
                    label={(entry) => `${entry.name}: ${entry.value}`}
                  >
                    {diffPieData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={entry.color} />
                    ))}
                  </Pie>
                  <RechartsTooltip />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* FULLSCREEN LIGHTBOX MODAL FOR SIDE-BY-SIDE INSPECTION                     */}
      {/* ========================================================================= */}
      {lightboxClash && (
        <div className="fixed inset-0 z-50 bg-slate-950/90 backdrop-blur-md flex flex-col p-4 animate-in fade-in">
          {/* Modal Top Bar */}
          <div className="flex items-center justify-between pb-3 border-b border-slate-800">
            <div className="flex items-center gap-3">
              <span className="text-lg font-black text-white">{lightboxClash.name}</span>
              <span className="text-xs text-slate-400 font-mono">
                Suite: {lightboxClash.testName}
              </span>
              {getDiffBadge(lightboxClash.diffType)}
            </div>

            <div className="flex items-center gap-2">
              <button
                onClick={() => setLightboxClash(null)}
                className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-white font-bold transition"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
          </div>

          {/* Modal Body: High Resolution Side-by-Side View */}
          <div className="flex-1 grid grid-cols-1 md:grid-cols-2 gap-4 pt-4 overflow-auto">
            {/* V1 Left */}
            <div className="bg-slate-900 rounded-xl border border-slate-800 p-3 flex flex-col justify-between">
              <div className="flex items-center justify-between pb-2 border-b border-slate-800">
                <span className="text-xs font-bold text-slate-300">
                  Versión Anterior (V1): {v1Meta.name}
                </span>
                <span className="text-xs font-mono text-slate-400">
                  Estatus: {lightboxClash.v1Status?.toUpperCase() || 'N/A'}
                </span>
              </div>
              <div className="flex-1 flex items-center justify-center min-h-[300px] my-2 bg-slate-950 rounded-lg overflow-hidden">
                {lightboxClash.v1Clash ? (
                  <img
                    src={lightboxClash.v1Clash.imageUrl}
                    alt="V1 Clash"
                    className="w-full h-full object-contain max-h-[60vh]"
                  />
                ) : (
                  <span className="text-slate-500 text-sm">No existía en Versión Anterior (V1)</span>
                )}
              </div>
              <div className="text-xs text-slate-400">
                Elem 1: {lightboxClash.item1Name} | Elem 2: {lightboxClash.item2Name}
              </div>
            </div>

            {/* V2 Right */}
            <div className="bg-slate-900 rounded-xl border border-blue-900 p-3 flex flex-col justify-between">
              <div className="flex items-center justify-between pb-2 border-b border-blue-900">
                <span className="text-xs font-bold text-blue-200">
                  Nueva Versión (V2): {v2Meta.name}
                </span>
                <span className="text-xs font-mono text-blue-300">
                  Estatus: {lightboxClash.v2Status?.toUpperCase() || 'SOLVENTADO'}
                </span>
              </div>
              <div className="flex-1 flex items-center justify-center min-h-[300px] my-2 bg-slate-950 rounded-lg overflow-hidden">
                {lightboxClash.v2Clash ? (
                  <img
                    src={lightboxClash.v2Clash.imageUrl}
                    alt="V2 Clash"
                    className="w-full h-full object-contain max-h-[60vh]"
                  />
                ) : lightboxClash.diffType === 'resolved_in_v2' ? (
                  <div className="text-center p-6 text-emerald-400">
                    <CheckCircle className="w-12 h-12 mx-auto mb-2 text-emerald-400" />
                    <p className="text-base font-bold">¡Solventado en Nueva Versión!</p>
                  </div>
                ) : (
                  <span className="text-slate-500 text-sm">Sin imagen en V2</span>
                )}
              </div>
              <div className="text-xs text-slate-400">
                Elem 1: {lightboxClash.item1Name} | Elem 2: {lightboxClash.item2Name}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
