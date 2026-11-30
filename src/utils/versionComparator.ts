import { ClashResult, ClashStatus, ClashTest } from '../types';

export interface VersionMetadata {
  id: string;
  name: string;
  versionTag: string;
  date: string;
  author: string;
  fileName?: string;
}

export interface VersionSummaryStats {
  total: number;
  newCount: number;
  activeCount: number;
  reviewedCount: number;
  approvedCount: number;
  resolvedCount: number;
  resolutionRate: number; // (approved + resolved) / total * 100
  criticalCount: number;   // new + active
}

export type ClashDiffType =
  | 'new_in_v2'       // Emerged in V2 (did not exist in V1)
  | 'resolved_in_v2'  // Fixed/Resolved in V2 (was unresolved in V1)
  | 'status_changed'  // Progressed in workflow (e.g. Active -> Reviewed)
  | 'persistent'      // Unchanged across versions
  | 'removed_in_v2';  // Completely eliminated in V2 report

export interface ClashDiffRecord {
  key: string;
  name: string;
  guid: string;
  testName: string;
  diffType: ClashDiffType;
  v1Clash?: ClashResult;
  v2Clash?: ClashResult;
  v1Status?: ClashStatus;
  v2Status?: ClashStatus;
  distanceV1?: number;
  distanceV2?: number;
  gridLocation: string;
  item1Name: string;
  item2Name: string;
  item1Id: string;
  item2Id: string;
  description: string;
}

export interface TestComparisonResult {
  testName: string;
  v1Exists: boolean;
  v2Exists: boolean;
  toleranceV1?: number;
  toleranceV2?: number;
  units: string;
  v1Stats: VersionSummaryStats;
  v2Stats: VersionSummaryStats;
  deltaTotal: number;          // v2 - v1
  deltaTotalPct: number;       // ((v2 - v1) / v1) * 100
  deltaResolutionRate: number; // v2Res - v1Res
  resolvedCount: number;
  newCount: number;
  statusChangedCount: number;
  persistentCount: number;
  clashes: ClashDiffRecord[];
}

export interface GlobalVersionComparison {
  version1Meta: VersionMetadata;
  version2Meta: VersionMetadata;
  v1GlobalStats: VersionSummaryStats;
  v2GlobalStats: VersionSummaryStats;
  deltaTotal: number;
  deltaTotalPct: number;
  deltaResolutionRate: number;
  totalResolvedInV2: number;
  totalNewInV2: number;
  totalStatusChanged: number;
  totalPersistent: number;
  testComparisons: TestComparisonResult[];
  allClashesDiff: ClashDiffRecord[];
}

function calculateSummary(tests: ClashTest[]): VersionSummaryStats {
  let total = 0;
  let newCount = 0;
  let activeCount = 0;
  let reviewedCount = 0;
  let approvedCount = 0;
  let resolvedCount = 0;

  tests.forEach((t) => {
    total += t.summary?.total || t.results?.length || 0;
    newCount += t.summary?.newCount || 0;
    activeCount += t.summary?.activeCount || 0;
    reviewedCount += t.summary?.reviewedCount || 0;
    approvedCount += t.summary?.approvedCount || 0;
    resolvedCount += t.summary?.resolvedCount || 0;
  });

  const criticalCount = newCount + activeCount;
  const resolutionRate = total > 0 ? Number((((approvedCount + resolvedCount) / total) * 100).toFixed(1)) : 0;

  return {
    total,
    newCount,
    activeCount,
    reviewedCount,
    approvedCount,
    resolvedCount,
    resolutionRate,
    criticalCount,
  };
}

function calculateSingleTestSummary(test?: ClashTest): VersionSummaryStats {
  if (!test) {
    return {
      total: 0,
      newCount: 0,
      activeCount: 0,
      reviewedCount: 0,
      approvedCount: 0,
      resolvedCount: 0,
      resolutionRate: 0,
      criticalCount: 0,
    };
  }

  const total = test.summary?.total || test.results?.length || 0;
  const newCount = test.summary?.newCount || 0;
  const activeCount = test.summary?.activeCount || 0;
  const reviewedCount = test.summary?.reviewedCount || 0;
  const approvedCount = test.summary?.approvedCount || 0;
  const resolvedCount = test.summary?.resolvedCount || 0;
  const criticalCount = newCount + activeCount;
  const resolutionRate = total > 0 ? Number((((approvedCount + resolvedCount) / total) * 100).toFixed(1)) : 0;

  return {
    total,
    newCount,
    activeCount,
    reviewedCount,
    approvedCount,
    resolvedCount,
    resolutionRate,
    criticalCount,
  };
}

