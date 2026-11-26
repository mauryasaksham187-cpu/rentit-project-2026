-- ============================================================================
-- RENTIT MIGRATION 005: COMMUNICATION & HANDOVER COORDINATION SYSTEM
-- ============================================================================
-- Description:
-- 1. Creates `booking_messages` for secure, private booking-specific messaging.
-- 2. Creates `booking_coordination` for private pickup/delivery handover logistics.
-- 3. Creates `notifications` for in-app alerts (messages, booking transitions).
-- 4. Establishes strict Row-Level Security (RLS) restricting access solely to
--    verified booking participants (renter and owner) or platform administrators.
-- 5. Implements automated triggers generating notifications on messages and
--    booking lifecycle status transitions.
-- 6. Enables Supabase Realtime publication on messages and notifications.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. BOOKING MESSAGES TABLE
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.booking_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  content text NOT NULL CHECK (length(trim(content)) > 0 AND length(content) <= 2000),
  is_read boolean NOT NULL DEFAULT false,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Indexes for lightning-fast chronological conversation queries
CREATE INDEX IF NOT EXISTS idx_booking_messages_booking_id ON public.booking_messages(booking_id, created_at ASC);
CREATE INDEX IF NOT EXISTS idx_booking_messages_sender_id ON public.booking_messages(sender_id);
CREATE INDEX IF NOT EXISTS idx_booking_messages_unread ON public.booking_messages(booking_id, sender_id) WHERE is_read = false;

-- Enable RLS
ALTER TABLE public.booking_messages ENABLE ROW LEVEL SECURITY;

-- Policy: Only verified booking participants or admins can view messages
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

-- Policy: Only authenticated participants can send messages; sender_id must be auth.uid()
-- Chat is accessible once the booking is confirmed, active, completed, or disputed
DROP POLICY IF EXISTS "Participants can send booking messages" ON public.booking_messages;
CREATE POLICY "Participants can send booking messages"
  ON public.booking_messages FOR INSERT
  TO authenticated
  WITH CHECK (
    sender_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = booking_messages.booking_id
      AND (b.renter_id = auth.uid() OR b.owner_id = auth.uid())
      AND b.status IN ('confirmed', 'active', 'completed', 'disputed')
    )
  );

-- Policy: Recipients can mark incoming messages as read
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

-- ----------------------------------------------------------------------------
-- 2. BOOKING COORDINATION TABLE (Pickup & Delivery Private Logistics)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.booking_coordination (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL UNIQUE REFERENCES public.bookings(id) ON DELETE CASCADE,
  -- Self Pickup Logistics (provided by equipment owner)
  pickup_address text,
  pickup_landmark text,
  pickup_instructions text,
  pickup_time_slot text,
  -- Doorstep Delivery Logistics (provided by renter, confirmed by owner)
  delivery_address text,
  delivery_landmark text,
  delivery_instructions text,
  delivery_time_slot text,
  last_updated_by uuid REFERENCES public.profiles(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- Index for lookup
CREATE INDEX IF NOT EXISTS idx_booking_coordination_booking_id ON public.booking_coordination(booking_id);

-- Enable RLS
ALTER TABLE public.booking_coordination ENABLE ROW LEVEL SECURITY;

-- Policy: Only verified booking participants or admins can view coordination details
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

-- Policy: Participants can insert coordination record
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
  );

-- Policy: Participants can update coordination details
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
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.bookings b
      WHERE b.id = booking_coordination.booking_id
      AND (b.renter_id = auth.uid() OR b.owner_id = auth.uid())
    )
  );

