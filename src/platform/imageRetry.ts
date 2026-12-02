/**
 * Imágenes de Supabase Storage (capturas de clashes, extraordinarios): si el servidor responde 429
 * (demasiadas solicitudes al abrir muchas a la vez), la imagen falla; se reintenta sola con espera creciente.
 */
export function installImageRetry() {
  window.addEventListener(
    'error',
    (e) => {
      const img = e.target as HTMLImageElement;
      if (!(img instanceof HTMLImageElement) || !img.src.includes('/storage/v1/object/')) return;
      const n = Number(img.dataset.blRetry || 0);
      if (n >= 5) return;
      img.dataset.blRetry = String(n + 1);
      const src = img.src;
      setTimeout(() => {
        if (img.src !== src) return; // ya cambió de imagen
        img.removeAttribute('src');
        img.src = src;
      }, 800 * 2 ** n + Math.random() * 600);
    },
    true
  );
}
