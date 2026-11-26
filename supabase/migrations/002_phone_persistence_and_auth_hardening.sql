-- ============================================================================
-- Migration: 002_phone_persistence_and_auth_hardening.sql
-- Project: RentIt India (Mumbai)
-- Description: 
--   1. Fixes phone persistence by extracting raw_user_meta_data->>'phone'
--      in public.handle_new_user() on auth.users insert.
--   2. Provides secure authenticated RPC function public.update_my_phone(text)
--      allowing users to update their own phone number without exposing
--      protected fields.
--   3. Preserves all existing RLS policies and profile protection triggers.
-- ============================================================================

-- 1. Hardened handle_new_user with phone extraction
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (
    id,
    email,
    full_name,
    phone,
    avatar_url,
    role,
    can_rent,
    can_host
  )
  VALUES (
    NEW.id,
    COALESCE(NEW.email, ''),
    COALESCE(NEW.raw_user_meta_data->>'full_name', NEW.raw_user_meta_data->>'name', ''),
    NULLIF(TRIM(COALESCE(NEW.raw_user_meta_data->>'phone', '')), ''),
    COALESCE(NEW.raw_user_meta_data->>'avatar_url', ''),
    'user',
    true,
    true
  )
  ON CONFLICT (id) DO UPDATE
  SET
    email = EXCLUDED.email,
    full_name = CASE 
      WHEN profiles.full_name IS NULL OR profiles.full_name = '' THEN EXCLUDED.full_name 
      ELSE profiles.full_name 
    END,
    phone = CASE 
      WHEN profiles.phone IS NULL OR profiles.phone = '' THEN EXCLUDED.phone 
      ELSE profiles.phone 
    END;

  RETURN NEW;
END;
$$;

GRANT EXECUTE ON FUNCTION public.handle_new_user() TO authenticated, service_role;

-- 2. Authenticated RPC function for users to update their own phone number safely
CREATE OR REPLACE FUNCTION public.update_my_phone(new_phone text)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_cleaned text;
BEGIN
  -- Strict authentication guard: caller must be authenticated
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required to update profile phone number';
  END IF;

  v_cleaned := NULLIF(TRIM(new_phone), '');

  -- Format sanity check (allow reasonable international phone formats between 7 and 20 chars)
  IF v_cleaned IS NOT NULL AND (length(v_cleaned) < 7 OR length(v_cleaned) > 20) THEN
    RAISE EXCEPTION 'Invalid phone number format. Please provide a valid phone number (7-20 characters).';
  END IF;

  UPDATE public.profiles
  SET 
    phone = v_cleaned,
    updated_at = now()
  WHERE id = auth.uid();

  RETURN true;
END;
$$;

-- Grant permissions for update_my_phone
REVOKE ALL ON FUNCTION public.update_my_phone(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_my_phone(text) TO authenticated, service_role;
