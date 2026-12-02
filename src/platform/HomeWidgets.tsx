import React, { useEffect, useRef, useState } from 'react';
import type { Project } from './types';
import { weatherAt, weatherText, type Weather } from './geo';
import { Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudRain, CloudSnow, CloudSun, Droplets, Loader2, Maximize2, Minimize2, Sun, Wind, LocateFixed, Map as MapIcon, Satellite, Box } from 'lucide-react';

// ---------------------------------------------------------------- mapa 3D (CesiumJS, sin Cesium ion)
type CesiumNS = typeof import('cesium');
let cesiumP: Promise<CesiumNS> | null = null;
function loadCesium(): Promise<CesiumNS> {
  if (!cesiumP) {
    (window as any).CESIUM_BASE_URL = new URL('cesium/', document.baseURI).href;
    cesiumP = Promise.all([import('cesium'), import('cesium/Build/Cesium/Widgets/widgets.css')]).then(([C]) => {
      C.Ion.defaultAccessToken = ''; // sin Cesium ion (uso comercial libre)
      return C;
    });
  }
  return cesiumP;
}

// imágenes de los pines dibujadas en canvas (Cesium no decodifica SVG como imagen de billboard)
// Se usan como URL (PNG) para que Cesium las reutilice en su atlas de texturas: un canvas nuevo en cada
// reagrupación hacía crecer el atlas sin fin y congelaba la página.
const imgCache = new Map<string, string>();
function pinImg(active: boolean): string {
  const k = 'pin' + active;
  const hit = imgCache.get(k);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = 30; c.height = 40;
  const g = c.getContext('2d')!;
  g.scale(30 / 26, 40 / 34);
  const p = new Path2D('M13 1C6.4 1 1 6.2 1 12.7 1 21.6 13 33 13 33s12-11.4 12-20.3C25 6.2 19.6 1 13 1z');
  g.fillStyle = active ? '#f97316' : '#0f6cbd';
  g.fill(p);
  g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke(p);
  g.beginPath(); g.arc(13, 12.5, 4.6, 0, Math.PI * 2); g.fillStyle = '#fff'; g.fill();
  const url = c.toDataURL('image/png');
  imgCache.set(k, url);
  return url;
}
function clusterImg(n: number): string {
  const k = 'cl' + n;
  const hit = imgCache.get(k);
  if (hit) return hit;
  const c = document.createElement('canvas');
  c.width = 40; c.height = 40;
  const g = c.getContext('2d')!;
  g.beginPath(); g.arc(20, 20, 18, 0, Math.PI * 2); g.fillStyle = 'rgba(15,108,189,0.35)'; g.fill();
  g.beginPath(); g.arc(20, 20, 13, 0, Math.PI * 2); g.fillStyle = '#0f6cbd'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#fff'; g.stroke();
  g.fillStyle = '#fff'; g.font = 'bold 13px Arial'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(String(n), 20, 21);
  const url = c.toDataURL('image/png');
  imgCache.set(k, url);
  return url;
}

type Base = 'calles' | 'satelite';
const BASE_KEY = 'bl-hub-mapa';

