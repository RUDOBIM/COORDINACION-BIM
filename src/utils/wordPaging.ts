/**
 * Encabezado y pie de página de Word (se repiten en todas las hojas) con número consecutivo
 * «Página X de N». Técnica HTML de Office: secciones mso-header / mso-footer.
 */
const esc = (v: unknown) => String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export function wordPageCss(size: string, landscape: boolean, margin = '0.75in') {
  return `@page Section1 { size: ${size}; ${landscape ? 'mso-page-orientation: landscape;' : ''} margin: ${margin}; mso-header-margin: 0.35in; mso-footer-margin: 0.35in; mso-header: h1; mso-footer: f1; }
div.Section1 { page: Section1; }
p.MsoHeader, p.MsoFooter { margin: 0; font-size: 8pt; color: #64748b; font-family: Calibri, Arial, sans-serif; }`;
}

export function wordHeaderFooter(headerLeft: string, headerRight: string, footerLeft: string) {
  return `
<table style="margin-left:50in;" border="0" cellspacing="0" cellpadding="0"><tr><td>
<div style="mso-element:header" id="h1">
  <p class="MsoHeader" style="border-bottom:1px solid #0f172a;padding-bottom:3pt;"><b style="color:#2563eb;">${esc(headerLeft)}</b><span style="mso-tab-count:2"></span>${esc(headerRight)}</p>
</div>
<div style="mso-element:footer" id="f1">
  <p class="MsoFooter" style="border-top:1px solid #cbd5e1;padding-top:3pt;">${esc(footerLeft)}<span style="mso-tab-count:2"></span>Página <span style="mso-field-code:' PAGE '"></span> de <span style="mso-field-code:' NUMPAGES '"></span></p>
</div>
</td></tr></table>`;
}
