import { createClient } from '@/lib/supabase/client';

/**
 * Generates a clean, URL-safe slug from a title and appends a short
 * random string to guarantee uniqueness against database unique constraints.
 * Example: "Sony Alpha A7 IV" -> "sony-alpha-a7-iv-4k8f2a"
 */
export function generateSlug(title) {
  const base = (title || 'item')
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 50);

  const randomSuffix = Math.random().toString(36).substring(2, 8);
  return `${base}-${randomSuffix}`;
}

/**
 * Validates an image file before upload.
 * Returns null if valid, or an error string if invalid.
 */
export function validateImageFile(file) {
  if (!file) return 'No file selected.';

  const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif'];
  if (!allowedTypes.includes(file.type)) {
    return 'Invalid file format. Please upload JPEG, PNG, WebP, AVIF, or GIF images.';
  }

  const maxSizeBytes = 5 * 1024 * 1024; // 5 MB
  if (file.size > maxSizeBytes) {
    return `File "${file.name}" exceeds the 5MB size limit.`;
  }

  return null;
}

/**
 * Uploads a single image to the 'listing-images' bucket in the user's directory.
 * Path convention: `${userId}/${listingDraftId}/${timestamp}_${cleanFilename}`
 */
export async function uploadListingImage(file, userId, listingDraftId) {
  const validationError = validateImageFile(file);
  if (validationError) {
    throw new Error(validationError);
  }

  const supabase = createClient();
  const fileExt = file.name.split('.').pop()?.toLowerCase() || 'jpg';
  const cleanName = file.name
    .replace(/\.[^/.]+$/, '')
    .replace(/[^\w-]/g, '_')
    .slice(0, 30);
  const filePath = `${userId}/${listingDraftId}/${Date.now()}_${cleanName}.${fileExt}`;

  const { data, error } = await supabase.storage
    .from('listing-images')
    .upload(filePath, file, {
      cacheControl: '3600',
      upsert: false,
    });

  if (error) {
    console.error('Storage upload error:', error);
    throw new Error(`Failed to upload "${file.name}": ${error.message}`);
  }

  const { data: urlData } = supabase.storage
    .from('listing-images')
    .getPublicUrl(data.path);

  return {
    storagePath: data.path,
    publicUrl: urlData.publicUrl,
  };
}

/**
 * Deletes uploaded images from storage (used for rollback on failed database insert).
 */
export async function removeStorageImages(storagePaths) {
  if (!Array.isArray(storagePaths) || storagePaths.length === 0) return;
  try {
    const supabase = createClient();
    await supabase.storage.from('listing-images').remove(storagePaths);
  } catch (err) {
    console.warn('Storage cleanup notice:', err);
  }
}

/**
 * Submits a new listing along with its images.
 * Strict Security Rules:
 * - Derives owner_id directly from the authenticated session (auth.getUser).
 * - Enforces status = 'pending' (verified by RLS and database trigger).
 * - Handles rollback/cleanup of uploaded files if database insertion fails.
 */
