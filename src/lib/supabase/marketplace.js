import { categories as staticCategories } from '@/constants/categories';
import { createClient } from '@/lib/supabase/client';

/**
 * Retrieves the Supabase client for marketplace catalog operations.
 * Uses public publishable/anon key client to enable universal usage across
 * both Server Components and Client Components without bundling next/headers.
 */
function getSupabase() {
  return createClient();
}

/**
 * Fetches all active categories from public.categories with real counts
 * derived from approved, active listings in public.listings.
 */
export async function getCategories() {
  try {
    const supabase = await getSupabase();
    const [{ data, error }, { data: activeListings, error: listingsErr }] = await Promise.all([
      supabase
        .from('categories')
        .select('*')
        .eq('is_active', true)
        .order('sort_order', { ascending: true }),
      supabase
        .from('listings')
        .select('category_id')
        .eq('status', 'approved')
        .eq('is_active', true),
    ]);

    if (error || !data || data.length === 0) {
      if (error && process.env.NODE_ENV === 'development') {
        console.warn('Supabase categories query notice:', error.message);
      }
      return staticCategories.map((cat) => ({ ...cat, productCount: 0 }));
    }

    const liveCounts = new Map();
    if (!listingsErr && Array.isArray(activeListings)) {
      for (const row of activeListings) {
        if (row.category_id) {
          liveCounts.set(row.category_id, (liveCounts.get(row.category_id) || 0) + 1);
        }
      }
    }

    // Merge database category metadata with live listing counts and layout defaults
    return data.map((cat, idx) => {
      const fallback =
        staticCategories.find((c) => c.slug === cat.slug) ||
        staticCategories[idx % staticCategories.length];
      return {
        id: cat.id,
        name: cat.name,
        slug: cat.slug,
        icon: cat.icon || fallback?.icon || 'Compass',
        gradient: cat.gradient || fallback?.gradient || 'from-amber-500 to-orange-600',
        description: cat.description || fallback?.description || '',
        popularItems:
          Array.isArray(cat.popular_items) && cat.popular_items.length > 0
            ? cat.popular_items
            : fallback?.popularItems || [],
        productCount: liveCounts.get(cat.id) ?? 0,
        image:
          cat.image_url ||
          fallback?.image ||
          'https://images.unsplash.com/photo-1516035069371-29a1b244cc32?auto=format&fit=crop&w=800&q=80',
        sortOrder: cat.sort_order,
      };
    });
  } catch (err) {
    if (process.env.NODE_ENV === 'development') {
      console.warn('Error fetching categories from Supabase:', err);
    }
    return staticCategories.map((cat) => ({ ...cat, productCount: 0 }));
  }
}

/**
 * Maps a database listing row + related images + public owner profile
 * to the standardized Product interface expected by RentIt components.
 */
export function mapDatabaseListingToProduct(listing, ownerProfile = null) {
  const primaryImg = listing.primary_image_url || '';
  
  // Collect and sort gallery images
  let gallery = [];
  if (Array.isArray(listing.images) && listing.images.length > 0) {
    gallery = listing.images
      .slice()
      .sort((a, b) => (a.display_order ?? 0) - (b.display_order ?? 0))
      .map((img) => img.image_url)
      .filter(Boolean);
  }
  if (gallery.length === 0 && primaryImg) {
    gallery = [primaryImg];
  }

  const categoryName = listing.category?.name || 'Equipment';
  const categorySlug = listing.category?.slug || 'all';

  return {
    id: listing.id,
    title: listing.title,
    slug: listing.slug,
    tagline: listing.tagline || '',
    description: listing.description || '',
    category: categorySlug,
    categoryName: categoryName,
    price: {
      daily: listing.daily_price,
      weekly: listing.weekly_price || Math.round(listing.daily_price * 6),
      monthly: listing.monthly_price || Math.round(listing.daily_price * 22),
      deposit: listing.security_deposit || 0,
    },
    rating: ownerProfile?.rating ? Number(ownerProfile.rating) : 5.0,
    reviewCount: ownerProfile?.review_count ?? 0,
    location: {
      area: listing.area || 'Sector 29',
      city: listing.city || 'Gurugram',
      state: listing.state || 'Haryana',
    },
    owner: {
      id: ownerProfile?.id || listing.owner_id,
      name: ownerProfile?.full_name || 'RentIt Verified Host',
      avatar: ownerProfile?.avatar_url || null,
      verified: ownerProfile?.is_verified ?? true,
      superOwner: ownerProfile?.is_super_owner ?? false,
      rating: ownerProfile?.rating ? Number(ownerProfile.rating) : 5.0,
      reviewCount: ownerProfile?.review_count ?? 0,
      responseRate: ownerProfile?.response_rate || '100%',
      responseTime: ownerProfile?.response_time || 'Within 15 mins',
      joined: 'Member since 2024',
    },
    condition: listing.condition || 'Like New',
    status: listing.status,
    isActive: Boolean(listing.is_active),
    available: Boolean(listing.is_active && listing.status === 'approved'),
    featured: true,
    trending: true,
    minRentalDays: listing.min_rental_days || 1,
    maxRentalDays: listing.max_rental_days || 30,
    cancellationPolicy: listing.cancellation_policy || 'Free cancellation up to 24 hours before pickup',
    image: primaryImg || gallery[0] || '',
    images: gallery,
    highlights: Array.isArray(listing.highlights) ? listing.highlights : [],
    specs: typeof listing.specs === 'object' && listing.specs !== null ? listing.specs : {},
    boxContents: Array.isArray(listing.box_contents) ? listing.box_contents : [],
    reviews: [],
    isLive: Boolean(listing.is_active && listing.status === 'approved'),
  };
}

