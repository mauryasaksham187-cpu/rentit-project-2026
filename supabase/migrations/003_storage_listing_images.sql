-- ============================================================================
-- Migration: 003_storage_listing_images.sql
-- Project: RentIt India (Mumbai)
-- Description:
--   1. Configures the public 'listing-images' Supabase Storage bucket.
--   2. Sets 5MB file-size limit and restricts allowed MIME types to standard web image formats.
--   3. Creates storage RLS policies ensuring:
--      - Public read access for all listing images.
--      - Authenticated users can only upload into their own folder (auth.uid()).
--      - Authenticated users can only update or delete images in their own folder.
-- ============================================================================

-- 1. Create or update public 'listing-images' bucket
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'listing-images',
  'listing-images',
  true,
  5242880, -- 5 MB (5 * 1024 * 1024 bytes)
  ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif']::text[]
)
ON CONFLICT (id) DO UPDATE SET
  public = true,
  file_size_limit = 5242880,
  allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp', 'image/avif', 'image/gif']::text[];

-- 2. Clean up any existing policies for listing-images to ensure idempotent re-runs
DROP POLICY IF EXISTS "Public can view listing images" ON storage.objects;
DROP POLICY IF EXISTS "Authenticated users upload listing images" ON storage.objects;
DROP POLICY IF EXISTS "Users can update their own listing images" ON storage.objects;
DROP POLICY IF EXISTS "Users can delete their own listing images" ON storage.objects;
-- Clean up truncated legacy policy name if present
DROP POLICY IF EXISTS "Authenticated users can upload listing images to their own fold" ON storage.objects;

-- 3. Public SELECT policy: Anyone can view images in the listing-images bucket
CREATE POLICY "Public can view listing images"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'listing-images');

-- 4. Authenticated INSERT policy: Users can only upload into a subfolder matching their auth.uid()
CREATE POLICY "Authenticated users upload listing images"
  ON storage.objects FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'listing-images'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- 5. Authenticated UPDATE policy: Users can only modify objects within their own auth.uid() folder
CREATE POLICY "Users can update their own listing images"
  ON storage.objects FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'listing-images'
    AND (storage.foldername(name))[1] = auth.uid()::text
  )
  WITH CHECK (
    bucket_id = 'listing-images'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- 6. Authenticated DELETE policy: Users can only delete objects within their own auth.uid() folder
CREATE POLICY "Users can delete their own listing images"
  ON storage.objects FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'listing-images'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );
