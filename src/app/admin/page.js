'use client';

import { useState, useEffect, useCallback, useTransition, Suspense } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ShieldCheck,
  ShieldAlert,
  Clock,
  CheckCircle2,
  XCircle,
  Layers,
  Users,
  Settings,
  Search,
  Filter,
  Eye,
  Check,
  X,
  AlertTriangle,
  ArrowRight,
  RefreshCw,
  ExternalLink,
  MapPin,
  IndianRupee,
  Loader2,
  FileText,
  Sliders,
  ChevronRight,
  Power,
  Archive,
  BarChart3,
  TrendingUp,
  Inbox,
  LogOut,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import {
  getAdminDashboardStats,
  getAdminListings,
  approveListingAction,
  rejectListingAction,
  suspendListingAction,
  reactivateListingAction,
  archiveListingAction,
} from '@/lib/supabase/admin';
import Badge from '@/components/ui/Badge';
import { GURUGRAM_NEIGHBORHOODS } from '@/constants/config';

function AdminDashboardContent() {
  const router = useRouter();
  const searchParams = useSearchParams();

  // Auth State
  const [currentUser, setCurrentUser] = useState(null);
  const [currentProfile, setCurrentProfile] = useState(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);

  // Active Navigation Tab
  // 'overview' | 'pending' | 'approved' | 'rejected' | 'all' | 'users' | 'settings'
  const tabFromQuery = searchParams.get('tab') || 'overview';
  const [activeTab, setActiveTab] = useState(tabFromQuery);

  // Data State
  const [stats, setStats] = useState({
    totalListings: 0,
    pendingCount: 0,
    approvedCount: 0,
    rejectedCount: 0,
    totalUsers: 0,
  });
  const [recentPending, setRecentPending] = useState([]);
  const [recentLogs, setRecentLogs] = useState([]);
  const [listings, setListings] = useState([]);
  const [totalListingsCount, setTotalListingsCount] = useState(0);
  const [dataLoading, setDataLoading] = useState(true);
  const [feedbackMessage, setFeedbackMessage] = useState(null);

  // Filters & Search
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [selectedLocation, setSelectedLocation] = useState('');
  const [sortBy, setSortBy] = useState('newest');

  // Modals
  const [approveModalItem, setApproveModalItem] = useState(null);
  const [rejectModalItem, setRejectModalItem] = useState(null);
  const [rejectionReason, setRejectionReason] = useState('');
  const [actionError, setActionError] = useState(null);
  const [isPendingAction, startTransition] = useTransition();

  // 1. Authenticate and Authorize Admin Session
  useEffect(() => {
    const supabase = createClient();

    const verifyAdmin = async () => {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();

        if (!session?.user) {
          setCurrentUser(null);
          setCurrentProfile(null);
          setIsAdmin(false);
          setAuthLoading(false);
          return;
        }

        setCurrentUser(session.user);

        // Fetch user profile from database to inspect role
        const { data: profile, error } = await supabase
          .from('profiles')
          .select('id, full_name, email, role, avatar_url')
          .eq('id', session.user.id)
          .single();

        if (error || !profile) {
          console.warn('Profile retrieval error:', error);
          setIsAdmin(false);
        } else {
          setCurrentProfile(profile);
          setIsAdmin(profile.role === 'admin');
        }
      } catch (err) {
        console.error('Admin session validation failed:', err);
        setIsAdmin(false);
      } finally {
        setAuthLoading(false);
      }
    };

    verifyAdmin();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (_event, session) => {
      if (!session?.user) {
        setCurrentUser(null);
        setCurrentProfile(null);
        setIsAdmin(false);
      } else {
        setCurrentUser(session.user);
        const { data: profile } = await supabase
          .from('profiles')
          .select('id, full_name, email, role, avatar_url')
          .eq('id', session.user.id)
          .single();
        if (profile) {
          setCurrentProfile(profile);
          setIsAdmin(profile.role === 'admin');
        }
      }
      setAuthLoading(false);
    });

    return () => {
      subscription?.unsubscribe();
    };
  }, []);

  // Update tab in state when URL searchParam changes
  useEffect(() => {
    const tab = searchParams.get('tab');
    if (tab && ['overview', 'pending', 'approved', 'rejected', 'all', 'users', 'settings'].includes(tab)) {
      setActiveTab(tab);
    }
  }, [searchParams]);

  // 2. Load Dashboard Data when confirmed Admin
  const loadDashboardData = useCallback(async () => {
    if (!isAdmin) return;
    setDataLoading(true);
    setActionError(null);

    try {
      if (activeTab === 'overview') {
        const data = await getAdminDashboardStats();
        setStats(data.stats);
        setRecentPending(data.recentPending);
        setRecentLogs(data.recentLogs);
      } else if (['pending', 'approved', 'rejected', 'all'].includes(activeTab)) {
        const statusFilter = activeTab === 'all' ? 'all' : activeTab;
        const result = await getAdminListings({
          status: statusFilter,
          categoryId: selectedCategory || null,
          searchQuery,
          sortBy,
        });
        setListings(result.listings);
        setTotalListingsCount(result.totalCount);

        // Also refresh summary counters
        const data = await getAdminDashboardStats();
        setStats(data.stats);
      }
    } catch (err) {
      console.error('Error loading admin data:', err);
      setActionError(err.message || 'Failed to load dashboard data.');
    } finally {
      setDataLoading(false);
    }
  }, [isAdmin, activeTab, selectedCategory, searchQuery, sortBy]);

  useEffect(() => {
    if (isAdmin) {
      loadDashboardData();
    }
  }, [isAdmin, loadDashboardData]);

  // Tab switch handler
  const handleTabChange = (newTab) => {
    setActiveTab(newTab);
    router.push(`/admin?tab=${newTab}`);
  };

  // Approve action
  const handleApprove = async (listingId) => {
    setActionError(null);
    startTransition(async () => {
      try {
        const res = await approveListingAction(listingId);
        setFeedbackMessage(res.message);
        setApproveModalItem(null);
        await loadDashboardData();
        setTimeout(() => setFeedbackMessage(null), 5000);
      } catch (err) {
        setActionError(err.message || 'Approval failed.');
      }
    });
  };

  // Reject action
  const handleReject = async (listingId) => {
    if (!rejectionReason.trim() || rejectionReason.trim().length < 5) {
      setActionError('Please provide a reason of at least 5 characters for the host.');
      return;
    }
    setActionError(null);
    startTransition(async () => {
      try {
        const res = await rejectListingAction(listingId, rejectionReason);
        setFeedbackMessage(res.message);
        setRejectModalItem(null);
        setRejectionReason('');
        await loadDashboardData();
        setTimeout(() => setFeedbackMessage(null), 5000);
      } catch (err) {
        setActionError(err.message || 'Rejection failed.');
      }
    });
  };

  // Suspend action
  const handleSuspend = async (listingId) => {
    if (!confirm('Are you sure you want to suspend this listing from public search?')) return;
    startTransition(async () => {
      try {
        const res = await suspendListingAction(listingId, 'Suspended by admin moderation');
        setFeedbackMessage(res.message);
        await loadDashboardData();
        setTimeout(() => setFeedbackMessage(null), 5000);
      } catch (err) {
        setActionError(err.message || 'Suspension failed.');
      }
    });
  };

  // Reactivate action
  const handleReactivate = async (listingId) => {
    startTransition(async () => {
      try {
        const res = await reactivateListingAction(listingId);
        setFeedbackMessage(res.message);
        await loadDashboardData();
        setTimeout(() => setFeedbackMessage(null), 5000);
      } catch (err) {
        setActionError(err.message || 'Reactivation failed.');
      }
    });
  };

  // Archive action
  const handleArchive = async (listingId) => {
    if (!confirm('Are you sure you want to archive this listing?')) return;
    startTransition(async () => {
      try {
        const res = await archiveListingAction(listingId);
        setFeedbackMessage(res.message);
        await loadDashboardData();
        setTimeout(() => setFeedbackMessage(null), 5000);
      } catch (err) {
        setActionError(err.message || 'Archive failed.');
      }
    });
  };

  // Format date helper
  const formatDate = (iso) => {
    if (!iso) return 'N/A';
    try {
      return new Date(iso).toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return 'N/A';
    }
  };

  // ── Render: Auth Loading ──
  if (authLoading) {
    return (
      <div className="min-h-[75vh] flex flex-col items-center justify-center py-20 px-4">
        <Loader2 className="h-10 w-10 text-[#E07A5F] animate-spin mb-4" />
        <p className="text-sm font-semibold text-[#5C4D44]">Verifying administrator credentials...</p>
      </div>
    );
  }

  // ── Render: Not Logged In ──
  if (!currentUser) {
    return (
      <div className="min-h-[75vh] flex items-center justify-center py-16 px-4 sm:px-6">
        <div className="max-w-md w-full rounded-3xl border border-[#F4DDD0] bg-white p-8 text-center shadow-xl">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-amber-50 text-amber-600 mb-6">
            <ShieldAlert className="h-8 w-8" />
          </div>
          <Badge variant="amber" className="mb-3">
            Admin Authentication Required
          </Badge>
          <h1 className="text-2xl font-bold tracking-tight text-[#231C18]">
            RentIt Admin Portal
          </h1>
          <p className="mt-3 text-sm text-[#7E6C61] leading-relaxed">
            Please sign in with your administrative account to access equipment moderation and platform control.
          </p>
          <div className="mt-8 space-y-3">
            <Link
              href="/login?redirect=/admin"
              className="flex w-full items-center justify-center gap-2 rounded-full bg-[#E07A5F] py-3.5 text-sm font-bold text-white shadow-sm hover:bg-[#CC684E] transition-all cursor-pointer"
            >
              Sign In to Admin Portal
              <ArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href="/"
              className="flex w-full items-center justify-center rounded-full border border-[#F4DDD0] bg-[#FAF2EC] py-3 text-sm font-semibold text-[#5C4D44] hover:bg-[#F4DDD0] transition-colors"
            >
              Return to Homepage
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // ── Render: Logged In but Not Admin (ACCESS DENIED) ──
  if (!isAdmin) {
    return (
      <div className="min-h-[75vh] flex items-center justify-center py-16 px-4 sm:px-6">
        <div className="max-w-lg w-full rounded-3xl border border-rose-200 bg-white p-8 sm:p-10 text-center shadow-xl">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 mb-6">
            <ShieldAlert className="h-8 w-8" />
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-200 bg-rose-50 px-3 py-1 text-xs font-bold text-rose-800 mb-3">
            Access Denied • 403 Forbidden
          </span>
          <h1 className="text-2xl font-bold tracking-tight text-[#231C18]">
            Administrator Privileges Required
          </h1>
          <p className="mt-3 text-sm text-[#7E6C61] leading-relaxed">
            You are signed in as <strong className="text-[#231C18]">{currentUser.email}</strong>, but this account does not possess the <code className="rounded bg-rose-100 px-1 py-0.5 text-xs font-mono text-rose-800">&quot;admin&quot;</code> role.
          </p>

          <div className="mt-6 rounded-2xl border border-amber-200 bg-amber-50/70 p-4 text-left text-xs text-amber-900 leading-relaxed">
            <strong className="block font-bold text-amber-950 mb-1">
              How to securely promote your account:
            </strong>
            To prevent privilege escalation, users cannot self-promote. An existing administrator or database operator must execute this query in the <strong>Supabase SQL Editor</strong>:
            <pre className="mt-2.5 overflow-x-auto rounded-xl bg-white p-3 font-mono text-[11px] text-[#231C18] border border-amber-200/60">
{`-- Execute in Supabase SQL Editor:
UPDATE public.profiles
SET role = 'admin', is_verified = true
WHERE email = '${currentUser.email}';`}
            </pre>
          </div>

          <div className="mt-8 flex flex-col sm:flex-row gap-3">
            <Link
              href="/"
              className="flex-1 inline-flex items-center justify-center rounded-full bg-[#E07A5F] px-5 py-3 text-xs sm:text-sm font-bold text-white shadow-xs hover:bg-[#CC684E] transition-all"
            >
              Back to Home
            </Link>
            <button
              onClick={async () => {
                const supabase = createClient();
                await supabase.auth.signOut();
                router.push('/login?redirect=/admin');
              }}
              className="inline-flex items-center justify-center gap-1.5 rounded-full border border-[#F4DDD0] bg-[#FAF2EC] px-5 py-3 text-xs sm:text-sm font-semibold text-[#5C4D44] hover:bg-[#F4DDD0] transition-colors cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              Sign in with another account
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ── Render: Admin SaaS Dashboard Layout ──
  return (
    <div className="min-h-screen bg-[#FDF9F6] pb-24">
      {/* Top Banner Navigation Bar */}
      <header className="sticky top-0 z-40 border-b border-[#F4DDD0] bg-[#FDF9F6]/95 backdrop-blur-md">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex h-16 items-center justify-between gap-4">
            {/* Logo and Admin Badge */}
            <div className="flex items-center gap-3">
              <Link href="/admin" className="flex items-center gap-2.5 group">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#E07A5F] text-white shadow-xs">
                  <span className="font-extrabold text-base">R</span>
                </div>
                <div className="flex flex-col">
                  <span className="text-lg font-bold tracking-tight text-[#231C18] leading-none">
                    Rent<span className="text-[#E07A5F]">It</span>
                  </span>
                  <span className="text-[10px] font-bold text-[#E07A5F] uppercase tracking-wider mt-0.5">
                    Admin Command
                  </span>
                </div>
              </Link>

              <span className="hidden sm:inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[10px] font-bold text-rose-800">
                <ShieldCheck className="h-3 w-3 text-rose-600" />
                Root Privileges
              </span>
            </div>

            {/* Right CTAs: View Marketplace & Admin Profile */}
            <div className="flex items-center gap-3">
              <Link
                href="/products"
                target="_blank"
                className="hidden md:inline-flex items-center gap-1.5 rounded-full border border-[#F4DDD0] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#5C4D44] hover:bg-[#FAF2EC] transition-colors"
              >
                <ExternalLink className="h-3.5 w-3.5 text-[#E07A5F]" />
                Live Marketplace
              </Link>

              <button
                onClick={loadDashboardData}
                disabled={dataLoading}
                className="flex h-9 w-9 items-center justify-center rounded-full border border-[#F4DDD0] bg-white text-[#5C4D44] hover:bg-[#FAF2EC] transition-colors cursor-pointer"
                title="Refresh real-time data"
              >
                <RefreshCw className={`h-4 w-4 ${dataLoading ? 'animate-spin' : ''}`} />
              </button>

              <div className="flex items-center gap-2 pl-2 border-l border-[#F4DDD0]">
                <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#E07A5F] text-white font-bold text-xs">
                  {(currentProfile?.full_name?.[0] || 'A').toUpperCase()}
                </div>
                <div className="hidden sm:block text-left">
                  <p className="text-xs font-bold text-[#231C18] leading-none">
                    {currentProfile?.full_name || 'Admin'}
                  </p>
                  <p className="text-[10px] text-[#8A776D] mt-0.5 truncate max-w-32">
                    {currentUser.email}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* Main SaaS Grid Container */}
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-6">
        {/* Feedback / Alert Banners */}
        {feedbackMessage && (
          <div className="mb-6 rounded-2xl border border-emerald-200 bg-emerald-50 p-4 text-xs sm:text-sm font-semibold text-emerald-900 flex items-center justify-between animate-fade-in shadow-xs">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-5 w-5 text-emerald-600" />
              <span>{feedbackMessage}</span>
            </div>
            <button
              onClick={() => setFeedbackMessage(null)}
              className="text-emerald-700 hover:text-emerald-900 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {actionError && (
          <div className="mb-6 rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs sm:text-sm font-semibold text-rose-900 flex items-center justify-between animate-fade-in shadow-xs">
            <div className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-rose-600" />
              <span>{actionError}</span>
            </div>
            <button
              onClick={() => setActionError(null)}
              className="text-rose-700 hover:text-rose-900 cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-5 gap-8">
          {/* ── Left Sidebar Navigation (1 column) ── */}
          <aside className="lg:col-span-1 space-y-1">
            <div className="rounded-3xl border border-[#F4DDD0] bg-white p-3 shadow-xs">
              <p className="px-3 pt-2 pb-1 text-[11px] font-bold uppercase tracking-wider text-[#8A776D]">
                Moderation Menu
              </p>

              <button
                onClick={() => handleTabChange('overview')}
                className={`flex w-full items-center justify-between rounded-2xl px-3.5 py-2.5 text-xs font-bold transition-all cursor-pointer ${
                  activeTab === 'overview'
                    ? 'bg-[#E07A5F] text-white shadow-xs'
                    : 'text-[#5C4D44] hover:bg-[#FAF2EC] hover:text-[#231C18]'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <BarChart3 className="h-4 w-4" />
                  <span>Overview</span>
                </div>
              </button>

              <button
                onClick={() => handleTabChange('pending')}
                className={`flex w-full items-center justify-between rounded-2xl px-3.5 py-2.5 text-xs font-bold transition-all cursor-pointer mt-1 ${
                  activeTab === 'pending'
                    ? 'bg-amber-600 text-white shadow-xs'
                    : 'text-[#5C4D44] hover:bg-amber-50 hover:text-amber-900'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <Clock className="h-4 w-4" />
                  <span>Pending Queue</span>
                </div>
                {stats.pendingCount > 0 && (
                  <span
                    className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                      activeTab === 'pending'
                        ? 'bg-white text-amber-700'
                        : 'bg-amber-100 text-amber-800'
                    }`}
                  >
                    {stats.pendingCount}
                  </span>
                )}
              </button>

              <button
                onClick={() => handleTabChange('approved')}
                className={`flex w-full items-center justify-between rounded-2xl px-3.5 py-2.5 text-xs font-bold transition-all cursor-pointer mt-1 ${
                  activeTab === 'approved'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-[#5C4D44] hover:bg-emerald-50 hover:text-emerald-900'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <CheckCircle2 className="h-4 w-4" />
                  <span>Approved Live</span>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    activeTab === 'approved'
                      ? 'bg-white text-emerald-700'
                      : 'bg-[#FAF2EC] text-[#5C4D44]'
                  }`}
                >
                  {stats.approvedCount}
                </span>
              </button>

              <button
                onClick={() => handleTabChange('rejected')}
                className={`flex w-full items-center justify-between rounded-2xl px-3.5 py-2.5 text-xs font-bold transition-all cursor-pointer mt-1 ${
                  activeTab === 'rejected'
                    ? 'bg-rose-600 text-white shadow-xs'
                    : 'text-[#5C4D44] hover:bg-rose-50 hover:text-rose-900'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <XCircle className="h-4 w-4" />
                  <span>Rejected Items</span>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    activeTab === 'rejected'
                      ? 'bg-white text-rose-700'
                      : 'bg-[#FAF2EC] text-[#5C4D44]'
                  }`}
                >
                  {stats.rejectedCount}
                </span>
              </button>

              <button
                onClick={() => handleTabChange('all')}
                className={`flex w-full items-center justify-between rounded-2xl px-3.5 py-2.5 text-xs font-bold transition-all cursor-pointer mt-1 ${
                  activeTab === 'all'
                    ? 'bg-[#231C18] text-white shadow-xs'
                    : 'text-[#5C4D44] hover:bg-[#FAF2EC] hover:text-[#231C18]'
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <Layers className="h-4 w-4" />
                  <span>All Listings</span>
                </div>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                    activeTab === 'all'
                      ? 'bg-stone-700 text-white'
                      : 'bg-[#FAF2EC] text-[#5C4D44]'
                  }`}
                >
                  {stats.totalListings}
                </span>
              </button>

              <div className="my-2 border-t border-[#F4DDD0]/60" />

              <p className="px-3 pt-1 pb-1 text-[11px] font-bold uppercase tracking-wider text-[#8A776D]">
                Platform
              </p>

              <button
                onClick={() => handleTabChange('users')}
                className={`flex w-full items-center gap-2.5 rounded-2xl px-3.5 py-2.5 text-xs font-bold transition-all cursor-pointer ${
                  activeTab === 'users'
                    ? 'bg-[#E07A5F] text-white shadow-xs'
                    : 'text-[#5C4D44] hover:bg-[#FAF2EC]'
                }`}
              >
                <Users className="h-4 w-4" />
                <span>User Management</span>
              </button>

              <button
                onClick={() => handleTabChange('settings')}
                className={`flex w-full items-center gap-2.5 rounded-2xl px-3.5 py-2.5 text-xs font-bold transition-all cursor-pointer mt-1 ${
                  activeTab === 'settings'
                    ? 'bg-[#E07A5F] text-white shadow-xs'
                    : 'text-[#5C4D44] hover:bg-[#FAF2EC]'
                }`}
              >
                <Settings className="h-4 w-4" />
                <span>Settings</span>
              </button>
            </div>
          </aside>

          {/* ── Main Content Area (4 columns) ── */}
          <main className="lg:col-span-4 space-y-6">
            {/* 1. OVERVIEW TAB */}
            {activeTab === 'overview' && (
              <div className="space-y-6 animate-fade-in">
                {/* Statistics Cards */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                  {/* Card 1: Total Listings */}
                  <div className="rounded-3xl border border-[#F4DDD0] bg-white p-5 shadow-xs">
                    <div className="flex items-center justify-between text-xs text-[#8A776D] mb-2 font-medium">
                      <span>Total Listings</span>
                      <Layers className="h-4 w-4 text-[#E07A5F]" />
                    </div>
                    <div className="text-2xl sm:text-3xl font-extrabold text-[#231C18]">
                      {stats.totalListings}
                    </div>
                    <p className="mt-1 text-[11px] text-[#8A776D]">Across Gurugram NCR</p>
                  </div>

                  {/* Card 2: Pending Approval */}
                  <div
                    onClick={() => handleTabChange('pending')}
                    className="rounded-3xl border border-amber-200 bg-amber-50/50 p-5 shadow-xs cursor-pointer hover:bg-amber-50 transition-colors"
                  >
                    <div className="flex items-center justify-between text-xs text-amber-800 mb-2 font-bold">
                      <span>Pending Review</span>
                      <Clock className="h-4 w-4 text-amber-600 animate-pulse" />
                    </div>
                    <div className="text-2xl sm:text-3xl font-extrabold text-amber-900">
                      {stats.pendingCount}
                    </div>
                    <p className="mt-1 text-[11px] text-amber-700">Requires admin action</p>
                  </div>

                  {/* Card 3: Approved Live */}
                  <div
                    onClick={() => handleTabChange('approved')}
                    className="rounded-3xl border border-emerald-200 bg-emerald-50/50 p-5 shadow-xs cursor-pointer hover:bg-emerald-50 transition-colors"
                  >
                    <div className="flex items-center justify-between text-xs text-emerald-800 mb-2 font-bold">
                      <span>Live & Active</span>
                      <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                    </div>
                    <div className="text-2xl sm:text-3xl font-extrabold text-emerald-900">
                      {stats.approvedCount}
                    </div>
                    <p className="mt-1 text-[11px] text-emerald-700">Searchable by renters</p>
                  </div>

                  {/* Card 4: Registered Users */}
                  <div className="rounded-3xl border border-[#F4DDD0] bg-white p-5 shadow-xs">
                    <div className="flex items-center justify-between text-xs text-[#8A776D] mb-2 font-medium">
                      <span>Total Profiles</span>
                      <Users className="h-4 w-4 text-[#E07A5F]" />
                    </div>
                    <div className="text-2xl sm:text-3xl font-extrabold text-[#231C18]">
                      {stats.totalUsers}
                    </div>
                    <p className="mt-1 text-[11px] text-[#8A776D]">Verified hosts & renters</p>
                  </div>
                </div>

                {/* Queue Summary Grid */}
                <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                  {/* Urgent Pending Review Card */}
                  <div className="rounded-3xl border border-[#F4DDD0] bg-white p-6 shadow-xs flex flex-col justify-between">
                    <div>
                      <div className="flex items-center justify-between pb-4 border-b border-[#F4DDD0]/60 mb-4">
                        <div className="flex items-center gap-2">
                          <Clock className="h-4 w-4 text-amber-600" />
                          <h3 className="font-bold text-sm text-[#231C18]">
                            Pending Moderation Queue ({recentPending.length})
                          </h3>
                        </div>
                        <button
                          onClick={() => handleTabChange('pending')}
                          className="text-xs font-bold text-[#E07A5F] hover:underline cursor-pointer"
                        >
                          View All
                        </button>
                      </div>

                      {recentPending.length === 0 ? (
                        <div className="py-8 text-center text-xs text-[#8A776D]">
                          <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-500 mb-2" />
                          <p className="font-bold text-[#231C18]">Moderation queue is clean!</p>
                          <p className="mt-0.5">All submitted items have been reviewed.</p>
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {recentPending.map((item) => (
                            <div
                              key={item.id}
                              className="flex items-center justify-between gap-3 rounded-2xl border border-[#F4DDD0] bg-[#FAF2EC]/50 p-3 hover:bg-[#FAF2EC] transition-colors"
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <div className="relative h-12 w-12 shrink-0 rounded-xl overflow-hidden border border-[#F4DDD0] bg-white">
                                  {item.primary_image_url ? (
                                    <Image
                                      src={item.primary_image_url}
                                      alt={item.title}
                                      fill
                                      className="object-cover"
                                      unoptimized
                                    />
                                  ) : (
                                    <div className="flex h-full w-full items-center justify-center text-[#8A776D]">
                                      <Inbox className="h-5 w-5" />
                                    </div>
                                  )}
                                </div>
                                <div className="min-w-0">
                                  <h4 className="text-xs font-bold text-[#231C18] truncate">
                                    {item.title}
                                  </h4>
                                  <p className="text-[11px] text-[#8A776D] truncate">
                                    ₹{item.daily_price}/day • {item.owner?.full_name || item.owner?.email || 'Host'}
                                  </p>
                                </div>
                              </div>

                              <Link
                                href={`/admin/listings/${item.id}`}
                                className="shrink-0 rounded-full bg-[#E07A5F] px-3 py-1 text-xs font-bold text-white shadow-2xs hover:bg-[#CC684E] transition-all"
                              >
                                Review
                              </Link>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Audit Trail Card */}
                  <div className="rounded-3xl border border-[#F4DDD0] bg-white p-6 shadow-xs flex flex-col justify-between">
                    <div>
                      <div className="flex items-center justify-between pb-4 border-b border-[#F4DDD0]/60 mb-4">
                        <div className="flex items-center gap-2">
                          <ShieldCheck className="h-4 w-4 text-[#E07A5F]" />
                          <h3 className="font-bold text-sm text-[#231C18]">
                            Recent Audit Logs
                          </h3>
                        </div>
                        <span className="text-[11px] font-semibold text-[#8A776D]">
                          Live Postgres Log
                        </span>
                      </div>

                      {recentLogs.length === 0 ? (
                        <div className="py-8 text-center text-xs text-[#8A776D]">
                          <FileText className="mx-auto h-8 w-8 text-[#DEB8A0] mb-2" />
                          <p>No administrative activity recorded yet.</p>
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {recentLogs.map((log) => (
                            <div
                              key={log.id}
                              className="rounded-xl border border-[#F4DDD0] bg-white p-3 text-xs space-y-1"
                            >
                              <div className="flex items-center justify-between">
                                <span className="font-bold text-[#231C18]">
                                  {log.action}
                                </span>
                                <span className="text-[10px] text-[#8A776D]">
                                  {formatDate(log.created_at)}
                                </span>
                              </div>
                              <p className="text-[11px] text-[#5C4D44]">
                                Admin: <strong>{log.admin?.full_name || log.admin?.email || 'System'}</strong>
                              </p>
                              {log.details?.title && (
                                <p className="text-[11px] text-[#8A776D] truncate">
                                  Item: {log.details.title}
                                </p>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* 2. LISTINGS TABLES (Pending, Approved, Rejected, All) */}
            {['pending', 'approved', 'rejected', 'all'].includes(activeTab) && (
              <div className="space-y-5 animate-fade-in">
                {/* Header Strip & Filters */}
                <div className="rounded-3xl border border-[#F4DDD0] bg-white p-5 shadow-xs space-y-4">
                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div>
                      <h2 className="text-lg font-bold text-[#231C18]">
                        {activeTab === 'pending'
                          ? 'Pending Listing Queue'
                          : activeTab === 'approved'
                          ? 'Live Approved Listings'
                          : activeTab === 'rejected'
                          ? 'Rejected Listings'
                          : 'All Equipment Listings'}
                      </h2>
                      <p className="text-xs text-[#8A776D]">
                        {totalListingsCount} {totalListingsCount === 1 ? 'item' : 'items'} found in this view
                      </p>
                    </div>

                    <div className="flex items-center gap-2">
                      <select
                        value={sortBy}
                        onChange={(e) => setSortBy(e.target.value)}
                        className="rounded-full border border-[#F4DDD0] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#5C4D44] focus:outline-none focus:border-[#E07A5F] cursor-pointer"
                      >
                        <option value="newest">Sort: Newest First</option>
                        <option value="oldest">Sort: Oldest First</option>
                        <option value="price-high">Price: High to Low</option>
                        <option value="price-low">Price: Low to High</option>
                      </select>
                    </div>
                  </div>

                  {/* Search and Category Filter Inputs */}
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="relative sm:col-span-2">
                      <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#8A776D]" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Search by listing title (e.g. Sony, MacBook, Mavic)..."
                        className="w-full rounded-full border border-[#F4DDD0] bg-white py-2 pl-9 pr-4 text-xs text-[#231C18] placeholder:text-[#8A776D] focus:border-[#E07A5F] focus:outline-none"
                      />
                    </div>

                    <div>
                      <select
                        value={selectedCategory}
                        onChange={(e) => setSelectedCategory(e.target.value)}
                        className="w-full rounded-full border border-[#F4DDD0] bg-white py-2 px-3.5 text-xs text-[#5C4D44] focus:border-[#E07A5F] focus:outline-none cursor-pointer"
                      >
                        <option value="">All Categories</option>
                        <option value="1">Cameras & Photography</option>
                        <option value="2">Creator Equipment</option>
                        <option value="3">Laptops & Technology</option>
                        <option value="4">Gaming</option>
                        <option value="5">Bikes & Vehicles</option>
                        <option value="6">Audio & Music</option>
                      </select>
                    </div>
                  </div>
                </div>

                {/* Loading State */}
                {dataLoading && (
                  <div className="py-20 flex flex-col items-center justify-center text-center">
                    <Loader2 className="h-8 w-8 text-[#E07A5F] animate-spin mb-3" />
                    <p className="text-xs font-semibold text-[#5C4D44]">Loading listing records from Supabase...</p>
                  </div>
                )}

                {/* Empty State */}
                {!dataLoading && listings.length === 0 && (
                  <div className="rounded-3xl border border-[#F4DDD0] bg-white p-12 text-center shadow-xs">
                    <Inbox className="mx-auto h-12 w-12 text-[#DEB8A0] mb-3" />
                    <h3 className="text-base font-bold text-[#231C18]">
                      No listings match your filter
                    </h3>
                    <p className="mt-1 text-xs text-[#7E6C61]">
                      Try clearing your search query or switching categories.
                    </p>
                  </div>
                )}

                {/* Listings Grid / Cards */}
                {!dataLoading && listings.length > 0 && (
                  <div className="space-y-4">
                    {listings.map((item) => (
                      <div
                        key={item.id}
                        className="rounded-3xl border border-[#F4DDD0] bg-white p-4 sm:p-5 shadow-xs hover:border-[#DEB8A0] transition-all"
                      >
                        <div className="flex flex-col sm:flex-row gap-4 items-start">
                          {/* Image */}
                          <div className="relative h-24 w-24 sm:h-28 sm:w-28 shrink-0 rounded-2xl overflow-hidden border border-[#F4DDD0] bg-[#FAF2EC]">
                            {item.primary_image_url ? (
                              <Image
                                src={item.primary_image_url}
                                alt={item.title}
                                fill
                                className="object-cover"
                                unoptimized
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-[#8A776D]">
                                <Inbox className="h-6 w-6" />
                              </div>
                            )}
                          </div>

                          {/* Info */}
                          <div className="flex-1 min-w-0">
                            <div className="flex flex-wrap items-center gap-2 mb-1.5">
                              {/* Status Badge */}
                              {item.status === 'pending' && (
                                <span className="inline-flex items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold text-amber-800">
                                  <Clock className="h-3 w-3 text-amber-600" />
                                  Pending Review
                                </span>
                              )}
                              {item.status === 'approved' && (
                                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-800">
                                  <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                                  Approved
                                </span>
                              )}
                              {item.status === 'rejected' && (
                                <span className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-2.5 py-0.5 text-[11px] font-bold text-rose-800">
                                  <XCircle className="h-3 w-3 text-rose-600" />
                                  Rejected
                                </span>
                              )}
                              {item.status === 'archived' && (
                                <span className="inline-flex items-center gap-1 rounded-full border border-stone-200 bg-stone-100 px-2.5 py-0.5 text-[11px] font-bold text-stone-700">
                                  Archived
                                </span>
                              )}

                              <span className="rounded-md bg-[#FAF2EC] px-2 py-0.5 text-[10px] font-semibold text-[#5C4D44]">
                                {item.category?.name || 'Equipment'}
                              </span>

                              <span className="rounded-md bg-white border border-[#F4DDD0] px-2 py-0.5 text-[10px] font-semibold text-[#5C4D44]">
                                {item.condition}
                              </span>

                              <span className="text-[11px] text-[#8A776D]">
                                Submitted {formatDate(item.created_at)}
                              </span>
                            </div>

                            <h3 className="text-base font-bold text-[#231C18] truncate">
                              {item.title}
                            </h3>

                            {item.tagline && (
                              <p className="text-xs text-[#8A776D] line-clamp-1 mt-0.5">
                                {item.tagline}
                              </p>
                            )}

                            {/* Details Strip */}
                            <div className="mt-2.5 flex flex-wrap items-center gap-3 text-xs">
                              <div>
                                <span className="text-[#8A776D]">Daily:</span>{' '}
                                <strong className="text-[#E07A5F]">₹{item.daily_price}/day</strong>
                              </div>
                              <div>
                                <span className="text-[#8A776D]">Deposit:</span>{' '}
                                <strong className="text-[#231C18]">₹{item.security_deposit}</strong>
                              </div>
                              <div className="flex items-center gap-1 text-[#7E6C61]">
                                <MapPin className="h-3 w-3 text-[#E07A5F]" />
                                <span>{item.area}, Gurugram</span>
                              </div>
                              <div>
                                <span className="text-[#8A776D]">Owner:</span>{' '}
                                <strong className="text-[#231C18]">{item.owner?.full_name || item.owner?.email || 'Host'}</strong>
                              </div>
                            </div>

                            {/* Rejection Note display */}
                            {item.status === 'rejected' && item.admin_notes && (
                              <div className="mt-2 rounded-xl border border-rose-200 bg-rose-50/60 p-2 text-[11px] text-rose-900">
                                <strong>Feedback provided to owner:</strong> {item.admin_notes}
                              </div>
                            )}
                          </div>

                          {/* Quick Admin Action Buttons */}
                          <div className="flex sm:flex-col items-center sm:items-end gap-2 w-full sm:w-auto pt-3 sm:pt-0 border-t sm:border-t-0 border-[#F4DDD0]">
                            <Link
                              href={`/admin/listings/${item.id}`}
                              className="inline-flex items-center gap-1 rounded-full border border-[#F4DDD0] bg-white px-3.5 py-1.5 text-xs font-semibold text-[#5C4D44] hover:bg-[#FAF2EC] transition-colors"
                            >
                              <Eye className="h-3.5 w-3.5 text-[#E07A5F]" />
                              Inspect Listing
                            </Link>

                            {item.status === 'pending' && (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => setApproveModalItem(item)}
                                  className="inline-flex items-center gap-1 rounded-full bg-[#E07A5F] px-3.5 py-1.5 text-xs font-bold text-white shadow-2xs hover:bg-[#CC684E] transition-all cursor-pointer"
                                >
                                  <Check className="h-3 w-3" />
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRejectModalItem(item);
                                    setRejectionReason('');
                                  }}
                                  className="inline-flex items-center gap-1 rounded-full border border-rose-200 bg-rose-50 px-3 py-1.5 text-xs font-bold text-rose-700 hover:bg-rose-100 transition-colors cursor-pointer"
                                >
                                  <X className="h-3 w-3" />
                                  Reject
                                </button>
                              </div>
                            )}

                            {item.status === 'approved' && (
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    item.is_active ? handleSuspend(item.id) : handleReactivate(item.id)
                                  }
                                  className="inline-flex items-center gap-1 rounded-full border border-[#F4DDD0] bg-white px-3 py-1 text-[11px] font-semibold text-[#5C4D44] hover:bg-[#FAF2EC] cursor-pointer"
                                >
                                  <Power className="h-3 w-3" />
                                  {item.is_active ? 'Suspend' : 'Reactivate'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleArchive(item.id)}
                                  className="rounded-full border border-stone-200 bg-white p-1.5 text-stone-400 hover:text-stone-700 hover:bg-stone-50 cursor-pointer"
                                  title="Archive listing"
                                >
                                  <Archive className="h-3 w-3" />
                                </button>
                              </div>
                            )}

                            {item.status === 'rejected' && (
                              <button
                                type="button"
                                onClick={() => setApproveModalItem(item)}
                                className="inline-flex items-center gap-1 rounded-full bg-emerald-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-emerald-700 cursor-pointer"
                              >
                                Re-evaluate & Approve
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 3. USER MANAGEMENT TAB (UI Presentation) */}
            {activeTab === 'users' && (
              <div className="rounded-3xl border border-[#F4DDD0] bg-white p-6 shadow-xs space-y-4 animate-fade-in">
                <div className="flex items-center justify-between pb-4 border-b border-[#F4DDD0]">
                  <div>
                    <h2 className="text-lg font-bold text-[#231C18]">Platform User Roster</h2>
                    <p className="text-xs text-[#8A776D]">
                      Authenticated profiles registered in Gurugram NCR
                    </p>
                  </div>
                  <span className="text-xs font-bold text-[#E07A5F]">
                    {stats.totalUsers} registered accounts
                  </span>
                </div>

                <div className="rounded-2xl border border-blue-100 bg-blue-50/70 p-4 text-xs text-blue-900 leading-relaxed">
                  <strong>User Governance Note:</strong> Account creation and authentication are secured via Supabase Auth and database triggers. Role elevations to <code className="font-mono font-bold">&quot;admin&quot;</code> require explicit database procedures to maintain zero-trust security.
                </div>
              </div>
            )}

            {/* 4. SETTINGS TAB */}
            {activeTab === 'settings' && (
              <div className="rounded-3xl border border-[#F4DDD0] bg-white p-6 shadow-xs space-y-6 animate-fade-in">
                <div className="pb-4 border-b border-[#F4DDD0]">
                  <h2 className="text-lg font-bold text-[#231C18]">Platform Moderation Parameters</h2>
                  <p className="text-xs text-[#8A776D]">Hyperlocal parameters for Gurugram marketplace</p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
                  <div className="rounded-2xl border border-[#F4DDD0] bg-[#FAF2EC]/50 p-4">
                    <p className="font-bold text-[#231C18] mb-1">Launch Locality</p>
                    <p className="text-[#5C4D44]">Gurugram, Haryana (NCR)</p>
                    <span className="inline-block mt-2 text-[10px] text-[#8A776D]">Primary peer-to-peer zone</span>
                  </div>

                  <div className="rounded-2xl border border-[#F4DDD0] bg-[#FAF2EC]/50 p-4">
                    <p className="font-bold text-[#231C18] mb-1">TrustShield Escrow</p>
                    <p className="text-[#5C4D44]">100% Refundable Security Deposit Enforced</p>
                    <span className="inline-block mt-2 text-[10px] text-[#8A776D]">Escrow hold active</span>
                  </div>

                  <div className="rounded-2xl border border-[#F4DDD0] bg-[#FAF2EC]/50 p-4">
                    <p className="font-bold text-[#231C18] mb-1">Listing Integrity Trigger</p>
                    <p className="text-emerald-700 font-semibold">Active: trg_listing_integrity</p>
                    <span className="inline-block mt-2 text-[10px] text-[#8A776D]">Non-admin submissions forced to pending</span>
                  </div>

                  <div className="rounded-2xl border border-[#F4DDD0] bg-[#FAF2EC]/50 p-4">
                    <p className="font-bold text-[#231C18] mb-1">Storage Bucket</p>
                    <p className="text-emerald-700 font-semibold">listing-images (Public Read, Owner Write)</p>
                    <span className="inline-block mt-2 text-[10px] text-[#8A776D]">5MB limit, JPEG/PNG/WebP</span>
                  </div>
                </div>
              </div>
            )}
          </main>
        </div>
      </div>

      {/* ── APPROVE CONFIRMATION MODAL ── */}
      {approveModalItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#231C18]/50 backdrop-blur-xs animate-fade-in">
          <div className="max-w-md w-full rounded-3xl border border-[#F4DDD0] bg-white p-6 shadow-2xl">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600 mb-4">
              <CheckCircle2 className="h-6 w-6" />
            </div>

            <h3 className="text-lg font-bold text-[#231C18]">
              Approve Listing & Publish Live?
            </h3>
            <p className="mt-2 text-xs sm:text-sm text-[#7E6C61] leading-relaxed">
              You are about to approve <strong>&quot;{approveModalItem.title}&quot;</strong>. This will set its status to <code className="text-emerald-700 font-bold">&quot;approved&quot;</code> and publish it immediately to the RentIt Gurugram public catalog.
            </p>

            <div className="mt-4 rounded-xl border border-[#F4DDD0] bg-[#FAF2EC]/60 p-3 text-xs text-[#5C4D44] space-y-1">
              <div><strong>Daily Rental Rate:</strong> ₹{approveModalItem.daily_price}/day</div>
              <div><strong>Security Deposit:</strong> ₹{approveModalItem.security_deposit}</div>
              <div><strong>Owner:</strong> {approveModalItem.owner?.full_name || approveModalItem.owner?.email || 'Host'}</div>
            </div>

            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setApproveModalItem(null)}
                disabled={isPendingAction}
                className="rounded-full border border-stone-200 bg-white px-4 py-2 text-xs font-semibold text-stone-600 hover:bg-stone-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleApprove(approveModalItem.id)}
                disabled={isPendingAction}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#E07A5F] px-5 py-2 text-xs font-bold text-white shadow-xs hover:bg-[#CC684E] transition-all cursor-pointer disabled:opacity-50"
              >
                {isPendingAction ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Approving...</span>
                  </>
                ) : (
                  <>
                    <Check className="h-3.5 w-3.5" />
                    <span>Confirm Approval</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── REJECT CONFIRMATION MODAL ── */}
      {rejectModalItem && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-[#231C18]/50 backdrop-blur-xs animate-fade-in">
          <div className="max-w-md w-full rounded-3xl border border-rose-200 bg-white p-6 shadow-2xl">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-rose-50 text-rose-600 mb-4">
              <XCircle className="h-6 w-6" />
            </div>

            <h3 className="text-lg font-bold text-[#231C18]">
              Reject Listing with Feedback
            </h3>
            <p className="mt-2 text-xs sm:text-sm text-[#7E6C61] leading-relaxed">
              Rejecting <strong>&quot;{rejectModalItem.title}&quot;</strong> will remove it from the moderation queue and mark it as <code className="text-rose-700 font-bold">&quot;rejected&quot;</code>. The owner will see your feedback in their host dashboard.
            </p>

            <div className="mt-4">
              <label className="block text-xs font-bold text-[#5C4D44] mb-1.5">
                Rejection Reason / Guidance for Host <span className="text-rose-600">*</span>
              </label>
              <textarea
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                rows={3}
                placeholder="e.g. Please upload higher resolution photos with serial number visible, or adjust the daily rental price..."
                className="w-full rounded-xl border border-rose-200 bg-white p-3 text-xs text-[#231C18] placeholder:text-[#8A776D] focus:border-rose-500 focus:outline-none"
                required
              />
              <p className="mt-1 text-[11px] text-[#8A776D]">
                Stored securely in admin_notes and displayed only to the listing owner.
              </p>
            </div>

            <div className="mt-6 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  setRejectModalItem(null);
                  setRejectionReason('');
                }}
                disabled={isPendingAction}
                className="rounded-full border border-stone-200 bg-white px-4 py-2 text-xs font-semibold text-stone-600 hover:bg-stone-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => handleReject(rejectModalItem.id)}
                disabled={isPendingAction || rejectionReason.trim().length < 5}
                className="inline-flex items-center gap-1.5 rounded-full bg-rose-600 px-5 py-2 text-xs font-bold text-white shadow-xs hover:bg-rose-700 transition-all cursor-pointer disabled:opacity-50"
              >
                {isPendingAction ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Rejecting...</span>
                  </>
                ) : (
                  <>
                    <X className="h-3.5 w-3.5" />
                    <span>Confirm Rejection</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function AdminDashboardPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#FDF9F6] flex flex-col items-center justify-center py-20 px-4">
          <Loader2 className="h-10 w-10 text-[#E07A5F] animate-spin mb-4" />
          <p className="text-sm font-semibold text-[#5C4D44]">Loading Admin Command Center...</p>
        </div>
      }
    >
      <AdminDashboardContent />
    </Suspense>
  );
}