-- ----------------------------------------------------------------------------
-- 3. IN-APP NOTIFICATIONS TABLE
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  booking_id uuid REFERENCES public.bookings(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (type IN (
    'new_message',
    'booking_accepted',
    'booking_rejected',
    'booking_active',
    'booking_completed',
    'coordination_updated'
  )),
  title text NOT NULL,
  message text NOT NULL,
  link text,
  is_read boolean NOT NULL DEFAULT false,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- Indexes for notification feed and unread counter
CREATE INDEX IF NOT EXISTS idx_notifications_user_id ON public.notifications(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_unread ON public.notifications(user_id) WHERE is_read = false;

-- Enable RLS
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- Policy: Users can view their own notifications
DROP POLICY IF EXISTS "Users can view own notifications" ON public.notifications;
CREATE POLICY "Users can view own notifications"
  ON public.notifications FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

-- Policy: Users can update their own notifications (e.g. mark as read)
DROP POLICY IF EXISTS "Users can update own notifications" ON public.notifications;
CREATE POLICY "Users can update own notifications"
  ON public.notifications FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

-- Policy: Authenticated users can insert notifications for booking peers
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
-- 4. AUTOMATED DATABASE TRIGGERS FOR NOTIFICATIONS
-- ----------------------------------------------------------------------------

-- A. Trigger: Automatic notification on new booking message
CREATE OR REPLACE FUNCTION public.handle_new_booking_message_notification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_booking record;
  v_recipient_id uuid;
  v_sender_name text;
BEGIN
  -- Look up booking participants
  SELECT id, renter_id, owner_id INTO v_booking
  FROM public.bookings
  WHERE id = NEW.booking_id;

  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  -- Determine recipient (the other participant in the booking)
  IF NEW.sender_id = v_booking.renter_id THEN
    v_recipient_id := v_booking.owner_id;
  ELSE
    v_recipient_id := v_booking.renter_id;
  END IF;

  -- Get sender name
  SELECT full_name INTO v_sender_name
  FROM public.profiles
  WHERE id = NEW.sender_id;

  IF v_sender_name IS NULL OR trim(v_sender_name) = '' THEN
    v_sender_name := 'Booking Participant';
  END IF;

  -- Insert notification for recipient
  INSERT INTO public.notifications (
    user_id,
    booking_id,
    type,
    title,
    message,
    link
  ) VALUES (
    v_recipient_id,
    NEW.booking_id,
    'new_message',
    'New message from ' || v_sender_name,
    substring(NEW.content from 1 for 120),
    CASE
      WHEN v_recipient_id = v_booking.owner_id THEN '/my-listings'
      ELSE '/my-bookings'
    END
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_new_booking_message_notification ON public.booking_messages;
CREATE TRIGGER trg_new_booking_message_notification
  AFTER INSERT ON public.booking_messages
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_new_booking_message_notification();

-- B. Trigger: Automatic notifications on booking lifecycle transitions
CREATE OR REPLACE FUNCTION public.handle_booking_lifecycle_notification()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_listing_title text;
BEGIN
  -- Only fire on actual status transition
  IF OLD.status = NEW.status THEN
    RETURN NEW;
  END IF;

  -- Get listing title
  SELECT title INTO v_listing_title
  FROM public.listings
  WHERE id = NEW.listing_id;

  IF v_listing_title IS NULL THEN
    v_listing_title := 'Equipment Rental';
  END IF;

  -- Case 1: Pending -> Confirmed (Owner accepted booking)
  IF OLD.status = 'pending' AND NEW.status = 'confirmed' THEN
    INSERT INTO public.notifications (
      user_id,
      booking_id,
      type,
      title,
      message,
      link
    ) VALUES (
      NEW.renter_id,
      NEW.id,
      'booking_accepted',
      'Booking Request Accepted! 🎉',
      'Your request for "' || v_listing_title || '" is confirmed by the host. Coordinate pickup or delivery now.',
      '/my-bookings'
    );
  END IF;

  -- Case 2: -> Cancelled
  IF NEW.status = 'cancelled' THEN
    -- If cancelled by owner, notify renter
    IF NEW.cancelled_by = NEW.owner_id THEN
      INSERT INTO public.notifications (
        user_id,
        booking_id,
        type,
        title,
        message,
        link
      ) VALUES (
        NEW.renter_id,
        NEW.id,
        'booking_rejected',
        'Booking Request Declined',
        COALESCE(NEW.cancellation_reason, 'Your rental request was declined by the equipment owner.'),
        '/my-bookings'
      );
    -- If cancelled by renter, notify owner
    ELSIF NEW.cancelled_by = NEW.renter_id THEN
      INSERT INTO public.notifications (
        user_id,
        booking_id,
        type,
        title,
        message,
        link
      ) VALUES (
        NEW.owner_id,
        NEW.id,
        'booking_rejected',
        'Reservation Cancelled by Renter',
        COALESCE(NEW.cancellation_reason, 'The renter cancelled their reservation for "' || v_listing_title || '".'),
        '/my-listings'
      );
    END IF;
  END IF;

  -- Case 3: Confirmed -> Active (Equipment handed over)
  IF OLD.status = 'confirmed' AND NEW.status = 'active' THEN
    INSERT INTO public.notifications (
      user_id,
      booking_id,
      type,
      title,
      message,
      link
    ) VALUES (
      NEW.renter_id,
      NEW.id,
      'booking_active',
      'Equipment Handed Over • Rental Active',
      'Your rental for "' || v_listing_title || '" is now active. Return is scheduled on ' || NEW.end_date || '.',
      '/my-bookings'
    );
  END IF;

  -- Case 4: Active -> Completed (Equipment returned)
  IF OLD.status = 'active' AND NEW.status = 'completed' THEN
    INSERT INTO public.notifications (
      user_id,
      booking_id,
      type,
      title,
      message,
      link
    ) VALUES (
      NEW.renter_id,
      NEW.id,
      'booking_completed',
      'Rental Completed • Return Verified',
      'Equipment return for "' || v_listing_title || '" has been verified by the host. Thank you for renting on RentIt!',
      '/my-bookings'
    );
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_booking_lifecycle_notification ON public.bookings;
CREATE TRIGGER trg_booking_lifecycle_notification
  AFTER UPDATE OF status ON public.bookings
  FOR EACH ROW
  EXECUTE FUNCTION public.handle_booking_lifecycle_notification();

-- ----------------------------------------------------------------------------
-- 5. ENABLE SUPABASE REALTIME PUBLICATION
-- ----------------------------------------------------------------------------
DO $$
BEGIN
  -- Safely add tables to supabase_realtime publication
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

-- ----------------------------------------------------------------------------
-- 6. SQL TABLE GRANTS FOR AUTHENTICATED AND SERVICE_ROLE
-- ----------------------------------------------------------------------------
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.booking_messages TO authenticated;
GRANT ALL ON TABLE public.booking_messages TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.booking_coordination TO authenticated;
GRANT ALL ON TABLE public.booking_coordination TO service_role;

GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.notifications TO authenticated;
GRANT ALL ON TABLE public.notifications TO service_role;

GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA public TO authenticated, service_role;

GRANT EXECUTE ON FUNCTION public.handle_new_booking_message_notification() TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION public.handle_booking_lifecycle_notification() TO authenticated, service_role;
