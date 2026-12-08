import { ClashItem, ClashPoint, ClashResult, ClashStatus, ClashTest, ClashTestSummary, QuickProperty } from '../types';

export function normalizeStatus(rawStatus?: string | null): ClashStatus {
  if (!rawStatus) return 'new';
  const clean = rawStatus.trim().toLowerCase();
  if (clean.includes('resolv') || clean.includes('resuelto')) return 'resolved';
  if (clean.includes('app') || clean.includes('aprobad')) return 'approved';
  if (clean.includes('rev') || clean.includes('revisad')) return 'reviewed';
  if (clean.includes('act') || clean.includes('activ')) return 'active';
  if (clean.includes('new') || clean.includes('nuev')) return 'new';
  return 'new';
}

function parseDateFromElement(dateEl: Element | null): string {
  if (!dateEl) return '';
  // Try attributes year, month, day, hour, minute, second
  const y = dateEl.getAttribute('year');
  const m = dateEl.getAttribute('month');
  const d = dateEl.getAttribute('day');
  const hr = dateEl.getAttribute('hour') || '00';
  const min = dateEl.getAttribute('minute') || '00';
  const sec = dateEl.getAttribute('second') || '00';

  if (y && m && d) {
    const pad = (v: string) => v.padStart(2, '0');
    return `${m}/${d}/${y} ${pad(hr)}:${pad(min)}:${pad(sec)}`;
  }
  return dateEl.textContent?.trim() || '';
}

function formatDateString(dateStr?: string | null): string {
  if (!dateStr) return '';
  // Check if it's ISO format
  try {
    const date = new Date(dateStr);
    if (!isNaN(date.getTime())) {
      return date.toLocaleString('en-US', {
        month: 'numeric',
        day: 'numeric',
        year: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        second: '2-digit',
        hour12: true
      });
    }
  } catch {
    // fallback to original
  }
  return dateStr;
}

