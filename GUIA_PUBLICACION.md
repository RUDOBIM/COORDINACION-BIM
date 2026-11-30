# Guía de publicación — Plataforma de Coordinación BIM Loading

Tiempo estimado: 20–30 minutos. Todo se hace desde el navegador; no necesitas instalar nada.

La base de datos en Supabase **ya está creada y configurada** (proyecto `bimloading-coordinacion`).
Solo falta: (1) subir el código a GitHub, (2) activar GitHub Pages, (3) apuntar el subdominio en Wix
y (4) ajustar dos opciones de inicio de sesión en Supabase.

---

## Paso 1 · Crear el repositorio en GitHub

1. Entra a **https://github.com/new** con tu cuenta **RUDOBIM**.
2. *Repository name*: `COORDINACION-BIM`
3. Marca **Public** (GitHub Pages gratuito requiere repositorio público; los datos de tus proyectos
   NO quedan públicos, viven en Supabase protegidos por usuario).
4. **No** marques «Add a README». Clic en **Create repository**.

## Paso 2 · Subir los archivos

1. Descomprime el ZIP `COORDINACION-BIM.zip` en tu PC. Verás la carpeta `COORDINACION-BIM` con
   `src`, `public`, `.github`, `package.json`, etc.
2. En la página del repositorio recién creado, clic en el enlace **uploading an existing file**.
3. Abre la carpeta descomprimida, selecciona **todo su contenido** (Ctrl + A) — incluida la carpeta
   `.github` — y arrástralo a la ventana de GitHub.
   > Si no ves `.github` en el Explorador de Windows: menú **Vista → Mostrar → Elementos ocultos**.
4. Espera a que terminen de cargar los 70 archivos y clic en **Commit changes**.

## Paso 3 · Activar GitHub Pages

1. En el repositorio: **Settings → Pages** (menú izquierdo).
2. En *Build and deployment → Source* elige **GitHub Actions**.
3. Ve a la pestaña **Actions**. Verás «Publicar en GitHub Pages» corriendo (círculo amarillo).
   Si no arrancó sola, entra al flujo y pulsa **Run workflow**.
4. En 2–3 minutos debe quedar en verde ✓. A partir de aquí, cada cambio que subas se publica solo.

## Paso 4 · Subdominio `coordinacion.bimloading.com` (DNS en Wix)

1. En Wix: **Configuración → Dominios → bimloading.com → Administrar registros DNS**.
2. En **CNAME** → **Agregar registro**:
   - *Nombre de host*: `coordinacion`
   - *Valor / Apunta a*: `rudobim.github.io`
   - Guardar.
3. De vuelta en GitHub: **Settings → Pages → Custom domain**, escribe `coordinacion.bimloading.com`
   y **Save**. Cuando la verificación DNS pase (de minutos a unas horas), marca **Enforce HTTPS**.

> Es el mismo procedimiento que usaste para `modelos.bimloading.com`.

## Paso 5 · Opciones de inicio de sesión en Supabase

Entra a **https://supabase.com/dashboard/project/yxtlggmrfedvuumljppa**

**5.1 Dirección del sitio** — *Authentication → URL Configuration*
- *Site URL*: `https://coordinacion.bimloading.com`
- *Redirect URLs* → **Add URL**: `https://coordinacion.bimloading.com/**`
  (agrega también `https://rudobim.github.io/**` si vas a probar antes de que el subdominio esté listo)

**5.2 Confirmación por correo** — *Authentication → Sign In / Providers → Email*

El servidor de correo incluido en Supabase solo envía a los integrantes de tu organización de
Supabase; tus colaboradores externos no recibirían el correo de confirmación. Tienes dos opciones:

- **Recomendada para empezar:** desactiva **Confirm email**. Cualquiera puede crear cuenta, pero
  **no ve ningún proyecto** hasta que un administrador lo invite con ese correo.
- **Más formal:** deja la confirmación activa y configura un SMTP propio en
  *Authentication → Emails → SMTP Settings* (por ejemplo, una cuenta de correo de bimloading.com).

## Paso 6 · Primer uso

1. Abre `https://coordinacion.bimloading.com` → **Crear cuenta nueva** con tu correo.
2. **Nuevo proyecto** → nombre, clave, cliente y disciplinas (por defecto ARQ, EST, HVAC, HID, SAN,
   ELE, ESP, PCI). Quedas como **Administrador**.
3. **Equipo** → invita a cada coordinador o especialista con su correo, rol y disciplina. Ellos crean
   su cuenta con ese mismo correo y el proyecto les aparece automáticamente.
4. **Rondas → Cargar reporte Navisworks** → selecciona la carpeta del reporte (XML + imágenes) y guarda
   como Ronda 1.
5. o bien **Generar interferencias** → carga los IFC/GLB de cada disciplina → **Matriz** → **Detectar**
   → **Guardar como ronda**.
6. **Asignaciones** → selecciona interferencias, asigna responsable y fecha compromiso.
7. En cada nueva emisión repite el paso 4 o 5: **Seguimiento** muestra la curva y la comparación.

---

## Notas técnicas

- **Modelos grandes:** la detección corre en el navegador. Hasta ~300 MB por modelo funciona bien en
  una PC de trabajo; con modelos de 1 GB conviene filtrar por categorías o dividir por niveles.
- **Mismo origen de coordenadas:** exporta todos los modelos de un proyecto con el mismo punto
  (punto base/topográfico) para que coincidan en el espacio.
- **Enlaces de modelos:** en *Modelos* registra el enlace directo al `.glb` en tu GitHub Pages
  (p. ej. `https://modelos.bimloading.com/...glb`). Los enlaces de inserción de OneDrive no sirven
  para esto porque no son descargas directas.
- **Capturas:** al guardar una detección web se generan hasta 400 capturas 3D automáticas.
- **Límite del plan gratuito de Supabase:** 500 MB de base de datos y 1 GB de archivos. Una ronda de
  5 000 interferencias ocupa ~15–25 MB.
