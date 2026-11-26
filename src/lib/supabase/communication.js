import { createClient } from '@/lib/supabase/client';

/**
 * Fetches chronological messages for a specific booking.
 * Strictly constrained by RLS to authenticated participants (renter and owner).
 */
export async function getBookingMessages(bookingId) {
  if (!bookingId) return [];

  const supabase = createClient();

  try {
    const { data, error } = await supabase
      .from('booking_messages')
      .select(`
        id,
        booking_id,
        sender_id,
        content,
        is_read,
        read_at,
        created_at,
        sender:profiles!booking_messages_sender_id_fkey (
          id,
          full_name,
          avatar_url
        )
      `)
      .eq('booking_id', bookingId)
      .order('created_at', { ascending: true });

    if (error) {
      console.warn('Notice fetching booking messages:', error.message);
      return [];
    }

    return data || [];
  } catch (err) {
    console.error('getBookingMessages error:', err);
    return [];
  }
}

/**
 * Sends a new private message within a confirmed or active booking.
 */
export async function sendBookingMessage(bookingId, content) {
  if (!bookingId) {
    throw new Error('Booking ID is required.');
  }

  const cleanContent = (content || '').trim();
  if (!cleanContent) {
    throw new Error('Message cannot be empty.');
  }

  if (cleanContent.length > 2000) {
    throw new Error('Message exceeds the 2,000 character limit.');
  }

  const supabase = createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    throw new Error('Authentication required to send messages.');
  }

  const { data, error } = await supabase
    .from('booking_messages')
    .insert([
      {
        booking_id: bookingId,
        sender_id: user.id,
        content: cleanContent,
      },
    ])
    .select(`
      id,
      booking_id,
      sender_id,
      content,
      is_read,
      read_at,
      created_at,
      sender:profiles!booking_messages_sender_id_fkey (
        id,
        full_name,
        avatar_url
      )
    `)
    .single();

  if (error) {
    console.error('Error sending message:', error);
    if (error.message?.includes('violates row-level security policy')) {
      throw new Error('Messaging is only accessible to verified participants of confirmed or active bookings.');
    }
    throw new Error(`Failed to send message: ${error.message}`);
  }

  return {
    success: true,
    message: data,
  };
}

/**
 * Marks incoming messages from the other participant as read.
 */
export async function markBookingMessagesAsRead(bookingId) {
  if (!bookingId) return;

  const supabase = createClient();

  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) return;

    await supabase
      .from('booking_messages')
      .update({
        is_read: true,
        read_at: new Date().toISOString(),
      })
      .eq('booking_id', bookingId)
      .neq('sender_id', user.id)
      .eq('is_read', false);
  } catch (err) {
    console.warn('markBookingMessagesAsRead notice:', err);
  }
}

/**
 * Fetches private pickup and delivery coordination logistics for a booking.
 */
export async function getBookingCoordination(bookingId) {
  if (!bookingId) return null;

  const supabase = createClient();

  try {
    const { data, error } = await supabase
      .from('booking_coordination')
      .select('*')
      .eq('booking_id', bookingId)
      .maybeSingle();

    if (error) {
      console.warn('Notice fetching booking coordination:', error.message);
      return null;
    }

    return data || null;
  } catch (err) {
    console.error('getBookingCoordination error:', err);
    return null;
  }
}

/**
 * Saves or updates pickup and delivery coordination logistics.
 */
export async function saveBookingCoordination(bookingId, coordinationData) {
  if (!bookingId) {
    throw new Error('Booking ID is required.');
  }

  const supabase = createClient();

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    throw new Error('Authentication required to save coordination details.');
  }

  const payload = {
    booking_id: bookingId,
    pickup_address: coordinationData.pickup_address?.trim() || null,
    pickup_landmark: coordinationData.pickup_landmark?.trim() || null,
    pickup_instructions: coordinationData.pickup_instructions?.trim() || null,
    pickup_time_slot: coordinationData.pickup_time_slot?.trim() || null,
    delivery_address: coordinationData.delivery_address?.trim() || null,
    delivery_landmark: coordinationData.delivery_landmark?.trim() || null,
    delivery_instructions: coordinationData.delivery_instructions?.trim() || null,
    delivery_time_slot: coordinationData.delivery_time_slot?.trim() || null,
    last_updated_by: user.id,
    updated_at: new Date().toISOString(),
  };

  const { data, error } = await supabase
    .from('booking_coordination')
    .upsert(payload, { onConflict: 'booking_id' })
    .select('*')
    .single();

  if (error) {
    console.error('Error saving booking coordination:', error);
    throw new Error(`Failed to save coordination details: ${error.message}`);
  }

  return {
    success: true,
    coordination: data,
  };
}

/**
 * Fetches in-app notifications for the authenticated user with unread counter.
 */
export async function getUserNotifications(limit = 30) {
  const supabase = createClient();

  try {
    const {
      data: { user },
      error: authError,
    } = await supabase.auth.getUser();

    if (authError || !user) {
      return { notifications: [], unreadCount: 0 };
    }

    const { data, error } = await supabase
      .from('notifications')
      .select('*')
      .eq('user_id', user.id)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) {
      console.warn('Notice querying notifications:', error.message);
      return { notifications: [], unreadCount: 0 };
    }

    const notifications = data || [];
    const unreadCount = notifications.filter((n) => !n.is_read).length;

    return {
      notifications,
      unreadCount,
    };
  } catch (err) {
    console.error('getUserNotifications error:', err);
    return { notifications: [], unreadCount: 0 };
  }
}

/**
 * Marks a specific notification as read.
 */
export async function markNotificationAsRead(notificationId) {
  if (!notificationId) return;

  const supabase = createClient();

  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) return;

    await supabase
      .from('notifications')
      .update({
        is_read: true,
        read_at: new Date().toISOString(),
      })
      .eq('id', notificationId)
      .eq('user_id', user.id);
  } catch (err) {
    console.warn('markNotificationAsRead error:', err);
  }
}

/**
 * Marks all unread notifications for current user as read.
 */
export async function markAllNotificationsAsRead() {
  const supabase = createClient();

  try {
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) return;

    await supabase
      .from('notifications')
      .update({
        is_read: true,
        read_at: new Date().toISOString(),
      })
      .eq('user_id', user.id)
      .eq('is_read', false);
  } catch (err) {
    console.warn('markAllNotificationsAsRead error:', err);
  }
}
