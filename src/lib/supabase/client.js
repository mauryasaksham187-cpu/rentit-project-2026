import { createBrowserClient } from '@supabase/ssr';

/**
 * Creates a Supabase client for use in browser / Client Components ('use client').
 * Automatically handles cookie storage for auth sessions in the browser.
 */
export function createClient() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!supabaseUrl || !supabaseKey) {
    throw new Error(
      'Missing Supabase environment variables: NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY must be defined in .env.local'
    );
  }

  return createBrowserClient(supabaseUrl, supabaseKey);
}

/**
 * Secure authenticated method for an existing user to update their phone number.
 * Invokes public.update_my_phone(new_phone) RPC with a fallback to direct
 * authenticated table update. Both paths are strictly secured by RLS and database
 * triggers, ensuring role or other protected fields can never be elevated.
 */
export async function updateCurrentUserPhone(phone) {
  const supabase = createClient();
  const cleaned = phone ? phone.trim() : null;

  try {
    const { data, error } = await supabase.rpc('update_my_phone', {
      new_phone: cleaned,
    });

    if (!error) return { success: true, data };
  } catch (rpcErr) {
    console.warn('update_my_phone RPC unavailable, using authenticated table update fallback:', rpcErr);
  }

  // Fallback to direct authenticated table update (guarded by RLS and protect_profile_fields trigger)
  const { data: { user }, error: userError } = await supabase.auth.getUser();
  if (userError || !user) {
    throw new Error('Authentication required to update profile phone number.');
  }

  const { data, error } = await supabase
    .from('profiles')
    .update({ phone: cleaned })
    .eq('id', user.id)
    .select('id, phone')
    .single();

  if (error) throw error;
  return { success: true, data };
}
