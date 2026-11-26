'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import {
  Bell,
  MessageSquare,
  CheckCircle2,
  XCircle,
  ShieldCheck,
  Check,
  Loader2,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  getUserNotifications,
  markNotificationAsRead,
  markAllNotificationsAsRead,
} from '@/lib/supabase/communication';

// Helper: Format notification time
function formatNotificationTime(isoString) {
  if (!isoString) return '';
  try {
    const d = new Date(isoString);
    const now = new Date();
    const diffMs = now.getTime() - d.getTime();
    const diffMinutes = Math.floor(diffMs / 60000);
    const diffHours = Math.floor(diffMinutes / 60);
    const diffDays = Math.floor(diffHours / 24);

    if (diffMinutes < 1) return 'Just now';
    if (diffMinutes < 60) return `${diffMinutes}m ago`;
    if (diffHours < 24) return `${diffHours}h ago`;
    if (diffDays === 1) return 'Yesterday';
    return `${diffDays}d ago`;
  } catch {
    return '';
  }
}

// Icon selector based on notification type
function getNotificationIcon(type) {
  switch (type) {
    case 'new_message':
      return <MessageSquare className="h-4 w-4 text-[#E07A5F]" />;
    case 'booking_accepted':
    case 'payment_received':
      return <CheckCircle2 className="h-4 w-4 text-emerald-600" />;
    case 'booking_awaiting_payment':
    case 'booking_expired':
    case 'payment_conflict_refund':
      return <Bell className="h-4 w-4 text-orange-600" />;
    case 'booking_rejected':
    case 'booking_disputed':
      return <XCircle className="h-4 w-4 text-rose-600" />;
    case 'booking_active':
      return <ShieldCheck className="h-4 w-4 text-blue-600" />;
    case 'booking_completed':
      return <CheckCircle2 className="h-4 w-4 text-emerald-600" />;
    default:
      return <Bell className="h-4 w-4 text-amber-600" />;
  }
}

