import { createClient } from '@supabase/supabase-js';

const url = (import.meta.env.VITE_SUPABASE_URL as string) || 'https://yxtlggmrfedvuumljppa.supabase.co';
const key = (import.meta.env.VITE_SUPABASE_ANON_KEY as string) || 'sb_publishable_iACa6vM07N9EWEWnTVgPHA__W_tVUtO';

export const supabase = createClient(url, key, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});
