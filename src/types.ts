export type ClashStatus = 'new' | 'active' | 'reviewed' | 'approved' | 'resolved';

export interface ClashPoint {
  x: number;
  y: number;
  z: number;
}

export interface HierarchyNode {
  name: string;
  value?: string;
  children?: HierarchyNode[];
}

export interface QuickProperty {
  name: string;
  value: string;
}

export interface ClashItem {
  id: string; // GUID or Element ID
  guid?: string;
  elementId?: string;
  layer?: string;
  itemName?: string;
  itemType?: string;
  path: string[];
  properties: QuickProperty[];
  discipline?: string;
  material?: string;
  category?: string;
}

export interface ClashComment {
  id: string;
  author: string;
  date: string;
  body: string;
  statusChange?: ClashStatus;
}

export interface ClashResult {
  id: string;
  guid: string;
  name: string;
  status: ClashStatus;
  distance: number;
  foundDate: string;
  createdDate?: string;
  approvedBy?: string;
  approvedDate?: string;
  assignedTo?: string;
  resolvedBy?: string;
  resolvedDate?: string;
  priority?: number;
  description?: string;
  gridLocation?: string;
  clashPoint?: ClashPoint;
  href?: string;
  imageUrl?: string;
  imageName?: string;
  hasCustomImage?: boolean;
  clashGroup?: string;
  testName: string;
  item1: ClashItem;
  item2: ClashItem;
  comments: ClashComment[];
  rawXml?: string;
}

export interface ClashTestSummary {
  name: string;
  total: number;
  newCount: number;
  activeCount: number;
  reviewedCount: number;
  approvedCount: number;
  resolvedCount: number;
  tolerance?: number;
  testType?: string;
  status?: string;
  units?: string;
}

export interface ClashTest {
  name: string;
  units: string;
  testType: string;
  status?: string;
  tolerance?: number;
  summary: ClashTestSummary;
  results: ClashResult[];
}

export interface FilterState {
  testName: string;
  clashGroup: string;
  clashName: string;
  clashStatus: string;
  assignedTo: string;
  approvedBy: string;
  searchQuery: string;
}

declare global {
  interface Window {
    __ifcViewerControls?: {
      loadFiles: (fileList: File[] | FileList) => Promise<void>;
      highlightClash: (item1?: string | ClashItem, item2?: string | ClashItem) => Promise<boolean | undefined>;
      focusBeacon?: (clash: ClashResult | null | undefined, animate?: boolean) => void;
      isolateSelection: () => void;
      showAll: () => void;
      setOpacity: (value: number) => void;
    };
  }
}
