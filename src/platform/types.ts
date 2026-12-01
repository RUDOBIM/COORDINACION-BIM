export type MemberRole = 'admin' | 'operativo' | 'visualizador';
export type MemberAccess = 'activo' | 'sin_acceso';
export type TrackingStatus = 'abierta' | 'en_proceso' | 'resuelta' | 'validada' | 'no_aplica';
export type Priority = 'alta' | 'media' | 'baja';

export interface Project {
  id: string;
  name: string;
  code: string | null;
  client: string | null;
  location: string | null;
  description: string | null;
  disciplines: string[];
  archive_folder?: string | null;
  logo_path?: string | null;
  project_type?: string | null;
  center?: string | null;
  address?: string | null;
  lat?: number | null;
  lng?: number | null;
  created_at: string;
}

export interface Member {
  id: string;
  project_id: string;
  user_id: string | null;
  email: string | null;
  display_name: string | null;
  role: MemberRole;
  discipline: string | null;
  access: MemberAccess;
}

/** Clave con que se asigna a un integrante (correo, o nombre si es virtual sin correo). */
export const memberKey = (m: Pick<Member, 'email' | 'display_name'>) => m.email || m.display_name || '';
/** Nombre visible del integrante. */
export const memberLabel = (m: Pick<Member, 'email' | 'display_name'>) => m.display_name || m.email?.split('@')[0] || '';

export interface RoundStats {
  total: number;
  new: number;
  active: number;
  reviewed: number;
  approved: number;
  resolved: number;
  tests: number;
  byTest: Record<string, number>;
}

export interface RoundModel {
  name: string; // nombre de archivo con extensión
  format: string; // ifc | glb | gltf | fbx | nwc | nwd | rvt | …
  size: number;
  discipline?: string | null;
  storage_path?: string | null; // copia en la nube del proyecto (≤ 50 MB)
  archive_path?: string | null; // ruta dentro de la carpeta OneDrive vinculada
}

export interface Round {
  id: string;
  project_id: string;
  number: number;
  name: string;
  source: 'navisworks' | 'web';
  issued_at: string;
  notes: string | null;
  stats: RoundStats;
  models?: RoundModel[];
  created_at: string;
}

export interface ClashLite {
  round_id: string;
  clash_key: string;
  status: string;
  test_name: string;
  discipline1: string | null;
  discipline2: string | null;
  grid_location: string | null;
  distance: number | null;
  data?: any;
}

export interface Tracking {
  project_id: string;
  clash_key: string;
  test_name: string | null;
  responsible_email: string | null;
  responsible_discipline: string | null;
  due_date: string | null;
  priority: Priority;
  tracking_status: TrackingStatus;
  first_round: number | null;
  last_round: number | null;
  updated_at: string;
}

export interface DbComment {
  id: string;
  project_id: string;
  clash_key: string;
  round_number: number | null;
  author_id: string | null;
  author_name: string | null;
  body: string;
  status_change: string | null;
  created_at: string;
}

export interface ModelRecord {
  id: string;
  project_id: string;
  name: string;
  discipline: string | null;
  format: 'glb' | 'gltf' | 'ifc' | 'fbx';
  storage_path: string | null;
  external_url: string | null;
  size_bytes: number | null;
  version_label: string | null;
  created_at: string;
}

export const ROLE_LABEL: Record<MemberRole, string> = {
  admin: 'Administrador',
  operativo: 'Operativo',
  visualizador: 'Visualizador',
};

export const TRACKING_LABEL: Record<TrackingStatus, string> = {
  abierta: 'Abierta',
  en_proceso: 'En proceso',
  resuelta: 'Resuelta',
  validada: 'Validada',
  no_aplica: 'No aplica',
};

export const TRACKING_COLOR: Record<TrackingStatus, string> = {
  abierta: '#ef4444',
  en_proceso: '#f59e0b',
  resuelta: '#0ea5e9',
  validada: '#16a34a',
  no_aplica: '#94a3b8',
};

export const PRIORITY_LABEL: Record<Priority, string> = { alta: 'Alta', media: 'Media', baja: 'Baja' };