export async function createListing({ listingData, images }) {
  const supabase = createClient();

  // 1. Authenticate user
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    throw new Error('Authentication required. Please sign in to submit a listing.');
  }

  // 2. Validate listing fields
  const title = (listingData.title || '').trim();
  if (title.length < 5) {
    throw new Error('Title must be at least 5 characters long.');
  }

  const description = (listingData.description || '').trim();
  if (description.length < 20) {
    throw new Error('Description must be at least 20 characters long.');
  }

  const dailyPrice = parseInt(listingData.daily_price, 10);
  if (isNaN(dailyPrice) || dailyPrice <= 0) {
    throw new Error('Daily rental price must be a positive number greater than 0.');
  }

  const weeklyPrice = listingData.weekly_price ? parseInt(listingData.weekly_price, 10) : null;
  if (weeklyPrice !== null && (isNaN(weeklyPrice) || weeklyPrice < dailyPrice)) {
    throw new Error('Weekly rental price must be at least equal to the daily price.');
  }

  const monthlyPrice = listingData.monthly_price ? parseInt(listingData.monthly_price, 10) : null;
  if (monthlyPrice !== null && weeklyPrice !== null && (isNaN(monthlyPrice) || monthlyPrice < weeklyPrice)) {
    throw new Error('Monthly rental price must be at least equal to the weekly price.');
  }

  const securityDeposit = listingData.security_deposit !== undefined && listingData.security_deposit !== ''
    ? parseInt(listingData.security_deposit, 10)
    : 0;
  if (isNaN(securityDeposit) || securityDeposit < 0) {
    throw new Error('Security deposit must be zero or a positive amount.');
  }

  const condition = listingData.condition;
  if (!['Like New', 'Good', 'Fair'].includes(condition)) {
    throw new Error('Item condition must be one of: Like New, Good, Fair.');
  }

  const categoryId = parseInt(listingData.category_id, 10);
  if (isNaN(categoryId) || categoryId <= 0) {
    throw new Error('Please select a valid equipment category.');
  }

  if (!Array.isArray(images) || images.length === 0) {
    throw new Error('Please upload at least one image of your item.');
  }

  // 3. Determine primary image
  const primaryImage = images.find((img) => img.isPrimary) || images[0];
  const primaryImageUrl = primaryImage.publicUrl;

  if (!primaryImageUrl) {
    throw new Error('Primary image URL could not be resolved.');
  }

  // 4. Generate unique slug
  const slug = generateSlug(title);

  // 5. Prepare payload matching public.listings schema
  const payload = {
    owner_id: user.id, // Strictly bound to authenticated session
    category_id: categoryId,
    title,
    slug,
    tagline: (listingData.tagline || '').trim() || null,
    description,
    daily_price: dailyPrice,
    weekly_price: weeklyPrice,
    monthly_price: monthlyPrice,
    security_deposit: securityDeposit,
    condition,
    status: 'pending', // Non-admins MUST strictly submit in pending status
    is_active: true,
    area: (listingData.area || 'Sector 29').trim(),
    city: 'Gurugram',
    state: 'Haryana',
    postal_code: (listingData.postal_code || '').trim() || null,
    min_rental_days: Math.max(1, parseInt(listingData.min_rental_days, 10) || 1),
    max_rental_days: Math.max(parseInt(listingData.min_rental_days, 10) || 1, parseInt(listingData.max_rental_days, 10) || 30),
    cancellation_policy: listingData.cancellation_policy || 'Free cancellation up to 24 hours before pickup',
    primary_image_url: primaryImageUrl,
    highlights: Array.isArray(listingData.highlights) ? listingData.highlights.filter(Boolean) : [],
    specs: typeof listingData.specs === 'object' && listingData.specs !== null ? listingData.specs : {},
    box_contents: Array.isArray(listingData.box_contents) ? listingData.box_contents.filter(Boolean) : [],
  };

  // 6. Insert listing row into public.listings
  const { data: newListing, error: insertError } = await supabase
    .from('listings')
    .insert([payload])
    .select()
    .single();

  if (insertError) {
    console.error('Database listing insertion error:', insertError);
    // Cleanup uploaded files on storage
    const storagePaths = images.map((img) => img.storagePath).filter(Boolean);
    await removeStorageImages(storagePaths);
    throw new Error(`Failed to create listing: ${insertError.message}`);
  }

  // 7. Insert image records into public.listing_images
  const imageRows = images.map((img, idx) => ({
    listing_id: newListing.id,
    image_url: img.publicUrl,
    alt_text: title,
    display_order: img.displayOrder !== undefined ? img.displayOrder : idx,
    is_primary: img.publicUrl === primaryImageUrl,
  }));

  const { error: imagesError } = await supabase
    .from('listing_images')
    .insert(imageRows);

  if (imagesError) {
    console.error('Database listing_images error:', imagesError);
    // Warning only — the listing row has primary_image_url set so it is not completely broken
  }

  return {
    success: true,
    listing: newListing,
  };
}

/**
 * Fetches all listings owned by the authenticated user for the /my-listings dashboard.
 */
export async function getOwnerListings() {
  const supabase = createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    throw new Error('Authentication required.');
  }

  const { data, error } = await supabase
    .from('listings')
    .select(`
      *,
      category:categories(id, name, slug, icon),
      images:listing_images(id, image_url, alt_text, display_order, is_primary)
    `)
    .eq('owner_id', user.id)
    .order('created_at', { ascending: false });

  if (error) {
    console.error('Error fetching owner listings:', error);
    throw new Error(`Failed to load your listings: ${error.message}`);
  }

  return data || [];
}

/**
 * Toggles a listing's active status (e.g. pause/resume rental availability).
 */
export async function toggleListingActive(listingId, isActive) {
  const supabase = createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    throw new Error('Authentication required.');
  }

  const { error } = await supabase
    .from('listings')
    .update({ is_active: isActive, updated_at: new Date().toISOString() })
    .eq('id', listingId)
    .eq('owner_id', user.id);

  if (error) {
    console.error('Error toggling listing active status:', error);
    throw new Error(`Failed to update listing: ${error.message}`);
  }

  return { success: true };
}

/**
 * Deletes an owner's listing.
 */
export async function deleteOwnerListing(listingId) {
  const supabase = createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    throw new Error('Authentication required.');
  }

  const { error } = await supabase
    .from('listings')
    .delete()
    .eq('id', listingId)
    .eq('owner_id', user.id);

  if (error) {
    console.error('Error deleting listing:', error);
    throw new Error(`Failed to delete listing: ${error.message}`);
  }

  return { success: true };
}
