'use client';

import { useState, useEffect, useRef, useCallback } from 'react';
import Image from 'next/image';
import {
  X,
  Send,
  Loader2,
  Clock,
  Check,
  CheckCheck,
  MapPin,
  Truck,
  ShieldCheck,
  Calendar,
  AlertCircle,
  MessageSquare,
  FileText,
  ExternalLink,
  Info,
  Lock,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  getBookingMessages,
  sendBookingMessage,
  markBookingMessagesAsRead,
  getBookingCoordination,
  saveBookingCoordination,
} from '@/lib/supabase/communication';
import Badge from '@/components/ui/Badge';

// Helper: Format message timestamp
function formatMessageTime(isoString) {
  if (!isoString) return '';
  try {
    const d = new Date(isoString);
    const today = new Date();
    const isToday =
      d.getDate() === today.getDate() &&
      d.getMonth() === today.getMonth() &&
      d.getFullYear() === today.getFullYear();

    const timeStr = d.toLocaleTimeString('en-IN', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
    });

    if (isToday) return timeStr;

    return `${d.toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
    })}, ${timeStr}`;
  } catch {
    return '';
  }
}

export default function BookingChatDrawer({
  isOpen,
  onClose,
  booking,
  currentUser,
  isOwnerView = false,
}) {
  const [activeTab, setActiveTab] = useState('chat'); // 'chat' | 'coordination'

  // Chat State
  const [messages, setMessages] = useState([]);
  const [messagesLoading, setMessagesLoading] = useState(true);
  const [inputText, setInputText] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [sendError, setSendError] = useState(null);

  // Coordination State
  const [coordination, setCoordination] = useState(null);
  const [coordinationLoading, setCoordinationLoading] = useState(false);
  const [isSavingCoordination, setIsSavingCoordination] = useState(false);
  const [coordinationSuccessMsg, setCoordinationSuccessMsg] = useState(null);
  const [coordinationForm, setCoordinationForm] = useState({
    pickup_address: '',
    pickup_landmark: '',
    pickup_instructions: '',
    pickup_time_slot: '',
    delivery_address: '',
    delivery_landmark: '',
    delivery_instructions: '',
    delivery_time_slot: '',
  });

  const messagesEndRef = useRef(null);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  };

  // Close on ESC key
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onClose]);

  // Peer participant info
  const peer = isOwnerView ? booking?.renter : booking?.owner;
  const peerRoleLabel = isOwnerView ? 'Renter' : 'Equipment Host';
  const peerName = peer?.full_name || (isOwnerView ? 'Renter' : 'Host');

  // Can chat check (awaiting_payment, confirmed, active, completed, or disputed)
  const isChatAllowed =
    booking?.status === 'awaiting_payment' ||
    booking?.status === 'confirmed' ||
    booking?.status === 'active' ||
    booking?.status === 'completed' ||
    booking?.status === 'disputed';

  // 1. Fetch messages on drawer open
  const loadMessages = useCallback(async () => {
    if (!booking?.id) return;
    setMessagesLoading(true);
    try {
      const msgs = await getBookingMessages(booking.id);
      setMessages(msgs);
      await markBookingMessagesAsRead(booking.id);
    } catch (err) {
      console.warn('Error loading messages:', err);
    } finally {
      setMessagesLoading(false);
    }
  }, [booking?.id]);

  // 2. Fetch coordination details
  const loadCoordination = useCallback(async () => {
    if (!booking?.id) return;
    setCoordinationLoading(true);
    try {
      const data = await getBookingCoordination(booking.id);
      setCoordination(data);
      if (data) {
        setCoordinationForm({
          pickup_address: data.pickup_address || '',
          pickup_landmark: data.pickup_landmark || '',
          pickup_instructions: data.pickup_instructions || '',
          pickup_time_slot: data.pickup_time_slot || '',
          delivery_address: data.delivery_address || '',
          delivery_landmark: data.delivery_landmark || '',
          delivery_instructions: data.delivery_instructions || '',
          delivery_time_slot: data.delivery_time_slot || '',
        });
      }
    } catch (err) {
      console.warn('Error loading coordination:', err);
    } finally {
      setCoordinationLoading(false);
    }
  }, [booking?.id]);

  useEffect(() => {
    if (isOpen && booking?.id) {
      loadMessages();
      loadCoordination();
    }
  }, [isOpen, booking?.id, loadMessages, loadCoordination]);

  // Auto scroll to bottom when messages update
  useEffect(() => {
    if (activeTab === 'chat' && messages.length > 0) {
      scrollToBottom();
    }
  }, [messages, activeTab]);

  // 3. Supabase Realtime Listener on booking_messages
  useEffect(() => {
    if (!isOpen || !booking?.id) return;

    let isMounted = true;
    const supabase = createClient();
    const uniqueChannelName = `booking_chat_${booking.id}_${Math.random().toString(36).substring(2, 9)}`;

    const channel = supabase
      .channel(uniqueChannelName)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'booking_messages',
          filter: `booking_id=eq.${booking.id}`,
        },
        async (payload) => {
          if (!isMounted) return;
          const newMsg = payload.new;
          if (!newMsg) return;

          // If already in state, skip
          setMessages((prev) => {
            if (prev.some((m) => m.id === newMsg.id)) return prev;
            return [...prev, newMsg];
          });

          // If incoming message from other user, mark as read
          if (newMsg.sender_id !== currentUser?.id) {
            markBookingMessagesAsRead(booking.id);
          }
        }
      )
      .subscribe();

    return () => {
      isMounted = false;
      supabase.removeChannel(channel);
    };
  }, [isOpen, booking?.id, currentUser?.id]);

  // Handle Send Message
  const handleSendMessage = async (e) => {
    e?.preventDefault();
    const text = inputText.trim();
    if (!text || isSending || !isChatAllowed) return;

    setIsSending(true);
    setSendError(null);

    try {
      const res = await sendBookingMessage(booking.id, text);
      if (res?.success && res.message) {
        setMessages((prev) => {
          if (prev.some((m) => m.id === res.message.id)) return prev;
          return [...prev, res.message];
        });
        setInputText('');
      }
    } catch (err) {
      setSendError(err.message || 'Failed to send message.');
    } finally {
      setIsSending(false);
    }
  };

  // Handle Save Coordination
  const handleSaveCoordination = async (e) => {
    e?.preventDefault();
    setIsSavingCoordination(true);
    setCoordinationSuccessMsg(null);

    try {
      const res = await saveBookingCoordination(booking.id, coordinationForm);
      if (res?.success) {
        setCoordination(res.coordination);
        setCoordinationSuccessMsg('Handover details saved successfully!');
        setTimeout(() => setCoordinationSuccessMsg(null), 3500);
      }
    } catch (err) {
      alert(`Could not save details: ${err.message}`);
    } finally {
      setIsSavingCoordination(false);
    }
  };

  if (!isOpen || !booking) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      {/* Backdrop */}
      <div
        className="fixed inset-0 bg-stone-900/60 backdrop-blur-xs transition-opacity"
        onClick={onClose}
      />

      {/* Slide-over Drawer Container */}
      <div className="relative w-full max-w-lg bg-[#FAF9F6] h-full shadow-2xl flex flex-col z-10 animate-slide-left">
        {/* ── Top Header ── */}
        <div className="bg-white px-5 py-4 border-b border-[#F4DDD0] shrink-0">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="relative h-11 w-11 rounded-full overflow-hidden bg-stone-200 shrink-0 border border-[#F4DDD0]">
                {peer?.avatar_url ? (
                  <Image
                    src={peer.avatar_url}
                    alt={peerName}
                    fill
                    className="object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center font-bold text-sm text-[#E07A5F] bg-[#FAF2EC]">
                    {peerName[0]?.toUpperCase() || 'U'}
                  </div>
                )}
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2">
                  <h3 className="font-extrabold text-sm sm:text-base text-stone-900 truncate">
                    {peerName}
                  </h3>
                  <span className="rounded-md bg-[#FAF2EC] text-[#E07A5F] text-[10px] font-bold px-1.5 py-0.2 shrink-0">
                    {peerRoleLabel}
                  </span>
                </div>
                <p className="text-[11px] text-stone-500 truncate mt-0.5">
                  Ref: <span className="font-mono font-bold text-stone-800">{booking.booking_number}</span> •{' '}
                  <span className="text-stone-600 font-medium">{booking.listing?.title}</span>
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-full text-stone-400 hover:text-stone-700 hover:bg-stone-100 transition-colors cursor-pointer shrink-0"
              aria-label="Close chat"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          {/* Navigation Sub-Tabs: Messages vs Coordination */}
          <div className="mt-4 flex border-b border-stone-200 -mb-4">
            <button
              type="button"
              onClick={() => setActiveTab('chat')}
              className={`flex-1 py-2.5 text-xs font-bold border-b-2 transition-all flex items-center justify-center gap-1.5 cursor-pointer ${activeTab === 'chat'
                ? 'border-[#E07A5F] text-[#E07A5F]'
                : 'border-transparent text-stone-500 hover:text-stone-800'
                }`}
            >
              <MessageSquare className="h-3.5 w-3.5" />
              <span>Messages</span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('coordination')}
              className={`flex-1 py-2.5 text-xs font-bold border-b-2 transition-all flex items-center justify-center gap-1.5 cursor-pointer ${activeTab === 'coordination'
                ? 'border-[#E07A5F] text-[#E07A5F]'
                : 'border-transparent text-stone-500 hover:text-stone-800'
                }`}
            >
              <FileText className="h-3.5 w-3.5" />
              <span>
                {booking.handover_method === 'delivery'
                  ? 'Delivery Coordination'
                  : 'Pickup Coordination'}
              </span>
            </button>
          </div>
        </div>

        {/* ── TAB 1: CHAT MESSAGES ── */}
        {activeTab === 'chat' && (
          <div className="flex-1 flex flex-col min-h-0 bg-[#FBFBFA]">
            {/* Status Notice if Pending */}
            {!isChatAllowed && (
              <div className="p-3 bg-amber-50 border-b border-amber-200 text-xs text-amber-900 flex items-center gap-2 shrink-0">
                <Info className="h-4 w-4 text-amber-600 shrink-0" />
                <span>
                  Private chat unlocks once the host approves this booking. Messages can be exchanged freely throughout confirmed and active rentals.
                </span>
              </div>
            )}

            {/* Privacy indicator */}
            <div className="px-4 py-2 bg-white/70 border-b border-stone-100 text-[10px] text-stone-500 flex items-center justify-center gap-1.5 shrink-0">
              <Lock className="h-3 w-3 text-stone-400" />
              <span>Private & secure end-to-end conversation for this booking</span>
            </div>

            {/* Scrollable Message List */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
              {messagesLoading ? (
                <div className="py-20 flex flex-col items-center justify-center text-center">
                  <Loader2 className="h-6 w-6 text-[#E07A5F] animate-spin mb-2" />
                  <p className="text-xs text-stone-500">Loading conversation history...</p>
                </div>
              ) : messages.length === 0 ? (
                <div className="py-16 text-center">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FAF2EC] text-[#E07A5F] mb-3">
                    <MessageSquare className="h-6 w-6" />
                  </div>
                  <h4 className="text-sm font-bold text-stone-900">No Messages Yet</h4>
                  <p className="mt-1 text-xs text-stone-500 max-w-xs mx-auto">
                    {isOwnerView
                      ? `Coordinate handover schedule, gear accessories, and return inspection with ${peerName}.`
                      : `Ask ${peerName} questions regarding equipment pickup location, testing, or usage tips.`}
                  </p>
                </div>
              ) : (
                messages.map((m) => {
                  const isMine = m.sender_id === currentUser?.id;

                  return (
                    <div
                      key={m.id}
                      className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                    >
                      <div className="flex items-end gap-1.5 max-w-[82%]">
                        {!isMine && (
                          <div className="relative h-6 w-6 rounded-full overflow-hidden bg-stone-200 shrink-0 mb-0.5">
                            {peer?.avatar_url ? (
                              <Image
                                src={peer.avatar_url}
                                alt={peerName}
                                fill
                                className="object-cover"
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-[10px] font-bold text-[#E07A5F]">
                                {peerName[0]}
                              </div>
                            )}
                          </div>
                        )}

                        <div
                          className={`rounded-2xl px-3.5 py-2 text-xs leading-relaxed shadow-2xs ${isMine
                            ? 'bg-[#E07A5F] text-white rounded-br-xs'
                            : 'bg-white text-stone-900 border border-stone-200/80 rounded-bl-xs'
                            }`}
                        >
                          <p className="whitespace-pre-wrap wrap-break-word">{m.content}</p>
                        </div>
                      </div>

                      <div className="mt-1 flex items-center gap-1 text-[10px] text-stone-400 px-1">
                        <span>{formatMessageTime(m.created_at)}</span>
                        {isMine && (
                          <span>
                            {m.is_read ? (
                              <CheckCheck className="h-3 w-3 text-emerald-600" title="Read" />
                            ) : (
                              <Check className="h-3 w-3 text-stone-400" title="Sent" />
                            )}
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
              <div ref={messagesEndRef} />
            </div>

            {/* Error Message */}
            {sendError && (
              <div className="px-4 py-2 bg-rose-50 border-t border-rose-200 text-xs text-rose-700 flex items-center gap-2 shrink-0">
                <AlertCircle className="h-3.5 w-3.5 shrink-0 text-rose-600" />
                <span>{sendError}</span>
              </div>
            )}

            {/* Input Bar */}
            <form
              onSubmit={handleSendMessage}
              className="p-3 bg-white border-t border-[#F4DDD0] flex items-center gap-2 shrink-0"
            >
              <input
                type="text"
                disabled={!isChatAllowed || isSending}
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                placeholder={
                  !isChatAllowed
                    ? 'Chat activates upon booking approval...'
                    : `Message ${peerName}...`
                }
                className="flex-1 rounded-full border border-stone-200 bg-[#FAF9F6] px-4 py-2.5 text-xs text-stone-900 placeholder:text-stone-400 focus:outline-none focus:ring-2 focus:ring-[#E07A5F]/20 focus:border-[#E07A5F] disabled:opacity-50"
              />

              <button
                type="submit"
                disabled={!isChatAllowed || isSending || !inputText.trim()}
                className="flex h-9 w-9 items-center justify-center rounded-full bg-[#E07A5F] text-white hover:bg-[#CC684E] transition-all cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shrink-0 shadow-xs"
                title="Send message"
              >
                {isSending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
              </button>
            </form>
          </div>
        )}

        {/* ── TAB 2: COORDINATION & HANDOVER DETAILS ── */}
        {activeTab === 'coordination' && (
          <div className="flex-1 overflow-y-auto p-5 bg-[#FAF9F6] space-y-5">
            {/* Header info card */}
            <div className="rounded-2xl bg-white border border-[#F4DDD0] p-4 text-xs">
              <div className="flex items-center gap-2 text-stone-900 font-bold mb-1">
                {booking.handover_method === 'delivery' ? (
                  <Truck className="h-4 w-4 text-[#E07A5F]" />
                ) : (
                  <MapPin className="h-4 w-4 text-[#E07A5F]" />
                )}
                <span>
                  {booking.handover_method === 'delivery'
                    ? 'Doorstep Express Delivery Logistics'
                    : 'Self Pickup Handover Instructions'}
                </span>
              </div>
              <p className="text-[11px] text-stone-500 leading-relaxed">
                {booking.handover_method === 'delivery'
                  ? 'Renter specifies delivery tower, apartment, and preferred delivery window. Host reviews and dispatches.'
                  : 'Host shares private pickup address, tower/gate number, and convenient time window. Never visible publicly.'}
              </p>
            </div>

            {/* Success Banner */}
            {coordinationSuccessMsg && (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-800 flex items-center gap-2 font-semibold">
                <Check className="h-4 w-4 text-emerald-600" />
                <span>{coordinationSuccessMsg}</span>
              </div>
            )}

            {coordinationLoading ? (
              <div className="py-12 flex flex-col items-center justify-center">
                <Loader2 className="h-6 w-6 text-[#E07A5F] animate-spin mb-2" />
                <p className="text-xs text-stone-500">Loading coordination logistics...</p>
              </div>
            ) : (
              <form onSubmit={handleSaveCoordination} className="space-y-4 text-xs">
                {/* 1. SELF PICKUP COORDINATION */}
                {booking.handover_method === 'pickup' && (
                  <div className="space-y-3 bg-white p-4 rounded-2xl border border-stone-200/80">
                    <span className="font-extrabold text-stone-900 block text-xs">
                      Self Pickup Coordinates (Gurugram)
                    </span>

                    <div>
                      <label className="font-bold text-stone-700 block mb-1">
                        Exact Pickup Address:
                      </label>
                      <input
                        type="text"
                        disabled={!isOwnerView}
                        value={coordinationForm.pickup_address}
                        onChange={(e) =>
                          setCoordinationForm((prev) => ({
                            ...prev,
                            pickup_address: e.target.value,
                          }))
                        }
                        placeholder={
                          isOwnerView
                            ? 'e.g. Flat 502, Tower 3, DLF Phase 5'
                            : 'Host will provide pickup address once confirmed...'
                        }
                        className="w-full rounded-xl border border-stone-200 bg-[#FAF9F6] p-2.5 text-xs text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#E07A5F]/20 disabled:bg-stone-50 disabled:text-stone-600"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="font-bold text-stone-700 block mb-1">
                          Nearby Landmark:
                        </label>
                        <input
                          type="text"
                          disabled={!isOwnerView}
                          value={coordinationForm.pickup_landmark}
                          onChange={(e) =>
                            setCoordinationForm((prev) => ({
                              ...prev,
                              pickup_landmark: e.target.value,
                            }))
                          }
                          placeholder="e.g. Near Metro Pillar 140"
                          className="w-full rounded-xl border border-stone-200 bg-[#FAF9F6] p-2.5 text-xs text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#E07A5F]/20 disabled:bg-stone-50 disabled:text-stone-600"
                        />
                      </div>

                      <div>
                        <label className="font-bold text-stone-700 block mb-1">
                          Pickup Time Slot:
                        </label>
                        <input
                          type="text"
                          disabled={!isOwnerView}
                          value={coordinationForm.pickup_time_slot}
                          onChange={(e) =>
                            setCoordinationForm((prev) => ({
                              ...prev,
                              pickup_time_slot: e.target.value,
                            }))
                          }
                          placeholder="e.g. 10:00 AM – 1:00 PM"
                          className="w-full rounded-xl border border-stone-200 bg-[#FAF9F6] p-2.5 text-xs text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#E07A5F]/20 disabled:bg-stone-50 disabled:text-stone-600"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="font-bold text-stone-700 block mb-1">
                        Handover / Gate Instructions:
                      </label>
                      <textarea
                        rows={3}
                        disabled={!isOwnerView}
                        value={coordinationForm.pickup_instructions}
                        onChange={(e) =>
                          setCoordinationForm((prev) => ({
                            ...prev,
                            pickup_instructions: e.target.value,
                          }))
                        }
                        placeholder={
                          isOwnerView
                            ? 'e.g. Tell visitor security at Gate 2 you are picking up cameras from Unit 502. Park near Tower 3 visitor bay.'
                            : 'Specific gate/parking instructions provided by host...'
                        }
                        className="w-full rounded-xl border border-stone-200 bg-[#FAF9F6] p-2.5 text-xs text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#E07A5F]/20 disabled:bg-stone-50 disabled:text-stone-600"
                      />
                    </div>
                  </div>
                )}

                {/* 2. DOORSTEP DELIVERY COORDINATION */}
                {booking.handover_method === 'delivery' && (
                  <div className="space-y-3 bg-white p-4 rounded-2xl border border-stone-200/80">
                    <span className="font-extrabold text-stone-900 block text-xs">
                      Doorstep Delivery Address & Instructions
                    </span>

                    <div>
                      <label className="font-bold text-stone-700 block mb-1">
                        Delivery Address:
                      </label>
                      <input
                        type="text"
                        disabled={isOwnerView}
                        value={coordinationForm.delivery_address}
                        onChange={(e) =>
                          setCoordinationForm((prev) => ({
                            ...prev,
                            delivery_address: e.target.value,
                          }))
                        }
                        placeholder={
                          !isOwnerView
                            ? 'e.g. House 42, Sector 45, Gurugram'
                            : 'Renter will provide delivery address...'
                        }
                        className="w-full rounded-xl border border-stone-200 bg-[#FAF9F6] p-2.5 text-xs text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#E07A5F]/20 disabled:bg-stone-50 disabled:text-stone-600"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <div>
                        <label className="font-bold text-stone-700 block mb-1">
                          Nearby Landmark:
                        </label>
                        <input
                          type="text"
                          disabled={isOwnerView}
                          value={coordinationForm.delivery_landmark}
                          onChange={(e) =>
                            setCoordinationForm((prev) => ({
                              ...prev,
                              delivery_landmark: e.target.value,
                            }))
                          }
                          placeholder="e.g. Near Huda City Centre"
                          className="w-full rounded-xl border border-stone-200 bg-[#FAF9F6] p-2.5 text-xs text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#E07A5F]/20 disabled:bg-stone-50 disabled:text-stone-600"
                        />
                      </div>

                      <div>
                        <label className="font-bold text-stone-700 block mb-1">
                          Preferred Drop Window:
                        </label>
                        <input
                          type="text"
                          disabled={isOwnerView}
                          value={coordinationForm.delivery_time_slot}
                          onChange={(e) =>
                            setCoordinationForm((prev) => ({
                              ...prev,
                              delivery_time_slot: e.target.value,
                            }))
                          }
                          placeholder="e.g. Morning 10am – 12pm"
                          className="w-full rounded-xl border border-stone-200 bg-[#FAF9F6] p-2.5 text-xs text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#E07A5F]/20 disabled:bg-stone-50 disabled:text-stone-600"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="font-bold text-stone-700 block mb-1">
                        Tower / Guard Instructions:
                      </label>
                      <textarea
                        rows={3}
                        disabled={isOwnerView}
                        value={coordinationForm.delivery_instructions}
                        onChange={(e) =>
                          setCoordinationForm((prev) => ({
                            ...prev,
                            delivery_instructions: e.target.value,
                          }))
                        }
                        placeholder={
                          !isOwnerView
                            ? 'e.g. Call my mobile on gate arrival, lift access is on the right side of the lobby.'
                            : 'Specific delivery drop notes provided by renter...'
                        }
                        className="w-full rounded-xl border border-stone-200 bg-[#FAF9F6] p-2.5 text-xs text-stone-900 focus:outline-none focus:ring-2 focus:ring-[#E07A5F]/20 disabled:bg-stone-50 disabled:text-stone-600"
                      />
                    </div>
                  </div>
                )}

                {/* Save button (Shown only to the party allowed to edit) */}
                {((booking.handover_method === 'pickup' && isOwnerView) ||
                  (booking.handover_method === 'delivery' && !isOwnerView)) && (
                    <button
                      type="submit"
                      disabled={isSavingCoordination}
                      className="w-full rounded-full bg-[#E07A5F] py-2.5 text-xs font-bold text-white hover:bg-[#CC684E] transition-all cursor-pointer flex items-center justify-center gap-1.5 shadow-2xs"
                    >
                      {isSavingCoordination ? (
                        <>
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          <span>Saving Logistics...</span>
                        </>
                      ) : (
                        <span>Save & Share with {peerName}</span>
                      )}
                    </button>
                  )}

                {((booking.handover_method === 'pickup' && !isOwnerView) ||
                  (booking.handover_method === 'delivery' && isOwnerView)) && (
                    <p className="text-[11px] text-stone-400 text-center italic">
                      {isOwnerView
                        ? 'The renter updates the delivery address. You can coordinate or ask questions in Chat.'
                        : 'The host provides the private pickup address. You can coordinate timing in Chat.'}
                    </p>
                  )}
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
