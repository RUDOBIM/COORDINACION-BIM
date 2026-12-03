import { ClashResult, ClashTest } from '../types';

export interface ImageEntry {
  url: string;
  file?: File;
  name: string;
  relativePath?: string;
}

export type ImageMap = Record<string, ImageEntry>;

/**
 * Normalizes a filename or path for fuzzy comparison:
 * strips backslashes, non-alphanumeric characters, and converts to lowercase.
 */
function normalizeKey(str: string): string {
  return str
    .toLowerCase()
    .replace(/\\/g, '/')
    .replace(/[^a-z0-9]/g, '');
}

/**
 * Extracts all integers found in a string (e.g., "cd000014.jpg" -> [14], "Clash_2_v1" -> [2, 1])
 */
function extractNumbers(str: string): number[] {
  const matches = str.match(/\d+/g);
  if (!matches) return [];
  return matches.map((m) => parseInt(m, 10)).filter((n) => !isNaN(n));
}

/**
 * Extracts the primary number from a name/string (e.g. "Conflicto14" -> 14, "cd000003.jpg" -> 3)
 */
function extractPrimaryNumber(str: string): number | null {
  const nums = extractNumbers(str);
  return nums.length > 0 ? nums[0] : null;
}

/**
 * Extracts UUID/GUID from a string if present.
 */
function extractGuid(str: string): string | null {
  const match = str.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i);
  return match ? match[0].toLowerCase() : null;
}

/**
 * Index a collection of uploaded File objects into a high-performance, multi-keyed Image Map.
 * Relates name, guid, and href in multiple representations:
 * - Exact filename (e.g. "cd000001.jpg", "Conflicto 1.png")
 * - Relative folder path (e.g. "HVAC vs Agua Purificada_files/cd000001.jpg")
 * - Decoded / URL encoded path variants
 * - Filename without extension (e.g. "cd000001", "5d5ea477-431f-499c-bd81-5541c99442be")
 * - Normalized alphanumeric key (e.g. "cd000001", "conflicto1")
 * - GUID representations (with and without hyphens/braces)
 * - Sequence and cd numbers (e.g. "num_1", "cd000001.jpg", "cd1.jpg", etc.)
 */
export function buildImageMap(files: FileList | File[]): ImageMap {
  const imageMap: ImageMap = {};
  const imageExtensions = ['.jpg', '.jpeg', '.png', '.webp', '.bmp', '.gif', '.svg'];

  const fileArray = Array.from(files);

  fileArray.forEach((file) => {
    const lowerName = file.name.toLowerCase();
    const isImage =
      file.type.startsWith('image/') ||
      imageExtensions.some((ext) => lowerName.endsWith(ext));

    if (!isImage) return;

    const url = URL.createObjectURL(file);
    const entry: ImageEntry = {
      url,
      file,
      name: file.name,
      relativePath: file.webkitRelativePath || file.name,
    };

    // 1. Exact filename (e.g. "cd000001.jpg")
    imageMap[file.name.toLowerCase()] = entry;

    // 2. Relative folder path if available (e.g. "HVAC vs Agua Purificada_files/cd000001.jpg")
    if (file.webkitRelativePath) {
      const relPath = file.webkitRelativePath.toLowerCase().replace(/\\/g, '/');
      imageMap[relPath] = entry;

      try {
        imageMap[decodeURIComponent(relPath)] = entry;
        imageMap[encodeURIComponent(relPath)] = entry;
      } catch {
        // ignore encoding errors
      }

      imageMap[normalizeKey(relPath)] = entry;

      // Extract filename from relative path
      const baseName = relPath.split('/').pop() || file.name.toLowerCase();
      imageMap[baseName] = entry;
    }

    // 3. Name without extension (e.g. "cd000001", "conflicto2")
    const withoutExt = file.name.replace(/\.[^/.]+$/, '').toLowerCase();
    imageMap[withoutExt] = entry;

    // 4. Normalized alphanumeric keys
    imageMap[normalizeKey(file.name)] = entry;
    imageMap[normalizeKey(withoutExt)] = entry;

    // 5. GUID indexing if file name contains GUID
    const detectedGuid = extractGuid(file.name) || (file.webkitRelativePath ? extractGuid(file.webkitRelativePath) : null);
    if (detectedGuid) {
      imageMap[detectedGuid] = entry;
      imageMap[detectedGuid.replace(/-/g, '')] = entry;
      imageMap[`{${detectedGuid}}`] = entry;
      imageMap[`${detectedGuid}.jpg`] = entry;
      imageMap[`${detectedGuid}.png`] = entry;
    }

    // 6. Numeric and Navisworks cd format indexing
    const nums = extractNumbers(withoutExt);
    nums.forEach((num) => {
      imageMap[`num_${num}`] = entry;
      imageMap[`cd${String(num).padStart(6, '0')}.jpg`] = entry;
      imageMap[`cd${String(num).padStart(6, '0')}.png`] = entry;
      imageMap[`cd${String(num).padStart(6, '0')}`] = entry;
      imageMap[`cd${num}.jpg`] = entry;
      imageMap[`cd${num}`] = entry;
      imageMap[`clash${num}.jpg`] = entry;
      imageMap[`clash_${num}.jpg`] = entry;
      imageMap[`conflicto${num}.jpg`] = entry;
      imageMap[`conflicto_${num}.jpg`] = entry;
      imageMap[`${num}.jpg`] = entry;
      imageMap[`${num}.png`] = entry;
    });
  });

  return imageMap;
}

