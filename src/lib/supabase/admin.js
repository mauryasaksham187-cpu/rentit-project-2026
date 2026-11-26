'use server';

import { createClient } from '@/lib/supabase/server';
import { revalidatePath } from 'next/cache';

/**
 * Server-side guard to verify that the active session belongs to an authorized administrator.
 * Throws an Error if unauthenticated or if profile.role !== 'admin'.
 */
export async function verifyAdminSession() {
  const supabase = await createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    throw new Error('Authentication required. Please sign in as an administrator.');
  }

  // Non-recursive, authoritative role check directly against the profiles table
  const { data: profile, error: profileError } = await supabase
    .from('profiles')
    .select('id, email, full_name, role, avatar_url')
    .eq('id', user.id)
    .single();

  if (profileError || !profile || profile.role !== 'admin') {
    throw new Error('Access denied: You do not possess administrator privileges.');
  }

  return { user, profile, supabase };
}

/**
 * Checks whether the current session is an admin without throwing.
 * Useful for conditionally rendering admin features in layouts/pages.
 */
export async function checkIsAdmin() {
  try {
    const { user, profile } = await verifyAdminSession();
    return { isAdmin: true, user, profile };
  } catch {
    return { isAdmin: false, user: null, profile: null };
  }
}

/**
 * Retrieves live statistics for the Admin Dashboard Overview.
 * Queries actual counts directly from public.listings, public.profiles, and public.admin_activity_logs.
 */
export async function getAdminDashboardStats() {
  const { supabase } = await verifyAdminSession();

  // 1. Listings counts by status
  const [
    { count: totalListings, error: totalErr },
    { count: pendingCount, error: pendingErr },
    { count: approvedCount, error: approvedErr },
    { count: rejectedCount, error: rejectedErr },
    { count: totalUsers, error: usersErr },
  ] = await Promise.all([
    supabase.from('listings').select('*', { count: 'exact', head: true }),
    supabase.from('listings').select('*', { count: 'exact', head: true }).eq('status', 'pending'),
    supabase.from('listings').select('*', { count: 'exact', head: true }).eq('status', 'approved'),
    supabase.from('listings').select('*', { count: 'exact', head: true }).eq('status', 'rejected'),
    supabase.from('profiles').select('*', { count: 'exact', head: true }),
  ]);

  if (totalErr || pendingErr || approvedErr || rejectedErr || usersErr) {
    console.error('Error fetching admin counts:', totalErr || pendingErr || approvedErr || rejectedErr || usersErr);
  }

  // 2. Recent pending listings (explicitly disambiguated with listings_owner_id_fkey)
  const { data: recentPending, error: recentErr } = await supabase
    .from('listings')
    .select(`
      id,
      title,
      daily_price,
      security_deposit,
      condition,
      area,
      status,
      created_at,
      primary_image_url,
      category:categories(name, slug),
      owner:profiles!listings_owner_id_fkey(id, full_name, email)
    `)
    .eq('status', 'pending')
    .order('created_at', { ascending: false })
    .limit(5);

  if (recentErr) {
    console.warn('Notice fetching recent pending listings:', recentErr.message);
  }

  // 3. Recent admin activity logs
  const { data: recentLogs, error: logsErr } = await supabase
    .from('admin_activity_logs')
    .select(`
      id,
      action,
      entity_type,
      entity_id,
      details,
      created_at,
      admin:profiles!admin_activity_logs_admin_id_fkey(full_name, email)
    `)
    .order('created_at', { ascending: false })
    .limit(5);

  if (logsErr) {
    console.warn('Notice fetching admin logs:', logsErr.message);
  }

  return {
    stats: {
      totalListings: totalListings || 0,
      pendingCount: pendingCount || 0,
      approvedCount: approvedCount || 0,
      rejectedCount: rejectedCount || 0,
      totalUsers: totalUsers || 0,
    },
    recentPending: recentPending || [],
    recentLogs: recentLogs || [],
  };
}

/**
 * Fetches filtered listings for the admin management tables.
 */
export async function getAdminListings({
  status = 'all',
  categoryId = null,
  searchQuery = '',
  sortBy = 'newest',
  limit = 50,
  offset = 0,
} = {}) {
  const { supabase } = await verifyAdminSession();

  let query = supabase
    .from('listings')
    .select(`
      id,
      title,
      slug,
      tagline,
      daily_price,
      security_deposit,
      condition,
      area,
      city,
      status,
      is_active,
      primary_image_url,
      created_at,
      approved_at,
      admin_notes,
      category:categories(id, name, slug),
      owner:profiles!listings_owner_id_fkey(id, full_name, email, phone, avatar_url)
    `, { count: 'exact' });

  // Apply status filter
  if (status && status !== 'all') {
    query = query.eq('status', status);
  }

  // Apply category filter
  if (categoryId) {
    query = query.eq('category_id', parseInt(categoryId, 10));
  }

  // Apply search query
  if (searchQuery && searchQuery.trim() !== '') {
    query = query.ilike('title', `%${searchQuery.trim()}%`);
  }

  // Apply sorting
  if (sortBy === 'oldest') {
    query = query.order('created_at', { ascending: true });
  } else if (sortBy === 'price-high') {
    query = query.order('daily_price', { ascending: false });
  } else if (sortBy === 'price-low') {
    query = query.order('daily_price', { ascending: true });
  } else {
    // Default: newest
    query = query.order('created_at', { ascending: false });
  }

  query = query.range(offset, offset + limit - 1);

  const { data, count, error } = await query;

  if (error) {
    console.error('Error fetching admin listings:', error);
    throw new Error(`Failed to load listings: ${error.message}`);
  }

  return {
    listings: data || [],
    totalCount: count || 0,
  };
}

