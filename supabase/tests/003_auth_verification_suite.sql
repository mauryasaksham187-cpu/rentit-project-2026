-- ============================================================================
-- TEST SUITE: 003_auth_verification_suite.sql
-- Verifies:
--   Test A: Fresh registration & phone number persistence into public.profiles
--   Test C: Duplicate email rejection by unique constraint
--   Test E: Authenticated user phone update via update_my_phone RPC
--   Test E (Security): Non-admin role elevation prevention
-- ============================================================================

\set ON_ERROR_STOP on

BEGIN;

-- ----------------------------------------------------------------------------
-- 1. TEST A: Fresh Registration & Phone Persistence
-- ----------------------------------------------------------------------------
INSERT INTO auth.users (id, email, raw_user_meta_data, created_at, updated_at)
VALUES (
  'a0000001-0000-0000-0000-000000000001',
  'fresh_user@rentit.in',
  '{"full_name": "Aarav Sharma", "phone": "+91 98111 22334", "account_type": "host", "role": "user"}'::jsonb,
  now(),
  now()
);

SELECT 
  'TEST A - Profile Creation' AS test_name,
  id, 
  email, 
  full_name, 
  phone, 
  role,
  (phone = '+91 98111 22334' AND role = 'user') AS passed
FROM public.profiles 
WHERE id = 'a0000001-0000-0000-0000-000000000001';

-- ----------------------------------------------------------------------------
-- 2. TEST C: Duplicate Email Rejection
-- ----------------------------------------------------------------------------
DO $test_c$
BEGIN
  BEGIN
    INSERT INTO auth.users (id, email, raw_user_meta_data, created_at, updated_at)
    VALUES (
      'a0000001-0000-0000-0000-000000000002',
      'fresh_user@rentit.in',
      '{"full_name": "Duplicate Attempter", "phone": "+91 98999 88888"}'::jsonb,
      now(),
      now()
    );
    RAISE EXCEPTION 'TEST C FAILED: Duplicate email should have been rejected!';
  EXCEPTION WHEN unique_violation THEN
    RAISE NOTICE 'TEST C PASSED: Unique email constraint successfully blocked duplicate registration.';
  END;
END;
$test_c$;

SELECT 
  'TEST C - Profile Count Check' AS test_name,
  count(*) AS profile_count,
  (count(*) = 1) AS passed
FROM public.profiles 
WHERE email = 'fresh_user@rentit.in';

-- ----------------------------------------------------------------------------
-- 3. TEST E: Secure Phone Update Method (Authenticated user)
-- ----------------------------------------------------------------------------
SET LOCAL "request.jwt.claim.sub" = 'a0000001-0000-0000-0000-000000000001';
SET LOCAL "request.jwt.claim.role" = 'authenticated';
SET LOCAL "request.jwt.claims" = '{"sub": "a0000001-0000-0000-0000-000000000001", "role": "authenticated"}';
SET LOCAL ROLE authenticated;

SELECT public.update_my_phone('+91 98111 99999') AS update_result;

SELECT 
  'TEST E - Authenticated Phone Update' AS test_name,
  id, 
  phone,
  (phone = '+91 98111 99999') AS passed
FROM public.profiles 
WHERE id = 'a0000001-0000-0000-0000-000000000001';

-- ----------------------------------------------------------------------------
-- 4. TEST E (Security): Ensure non-admin cannot elevate role during profile update
-- ----------------------------------------------------------------------------
UPDATE public.profiles
SET role = 'admin', phone = '+91 98111 77777'
WHERE id = 'a0000001-0000-0000-0000-000000000001';

SELECT 
  'TEST E - Role Protection' AS test_name,
  id, 
  phone, 
  role,
  (role = 'user' AND phone = '+91 98111 77777') AS passed
FROM public.profiles 
WHERE id = 'a0000001-0000-0000-0000-000000000001';

-- Cleanup
ROLLBACK;