/**
 * Links a ClashResult with the uploaded image files by fully cross-referencing:
 * 1. `href`: XML explicit image path / filename (e.g. "HVAC vs Agua Purificada_files/cd000001.jpg", "cd000001.jpg")
 * 2. `guid`: Clash global unique ID (e.g. "5d5ea477-431f-499c-bd81-5541c99442be", with/without hyphens, braces)
 * 3. `name`: Clash name (e.g. "Conflicto2", "Clash 2", "Interferencia 14") and extracted numbers.
 * 4. `sequenceIndex`: Correlative index within the test (1-based: cd000001.jpg, cd000002.jpg...).
 * 5. Fallback: Generates an authentic Navisworks Viewpoint Snapshot SVG with 3D model box & HUD metadata.
 */
/**
 * Imágenes únicas del mapa con sus nombres ya normalizados, calculadas una sola vez por mapa.
 * (Antes se recorrían todas las claves del mapa por cada interferencia: con miles de imágenes
 * la página dejaba de responder.)
 */
const entriesCache = new WeakMap<ImageMap, { entry: ImageEntry; lName: string; lPath: string; clean: string }[]>();
function entriesOf(imageMap: ImageMap) {
  let list = entriesCache.get(imageMap);
  if (!list) {
    const seen = new Set<ImageEntry>();
    list = [];
    for (const k in imageMap) {
      const e = imageMap[k];
      if (!e || seen.has(e)) continue;
      seen.add(e);
      const lName = e.name.toLowerCase();
      list.push({ entry: e, lName, lPath: (e.relativePath || '').toLowerCase(), clean: lName.replace(/[^a-z0-9]/g, '') });
    }
    entriesCache.set(imageMap, list);
  }
  return list;
}