/**
 * Fetches all publicly active and approved listings from public.listings.
 * Strictly adheres to RLS: status = 'approved' AND is_active = true.
 * Fetches public owner profiles from public.public_profiles to protect private info.
 * Never returns hardcoded demo/sample products.
 */
export async function getPublicListings() {
  try {
    const supabase = await getSupabase();

    // 1. Fetch approved and active listings with joined categories and images
    const { data: listings, error } = await supabase
      .from('listings')
      .select(`
        *,
        category:categories(id, name, slug, icon),
        images:listing_images(id, image_url, alt_text, display_order, is_primary)
      `)
      .eq('status', 'approved')
      .eq('is_active', true)
      .order('created_at', { ascending: false });

    if (error) {
      if (process.env.NODE_ENV === 'development') {
        console.warn('Supabase listings query notice:', error.message);
      }
      return [];
    }

    if (!listings || listings.length === 0) {
      return [];
    }

    const approvedActive = listings.filter(
      (l) => l.status === 'approved' && l.is_active === true
    );
    if (approvedActive.length === 0) {
      return [];
    }

    // 2. Fetch public owner profiles safely (hiding private email, phone, role)
    const ownerIds = [...new Set(approvedActive.map((l) => l.owner_id).filter(Boolean))];
    let ownerProfilesMap = new Map();

    if (ownerIds.length > 0) {
      try {
        const { data: owners } = await supabase
          .from('public_profiles')
          .select('*')
          .in('id', ownerIds);

        if (owners) {
          owners.forEach((o) => ownerProfilesMap.set(o.id, o));
        }
      } catch (ownerErr) {
        console.warn('Unable to fetch owner public_profiles:', ownerErr);
      }
    }

    // 3. Map database rows to UI Product interface
    return approvedActive.map((l) =>
      mapDatabaseListingToProduct(l, ownerProfilesMap.get(l.owner_id))
    );
  } catch (err) {
    if (process.env.NODE_ENV === 'development') {
      console.warn('Error fetching listings from Supabase:', err);
    }
    return [];
  }
}

/**
 * Fetches a single listing by slug or ID from public.listings.
 * Checks for approved status and public visibility.
 */
export async function getListingBySlugOrId(slugOrId) {
  try {
    if (!slugOrId || typeof slugOrId !== 'string') {
      return null;
    }

    const supabase = await getSupabase();

    // UUID regex check
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(slugOrId);

    let query = supabase
      .from('listings')
      .select(`
        *,
        category:categories(id, name, slug, icon),
        images:listing_images(id, image_url, alt_text, display_order, is_primary)
      `)
      .eq('status', 'approved')
      .eq('is_active', true);

    if (isUuid) {
      query = query.or(`slug.eq.${slugOrId},id.eq.${slugOrId}`);
    } else {
      query = query.eq('slug', slugOrId);
    }

    const { data: listing, error } = await query.maybeSingle();

    if (error || !listing || listing.status !== 'approved' || listing.is_active !== true) {
      return null;
    }

    // Fetch owner public profile
    let ownerProfile = null;
    if (listing.owner_id) {
      const { data: owner } = await supabase
        .from('public_profiles')
        .select('*')
        .eq('id', listing.owner_id)
        .maybeSingle();
      if (owner) ownerProfile = owner;
    }

    return mapDatabaseListingToProduct(listing, ownerProfile);
  } catch (err) {
    if (process.env.NODE_ENV === 'development') {
      console.warn('Error fetching single listing from Supabase:', err);
    }
    return null;
  }
}

/**
 * Fetches related approved listings from the same category.
 */
export async function getRelatedListings(currentId, categorySlug, limit = 4) {
  try {
    const all = await getPublicListings();
    return all
      .filter((p) => p.id !== currentId && p.category === categorySlug)
      .slice(0, limit);
  } catch {
    return [];
  }
}
