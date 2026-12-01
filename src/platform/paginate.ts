/**
 * Pagina un documento de reporte ya renderizado (oculto) en hojas del tamaño de papel elegido.
 * - Cada hoja: encabezado (el del documento) + cuerpo + pie con «Página X de N».
 * - Los bloques que no caben pasan a la hoja siguiente; las tablas largas se parten por filas
 *   repitiendo su encabezado; los contenedores apilados se reparten por hijos.
 */
export interface PaginateOpts {
  pageW: number; // px
  pageH: number; // px
  margin: number; // px
  footerLeft: string;
  narrow: boolean; // forzar una columna (hojas angostas)
}

const GAP = 16;
const FOOT_H = 28;

const NARROW_CSS =
  '.rp-narrow .md\\:grid-cols-12{grid-template-columns:minmax(0,1fr)!important}.rp-narrow [class*="md:col-span"]{grid-column:auto!important}';

export function paginate(src: HTMLElement, out: HTMLElement, o: PaginateOpts): number {
  const root = src.querySelector('[data-report-page]') as HTMLElement | null;
  out.innerHTML = '';
  if (!root) return 0;
  const kids = [...root.children] as HTMLElement[];
  if (kids.length < 2) return 0;
  const header = kids[0];
  const blocks = kids.slice(1, -1); // sin encabezado ni pie del documento
  const contentW = o.pageW - 2 * o.margin;

  // caja de medición con el mismo ancho del cuerpo de la hoja
  const meas = document.createElement('div');
  meas.className = o.narrow ? 'rp-narrow' : '';
  meas.style.cssText = `position:absolute;left:-100000px;top:0;width:${contentW}px;visibility:hidden;`;
  const style = document.createElement('style');
  style.textContent = NARROW_CSS;
  meas.appendChild(style);
  document.body.appendChild(meas);
  const measure = (n: HTMLElement) => {
    meas.appendChild(n);
    const h = n.getBoundingClientRect().height;
    meas.removeChild(n);
    return h;
  };

  const headH = measure(header.cloneNode(true) as HTMLElement);
  const avail = o.pageH - 2 * o.margin - headH - GAP - FOOT_H - GAP;

  // ---- descomponer en piezas que quepan
  type Piece = HTMLElement;
  const pages: Piece[][] = [[]];
  let used = 0;
  const newPage = () => {
    pages.push([]);
    used = 0;
  };
  const place = (n: HTMLElement, h: number) => {
    const need = (pages[pages.length - 1].length ? GAP : 0) + h;
    if (used + need > avail && pages[pages.length - 1].length) newPage();
    pages[pages.length - 1].push(n);
    used += (pages[pages.length - 1].length > 1 ? GAP : 0) + h;
  };
  const room = () => avail - used - (pages[pages.length - 1].length ? GAP : 0);

  const isVertical = (el: HTMLElement) => {
    const ch = [...el.children].filter((c) => (c as HTMLElement).getBoundingClientRect().height > 0) as HTMLElement[];
    if (ch.length < 2) return false;
    for (let i = 1; i < ch.length; i++) if (ch[i].getBoundingClientRect().top < ch[i - 1].getBoundingClientRect().bottom - 2) return false;
    return true;
  };

  /** clona `el` dejando en su tabla (índice ti) solo las filas [a, b) del cuerpo */
  const cloneWithRows = (el: HTMLElement, table: HTMLTableElement, a: number, b: number, onlyTable: boolean) => {
    if (onlyTable) {
      const t = table.cloneNode(false) as HTMLTableElement;
      if (table.tHead) t.appendChild(table.tHead.cloneNode(true));
      const tb = document.createElement('tbody');
      bodyRows(table).slice(a, b).forEach((r) => tb.appendChild(r.cloneNode(true)));
      t.appendChild(tb);
      return t as HTMLElement;
    }
    const c = el.cloneNode(true) as HTMLElement;
    const tables = [...el.querySelectorAll('table')];
    const ct = c.querySelectorAll('table')[tables.indexOf(table)] as HTMLTableElement;
    const rows = bodyRows(ct);
    rows.forEach((r, i) => (i < a || i >= b) && r.remove());
    return c;
  };
  const bodyRows = (t: HTMLTableElement) => [...t.tBodies].flatMap((tb) => [...tb.rows]);

  const splitTable = (el: HTMLElement, table: HTMLTableElement) => {
    const n = bodyRows(table).length;
    let start = 0;
    let first = true;
    while (start < n) {
      const fits = (k: number) => measure(cloneWithRows(el, table, start, start + k, !first)) <= room();
      // máximo de filas que caben en lo que queda de la hoja
      let lo = 0;
      let hi = n - start;
      while (lo < hi) {
        const mid = Math.ceil((lo + hi) / 2);
        if (fits(mid)) lo = mid;
        else hi = mid - 1;
      }
      if (lo === 0) {
        if (pages[pages.length - 1].length) {
          newPage();
          continue;
        }
        lo = 1; // ni una fila cabe en hoja vacía: forzar
      }
      const piece = cloneWithRows(el, table, start, start + lo, !first);
      place(piece, measure(piece.cloneNode(true) as HTMLElement));
      start += lo;
      first = false;
    }
  };

  const addBlock = (el: HTMLElement) => {
    const h = el.getBoundingClientRect().height;
    if (h <= 0) return;
    if (h <= room() || (h <= avail && !isVertical(el) && !el.querySelector('table'))) {
      place(el.cloneNode(true) as HTMLElement, h);
      return;
    }
    if (el.tagName === 'TABLE') return splitTable(el, el as HTMLTableElement);
    if (isVertical(el)) {
      const ch = [...el.children] as HTMLElement[];
      // no dejar un título solo al pie de la hoja
      const h0 = ch[0]?.getBoundingClientRect().height ?? 0;
      if (ch.length > 1 && h0 < 60 && room() < h0 + GAP + Math.min(140, ch[1].getBoundingClientRect().height) && pages[pages.length - 1].length) newPage();
      ch.forEach(addBlock);
      return;
    }
    const tables = [...el.querySelectorAll('table')] as HTMLTableElement[];
    if (tables.length) {
      // la tabla más larga es la que se parte
      const t = tables.sort((a, b) => b.getBoundingClientRect().height - a.getBoundingClientRect().height)[0];
      return splitTable(el, t);
    }
    // bloque indivisible más alto que una hoja: se escala para que quepa
    const c = el.cloneNode(true) as HTMLElement;
    if (h > avail) (c.style as any).zoom = String(avail / h);
    place(c, Math.min(h, avail));
  };

  // mover el documento fuente dentro de la caja de medición para medir con el ancho real
  const srcParent = root.parentElement!;
  const placeholder = document.createComment('rp');
  srcParent.replaceChild(placeholder, root);
  const prevW = root.style.width;
  const prevP = root.style.padding;
  root.style.width = `${contentW}px`;
  root.style.padding = '0';
  meas.appendChild(root);
  try {
    blocks.forEach(addBlock);
  } finally {
    meas.removeChild(root);
    root.style.width = prevW;
    root.style.padding = prevP;
    srcParent.replaceChild(root, placeholder);
    meas.remove();
  }

  // ---- construir hojas
  const total = pages.length;
  const st = document.createElement('style');
  st.textContent = `${NARROW_CSS}
.rp-sheet{width:${o.pageW}px;height:${o.pageH}px;padding:${o.margin}px;background:#fff;display:flex;flex-direction:column;overflow:hidden;box-sizing:border-box;color:#1e293b}
.rp-sheet-body{flex:1;display:flex;flex-direction:column;gap:${GAP}px;margin-top:${GAP}px;min-height:0}
.rp-sheet-foot{height:${FOOT_H}px;margin-top:${GAP}px;border-top:1px solid #cbd5e1;display:flex;align-items:center;justify-content:space-between;font-size:10px;color:#94a3b8}
.rp-sheet-foot b{color:#334155}`;
  out.appendChild(st);
  pages.forEach((items, i) => {
    const sheet = document.createElement('div');
    sheet.className = `rp-sheet${o.narrow ? ' rp-narrow' : ''}`;
    sheet.appendChild(header.cloneNode(true));
    const body = document.createElement('div');
    body.className = 'rp-sheet-body';
    items.forEach((n) => body.appendChild(n));
    sheet.appendChild(body);
    const foot = document.createElement('div');
    foot.className = 'rp-sheet-foot';
    const l = document.createElement('span');
    l.textContent = o.footerLeft;
    const r = document.createElement('span');
    r.innerHTML = `Página <b>${i + 1}</b> de <b>${total}</b>`;
    foot.append(l, r);
    sheet.appendChild(foot);
    out.appendChild(sheet);
  });
  return total;
}
