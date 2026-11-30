# BIM Loading · Plataforma de Coordinación e Interferencias

Plataforma web para **generar, comparar y dar seguimiento** a las interferencias de proyectos
multidisciplinarios. Reconstruida a partir de *Clash Detective – Navisworks BIM Dashboard*.

## Módulos
| Pestaña | Qué hace |
|---|---|
| **Seguimiento** | KPIs, curva por ronda (nuevas / persistentes / resueltas), estado de seguimiento, interferencias por test, matriz de disciplinas y **comparación entre rondas** con PDF. |
| **Rondas** | Carga de reportes XML de Navisworks (con su carpeta de imágenes) como rondas numeradas. |
| **Clash Detective** | El tablero original completo (filtros, gráficas, visor IFC, nube de puntos, PDF/Word/CSV) alimentado desde la ronda elegida. Los comentarios se guardan en la nube. |
| **Asignaciones** | Responsable, disciplina, fecha compromiso, prioridad y estado por interferencia; asignación masiva, vencidas, «mis pendientes», historial y CSV. |
| **Generar interferencias** | Detección en el navegador con modelos **IFC y GLB** (Draco/Meshopt): reglas Duro/Holgura con tolerancia en mm, filtro por categorías, matriz automática por disciplinas, visor 3D, capturas automáticas y guardado como ronda. |
| **Modelos** | Biblioteca del proyecto: archivos ≤ 50 MB en la nube o **enlaces** a modelos publicados (p. ej. GitHub Pages). Visor 3D. |
| **Equipo** | Invitaciones por correo con roles y disciplina. |

## Desarrollo local
```
npm install
npm run dev
```
Abre http://localhost:3000

## Publicación
Cada `git push` a `main` publica automáticamente en GitHub Pages (`.github/workflows/deploy.yml`).
El archivo `public/CNAME` fija el subdominio `coordinacion.bimloading.com`.
Consulta **GUIA_PUBLICACION.md** para el paso a paso.