export function resolveClashImage(
  clash: ClashResult,
  clashIndexInTest: number,
  imageMap: ImageMap
): ClashResult {
  const allEntries = entriesOf(imageMap);

  // ==========================================
  // RELATION 1: BY `href` (XML image reference)
  // ==========================================
  if (clash.href) {
    const rawHref = clash.href.trim().toLowerCase().replace(/\\/g, '/');
    let decodedHref = rawHref;
    try {
      decodedHref = decodeURIComponent(rawHref);
    } catch {
      // keep raw
    }

    const hrefFileName = rawHref.split('/').pop() || rawHref;
    const decodedFileName = decodedHref.split('/').pop() || decodedHref;
    const hrefWithoutExt = hrefFileName.replace(/\.[^/.]+$/, '');
    const decodedWithoutExt = decodedFileName.replace(/\.[^/.]+$/, '');
    const normHref = normalizeKey(hrefFileName);

    const hrefCandidates = [
      rawHref,
      decodedHref,
      hrefFileName,
      decodedFileName,
      hrefWithoutExt,
      decodedWithoutExt,
      normHref,
      normalizeKey(rawHref),
      normalizeKey(decodedHref),
    ];

    for (const key of hrefCandidates) {
      if (imageMap[key]) {
        return {
          ...clash,
          imageUrl: imageMap[key].url,
          imageName: imageMap[key].name,
          hasCustomImage: true,
        };
      }
    }

    // Check if href contains a GUID
    const hrefGuid = extractGuid(rawHref);
    if (hrefGuid && imageMap[hrefGuid]) {
      return {
        ...clash,
        imageUrl: imageMap[hrefGuid].url,
        imageName: imageMap[hrefGuid].name,
        hasCustomImage: true,
      };
    }

    // Check if href contains a number (e.g., "cd000003.jpg" -> 3)
    const hrefNum = extractPrimaryNumber(hrefWithoutExt);
    if (hrefNum !== null && imageMap[`num_${hrefNum}`]) {
      return {
        ...clash,
        imageUrl: imageMap[`num_${hrefNum}`].url,
        imageName: imageMap[`num_${hrefNum}`].name,
        hasCustomImage: true,
      };
    }
  }

  // ==========================================
  // RELATION 2: BY `guid` (Clash Unique ID)
  // ==========================================
  if (clash.guid) {
    const rawGuid = clash.guid.trim().toLowerCase();
    const cleanGuid = rawGuid.replace(/[{}]/g, '');
    const noHyphenGuid = cleanGuid.replace(/-/g, '');

    const guidCandidates = [
      rawGuid,
      cleanGuid,
      noHyphenGuid,
      `{${cleanGuid}}`,
      `${cleanGuid}.jpg`,
      `${cleanGuid}.png`,
      `${cleanGuid}.jpeg`,
      `${cleanGuid}.webp`,
      `${noHyphenGuid}.jpg`,
      `${noHyphenGuid}.png`,
    ];

    for (const key of guidCandidates) {
      if (imageMap[key]) {
        return {
          ...clash,
          imageUrl: imageMap[key].url,
          imageName: imageMap[key].name,
          hasCustomImage: true,
        };
      }
    }

    // Substring GUID match in all loaded image filenames
    if (cleanGuid.length >= 8) {
      const guidEntry = allEntries.find((e) => e.lName.includes(cleanGuid) || e.lPath.includes(cleanGuid))?.entry;
      if (guidEntry) {
        return {
          ...clash,
          imageUrl: guidEntry.url,
          imageName: guidEntry.name,
          hasCustomImage: true,
        };
      }
    }
  }

  // Check Item 1 and Item 2 GUIDs if present
  if (clash.item1?.guid) {
    const item1Guid = clash.item1.guid.toLowerCase().replace(/[{}]/g, '');
    if (imageMap[item1Guid] || imageMap[`${item1Guid}.jpg`] || imageMap[`${item1Guid}.png`]) {
      const entry = imageMap[item1Guid] || imageMap[`${item1Guid}.jpg`] || imageMap[`${item1Guid}.png`];
      return {
        ...clash,
        imageUrl: entry.url,
        imageName: entry.name,
        hasCustomImage: true,
      };
    }
  }
  if (clash.item2?.guid) {
    const item2Guid = clash.item2.guid.toLowerCase().replace(/[{}]/g, '');
    if (imageMap[item2Guid] || imageMap[`${item2Guid}.jpg`] || imageMap[`${item2Guid}.png`]) {
      const entry = imageMap[item2Guid] || imageMap[`${item2Guid}.jpg`] || imageMap[`${item2Guid}.png`];
      return {
        ...clash,
        imageUrl: entry.url,
        imageName: entry.name,
        hasCustomImage: true,
      };
    }
  }

  // ==========================================
  // RELATION 3: BY `name` (Clash Name & Numbers)
  // ==========================================
  if (clash.name) {
    const rawName = clash.name.trim().toLowerCase();
    const normName = normalizeKey(clash.name);
    const noSpacesName = rawName.replace(/\s+/g, '');

    const nameCandidates = [
      rawName,
      normName,
      noSpacesName,
      `${rawName}.jpg`,
      `${rawName}.png`,
      `${noSpacesName}.jpg`,
      `${noSpacesName}.png`,
      `${normName}.jpg`,
      `${normName}.png`,
    ];

    for (const key of nameCandidates) {
      if (imageMap[key]) {
        return {
          ...clash,
          imageUrl: imageMap[key].url,
          imageName: imageMap[key].name,
          hasCustomImage: true,
        };
      }
    }

    // Number extraction from clash name (e.g. "Conflicto2" -> 2, "Clash 14" -> 14, "CD-000005" -> 5)
    const clashNum = extractPrimaryNumber(clash.name);
    if (clashNum !== null) {
      const numFormats = [
        `num_${clashNum}`,
        `cd${String(clashNum).padStart(6, '0')}.jpg`,
        `cd${String(clashNum).padStart(6, '0')}.png`,
        `cd${String(clashNum).padStart(6, '0')}`,
        `cd${clashNum}.jpg`,
        `cd${clashNum}.png`,
        `cd${clashNum}`,
        `clash${clashNum}.jpg`,
        `clash_${clashNum}.jpg`,
        `conflicto${clashNum}.jpg`,
        `conflicto_${clashNum}.jpg`,
        `${clashNum}.jpg`,
        `${clashNum}.png`,
      ];

      for (const numKey of numFormats) {
        if (imageMap[numKey.toLowerCase()]) {
          return {
            ...clash,
            imageUrl: imageMap[numKey.toLowerCase()].url,
            imageName: imageMap[numKey.toLowerCase()].name,
            hasCustomImage: true,
          };
        }
      }
    }
  }

  // ==========================================
  // RELATION 4: BY TEST CORRELATIVE INDEX
  // ==========================================
  // Navisworks standard sequence: 1st clash in test is cd000001.jpg, 2nd is cd000002.jpg
  const targetIndex = clashIndexInTest + 1;
  const seqFormats = [
    `cd${String(targetIndex).padStart(6, '0')}.jpg`,
    `cd${String(targetIndex).padStart(6, '0')}.png`,
    `cd${String(targetIndex).padStart(6, '0')}`,
    `cd${targetIndex}.jpg`,
    `num_${targetIndex}`,
    `clash${targetIndex}.jpg`,
    `conflicto${targetIndex}.jpg`,
    `${targetIndex}.jpg`,
    `${targetIndex}.png`,
  ];

  for (const seqKey of seqFormats) {
    if (imageMap[seqKey.toLowerCase()]) {
      return {
        ...clash,
        imageUrl: imageMap[seqKey.toLowerCase()].url,
        imageName: imageMap[seqKey.toLowerCase()].name,
        hasCustomImage: true,
      };
    }
  }

  // ==========================================
  // RELATION 5: FUZZY SUBSTRING MATCH
  // ==========================================
  if (clash.name && clash.name.length > 2 && allEntries.length <= 5000) {
    const cleanClashName = clash.name.toLowerCase().replace(/[^a-z0-9]/g, '');
    const match = allEntries.find((e) => e.clean.includes(cleanClashName) || (e.clean.length > 0 && cleanClashName.includes(e.clean)))?.entry;
    if (match) {
      return {
        ...clash,
        imageUrl: match.url,
        imageName: match.name,
        hasCustomImage: true,
      };
    }
  }

  // ==========================================
  // RELATION 6: SYNTHETIC AUTODESK NAVISWORKS VIEWPOINT SNAPSHOT
  // ==========================================
  const syntheticUrl = generateClashSnapshotSvg(clash, targetIndex);
  const syntheticName = clash.href
    ? clash.href.split('/').pop() || `cd${String(targetIndex).padStart(6, '0')}.jpg`
    : `cd${String(targetIndex).padStart(6, '0')}.jpg`;

  return {
    ...clash,
    imageUrl: syntheticUrl,
    imageName: syntheticName,
    hasCustomImage: false,
  };
}

