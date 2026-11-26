-- ============================================================================
-- RENTIT MIGRATION 006: FIX COMMUNICATION & NOTIFICATION PERMISSIONS
-- ============================================================================
-- Description:
-- Fixes "permission denied for table booking_messages" error by granting
-- table-level SQL permissions (SELECT, INSERT, UPDATE, DELETE) to the
-- `authenticated` role and `service_role` on:
-- 1. `public.booking_messages`
-- 2. `public.booking_coordination`
-- 3. `public.notifications`
--
-- Row-Level Security (RLS) remains fully enabled and strictly enforces:
-- - Only booking participants (renter and owner) can read or send messages.
-- - sender_id must match auth.uid().
-- - Messages can only be sent on valid booking statuses (confirmed, active, completed, disputed).
-- - Notifications can only be viewed and upda
ted by their owner.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. TABLE GRANTS TO AUTHENTICATED AND SERVICE_ROLE
-- ----------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.booking_messages TO authenticated;
GRANT ALL ON TABLE public.booking_messages TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.booking_coordination TO authenticated;
GRANT ALL ON TABLE public.booking_coordination TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.notifications TO authenticated;
GRANT ALL ON TABLE public.notifications TO service_role;

-- Ensure sequences in schema public can be used if any exist
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;

-- Grant execution on trigger functions
GRANT EXECUTE ON FUNCTION public.handle_new_booking_message_notification() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.handle_booking_lifecycle_notification() TO authenticated, service_role;

-- ----------------------------------------------------------------------------
-- 2. RE-VERIFY & HARDEN ROW LEVEL SECURITY POLICIES
-- ----------------------------------------------------------------------------
ALTER TABLE public.booking_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.booking_coordination ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- BOOKING MESSAGES: SELECT
DROP POLICY IF EXISTS "Participants can view booking messages" ON public.booking_messages;
CREATE POLICY "Participants can view booking messages"
  ON public.booking_messages FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = booking_messages.booking_id
      AND (b.renter_id = auth.uid() OR b.owner_id = auth.uid())
    )
    OR public.is_admin()
  );

-- BOOKING MESSAGES: INSERT
-- Enforces:
-- 1. sender_id matches auth.uid() (cannot forge sender)
-- 2. Caller is the verified renter or owner of the booking
-- 3. Booking is in an allowed status (confirmed, active, completed, disputed)
DROP POLICY IF EXISTS "Participants can send booking messages" ON public.booking_messages;
CREATE POLICY "Participants can send booking messages"
  ON public.booking_messages FOR INSERT
  TO authenticated
  WITH CHECK (
    sender_id = auth.uid()
    AND (
      EXISTS (
        SELECT 1 FROM public.bookings b
        WHERE b.id = booking_messages.booking_id
        AND (b.renter_id = auth.uid() OR b.owner_id = auth.uid())
        AND b.status IN ('confirmed', 'active', 'completed', 'disputed')
      )
      OR public.is_admin()
    )
  );

-- BOOKING MESSAGES: UPDATE
-- Enforces that only recipients can update is_read status
DROP POLICY IF EXISTS "Recipients can mark messages as read" ON public.booking_messages;
CREATE POLICY "Recipients can mark messages as read"
  ON public.booking_messages FOR UPDATE
  TO authenticated
  USING (
    sender_id <> auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = booking_messages.booking_id
      AND (b.renter_id = auth.uid() OR b.owner_id = auth.uid())
    )
  )
  WITH CHECK (
    sender_id <> auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = booking_messages.booking_id
      AND (b.renter_id = auth.uid() OR b.owner_id = auth.uid())
    )
  );

-- BOOKING COORDINATION: SELECT, INSERT, UPDATE
DROP POLICY IF EXISTS "Participants can view booking coordination" ON public.booking_coordination;
CREATE POLICY "Participants can view booking coordination"
  ON public.booking_coordination FOR SELECT
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = booking_coordination.booking_id
      AND (b.renter_id = auth.uid() OR b.owner_id = auth.uid())
    )
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "Participants can insert booking coordination" ON public.booking_coordination;
CREATE POLICY "Participants can insert booking coordination"
  ON public.booking_coordination FOR INSERT
  TO authenticated
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = booking_coordination.booking_id
      AND (b.renter_id = auth.uid() OR b.owner_id = auth.uid())
    )
    OR public.is_admin()
  );

DROP POLICY IF EXISTS "Participants can update booking coordination" ON public.booking_coordination;
CREATE POLICY "Participants can update booking coordination"
  ON public.booking_coordination FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = booking_coordination.booking_id
      AND (b.renter_id = auth.uid() OR b.owner_id = auth.uid())
    )
    OR public.is_admin()
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = booking_coordination.booking_id
      AND (b.renter_id = auth.uid() OR b.owner_id = auth.uid())
    )
    OR public.is_admin()
  );

-- NOTIFICATIONS: SELECT, UPDATE, INSERT
DROP POLICY IF EXISTS "Users can view own notifications" ON public.notifications;
CREATE POLICY "Users can view own notifications"
  ON public.notifications FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

DROP POLICY IF EXISTS "Users can update own notifications" ON public.notifications;
CREATE POLICY "Users can update own notifications"
  ON public.notifications FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS "Users can insert notifications for peers" ON public.notifications;
CREATE POLICY "Users can insert notifications for peers"
  ON public.notifications FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = notifications.booking_id
      AND (b.renter_id = auth.uid() OR b.owner_id = auth.uid())
    )
    OR public.is_admin()
  );

-- ----------------------------------------------------------------------------
-- 3. ENSURE REALTIME PUBLICATION
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.booking_messages;
    EXCEPTION WHEN duplicate_object THEN
      NULL;
    END;

    BEGIN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
    EXCEPTION WHEN duplicate_object THEN
      NULL;
    END;
  END IF;
END $$;