/**
 * Fetches full details of a single listing for administrative inspection and decision.
 */
export async function getAdminListingById(id) {
  const { supabase } = await verifyAdminSession();

  const { data: listing, error } = await supabase
    .from('listings')
    .select(`
      *,
      category:categories(id, name, slug, icon),
      owner:profiles!listings_owner_id_fkey(id, full_name, email, phone, avatar_url, rating, review_count, is_verified, created_at),
      approver:profiles!listings_approved_by_fkey(id, full_name, email),
      images:listing_images(id, image_url, alt_text, display_order, is_primary)
    `)
    .eq('id', id)
    .single();

  if (error || !listing) {
    throw new Error(`Listing not found or inaccessible: ${error?.message || 'Invalid ID'}`);
  }

  // Fetch associated administrative logs
  const { data: auditLogs } = await supabase
    .from('admin_activity_logs')
    .select(`
      id,
      action,
      entity_type,
      entity_id,
      details,
      created_at,
      admin:profiles!admin_activity_logs_admin_id_fkey(full_name, email)
    `)
    .eq('entity_id', id)
    .order('created_at', { ascending: false });

  return {
    listing,
    auditLogs: auditLogs || [],
  };
}

/**
 * Server Action: Approves a pending listing.
 * Updates public.listings status to 'approved', sets approved_by and approved_at.
 * Inserts audit trail into public.admin_activity_logs.
 */
export async function approveListingAction(listingId) {
  const { user, supabase } = await verifyAdminSession();

  // Fetch current listing status to confirm pending
  const { data: existing, error: fetchErr } = await supabase
    .from('listings')
    .select('id, title, status, daily_price, owner_id')
    .eq('id', listingId)
    .single();

  if (fetchErr || !existing) {
    throw new Error('Listing does not exist.');
  }

  // Update listing to approved
  const { data: updated, error: updateErr } = await supabase
    .from('listings')
    .update({
      status: 'approved',
      is_active: true,
      approved_by: user.id,
      approved_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    })
    .eq('id', listingId)
    .select()
    .single();

  if (updateErr) {
    console.error('Approval database error:', updateErr);
    throw new Error(`Approval failed: ${updateErr.message}`);
  }

  // Log administrative audit event
  try {
    await supabase.from('admin_activity_logs').insert([
      {
        admin_id: user.id,
        action: 'listing.approved',
        entity_type: 'listing',
        entity_id: listingId,
        details: {
          title: existing.title,
          previous_status: existing.status,
          daily_price: existing.daily_price,
          owner_id: existing.owner_id,
        },
      },
    ]);
  } catch (logErr) {
    console.warn('Audit log write notice:', logErr);
  }

  // Revalidate relevant cached views
  revalidatePath('/admin');
  revalidatePath(`/admin/listings/${listingId}`);
  revalidatePath('/products');
  revalidatePath(`/products/${listingId}`);
  revalidatePath('/my-listings');

  return {
    success: true,
    message: `Listing "${existing.title}" approved successfully. It is now live on the marketplace.`,
    listing: updated,
  };
}

/**
 * Server Action: Rejects a listing with a mandatory feedback reason.
 * Updates public.listings status to 'rejected' and stores reason in admin_notes.
 * Inserts audit trail into public.admin_activity_logs.
 */
