import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import 'leaflet.markercluster/dist/MarkerCluster.css';
import 'leaflet.markercluster/dist/MarkerCluster.Default.css';
import type { Project } from './types';
import { weatherAt, weatherText, type Weather } from './geo';
import { Cloud, CloudDrizzle, CloudFog, CloudLightning, CloudRain, CloudSnow, CloudSun, Droplets, Loader2, Maximize2, Minimize2, Sun, Wind, LocateFixed } from 'lucide-react';

// leaflet.markercluster (UMD) necesita «L» global
let clusterReady: Promise<void> | null = null;
function loadCluster() {
  if (!clusterReady) {
    (window as any).L = L;
    clusterReady = import('leaflet.markercluster').then(() => undefined);
  }
  return clusterReady;
}

const pin = (active: boolean) =>
  L.divIcon({
    className: '',
    iconSize: [26, 34],
    iconAnchor: [13, 32],
    html: `<svg width="26" height="34" viewBox="0 0 26 34"><path d="M13 1C6.4 1 1 6.2 1 12.7 1 21.6 13 33 13 33s12-11.4 12-20.3C25 6.2 19.6 1 13 1z" fill="${active ? '#f97316' : '#0f6cbd'}" stroke="#fff" stroke-width="2"/><circle cx="13" cy="12.5" r="4.6" fill="#fff"/></svg>`,
  });

/** Mapa con la ubicación de los proyectos (agrupados cuando están cerca). */
export function ProjectsMap({ projects, selected, onSelect }: { projects: Project[]; selected: string | null; onSelect: (id: string) => void }) {
  const host = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const markers = useRef(new Map<string, L.Marker>());
  const [full, setFull] = useState(false);
  const located = projects.filter((p) => p.lat != null && p.lng != null);

  useEffect(() => {
    const m = L.map(host.current!, { zoomControl: true, attributionControl: true, worldCopyJump: true }).setView([23.6, -102.5], 4);
    L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
      subdomains: 'abcd',
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/">CARTO</a>',
    }).addTo(m);
    map.current = m;
    return () => {
      m.remove();
      map.current = null;
    };
  }, []);

  // marcadores
  useEffect(() => {
    let alive = true;
    loadCluster().then(() => {
      const m = map.current;
      if (!alive || !m) return;
      layer.current?.remove();
      markers.current.clear();
      const g = (L as any).markerClusterGroup({ showCoverageOnHover: false, maxClusterRadius: 45 }) as L.LayerGroup;
      for (const p of located) {
        const mk = L.marker([p.lat!, p.lng!], { icon: pin(p.id === selected), title: p.name });
        mk.bindTooltip(`<b>${esc(p.name)}</b>${p.address ? '<br/>' + esc(p.address) : ''}`, { direction: 'top', offset: [0, -30] });
        mk.on('click', () => onSelect(p.id));
        g.addLayer(mk);
        markers.current.set(p.id, mk);
      }
      g.addTo(m);
      layer.current = g;
      fitAll();
    });
    return () => {
      alive = false;
    };
  }, [projects.map((p) => p.id + p.lat + p.lng).join('|')]);

  // proyecto activo
  useEffect(() => {
    markers.current.forEach((mk, id) => mk.setIcon(pin(id === selected)));
  }, [selected, projects]);

  useEffect(() => {
    setTimeout(() => {
      map.current?.invalidateSize();
      fitAll();
    }, 80);
  }, [full]);

  const fitAll = () => {
    const m = map.current;
    if (!m || !located.length) return;
    if (located.length === 1) m.setView([located[0].lat!, located[0].lng!], 12);
    else m.fitBounds(L.latLngBounds(located.map((p) => [p.lat!, p.lng!] as [number, number])), { padding: [40, 40], maxZoom: 12 });
  };

  const card = (
    <div className={full ? 'fixed inset-4 z-[300] bg-white rounded-xl shadow-2xl border flex flex-col' : 'bg-white rounded-lg border flex flex-col'}>
      <div className="flex items-center justify-between px-4 py-2.5 border-b">
        <h3 className="text-sm font-semibold text-slate-800">Mis proyectos</h3>
        <div className="flex items-center gap-1">
          <button onClick={fitAll} className="p-1.5 rounded hover:bg-slate-100 text-slate-500" title="Ver todos los proyectos"><LocateFixed className="w-4 h-4" /></button>
          <button onClick={() => setFull(!full)} className="p-1.5 rounded hover:bg-slate-100 text-slate-500" title={full ? 'Restaurar' : 'Pantalla completa'}>
            {full ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
          </button>
        </div>
      </div>
      <div className="relative flex-1 p-2">
        <div ref={host} className={full ? 'w-full h-full rounded' : 'w-full h-[300px] rounded'} />
        {!located.length && (
          <div className="absolute inset-2 flex items-center justify-center pointer-events-none">
            <div className="bg-white/90 rounded px-3 py-2 text-xs text-slate-500 shadow">Agrega la dirección de tus proyectos para verlos en el mapa.</div>
          </div>
        )}
      </div>
    </div>
  );
  return full ? (
    <>
      <div className="bg-white rounded-lg border h-[350px]" />
      {createPortal(card, document.body)}
    </>
  ) : (
    card
  );
}

function esc(s: string) {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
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