/**
 * Generate a unique matching key for a clash across versions:
 * 1. Prefer GUID if non-empty
 * 2. Or match by Item 1 ID + Item 2 ID
 * 3. Fallback to clash Name
 */
function getClashMatchKey(clash: ClashResult): string {
  if (clash.guid && clash.guid.trim().length > 5) {
    return `guid:${clash.guid.trim().toLowerCase()}`;
  }
  const id1 = clash.item1?.id || clash.item1?.elementId || '';
  const id2 = clash.item2?.id || clash.item2?.elementId || '';
  if (id1 && id2) {
    const pair = [id1, id2].sort().join('-');
    return `pair:${pair}`;
  }
  return `name:${clash.name.trim().toLowerCase()}`;
}

export interface TestPairConfig {
  v1TestName: string;
  v2TestName: string;
  customLabel?: string;
}

export interface CompareOptions {
  selectedTestNames?: string[];
  customPairings?: TestPairConfig[];
}

export function compareNavisworksVersions(
  v1Tests: ClashTest[],
  v2Tests: ClashTest[],
  v1Meta: VersionMetadata,
  v2Meta: VersionMetadata,
  options?: CompareOptions
): GlobalVersionComparison {
  const testComparisons: TestComparisonResult[] = [];
  const allClashesDiff: ClashDiffRecord[] = [];

  let totalResolvedInV2 = 0;
  let totalNewInV2 = 0;
  let totalStatusChanged = 0;
  let totalPersistent = 0;

  // Determine tests to pair / compare
  interface PairItem {
    name: string;
    v1Test?: ClashTest;
    v2Test?: ClashTest;
  }

  const pairsToProcess: PairItem[] = [];

  if (options?.customPairings && options.customPairings.length > 0) {
    options.customPairings.forEach((p) => {
      const v1 = p.v1TestName ? v1Tests.find((t) => t.name === p.v1TestName) : undefined;
      const v2 = p.v2TestName ? v2Tests.find((t) => t.name === p.v2TestName) : undefined;
      const label = p.customLabel || (p.v1TestName === p.v2TestName ? p.v1TestName : `${p.v1TestName || '(Ninguno)'} ➔ ${p.v2TestName || '(Ninguno)'}`);
      pairsToProcess.push({
        name: label,
        v1Test: v1,
        v2Test: v2,
      });
    });
  } else {
    // Standard matching by name, filtered if selectedTestNames is present
    let allTestNames = Array.from(
      new Set([...v1Tests.map((t) => t.name), ...v2Tests.map((t) => t.name)])
    );

    if (options?.selectedTestNames && options.selectedTestNames.length > 0) {
      allTestNames = allTestNames.filter((name) => options.selectedTestNames!.includes(name));
    }

    allTestNames.forEach((name) => {
      pairsToProcess.push({
        name,
        v1Test: v1Tests.find((t) => t.name === name),
        v2Test: v2Tests.find((t) => t.name === name),
      });
    });
  }

  // Active tests lists for summary calculations
  const activeV1Tests = pairsToProcess.map((p) => p.v1Test).filter(Boolean) as ClashTest[];
  const activeV2Tests = pairsToProcess.map((p) => p.v2Test).filter(Boolean) as ClashTest[];

  const v1GlobalStats = calculateSummary(activeV1Tests);
  const v2GlobalStats = calculateSummary(activeV2Tests);

  const deltaTotal = v2GlobalStats.total - v1GlobalStats.total;
  const deltaTotalPct = v1GlobalStats.total > 0 ? Number(((deltaTotal / v1GlobalStats.total) * 100).toFixed(1)) : 0;
  const deltaResolutionRate = Number((v2GlobalStats.resolutionRate - v1GlobalStats.resolutionRate).toFixed(1));

  pairsToProcess.forEach(({ name: testName, v1Test, v2Test }) => {
    const v1Stats = calculateSingleTestSummary(v1Test);
    const v2Stats = calculateSingleTestSummary(v2Test);

    const testDelta = v2Stats.total - v1Stats.total;
    const testDeltaPct = v1Stats.total > 0 ? Number(((testDelta / v1Stats.total) * 100).toFixed(1)) : 0;
    const testDeltaRes = Number((v2Stats.resolutionRate - v1Stats.resolutionRate).toFixed(1));

    // Map V1 results
    const v1Map = new Map<string, ClashResult>();
    if (v1Test) {
      v1Test.results.forEach((r) => {
        v1Map.set(getClashMatchKey(r), r);
      });
    }

    // Map V2 results
    const v2Map = new Map<string, ClashResult>();
    if (v2Test) {
      v2Test.results.forEach((r) => {
        v2Map.set(getClashMatchKey(r), r);
      });
    }

    const testClashesDiff: ClashDiffRecord[] = [];
    const processedKeys = new Set<string>();

    // 1. Iterate through V2 clashes
    v2Map.forEach((v2Clash, key) => {
      processedKeys.add(key);
      const v1Clash = v1Map.get(key);

      let diffType: ClashDiffType = 'persistent';
      let desc = 'Interferencia presente en ambas versiones.';

      if (!v1Clash) {
        diffType = 'new_in_v2';
        desc = 'Nueva interferencia identificada en la versión actual (V2).';
        totalNewInV2++;
      } else if (v2Clash.status === 'resolved' && v1Clash.status !== 'resolved') {
        diffType = 'resolved_in_v2';
        desc = `Solventada en V2 (era ${v1Clash.status.toUpperCase()} en V1).`;
        totalResolvedInV2++;
      } else if (v2Clash.status !== v1Clash.status) {
        diffType = 'status_changed';
        desc = `Estatus evolucionó de ${v1Clash.status.toUpperCase()} a ${v2Clash.status.toUpperCase()}.`;
        totalStatusChanged++;
      } else {
        diffType = 'persistent';
        desc = `Permanece como ${v2Clash.status.toUpperCase()} en ambas versiones.`;
        totalPersistent++;
      }

      const record: ClashDiffRecord = {
        key,
        name: v2Clash.name,
        guid: v2Clash.guid || key,
        testName,
        diffType,
        v1Clash,
        v2Clash,
        v1Status: v1Clash?.status,
        v2Status: v2Clash.status,
        distanceV1: v1Clash?.distance,
        distanceV2: v2Clash.distance,
        gridLocation: v2Clash.gridLocation || v1Clash?.gridLocation || '-',
        item1Name: v2Clash.item1?.itemName || v1Clash?.item1?.itemName || 'Elemento 1',
        item2Name: v2Clash.item2?.itemName || v1Clash?.item2?.itemName || 'Elemento 2',
        item1Id: v2Clash.item1?.id || v1Clash?.item1?.id || '-',
        item2Id: v2Clash.item2?.id || v1Clash?.item2?.id || '-',
        description: desc,
      };

      testClashesDiff.push(record);
      allClashesDiff.push(record);
    });

    // 2. Check V1 clashes that were not present in V2 (Resolved/Eliminated from model)
    v1Map.forEach((v1Clash, key) => {
      if (!processedKeys.has(key)) {
        processedKeys.add(key);
        const record: ClashDiffRecord = {
          key,
          name: v1Clash.name,
          guid: v1Clash.guid || key,
          testName,
          diffType: 'resolved_in_v2',
          v1Clash,
          v1Status: v1Clash.status,
          v2Status: 'resolved',
          distanceV1: v1Clash.distance,
          gridLocation: v1Clash.gridLocation || '-',
          item1Name: v1Clash.item1?.itemName || 'Elemento 1',
          item2Name: v1Clash.item2?.itemName || 'Elemento 2',
          item1Id: v1Clash.item1?.id || '-',
          item2Id: v1Clash.item2?.id || '-',
          description: `Eliminada/Solventada en V2 (existía en V1 como ${v1Clash.status.toUpperCase()}).`,
        };

        totalResolvedInV2++;
        testClashesDiff.push(record);
        allClashesDiff.push(record);
      }
    });

    const testResolved = testClashesDiff.filter((c) => c.diffType === 'resolved_in_v2').length;
    const testNew = testClashesDiff.filter((c) => c.diffType === 'new_in_v2').length;
    const testStatusChanged = testClashesDiff.filter((c) => c.diffType === 'status_changed').length;
    const testPersistent = testClashesDiff.filter((c) => c.diffType === 'persistent').length;

    testComparisons.push({
      testName,
      v1Exists: !!v1Test,
      v2Exists: !!v2Test,
      toleranceV1: v1Test?.tolerance,
      toleranceV2: v2Test?.tolerance,
      units: v2Test?.units || v1Test?.units || 'm',
      v1Stats,
      v2Stats,
      deltaTotal: testDelta,
      deltaTotalPct: testDeltaPct,
      deltaResolutionRate: testDeltaRes,
      resolvedCount: testResolved,
      newCount: testNew,
      statusChangedCount: testStatusChanged,
      persistentCount: testPersistent,
      clashes: testClashesDiff,
    });
  });

  return {
    version1Meta: v1Meta,
    version2Meta: v2Meta,
    v1GlobalStats,
    v2GlobalStats,
    deltaTotal,
    deltaTotalPct,
    deltaResolutionRate,
    totalResolvedInV2,
    totalNewInV2,
    totalStatusChanged,
    totalPersistent,
    testComparisons,
    allClashesDiff,
  };
}