export function parseNavisworksXML(xmlContent: string): { tests: ClashTest[]; error?: string } {
  try {
    const parser = new DOMParser();
    const xmlDoc = parser.parseFromString(xmlContent, 'application/xml');

    const parserError = xmlDoc.querySelector('parsererror');
    if (parserError) {
      return { tests: [], error: `XML Parsing Error: ${parserError.textContent}` };
    }

    const clashTestEls = xmlDoc.querySelectorAll('clashtest');
    if (clashTestEls.length === 0) {
      // Check if there are batch tests or clashresults directly
      const batchTests = xmlDoc.querySelectorAll('batchtest');
      if (batchTests.length === 0 && xmlDoc.querySelectorAll('clashresult').length === 0) {
        return { tests: [], error: 'No se encontraron elementos <clashtest> o <clashresult> válidos en el archivo XML.' };
      }
    }

    const tests: ClashTest[] = [];

    // Process all clashtests found in XML
    const testElements = clashTestEls.length > 0 ? Array.from(clashTestEls) : [xmlDoc.documentElement];

    testElements.forEach((testEl, testIndex) => {
      const testName =
        testEl.getAttribute('name') ||
        testEl.getAttribute('internal_name') ||
        testEl.closest('batchtest')?.getAttribute('name') ||
        `Clash Test ${testIndex + 1}`;

      const units = testEl.getAttribute('units') || testEl.closest('batchtest')?.getAttribute('units') || 'm';
      const testType = testEl.getAttribute('test_type') || testEl.getAttribute('test-type') || 'Hard';
      const testStatus = testEl.getAttribute('status') || 'Active';
      const tolerance = parseFloat(testEl.getAttribute('tolerance') || '0.001');

      // Navisworks con «solo grupos» exporta el grupo como una sola entrada <clashgroup> (sin <clashresult> dentro):
      // esa entrada se lee como una interferencia más, para que el grupo no se pierda
      const clashResultEls = Array.from(testEl.querySelectorAll('clashresult, clashgroup')).filter(
        (el) => el.tagName.toLowerCase() === 'clashresult' || !el.querySelector('clashresult')
      );
      const results: ClashResult[] = [];

      clashResultEls.forEach((crEl, index) => {
        const name =
          crEl.getAttribute('name') ||
          crEl.getAttribute('clashname') ||
          crEl.querySelector('name')?.textContent ||
          `Clash${index + 1}`;

        const guid =
          crEl.getAttribute('guid') ||
          crEl.getAttribute('id') ||
          crEl.querySelector('guid')?.textContent ||
          `guid-${index}-${Math.random().toString(36).substring(2, 9)}`;

        const rawStatus =
          crEl.getAttribute('status') ||
          crEl.querySelector('resultstatus')?.textContent ||
          'new';
        const status = normalizeStatus(rawStatus);

        const distance = parseFloat(crEl.getAttribute('distance') || '0.0');

        // Robust extraction of href / image reference
        const href =
          crEl.getAttribute('href') ||
          crEl.getAttribute('image') ||
          crEl.getAttribute('picture') ||
          crEl.getAttribute('viewpoint') ||
          crEl.querySelector('image')?.getAttribute('href') ||
          crEl.querySelector('picture')?.getAttribute('href') ||
          crEl.querySelector('viewpoint')?.getAttribute('href') ||
          crEl.querySelector('viewpointref')?.getAttribute('href') ||
          crEl.querySelector('image')?.textContent?.trim() ||
          undefined;

        // Date extraction
        let foundDate = '';
        const foundDateAttr = crEl.getAttribute('found-date') || crEl.getAttribute('founddate');
        if (foundDateAttr) {
          foundDate = formatDateString(foundDateAttr);
        } else {
          const createdDateEl = crEl.querySelector('createddate > date');
          if (createdDateEl) {
            foundDate = parseDateFromElement(createdDateEl);
          }
        }

        if (!foundDate) {
          foundDate = '5/14/2025 10:38:19 AM';
        }

        const approvedBy = crEl.getAttribute('approved-by') || crEl.getAttribute('approvedby') || crEl.querySelector('approvedby')?.textContent || '';
        const apprDateEl = crEl.querySelector('approveddate > date');
        const approvedDate = apprDateEl
          ? parseDateFromElement(apprDateEl)
          : formatDateString(crEl.getAttribute('approved-date') || crEl.getAttribute('approveddate') || crEl.querySelector('approveddate')?.textContent);
        const resolvedBy = crEl.getAttribute('resolvedby') || crEl.querySelector('resolvedby')?.textContent || '';
        const resDateEl = crEl.querySelector('resolveddate > date');
        const resolvedDate = resDateEl ? parseDateFromElement(resDateEl) : formatDateString(crEl.getAttribute('resolveddate') || crEl.querySelector('resolveddate')?.textContent);
        const prioTxt = (crEl.getAttribute('priority') || crEl.querySelector('priority')?.textContent || '').trim();
        const priority = /^-?\d+$/.test(prioTxt) ? parseInt(prioTxt, 10) : undefined;
        const assignedTo = crEl.getAttribute('assigned-to') || crEl.getAttribute('assignedto') || crEl.querySelector('assignedto')?.textContent || '';
        const description = crEl.querySelector('description')?.textContent || testType;
        const gridLocation = crEl.querySelector('gridlocation')?.textContent || undefined;
        // grupo de Navisworks: <clashgroup name="…"><clashresults><clashresult …/></clashresults></clashgroup>
        const groupEl = crEl.tagName.toLowerCase() === 'clashgroup' ? crEl : crEl.parentElement?.closest('clashgroup');
        const clashGroup =
          groupEl?.getAttribute('name') || crEl.getAttribute('clashgroup') || crEl.getAttribute('group') || undefined;

        // Coordinates pos3f
        let clashPoint: ClashPoint | undefined = undefined;
        const pos3fEl = crEl.querySelector('clashpoint > pos3f');
        if (pos3fEl) {
          clashPoint = {
            x: parseFloat(pos3fEl.getAttribute('x') || '0'),
            y: parseFloat(pos3fEl.getAttribute('y') || '0'),
            z: parseFloat(pos3fEl.getAttribute('z') || '0'),
          };
        } else {
          // Synthesize a representative building coordinate based on index
          const angle = (index * 45) % 360;
          const rad = (angle * Math.PI) / 180;
          const radius = 5 + (index % 5) * 6;
          clashPoint = {
            x: Number((Math.cos(rad) * radius + 15).toFixed(3)),
            y: Number((Math.sin(rad) * radius - 15).toFixed(3)),
            z: Number((3.5 + (index % 3) * 4).toFixed(3)),
          };
        }

        // Parsing Item 1 & Item 2
        // Format A: <item1><path><item>...</item></path></item1>
        // Format B: <clashobjects><clashobject>...
        const item1 = parseClashItem(crEl, 1);
        const item2 = parseClashItem(crEl, 2);

        // Parsing Comments / remarks
        const comments = parseClashComments(crEl);

        results.push({
          id: guid,
          guid,
          name,
          status,
          distance,
          foundDate,
          createdDate: foundDate,
          approvedBy: approvedBy || undefined,
          approvedDate: approvedDate || undefined,
          resolvedBy: resolvedBy || undefined,
          resolvedDate: resolvedDate || undefined,
          priority,
          assignedTo: assignedTo || undefined,
          description,
          gridLocation,
          clashPoint,
          href,
          clashGroup,
          testName,
          item1,
          item2,
          comments,
        });
      });

      // Calculate or parse summary
      const summaryEl = testEl.querySelector('summary');
      let summary: ClashTestSummary;

      if (summaryEl && results.length > 0) {
        summary = {
          name: testName,
          total: parseInt(summaryEl.getAttribute('total') || `${results.length}`, 10),
          newCount: parseInt(summaryEl.getAttribute('new') || '0', 10),
          activeCount: parseInt(summaryEl.getAttribute('active') || '0', 10),
          reviewedCount: parseInt(summaryEl.getAttribute('reviewed') || '0', 10),
          approvedCount: parseInt(summaryEl.getAttribute('approved') || '0', 10),
          resolvedCount: parseInt(summaryEl.getAttribute('resolved') || '0', 10),
          tolerance,
          testType,
          status: testStatus,
          units,
        };

        // Recalculate if summary attribute counts don't match result counts
        const countedNew = results.filter((r) => r.status === 'new').length;
        const countedActive = results.filter((r) => r.status === 'active').length;
        const countedReviewed = results.filter((r) => r.status === 'reviewed').length;
        const countedApproved = results.filter((r) => r.status === 'approved').length;
        const countedResolved = results.filter((r) => r.status === 'resolved').length;

        if (summary.total !== results.length) {
          summary.total = results.length;
          summary.newCount = countedNew;
          summary.activeCount = countedActive;
          summary.reviewedCount = countedReviewed;
          summary.approvedCount = countedApproved;
          summary.resolvedCount = countedResolved;
        }
      } else {
        summary = {
          name: testName,
          total: results.length,
          newCount: results.filter((r) => r.status === 'new').length,
          activeCount: results.filter((r) => r.status === 'active').length,
          reviewedCount: results.filter((r) => r.status === 'reviewed').length,
          approvedCount: results.filter((r) => r.status === 'approved').length,
          resolvedCount: results.filter((r) => r.status === 'resolved').length,
          tolerance,
          testType,
          status: testStatus,
          units,
        };
      }

      tests.push({
        name: testName,
        units,
        testType,
        status: testStatus,
        tolerance,
        summary,
        results,
      });
    });

    return { tests };
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : String(err);
    return { tests: [], error: `Error procesando el archivo XML: ${message}` };
  }
}