/** Globo 3D con la ubicación de los proyectos (agrupados cuando están cerca). */
export function ProjectsMap({ projects, selected, onSelect }: { projects: Project[]; selected: string | null; onSelect: (id: string) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const C = useRef<CesiumNS | null>(null);
  const viewer = useRef<any>(null);
  const ds = useRef<any>(null);
  const [ready, setReady] = useState(false);
  const [err, setErr] = useState('');
  const [full, setFull] = useState(false);
  const [base, setBase] = useState<Base>(() => {
    try {
      return (localStorage.getItem(BASE_KEY) as Base) || 'calles';
    } catch {
      return 'calles';
    }
  });
  const located = projects.filter((p) => p.lat != null && p.lng != null);
  const selRef = useRef(onSelect);
  selRef.current = onSelect;

  // visor
  useEffect(() => {
    let alive = true;
    loadCesium()
      .then((Cs) => {
        if (!alive || !host.current) return;
        C.current = Cs;
        const v = new Cs.Viewer(host.current, {
          baseLayer: false,
          baseLayerPicker: false,
          geocoder: false,
          homeButton: false,
          sceneModePicker: true,
          navigationHelpButton: false,
          animation: false,
          timeline: false,
          fullscreenButton: false,
          infoBox: false,
          selectionIndicator: false,
          requestRenderMode: true,
        });
        v.scene.globe.baseColor = Cs.Color.fromCssColorString('#cfe3f3');
        v.scene.screenSpaceCameraController.maximumZoomDistance = 20000000; // no alejarse hasta perder el globo
        v.scene.screenSpaceCameraController.minimumZoomDistance = 30;
        v.scene.globe.tileCacheSize = 60;
        v.scene.skyAtmosphere.show = true;
        (v.cesiumWidget.creditContainer as HTMLElement).style.fontSize = '9px';
        viewer.current = v;
        setBaseLayer(base);
        v.camera.setView({ destination: Cs.Cartesian3.fromDegrees(-100, 22, 6500000) });
        // clic en un pin → seleccionar proyecto; clic en un grupo → acercar
        const h = new Cs.ScreenSpaceEventHandler(v.scene.canvas);
        h.setInputAction((e: any) => {
          const pk = v.scene.pick(e.position);
          const ent = pk?.id;
          if (Array.isArray(ent) && ent.length) {
            v.flyTo(ent, { duration: 1.2, offset: new Cs.HeadingPitchRange(0, -Math.PI / 2.4, 0) });
          } else if (ent?.properties?.pid) selRef.current(ent.properties.pid.getValue());
        }, Cs.ScreenSpaceEventType.LEFT_CLICK);
        h.setInputAction((e: any) => {
          const pk = v.scene.pick(e.endPosition);
          v.scene.canvas.style.cursor = pk?.id ? 'pointer' : '';
        }, Cs.ScreenSpaceEventType.MOUSE_MOVE);
        setReady(true);
      })
      .catch((e) => setErr('No se pudo cargar el mapa 3D: ' + e.message));
    return () => {
      alive = false;
      viewer.current?.destroy();
      viewer.current = null;
    };
  }, []);

  const setBaseLayer = (b: Base) => {
    const Cs = C.current;
    const v = viewer.current;
    if (!Cs || !v) return;
    v.imageryLayers.removeAll();
    const prov =
      b === 'satelite'
        ? new Cs.UrlTemplateImageryProvider({
            url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
            maximumLevel: 19,
            credit: new Cs.Credit('Imágenes © Esri, Maxar, Earthstar Geographics'),
          })
        : new Cs.UrlTemplateImageryProvider({
            url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
            maximumLevel: 19,
            credit: new Cs.Credit('© Colaboradores de OpenStreetMap'),
          });
    v.imageryLayers.addImageryProvider(prov);
    v.scene.requestRender();
  };
  useEffect(() => {
    setBaseLayer(base);
    try {
      localStorage.setItem(BASE_KEY, base);
    } catch {
      /* sin almacenamiento */
    }
  }, [base, ready]);

  // pines
  useEffect(() => {
    const Cs = C.current;
    const v = viewer.current;
    if (!ready || !Cs || !v) return;
    if (ds.current) v.dataSources.remove(ds.current, true);
    const d = new Cs.CustomDataSource('proyectos');
    for (const p of located) {
      d.entities.add({
        id: 'p-' + p.id,
        name: p.name,
        position: Cs.Cartesian3.fromDegrees(p.lng!, p.lat!),
        properties: { pid: p.id },
        billboard: {
          image: pinImg(p.id === selected),
          verticalOrigin: Cs.VerticalOrigin.BOTTOM,
          heightReference: Cs.HeightReference.CLAMP_TO_GROUND,
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
        label: {
          text: p.name,
          font: '600 12px sans-serif',
          fillColor: Cs.Color.fromCssColorString('#0f172a'),
          outlineColor: Cs.Color.WHITE,
          outlineWidth: 3,
          style: Cs.LabelStyle.FILL_AND_OUTLINE,
          verticalOrigin: Cs.VerticalOrigin.TOP,
          pixelOffset: new Cs.Cartesian2(0, 4),
          distanceDisplayCondition: new Cs.DistanceDisplayCondition(0, 400000),
          disableDepthTestDistance: Number.POSITIVE_INFINITY,
        },
      });
    }
    d.clustering.enabled = true;
    d.clustering.pixelRange = 45;
    d.clustering.minimumClusterSize = 2;
    d.clustering.clusterEvent.addEventListener((entities: any[], cl: any) => {
      cl.label.show = false;
      cl.billboard.show = true;
      cl.billboard.id = cl.label.id;
      const img = clusterImg(entities.length);
      if (cl.billboard.image !== img) cl.billboard.image = img;
      cl.billboard.verticalOrigin = Cs.VerticalOrigin.CENTER;
      cl.billboard.disableDepthTestDistance = Number.POSITIVE_INFINITY;
    });
    v.dataSources.add(d);
    ds.current = d;
    fitAll();
  }, [ready, projects.map((p) => p.id + p.lat + p.lng).join('|')]);

  // proyecto activo: color del pin y vuelo hacia él
  useEffect(() => {
    const Cs = C.current;
    const v = viewer.current;
    if (!ready || !Cs || !v || !ds.current) return;
    for (const p of located) {
      const e = ds.current.entities.getById('p-' + p.id);
      if (e) e.billboard.image = new Cs.ConstantProperty(pinImg(p.id === selected));
    }
    const p = located.find((x) => x.id === selected);
    if (p) v.camera.flyTo({ destination: Cs.Cartesian3.fromDegrees(p.lng!, p.lat! - 0.012, 1800), orientation: { heading: 0, pitch: Cs.Math.toRadians(-50), roll: 0 }, duration: 1.6 });
    v.scene.requestRender();
  }, [selected, ready]);

  useEffect(() => {
    setTimeout(() => {
      viewer.current?.resize();
      viewer.current?.scene.requestRender();
    }, 60);
  }, [full]);

  const fitAll = () => {
    const Cs = C.current;
    const v = viewer.current;
    if (!Cs || !v || !located.length) return;
    const lats = located.map((p) => p.lat!), lngs = located.map((p) => p.lng!);
    const pad = 0.6;
    v.camera.flyTo({
      destination: Cs.Rectangle.fromDegrees(Math.min(...lngs) - pad, Math.min(...lats) - pad, Math.max(...lngs) + pad, Math.max(...lats) + pad),
      duration: 1.4,
    });
  };

  const tab = (on: boolean) => `flex items-center gap-1 px-2 py-1 rounded text-[11px] font-semibold ${on ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100'}`;
  return (
    <div className={full ? 'fixed inset-4 z-[300] bg-white rounded-xl shadow-2xl border flex flex-col' : 'bg-white rounded-lg border flex flex-col'}>
      <div className="flex items-center justify-between px-4 py-2 border-b gap-2">
        <h3 className="text-sm font-semibold text-slate-800 flex items-center gap-1.5"><Box className="w-4 h-4 text-sky-600" /> Mis proyectos</h3>
        <div className="flex items-center gap-1">
          <button onClick={() => setBase('calles')} className={tab(base === 'calles')}><MapIcon className="w-3.5 h-3.5" /> Calles</button>
          <button onClick={() => setBase('satelite')} className={tab(base === 'satelite')}><Satellite className="w-3.5 h-3.5" /> Satélite</button>
          <span className="w-px h-4 bg-slate-200 mx-1" />
          <button onClick={fitAll} className="p-1.5 rounded hover:bg-slate-100 text-slate-500" title="Ver todos los proyectos"><LocateFixed className="w-4 h-4" /></button>
          <button onClick={() => setFull(!full)} className="p-1.5 rounded hover:bg-slate-100 text-slate-500" title={full ? 'Restaurar' : 'Pantalla completa'}>
            {full ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        </div>
      </div>
      <div className={'relative p-2 ' + (full ? 'flex-1' : '')}>
        <div ref={host} className={(full ? 'w-full h-full' : 'w-full h-[320px]') + ' rounded overflow-hidden bl-cesium'} />
        {!ready && !err && (
          <div className="absolute inset-2 flex items-center justify-center text-slate-400 text-xs gap-2"><Loader2 className="w-4 h-4 animate-spin" /> Cargando mapa 3D…</div>
        )}
        {err && <div className="absolute inset-2 flex items-center justify-center text-xs text-red-600 text-center px-4">{err}</div>}
        {ready && !located.length && (
          <div className="absolute inset-2 flex items-center justify-center pointer-events-none">
            <div className="bg-white/90 rounded px-3 py-2 text-xs text-slate-500 shadow">Agrega la dirección de tus proyectos para verlos en el mapa.</div>
          </div>
        )}
      </div>
      <div className="px-4 pb-2 text-[10px] text-slate-400">Arrastra para girar · clic derecho o rueda para acercar · Ctrl + arrastre para inclinar</div>
    </div>
  );
}


export function WeatherIcon({ code, className }: { code: number; className?: string }) {
  const I =
    code === 0 ? Sun : code <= 2 ? CloudSun : code === 3 ? Cloud : code <= 48 ? CloudFog : code <= 57 ? CloudDrizzle : code <= 67 ? CloudRain : code <= 77 ? CloudSnow : code <= 82 ? CloudRain : code <= 86 ? CloudSnow : CloudLightning;
  const color = code === 0 ? 'text-amber-500' : code <= 2 ? 'text-sky-500' : code >= 95 ? 'text-violet-500' : code >= 51 ? 'text-blue-500' : 'text-slate-400';
  return <I className={`${color} ${className ?? ''}`} />;
}

const DAY = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

/** Clima del día en el emplazamiento del proyecto seleccionado. */
export function WeatherCard({ project }: { project: Project | null }) {
  const [w, setW] = useState<Weather | null>(null);
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    setW(null);
    setErr('');
    if (!project || project.lat == null || project.lng == null) return;
    setLoading(true);
    weatherAt(project.lat, project.lng)
      .then(setW)
      .catch(() => setErr('No se pudo consultar el clima en este momento.'))
      .finally(() => setLoading(false));
  }, [project?.id, project?.lat, project?.lng]);

  return (
    <div className="bg-white rounded-lg border">
      <div className="px-4 py-2.5 border-b">
        <h3 className="text-sm font-semibold text-slate-800">Clima del emplazamiento</h3>
        {project && <div className="text-[11px] text-slate-500 truncate">{project.name}{project.address ? ' · ' + project.address : ''}</div>}
      </div>
      <div className="p-4">
        {!project || project.lat == null ? (
          <div className="text-xs text-slate-500 py-6 text-center">Selecciona en el mapa o en la tabla un proyecto con dirección.</div>
        ) : loading || (!w && !err) ? (
          <div className="flex items-center justify-center py-8 text-slate-400"><Loader2 className="w-5 h-5 animate-spin" /></div>
        ) : err ? (
          <div className="text-xs text-red-600 py-6 text-center">{err}</div>
        ) : (
          w && (
            <>
              <div className="flex items-center justify-center gap-3">
                <span className="text-5xl font-light text-slate-800">{Math.round(w.temp)}°</span>
                <WeatherIcon code={w.code} className="w-14 h-14" />
              </div>
              <div className="text-center text-sm text-slate-600 mt-1">{weatherText(w.code)}</div>
              <div className="flex justify-center gap-4 text-[11px] text-slate-500 mt-1">
                <span className="flex items-center gap-1"><Wind className="w-3 h-3" /> {Math.round(w.wind)} km/h</span>
                <span className="flex items-center gap-1"><Droplets className="w-3 h-3" /> {Math.round(w.humidity)}%</span>
              </div>
              <div className="grid grid-cols-4 gap-1 mt-4 border-t pt-3">
                {w.days.slice(1, 5).map((d) => (
                  <div key={d.date} className="flex flex-col items-center text-[11px] text-slate-600" title={weatherText(d.code) + (d.rain ? ` · lluvia ${d.rain}%` : '')}>
                    <span>{DAY[new Date(d.date + 'T12:00').getDay()]}</span>
                    <WeatherIcon code={d.code} className="w-5 h-5 my-0.5" />
                    <span className="font-semibold">{Math.round(d.max)}°</span>
                    <span className="text-slate-400">{Math.round(d.min)}°</span>
                  </div>
                ))}
              </div>
              <div className="text-[10px] text-slate-400 mt-3">°C · Datos de <a className="text-blue-600" href="https://open-meteo.com/" target="_blank" rel="noreferrer">Open-Meteo</a></div>
            </>
          )
        )}
      </div>
    </div>
  );
}
