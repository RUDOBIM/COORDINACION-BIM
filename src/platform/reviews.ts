import { supabase } from './supabase';
import type { Annotation } from '../components/AnnotationLayer';

export type ReviewCamera = { p: [number, number, number]; t: [number, number, number] };
export interface ClashReview {
  annotations: Annotation[];
  camera: ReviewCamera | null;
  updated_by_name?: string | null;
  updated_at?: string;
}

/** Revisión (anotaciones + vista) de un clash. Si no hay, toma la del último extraordinario de ese clash. */
export async function loadReview(projectId: string, roundId: string, clashKey: string): Promise<ClashReview | null> {
  const { data } = await supabase.from('clash_reviews').select('annotations,camera,updated_by_name,updated_at').eq('round_id', roundId).eq('clash_key', clashKey).maybeSingle();
  if (data) return data as ClashReview;
  const { data: ex } = await supabase
    .from('extraordinaries')
    .select('annotations,created_by_name,created_at,clash_data')
    .eq('project_id', projectId)
    .eq('round_id', roundId)
    .eq('clash_key', clashKey)
    .order('number', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (ex && Array.isArray(ex.annotations) && ex.annotations.length)
    return { annotations: ex.annotations as Annotation[], camera: ((ex.clash_data as any)?.camera as ReviewCamera) ?? null, updated_by_name: ex.created_by_name, updated_at: ex.created_at };
  return null;
}

export async function saveReview(projectId: string, roundId: string, clashKey: string, r: ClashReview, userName: string) {
  const { error } = await supabase.from('clash_reviews').upsert(
    { project_id: projectId, round_id: roundId, clash_key: clashKey, annotations: r.annotations, camera: r.camera, updated_by_name: userName, updated_at: new Date().toISOString() },
    { onConflict: 'round_id,clash_key' }
  );
  if (error) throw error;
}