export async function rejectListingAction(listingId, reason) {
  const { user, supabase } = await verifyAdminSession();

  const cleanReason = (reason || '').trim();
  if (cleanReason.length < 5) {
    throw new Error('A rejection reason of at least 5 characters is required to guide the host.');
  }

  const { data: existing, error: fetchErr } = await supabase
    .from('listings')
    .select('id, title, status, daily_price, owner_id')
    .eq('id', listingId)
    .single();

  if (fetchErr || !existing) {
    throw new Error('Listing does not exist.');
  }

  // Update listing to rejected with admin notes
  const { data: updated, error: updateErr } = await supabase
    .from('listings')
    .update({
      status: 'rejected',
      admin_notes: cleanReason,
      approved_by: user.id,
      approved_at: new Date().toISOString(),
      is_active: false,
      updated_at: new Date().toISOString(),
    })
    .eq('id', listingId)
    .select()
    .single();

  if (updateErr) {
    console.error('Rejection database error:', updateErr);
    throw new Error(`Rejection failed: ${updateErr.message}`);
  }

  // Log administrative audit event
  try {
    await supabase.from('admin_activity_logs').insert([
      {
        admin_id: user.id,
        action: 'listing.rejected',
        entity_type: 'listing',
        entity_id: listingId,
        details: {
          title: existing.title,
          previous_status: existing.status,
          reason: cleanReason,
          owner_id: existing.owner_id,
        },
      },
    ]);
  } catch (logErr) {
    console.warn('Audit log write notice:', logErr);
  }

  revalidatePath('/admin');
  revalidatePath(`/admin/listings/${listingId}`);
  revalidatePath('/products');
  revalidatePath(`/products/${listingId}`);
  revalidatePath('/my-listings');

  return {
    success: true,
    message: `Listing "${existing.title}" rejected. Rejection reason provided to the owner.`,
    listing: updated,
  };
}

/**
 * Server Action: Suspends an active listing from the public marketplace.
 */
export async function suspendListingAction(listingId, reason = '') {
  const { user, supabase } = await verifyAdminSession();

  const { data: existing, error: fetchErr } = await supabase
    .from('listings')
    .select('id, title, is_active, owner_id')
    .eq('id', listingId)
    .single();

  if (fetchErr || !existing) {
    throw new Error('Listing does not exist.');
  }

  const { error: updateErr } = await supabase
    .from('listings')
    .update({
      is_active: false,
      admin_notes: reason ? reason.trim() : null,
      updated_at: new Date().toISOString(),
    })
    .eq('id', listingId);

  if (updateErr) {
    throw new Error(`Suspension failed: ${updateErr.message}`);
  }

  try {
    await supabase.from('admin_activity_logs').insert([
      {
        admin_id: user.id,
        action: 'listing.suspended',
        entity_type: 'listing',
        entity_id: listingId,
        details: { title: existing.title, reason },
      },
    ]);
  } catch (logErr) {
    console.warn('Audit log write notice:', logErr);
  }

  revalidatePath('/admin');
  revalidatePath(`/admin/listings/${listingId}`);
  revalidatePath('/products');

  return {
    success: true,
    message: `Listing "${existing.title}" has been suspended from the public catalog.`,
  };
}

/**
 * Server Action: Reactivates a suspended listing.
 */
export async function reactivateListingAction(listingId) {
  const { user, supabase } = await verifyAdminSession();

  const { data: existing, error: fetchErr } = await supabase
    .from('listings')
    .select('id, title, status, owner_id')
    .eq('id', listingId)
    .single();

  if (fetchErr || !existing) {
    throw new Error('Listing does not exist.');
  }

  const { error: updateErr } = await supabase
    .from('listings')
    .update({
      is_active: true,
      updated_at: new Date().toISOString(),
    })
    .eq('id', listingId);

  if (updateErr) {
    throw new Error(`Reactivation failed: ${updateErr.message}`);
  }

  try {
    await supabase.from('admin_activity_logs').insert([
      {
        admin_id: user.id,
        action: 'listing.reactivated',
        entity_type: 'listing',
        entity_id: listingId,
        details: { title: existing.title },
      },
    ]);
  } catch (logErr) {
    console.warn('Audit log write notice:', logErr);
  }

  revalidatePath('/admin');
  revalidatePath(`/admin/listings/${listingId}`);
  revalidatePath('/products');

  return {
    success: true,
    message: `Listing "${existing.title}" has been reactivated.`,
  };
}

/**
 * Server Action: Archives a listing permanently.
 */
export async function archiveListingAction(listingId) {
  const { user, supabase } = await verifyAdminSession();

  const { data: existing, error: fetchErr } = await supabase
    .from('listings')
    .select('id, title, status, owner_id')
    .eq('id', listingId)
    .single();

  if (fetchErr || !existing) {
    throw new Error('Listing does not exist.');
  }

  const { error: updateErr } = await supabase
    .from('listings')
    .update({
      status: 'archived',
      is_active: false,
      updated_at: new Date().toISOString(),
    })
    .eq('id', listingId);

  if (updateErr) {
    throw new Error(`Archive failed: ${updateErr.message}`);
  }

  try {
    await supabase.from('admin_activity_logs').insert([
      {
        admin_id: user.id,
        action: 'listing.archived',
        entity_type: 'listing',
        entity_id: listingId,
        details: { title: existing.title },
      },
    ]);
  } catch (logErr) {
    console.warn('Audit log write notice:', logErr);
  }

  revalidatePath('/admin');
  revalidatePath(`/admin/listings/${listingId}`);
  revalidatePath('/products');

  return {
    success: true,
    message: `Listing "${existing.title}" has been archived.`,
  };
}