export default function NotificationBell({ user }) {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const dropdownRef = useRef(null);

  const userId = user?.id;

  // 1. Fetch notifications for current authenticated user
  const loadNotifications = useCallback(async () => {
    if (!userId) return;
    try {
      const data = await getUserNotifications(25);
      setNotifications(data.notifications || []);
      setUnreadCount(data.unreadCount || 0);
    } catch (err) {
      console.warn('Notice loading notifications:', err);
    }
  }, [userId]);

  useEffect(() => {
    if (userId) {
      loadNotifications();
    } else {
      setNotifications([]);
      setUnreadCount(0);
    }
  }, [userId, loadNotifications]);

  // 2. Realtime listener for incoming notifications
  // Lifecycle rules:
  // - Channel identifier is unique per mounted instance to prevent collisions between
  //   desktop and mobile navbars or React Strict Mode remounts.
  // - All .on('postgres_changes', ...) callbacks are registered BEFORE calling .subscribe().
  // - Channels are never reused after subscribing.
  // - Cleanly removed via supabase.removeChannel(channel) on unmount or user change.
  useEffect(() => {
    if (!userId) return;

    let isMounted = true;
    const supabase = createClient();

    // Unique channel identifier per subscription lifecycle
    const uniqueChannelName = `user_notifications_${userId}_${Math.random().toString(36).substring(2, 9)}`;
    const channel = supabase.channel(uniqueChannelName);

    // Register event listeners BEFORE calling subscribe()
    channel
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'notifications',
          filter: `user_id=eq.${userId}`,
        },
        (payload) => {
          if (!isMounted) return;
          const newNotif = payload.new;
          if (!newNotif) return;

          setNotifications((prev) => {
            if (prev.some((n) => n.id === newNotif.id)) return prev;
            return [newNotif, ...prev];
          });
          setUnreadCount((c) => c + 1);
        }
      )
      .subscribe((status, err) => {
        if (err) {
          console.warn('Notification Realtime subscription status:', status, err);
        }
      });

    return () => {
      isMounted = false;
      supabase.removeChannel(channel);
    };
  }, [userId]);

  // Close on outside click
  useEffect(() => {
    if (!isOpen) return;
    const handleClickOutside = (e) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target)) {
        setIsOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen]);

  // Handle Mark All As Read
  const handleMarkAllRead = async () => {
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    setUnreadCount(0);
    await markAllNotificationsAsRead();
  };

  // Handle Click Single Notification
  const handleNotificationClick = async (notif) => {
    if (!notif.is_read) {
      setNotifications((prev) =>
        prev.map((n) => (n.id === notif.id ? { ...n, is_read: true } : n))
      );
      setUnreadCount((c) => Math.max(0, c - 1));
      await markNotificationAsRead(notif.id);
    }
    setIsOpen(false);
    if (notif.link) {
      router.push(notif.link);
    }
  };

  if (!user) return null;

  return (
    <div className="relative" ref={dropdownRef}>
      {/* Bell Button */}
      <button
        type="button"
        onClick={() => setIsOpen((prev) => !prev)}
        className="relative flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-full border border-[#F4DDD0] bg-white text-[#5C4D44] hover:bg-[#FAF2EC] hover:text-[#231C18] transition-colors cursor-pointer"
        aria-label="View notifications"
      >
        <Bell className="h-4 w-4" />
        {unreadCount > 0 && (
          <span className="absolute -top-1 -right-1 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-[#E07A5F] px-1 text-[10px] font-extrabold text-white shadow-xs animate-scale-in">
            {unreadCount > 9 ? '9+' : unreadCount}
          </span>
        )}
      </button>

      {/* Notifications Dropdown */}
      {isOpen && (
        <div className="absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl border border-[#F4DDD0] bg-white p-3 shadow-xl z-50 animate-fade-in text-stone-900">
          {/* Header */}
          <div className="flex items-center justify-between pb-2.5 border-b border-stone-100 px-1">
            <div className="flex items-center gap-1.5">
              <h4 className="text-xs font-bold text-stone-900">Notifications</h4>
              {unreadCount > 0 && (
                <span className="rounded-full bg-[#FAF2EC] px-1.5 py-0.2 text-[10px] font-extrabold text-[#E07A5F]">
                  {unreadCount} new
                </span>
              )}
            </div>

            {unreadCount > 0 && (
              <button
                type="button"
                onClick={handleMarkAllRead}
                className="text-[11px] font-semibold text-[#E07A5F] hover:underline cursor-pointer"
              >
                Mark all as read
              </button>
            )}
          </div>

          {/* Feed List */}
          <div className="max-h-80 overflow-y-auto py-1 space-y-1 divide-y divide-stone-50">
            {notifications.length === 0 ? (
              <div className="py-8 text-center text-stone-400 text-xs">
                <Bell className="h-7 w-7 mx-auto mb-2 opacity-40 text-stone-300" />
                <p className="font-semibold text-stone-600">No notifications yet</p>
                <p className="text-[11px] text-stone-400 mt-0.5">
                  Booking updates and chat messages will appear here.
                </p>
              </div>
            ) : (
              notifications.map((n) => (
                <div
                  key={n.id}
                  onClick={() => handleNotificationClick(n)}
                  className={`p-2.5 rounded-xl transition-colors cursor-pointer flex items-start gap-3 ${
                    !n.is_read ? 'bg-[#FAF9F6] font-medium' : 'hover:bg-stone-50 text-stone-600'
                  }`}
                >
                  <div className="mt-0.5 shrink-0 rounded-lg p-1.5 bg-stone-100">
                    {getNotificationIcon(n.type)}
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <p
                        className={`text-xs truncate ${
                          !n.is_read ? 'font-bold text-stone-900' : 'text-stone-700'
                        }`}
                      >
                        {n.title}
                      </p>
                      <span className="text-[10px] text-stone-400 shrink-0">
                        {formatNotificationTime(n.created_at)}
                      </span>
                    </div>
                    <p className="text-[11px] text-stone-500 line-clamp-2 mt-0.5 leading-snug">
                      {n.message}
                    </p>
                  </div>

                  {!n.is_read && (
                    <span className="h-2 w-2 rounded-full bg-[#E07A5F] shrink-0 mt-1.5" />
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