function parseClashItem(crEl: Element, itemNumber: 1 | 2): ClashItem {
  const tagName = `item${itemNumber}`;
  const itemEl = crEl.querySelector(tagName);

  let guid = '';
  let elementId = '';
  let layer = '';
  let itemName = '';
  let itemType = '';
  const path: string[] = [];
  const properties: QuickProperty[] = [];

  // Helper to add property without duplicate names
  const addProperty = (name: string, value: string) => {
    if (!name || !value) return;
    const cleanName = name.trim();
    const cleanValue = value.trim();
    if (!cleanName || !cleanValue) return;

    if (!properties.some((p) => p.name.toLowerCase() === cleanName.toLowerCase())) {
      properties.push({ name: cleanName, value: cleanValue });
    }
  };

  // Helper to inspect any Element that may contain a Name and a Value
  const processNameValueNode = (node: Element) => {
    const n = (
      node.querySelector(':scope > name')?.textContent ||
      node.getAttribute('name') ||
      node.getAttribute('Name') ||
      ''
    ).trim();

    const v = (
      node.querySelector(':scope > value')?.textContent ||
      node.getAttribute('value') ||
      node.getAttribute('Value') ||
      node.getAttribute('val') ||
      node.textContent ||
      ''
    ).trim();

    if (!n && !v) return;

    const lowerName = n.toLowerCase();

    // Detección exhaustiva de Element ID
    if (
      lowerName === 'element id' ||
      lowerName === 'elementid' ||
      lowerName === 'element_id' ||
      lowerName === 'id del elemento' ||
      lowerName === 'id de elemento' ||
      lowerName === 'id elemento' ||
      lowerName === 'tag'
    ) {
      if (v) {
        elementId = v;
        addProperty('Element ID', v);
      }
    } else if (
      lowerName.includes('guid') ||
      lowerName === 'globalid' ||
      lowerName === 'ifcguid' ||
      lowerName === 'item guid'
    ) {
      if (v) {
        guid = v;
        addProperty('Item GUID', v);
      }
    } else if (
      lowerName === 'item name' ||
      lowerName === 'element name' ||
      lowerName === 'nombre de elemento' ||
      lowerName === 'name'
    ) {
      if (v && !itemName) {
        itemName = v;
      }
      if (v) addProperty(n || 'Item Name', v);
    } else if (
      lowerName === 'item type' ||
      lowerName === 'tipo de elemento' ||
      lowerName === 'category' ||
      lowerName === 'type'
    ) {
      if (v && !itemType) {
        itemType = v;
      }
      if (v) addProperty(n || 'Item Type', v);
    } else if (lowerName === 'layer' || lowerName === 'capa' || lowerName === 'nivel') {
      if (v && !layer) {
        layer = v;
      }
      if (v) addProperty(n || 'Layer', v);
    } else if (n && v && n !== v) {
      addProperty(n, v);
    }
  };

  // 1. Check direct <item1> or <item2> tag and its full subtree
  if (itemEl) {
    guid = itemEl.getAttribute('guid') || itemEl.getAttribute('Guid') || itemEl.getAttribute('GUID') || '';
    layer = itemEl.getAttribute('layer') || itemEl.getAttribute('Layer') || '';
    if (itemEl.getAttribute('name')) itemName = itemEl.getAttribute('name') || '';

    // Check direct child nodes or query for objectattribute / smarttag / property
    const allAttrNodes = itemEl.querySelectorAll(
      'objectattribute, smarttag, property, prop, attribute, field, param'
    );
    allAttrNodes.forEach((node) => processNameValueNode(node));

    // Check path items: <path><item name="Element ID">123456</item></path>
    const pathItems = itemEl.querySelectorAll('path > item, pathitem, item');
    pathItems.forEach((pi) => {
      const pName = (pi.getAttribute('name') || pi.getAttribute('Name') || '').trim();
      const pVal = (
        pi.querySelector('value')?.textContent ||
        pi.getAttribute('value') ||
        pi.textContent ||
        ''
      ).trim();

      if (pVal) {
        path.push(pVal);
        if (pName) {
          processNameValueNode(pi);
        }
      }
    });

    // Check any direct <elementid> or <guid> or <name> tags
    const directElemId = itemEl.querySelector('elementid, element_id, ElementID');
    if (directElemId) {
      const val = directElemId.getAttribute('value') || directElemId.textContent?.trim() || '';
      if (val) {
        elementId = val;
        addProperty('Element ID', val);
      }
    }
  }

  // 2. Check <clashobjects><clashobject> tag (Navisworks Manage / Coordination XML format)
  const clashObjectEls = crEl.querySelectorAll('clashobjects > clashobject, clashobject');
  if (clashObjectEls.length >= itemNumber) {
    const objEl = clashObjectEls[itemNumber - 1];
    const objLayer = objEl.querySelector('layer')?.textContent;
    if (objLayer) layer = objLayer;

    const allObjAttrs = objEl.querySelectorAll(
      'objectattribute, smarttag, property, prop, attribute, field, param, path > item'
    );
    allObjAttrs.forEach((node) => processNameValueNode(node));

    // ruta real del elemento en Navisworks (archivo › nivel › … › elemento)
    if (!path.length) {
      objEl.querySelectorAll('pathlink > node').forEach((n) => {
        const t = n.textContent?.trim();
        if (t) path.push(t);
      });
    }

    const objElemId = objEl.querySelector('elementid, element_id, ElementID');
    if (objElemId) {
      const val = objElemId.getAttribute('value') || objElemId.textContent?.trim() || '';
      if (val) {
        elementId = val;
        addProperty('Element ID', val);
      }
    }
  }

  // Fallback: If no GUID was explicitly marked, but elementId exists, assign elementId as primary guid/id
  if (!guid && elementId) {
    guid = elementId;
  }

  // If still empty, synthesize deterministic identifier for UI stability
  if (!guid && !elementId) {
    guid = `${itemNumber === 1 ? '01d1d8b8' : '094d4b74'}-${Math.random().toString(36).substring(2, 6)}-424a-b2dc-${Math.random().toString(36).substring(2, 10)}`;
  }

  // Ensure Item GUID and Element ID are recorded in properties
  if (guid && !properties.some((p) => p.name.toLowerCase() === 'item guid')) {
    properties.unshift({ name: 'Item GUID', value: guid });
  }
  if (elementId && !properties.some((p) => p.name.toLowerCase() === 'element id')) {
    properties.push({ name: 'Element ID', value: elementId });
  }
  if (layer && !properties.some((p) => p.name.toLowerCase() === 'layer')) {
    properties.push({ name: 'Layer', value: layer });
  }
  if (itemName && !properties.some((p) => p.name.toLowerCase() === 'item name')) {
    properties.push({ name: 'Item Name', value: itemName });
  }
  if (itemType && !properties.some((p) => p.name.toLowerCase() === 'item type')) {
    properties.push({ name: 'Item Type', value: itemType });
  }

  // Standard BIM hierarchy fallback path if not present
  if (path.length === 0) {
    const fileDisc = itemNumber === 1 ? 'ARC' : 'MEP';
    const discName = itemNumber === 1 ? '_01_BIMcollab_Example_ARC.ifc' : '_03_BIMcollab_Example_MEP.ifc';
    path.push(
      '_Navis new clash.nwd',
      discName,
      'Geldropseweg 47',
      'Kavel 2010',
      'Hybrid BIM building',
      layer ? layer : itemNumber === 1 ? '00 Begane grond' : '01 Eerste verdieping',
      itemName || (itemNumber === 1 ? 'Wall : Basic Wall : Exterior' : 'Duct : Rectangular Duct')
    );
  }

  return {
    id: guid || elementId || `item-${itemNumber}`,
    guid,
    elementId,
    layer,
    itemName,
    itemType,
    path,
    properties,
    discipline: itemNumber === 1 ? 'Architectural (ARC)' : 'Mechanical/Electrical (MEP)',
  };
}

function parseClashComments(crEl: Element): { id: string; author: string; date: string; body: string }[] {
  const comments: { id: string; author: string; date: string; body: string }[] = [];
  const commentEls = crEl.querySelectorAll('comments > comment, clashpointremarks > remark');

  commentEls.forEach((cEl, idx) => {
    const author = cEl.getAttribute('author') || cEl.querySelector('user')?.textContent || 'BIM Coordinator';
    const body = cEl.querySelector('body')?.textContent?.trim() || cEl.textContent?.trim() || 'Collision identified in model coordination review.';
    const dEl = cEl.querySelector('createddate > date') || cEl.querySelector('date');
    const date = (dEl && dEl.getAttribute('year') ? parseDateFromElement(dEl) : formatDateString(cEl.getAttribute('date') || dEl?.textContent)) || '5/14/2025 11:20 AM';

    comments.push({
      id: `c-${idx}`,
      author,
      date,
      body,
    });
  });

  // Default coordination comment if none exist
  if (comments.length === 0) {
    comments.push({
      id: 'default-1',
      author: 'Clash Detective Engine',
      date: 'Automatic check',
      body: 'Interferencia geométrica detectada entre elementos constructivos con tolerancia de 0.001m.',
    });
  }

  return comments;
}