/**
 * Generates an authentic Autodesk Navisworks Viewpoint Clash Snapshot (SVG Data URI).
 * Shows Item 1 (Red solid), Item 2 (Green solid), 3D Wireframe room box,
 * crosshair center, grid tag, and Navisworks HUD metadata.
 */
export function generateClashSnapshotSvg(clash: ClashResult, seqIndex: number = 1): string {
  const statusColors: Record<string, string> = {
    new: '#ef4444',
    active: '#0ea5e9',
    reviewed: '#f97316',
    approved: '#16a34a',
    resolved: '#64748b',
  };
  const statusColor = statusColors[clash.status] || '#ef4444';

  const item1Name = clash.item1?.itemName || 'Item 1 (Structural / Arch)';
  const item2Name = clash.item2?.itemName || 'Item 2 (MEP / Piping / HVAC)';
  const distanceStr = clash.distance !== undefined ? `${clash.distance.toFixed(3)}m` : '0.000m';
  const gridLoc = clash.gridLocation || 'Grid Location 3d-Dd';
  const clashPoint = clash.clashPoint || { x: 17.153, y: -25.879, z: 3.681 };
  const clashGuidShort = clash.guid ? clash.guid.substring(0, 18) + '...' : 'N/A';

  const svg = `
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500" width="800" height="500" style="background:#131826; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;">
  <defs>
    <linearGradient id="bgGrad" x1="0%" y1="0%" x2="0%" y2="100%">
      <stop offset="0%" stop-color="#1e293b"/>
      <stop offset="50%" stop-color="#0f172a"/>
      <stop offset="100%" stop-color="#090d16"/>
    </linearGradient>

    <!-- Item 1 (Red Duct/Wall) Gradients -->
    <linearGradient id="redTop" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#f87171"/>
      <stop offset="100%" stop-color="#dc2626"/>
    </linearGradient>
    <linearGradient id="redFront" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#ef4444"/>
      <stop offset="100%" stop-color="#b91c1c"/>
    </linearGradient>
    <linearGradient id="redSide" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#b91c1c"/>
      <stop offset="100%" stop-color="#7f1d1d"/>
    </linearGradient>

    <!-- Item 2 (Green / Teal MEP Pipe/Duct) Gradients -->
    <linearGradient id="greenTop" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#34d399"/>
      <stop offset="100%" stop-color="#059669"/>
    </linearGradient>
    <linearGradient id="greenFront" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#10b981"/>
      <stop offset="100%" stop-color="#047857"/>
    </linearGradient>
    <linearGradient id="greenSide" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#047857"/>
      <stop offset="100%" stop-color="#064e3b"/>
    </linearGradient>

    <!-- Clash Interference Pulse Glow -->
    <radialGradient id="clashGlow" cx="50%" cy="50%" r="50%">
      <stop offset="0%" stop-color="#fbbf24" stop-opacity="0.9"/>
      <stop offset="40%" stop-color="#f59e0b" stop-opacity="0.5"/>
      <stop offset="100%" stop-color="#f59e0b" stop-opacity="0"/>
    </radialGradient>
  </defs>

  <!-- Background -->
  <rect width="800" height="500" fill="url(#bgGrad)"/>

  <!-- 3D Perspective Grid / Navisworks Floor Plane -->
  <g stroke="rgba(148, 163, 184, 0.15)" stroke-width="1">
    <line x1="80" y1="410" x2="720" y2="410" />
    <line x1="140" y1="360" x2="660" y2="360" />
    <line x1="190" y1="320" x2="610" y2="320" />
    <line x1="230" y1="290" x2="570" y2="290" />

    <line x1="80" y1="410" x2="280" y2="270" />
    <line x1="240" y1="410" x2="340" y2="270" />
    <line x1="400" y1="410" x2="400" y2="270" />
    <line x1="560" y1="410" x2="460" y2="270" />
    <line x1="720" y1="410" x2="520" y2="270" />
  </g>

  <!-- Wireframe Bounding Box (Context Room) -->
  <g stroke="rgba(56, 189, 248, 0.25)" stroke-dasharray="4,4" fill="none" stroke-width="1.2">
    <polygon points="120,400 680,400 560,280 240,280" />
    <polygon points="120,200 680,200 560,80 240,80" />
    <line x1="120" y1="400" x2="120" y2="200" />
    <line x1="680" y1="400" x2="680" y2="200" />
    <line x1="560" y1="280" x2="560" y2="80" />
    <line x1="240" y1="280" x2="240" y2="80" />
  </g>

  <!-- ITEM 1: Red Vertical Architectural Wall / Main Duct (Passing vertically) -->
  <g>
    <!-- Back face / Side -->
    <polygon points="350,110 410,75 410,345 350,380" fill="url(#redSide)" stroke="#991b1b" stroke-width="1"/>
    <!-- Top Face -->
    <polygon points="350,110 410,75 470,110 410,145" fill="url(#redTop)" stroke="#ef4444" stroke-width="1.2"/>
    <!-- Front Face -->
    <polygon points="350,110 410,145 410,415 350,380" fill="url(#redFront)" stroke="#b91c1c" stroke-width="1"/>
    <!-- Right Front Face -->
    <polygon points="410,145 470,110 470,380 410,415" fill="url(#redSide)" stroke="#991b1b" stroke-width="1"/>
  </g>

  <!-- ITEM 2: Green Horizontal MEP Duct / Steel Pipe (Intersecting through Item 1) -->
  <g>
    <!-- Left Section (Before Collision) -->
    <polygon points="160,270 370,270 370,330 160,330" fill="url(#greenFront)" stroke="#047857" stroke-width="1"/>
    <polygon points="160,270 210,230 420,230 370,270" fill="url(#greenTop)" stroke="#10b981" stroke-width="1.2"/>
    <polygon points="160,270 210,230 210,290 160,330" fill="url(#greenSide)" stroke="#064e3b" stroke-width="1"/>

    <!-- Right Section (Penetrating Through) -->
    <polygon points="430,270 640,270 640,330 430,330" fill="url(#greenFront)" stroke="#047857" stroke-width="1"/>
    <polygon points="430,270 480,230 690,230 640,270" fill="url(#greenTop)" stroke="#10b981" stroke-width="1.2"/>
    <polygon points="640,270 690,230 690,290 640,330" fill="url(#greenSide)" stroke="#064e3b" stroke-width="1"/>
  </g>

  <!-- Collision Intersection Zone & Highlight Box -->
  <g>
    <!-- Glowing pulse aura at clash intersection -->
    <ellipse cx="400" cy="270" rx="65" ry="45" fill="url(#clashGlow)" />
    
    <!-- Clash Volume Bounding Wireframe (Yellow Diamond / Box) -->
    <polygon points="360,240 440,240 455,295 375,295" fill="rgba(234, 179, 8, 0.25)" stroke="#fbbf24" stroke-width="2" stroke-dasharray="3,2"/>
    <polygon points="360,240 375,220 455,220 440,240" fill="rgba(234, 179, 8, 0.35)" stroke="#fbbf24" stroke-width="1.5"/>

    <!-- Reticle Crosshair at collision centroid -->
    <circle cx="400" cy="265" r="14" fill="none" stroke="#ef4444" stroke-width="2.5" />
    <circle cx="400" cy="265" r="4" fill="#ef4444" />
    <line x1="380" y1="265" x2="420" y2="265" stroke="#ef4444" stroke-width="2" />
    <line x1="400" y1="245" x2="400" y2="285" stroke="#ef4444" stroke-width="2" />
  </g>

  <!-- Dimension line showing clash penetration distance -->
  <g stroke="#fbbf24" stroke-width="1.5">
    <line x1="455" y1="270" x2="520" y2="270" stroke-dasharray="2,2"/>
    <line x1="510" y1="250" x2="510" y2="290" />
    <polygon points="510,250 507,258 513,258" fill="#fbbf24"/>
    <polygon points="510,290 507,282 513,282" fill="#fbbf24"/>
    <text x="525" y="274" fill="#fef08a" font-size="12" font-weight="bold" font-family="monospace">d = ${distanceStr}</text>
  </g>

  <!-- HUD Overlay - Top Bar (Navisworks Viewpoint Header) -->
  <rect x="15" y="15" width="770" height="42" rx="6" fill="rgba(15, 23, 42, 0.85)" stroke="rgba(51, 65, 85, 0.8)" stroke-width="1"/>
  
  <!-- Status Badge Pill -->
  <rect x="25" y="23" width="80" height="24" rx="4" fill="${statusColor}"/>
  <text x="65" y="39" fill="#ffffff" font-size="11" font-weight="bold" text-anchor="middle" letter-spacing="0.5">${clash.status.toUpperCase()}</text>

  <!-- Clash Title & Test -->
  <text x="118" y="38" fill="#ffffff" font-size="14" font-weight="bold">${escapeXml(clash.name)}</text>
  <text x="230" y="38" fill="#94a3b8" font-size="12">| ${escapeXml(clash.testName || 'Test')}</text>
  <text x="380" y="38" fill="#64748b" font-size="11" font-family="monospace">GUID: ${escapeXml(clashGuidShort)}</text>

  <!-- Viewpoint Index / Filename -->
  <text x="770" y="38" fill="#38bdf8" font-size="12" font-family="monospace" font-weight="600" text-anchor="end">cd${String(seqIndex).padStart(6, '0')}.jpg</text>

  <!-- Item 1 & Item 2 Info Tags -->
  <!-- Tag 1 (Red - Left) -->
  <g transform="translate(25, 75)">
    <rect width="210" height="52" rx="5" fill="rgba(30, 41, 59, 0.9)" stroke="#ef4444" stroke-width="1.5"/>
    <circle cx="16" cy="18" r="5" fill="#ef4444"/>
    <text x="28" y="22" fill="#fca5a5" font-size="11" font-weight="bold">ITEM 1 (STRUCTURAL)</text>
    <text x="16" y="40" fill="#ffffff" font-size="11" font-weight="500">${escapeXml(item1Name.length > 25 ? item1Name.substring(0, 23) + '...' : item1Name)}</text>
  </g>

  <!-- Tag 2 (Green - Right) -->
  <g transform="translate(565, 75)">
    <rect width="210" height="52" rx="5" fill="rgba(30, 41, 59, 0.9)" stroke="#10b981" stroke-width="1.5"/>
    <circle cx="16" cy="18" r="5" fill="#10b981"/>
    <text x="28" y="22" fill="#6ee7b7" font-size="11" font-weight="bold">ITEM 2 (MEP / PIPING)</text>
    <text x="16" y="40" fill="#ffffff" font-size="11" font-weight="500">${escapeXml(item2Name.length > 25 ? item2Name.substring(0, 23) + '...' : item2Name)}</text>
  </g>

  <!-- Bottom HUD Metadata Overlay -->
  <rect x="15" y="445" width="770" height="40" rx="6" fill="rgba(15, 23, 42, 0.88)" stroke="rgba(51, 65, 85, 0.8)" stroke-width="1"/>
  
  <text x="30" y="470" fill="#94a3b8" font-size="11">Grid: <tspan fill="#ffffff" font-weight="600">${escapeXml(gridLoc)}</tspan></text>
  <text x="260" y="470" fill="#94a3b8" font-size="11">Coord Pos: <tspan fill="#38bdf8" font-family="monospace">X:${clashPoint.x.toFixed(2)} Y:${clashPoint.y.toFixed(2)} Z:${clashPoint.z.toFixed(2)}</tspan></text>
  <text x="765" y="470" fill="#a855f7" font-size="11" font-family="monospace" text-anchor="end">Autodesk Navisworks Viewpoint</text>
</svg>
  `.trim();

  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

function escapeXml(unsafe: string | number | null | undefined): string {
  if (unsafe === undefined || unsafe === null) return '';
  return String(unsafe)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Applies an ImageMap to a collection of ClashTests, resolving images for every clash result.
 */
export function applyImagesToTests(testsList: ClashTest[], currentImageMap: ImageMap): ClashTest[] {
  return testsList.map((t) => ({
    ...t,
    results: t.results.map((r, idx) => resolveClashImage(r, idx, currentImageMap)),
  }));
}

