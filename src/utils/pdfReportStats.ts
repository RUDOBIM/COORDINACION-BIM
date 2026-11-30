import { ClashTest, ClashStatus } from '../types';

export interface AssigneeStat {
  name: string;
  total: number;
  newCount: number;
  activeCount: number;
  reviewedCount: number;
  approvedCount: number;
  resolvedCount: number;
  projectSharePct: number;
  resolutionPct: number;
}

export interface GlobalProjectStats {
  totalTests: number;
  totalClashes: number;
  totalNew: number;
  totalActive: number;
  totalReviewed: number;
  totalApproved: number;
  totalResolved: number;
  newPct: number;
  activePct: number;
  reviewedPct: number;
  approvedPct: number;
  resolvedPct: number;
  resolutionRate: number; // (resolved + approved) / total * 100
  testStats: {
    name: string;
    tolerance: number;
    units: string;
    total: number;
    newCount: number;
    activeCount: number;
    reviewedCount: number;
    approvedCount: number;
    resolvedCount: number;
    projectSharePct: number;
    resolutionPct: number;
  }[];
  assigneeStats: AssigneeStat[];
}

export function computeGlobalProjectStats(tests: ClashTest[]): GlobalProjectStats {
  let totalClashes = 0;
  let totalNew = 0;
  let totalActive = 0;
  let totalReviewed = 0;
  let totalApproved = 0;
  let totalResolved = 0;

  const assigneeMap = new Map<string, {
    total: number;
    newCount: number;
    activeCount: number;
    reviewedCount: number;
    approvedCount: number;
    resolvedCount: number;
  }>();

  const testStats = tests.map((t) => {
    const total = t.summary?.total ?? t.results?.length ?? 0;
    const newCount = t.summary?.newCount ?? t.results.filter((r) => r.status === 'new').length;
    const activeCount = t.summary?.activeCount ?? t.results.filter((r) => r.status === 'active').length;
    const reviewedCount = t.summary?.reviewedCount ?? t.results.filter((r) => r.status === 'reviewed').length;
    const approvedCount = t.summary?.approvedCount ?? t.results.filter((r) => r.status === 'approved').length;
    const resolvedCount = t.summary?.resolvedCount ?? t.results.filter((r) => r.status === 'resolved').length;

    totalClashes += total;
    totalNew += newCount;
    totalActive += activeCount;
    totalReviewed += reviewedCount;
    totalApproved += approvedCount;
    totalResolved += resolvedCount;

    // Process assignees for results in this test
    if (t.results && t.results.length > 0) {
      t.results.forEach((r) => {
        const rawAssigned = r.assignedTo?.trim();
        const assigneeKey = rawAssigned && rawAssigned.length > 0 ? rawAssigned : 'Sin Asignar';
        if (!assigneeMap.has(assigneeKey)) {
          assigneeMap.set(assigneeKey, {
            total: 0,
            newCount: 0,
            activeCount: 0,
            reviewedCount: 0,
            approvedCount: 0,
            resolvedCount: 0,
          });
        }
        const a = assigneeMap.get(assigneeKey)!;
        a.total++;
        if (r.status === 'new') a.newCount++;
        else if (r.status === 'active') a.activeCount++;
        else if (r.status === 'reviewed') a.reviewedCount++;
        else if (r.status === 'approved') a.approvedCount++;
        else if (r.status === 'resolved') a.resolvedCount++;
      });
    }

    const resolutionPct = total > 0 ? Math.round(((approvedCount + resolvedCount) / total) * 100) : 0;

    return {
      name: t.name,
      tolerance: t.summary?.tolerance ?? 0.001,
      units: t.summary?.units ?? 'm',
      total,
      newCount,
      activeCount,
      reviewedCount,
      approvedCount,
      resolvedCount,
      projectSharePct: 0, // Computed below after totalClashes is known
      resolutionPct,
    };
  });

  // Calculate project share for each test
  testStats.forEach((t) => {
    t.projectSharePct = totalClashes > 0 ? Number(((t.total / totalClashes) * 100).toFixed(1)) : 0;
  });

  // Calculate assignee stats list sorted by highest total clashes
  const assigneeStats: AssigneeStat[] = Array.from(assigneeMap.entries())
    .map(([name, data]) => {
      const resolutionPct = data.total > 0 ? Math.round(((data.approvedCount + data.resolvedCount) / data.total) * 100) : 0;
      const projectSharePct = totalClashes > 0 ? Number(((data.total / totalClashes) * 100).toFixed(1)) : 0;
      return {
        name,
        total: data.total,
        newCount: data.newCount,
        activeCount: data.activeCount,
        reviewedCount: data.reviewedCount,
        approvedCount: data.approvedCount,
        resolvedCount: data.resolvedCount,
        projectSharePct,
        resolutionPct,
      };
    })
    .sort((a, b) => b.total - a.total);

  // If no individual clash results populated assigneeMap but we have tests, create default Sin Asignar
  if (assigneeStats.length === 0 && totalClashes > 0) {
    assigneeStats.push({
      name: 'Sin Asignar',
      total: totalClashes,
      newCount: totalNew,
      activeCount: totalActive,
      reviewedCount: totalReviewed,
      approvedCount: totalApproved,
      resolvedCount: totalResolved,
      projectSharePct: 100,
      resolutionPct: Math.round(((totalApproved + totalResolved) / totalClashes) * 100),
    });
  }

  const newPct = totalClashes > 0 ? Number(((totalNew / totalClashes) * 100).toFixed(1)) : 0;
  const activePct = totalClashes > 0 ? Number(((totalActive / totalClashes) * 100).toFixed(1)) : 0;
  const reviewedPct = totalClashes > 0 ? Number(((totalReviewed / totalClashes) * 100).toFixed(1)) : 0;
  const approvedPct = totalClashes > 0 ? Number(((totalApproved / totalClashes) * 100).toFixed(1)) : 0;
  const resolvedPct = totalClashes > 0 ? Number(((totalResolved / totalClashes) * 100).toFixed(1)) : 0;
  const resolutionRate = totalClashes > 0 ? Math.round(((totalApproved + totalResolved) / totalClashes) * 100) : 0;

  return {
    totalTests: tests.length,
    totalClashes,
    totalNew,
    totalActive,
    totalReviewed,
    totalApproved,
    totalResolved,
    newPct,
    activePct,
    reviewedPct,
    approvedPct,
    resolvedPct,
    resolutionRate,
    testStats,
    assigneeStats,
  };
}
