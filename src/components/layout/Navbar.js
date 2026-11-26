'use client';

import { useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useRouter, usePathname } from 'next/navigation';
import {
  Search,
  Menu,
  X,
  Compass,
  Sparkles,
  LogIn,
  UserPlus,
  ShieldCheck,
  PlusCircle,
  LogOut,
  ChevronDown,
  Layers,
  Calendar,
} from 'lucide-react';
import { createClient } from '@/lib/supabase/client';
import NotificationBell from '@/components/layout/NotificationBell';

const navLinks = [
  { label: 'Explore', href: '/products', icon: Compass },
  { label: 'How It Works', href: '/#how-it-works', icon: Sparkles },
  { label: 'TrustShield', href: '/#trustshield', icon: ShieldCheck },
];

export default function Navbar() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [query, setQuery] = useState('');
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  const router = useRouter();
  const pathname = usePathname();

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 15);
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  useEffect(() => {
    document.body.style.overflow = menuOpen ? 'hidden' : '';
    return () => {
      document.body.style.overflow = '';
    };
  }, [menuOpen]);

  // Reusable authoritative session and role synchronizer
  const syncUserSession = useCallback(async () => {
    try {
      const supabase = createClient();
      const {
        data: { session },
      } = await supabase.auth.getSession();

      if (session?.user) {
        setUser(session.user);
        // Authoritatively query public.profiles using the authenticated user id
        const { data: userProfile, error: profileErr } = await supabase
          .from('profiles')
          .select('full_name, role, avatar_url, can_host')
          .eq('id', session.user.id)
          .single();

        if (userProfile && !profileErr) {
          setProfile(userProfile);
        }
      } else {
        setUser(null);
        setProfile(null);
      }
    } catch (err) {
      console.error('Session retrieval error:', err);
    }
  }, []);

  // Subscribe to Supabase auth session changes on mount
  useEffect(() => {
    const supabase = createClient();

    // 1. Initial sync
    syncUserSession();

    // 2. Real-time auth state listener
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (session?.user) {
        setUser(session.user);
        const { data: userProfile } = await supabase
          .from('profiles')
          .select('full_name, role, avatar_url, can_host')
          .eq('id', session.user.id)
          .single();
        if (userProfile) setProfile(userProfile);
      } else {
        setUser(null);
        setProfile(null);
      }
    });

    return () => {
      subscription?.unsubscribe();
    };
  }, [syncUserSession]);

  // Synchronize on navigation to ensure instant update without manual page refresh
  useEffect(() => {
    syncUserSession();
  }, [pathname, syncUserSession]);

  const handleSignOut = async () => {
    setIsLoggingOut(true);
    try {
      const supabase = createClient();
      await supabase.auth.signOut();
      setUser(null);
      setProfile(null);
      setUserMenuOpen(false);
      setMenuOpen(false);
      router.push('/');
      router.refresh();
    } catch (err) {
      console.error('Sign out error:', err);
    } finally {
      setIsLoggingOut(false);
    }
  };

  const handleSearch = (e) => {
    e.preventDefault();
    const q = query.trim();
    if (q) {
      router.push(`/products?q=${encodeURIComponent(q)}`);
      setQuery('');
      setMenuOpen(false);
    }
  };

  const isActive = (href) => {
    if (href === '/') return pathname === '/';
    if (href.startsWith('/#')) return false;
    return pathname.startsWith(href);
  };

  const displayName =
    profile?.full_name ||
    user?.user_metadata?.full_name ||
    user?.email?.split('@')[0] ||
    'Account';
  const displayInitial = (displayName?.[0] || 'U').toUpperCase();
  const roleLabel =
    profile?.role === 'admin'
      ? 'Admin'
      : user?.user_metadata?.account_type === 'host'
        ? 'Host'
        : 'Member';

  return (
    <>
      <nav
        className={`fixed top-0 inset-x-0 z-50 transition-all duration-300 ${scrolled
            ? 'bg-[#FDF9F6]/94 backdrop-blur-md shadow-xs border-b border-[#F4DDD0] py-3'
            : 'bg-[#FDF9F6]/85 backdrop-blur-xs py-4 border-b border-[#F4DDD0]/50'
          }`}
      >
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between gap-4">
            {/* ── Brand Logo in Warm Peach ── */}
            <Link href="/" className="flex items-center gap-2.5 shrink-0 group">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#E07A5F] text-white shadow-xs transition-transform duration-200 group-hover:scale-105">
                <span className="font-extrabold text-lg tracking-tighter">R</span>
              </div>
              <div className="flex flex-col">
                <span className="text-xl font-bold tracking-tight text-[#231C18] leading-none">
                  Rent<span className="text-[#E07A5F]">It</span>
                </span>
                <span className="text-[10px] font-semibold text-[#8A776D] tracking-wider uppercase mt-0.5">
                  Don&apos;t buy. Just rent.
                </span>
              </div>
            </Link>

            {/* ── Center: Compact Search Pill in Skin / Peach ── */}
            <div className="hidden lg:flex items-center">
              <form
                onSubmit={handleSearch}
                className="flex items-center rounded-full border border-[#F4DDD0] bg-white py-1.5 pl-4 pr-1.5 shadow-2xs transition-all duration-200 hover:border-[#DEB8A0] focus-within:ring-2 focus-within:ring-[#E07A5F]/20 focus-within:border-[#E07A5F]"
              >
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Cameras, drones, laptops in Gurugram..."
                  className="w-64 xl:w-80 bg-transparent text-xs font-medium text-[#231C18] placeholder:text-[#8A776D] focus:outline-none"
                />
                <button
                  type="submit"
                  aria-label="Search"
                  className="flex h-7 w-7 items-center justify-center rounded-full bg-[#E07A5F] text-white hover:bg-[#CC684E] transition-colors cursor-pointer"
                >
                  <Search className="h-3.5 w-3.5" />
                </button>
              </form>
            </div>

            {/* ── Desktop Right CTAs ── */}
            <div className="hidden md:flex items-center gap-1.5">
              {navLinks.map((link) => (
                <Link
                  key={link.label}
                  href={link.href}
                  className={`rounded-full px-3.5 py-2 text-xs font-semibold tracking-tight transition-colors ${isActive(link.href)
                      ? 'bg-[#FAF2EC] text-[#A44C34]'
                      : 'text-[#5C4D44] hover:text-[#231C18] hover:bg-[#FAF2EC]/60'
                    }`}
                >
                  {link.label}
                </Link>
              ))}

              <div className="h-4 w-px bg-[#F4DDD0] mx-1" />

              {/* List Gear CTA */}
              <Link
                href="/list-item"
                className="inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold text-[#5C4D44] hover:text-[#A44C34] hover:bg-[#FAF2EC] transition-colors"
              >
                <PlusCircle className="h-3.5 w-3.5 text-[#E07A5F]" />
                List Your Item
              </Link>

              {/* Dynamic Auth State Container */}
              {user ? (
                <div className="flex items-center gap-2 ml-1">
                  <NotificationBell user={user} />
                  <div className="relative">
                    <button
                      type="button"
                      onClick={() => setUserMenuOpen((v) => !v)}
                      className="inline-flex items-center gap-2 rounded-full border border-[#F4DDD0] bg-white py-1.5 pl-1.5 pr-3 text-xs font-semibold text-[#231C18] shadow-2xs hover:border-[#E07A5F] transition-all cursor-pointer"
                    >
                    <div className="flex h-7 w-7 items-center justify-center rounded-full bg-[#E07A5F] text-white font-bold text-xs">
                      {displayInitial}
                    </div>
                    <span className="max-w-25 truncate text-left">{displayName}</span>
                    {profile?.role === 'admin' && (
                      <span className="hidden sm:inline-flex items-center rounded-full bg-rose-50 border border-rose-200 px-1.5 py-0.2 text-[9px] font-bold text-rose-700 uppercase tracking-wider">
                        Admin
                      </span>
                    )}
                    <ChevronDown
                      className={`h-3.5 w-3.5 text-[#8A776D] transition-transform ${userMenuOpen ? 'rotate-180' : ''
                        }`}
                    />
                  </button>

                  {userMenuOpen && (
                    <>
                      <div
                        className="fixed inset-0 z-40"
                        onClick={() => setUserMenuOpen(false)}
                      />
                      <div className="absolute right-0 mt-2 w-56 rounded-2xl border border-[#F4DDD0] bg-white p-2 shadow-xl z-50 animate-fade-in">
                        <div className="p-2.5 border-b border-[#F4DDD0]/60">
                          <div className="flex items-center justify-between gap-1">
                            <p className="text-xs font-bold text-[#231C18] truncate">{displayName}</p>
                            {profile?.role === 'admin' && (
                              <span className="rounded-full bg-rose-50 border border-rose-200 px-1.5 py-0.2 text-[9px] font-bold text-rose-700 uppercase tracking-wider shrink-0">
                                Admin
                              </span>
                            )}
                          </div>
                          <p className="text-[11px] text-[#8A776D] truncate mt-0.5">{user.email}</p>
                          <span
                            className={`inline-block mt-1.5 rounded-md px-2 py-0.5 text-[10px] font-bold ${
                              profile?.role === 'admin'
                                ? 'bg-rose-50 text-rose-800 border border-rose-200'
                                : 'bg-[#FAF2EC] text-[#A44C34]'
                            }`}
                          >
                            {roleLabel}
                          </span>
                        </div>

                        <div className="py-1 space-y-0.5">
                          {profile?.role === 'admin' && (
                            <Link
                              href="/admin"
                              onClick={() => setUserMenuOpen(false)}
                              className="flex items-center justify-between rounded-xl px-2.5 py-2 text-xs font-bold text-rose-700 bg-rose-50/80 hover:bg-rose-100 border border-rose-200/60 transition-colors mb-1"
                            >
                              <div className="flex items-center gap-2">
                                <ShieldCheck className="h-3.5 w-3.5 text-rose-600" />
                                <span>Admin Dashboard</span>
                              </div>
                              <span className="rounded-full bg-rose-200/60 px-1.5 py-0.5 text-[9px] font-bold text-rose-800">
                                Portal
                              </span>
                            </Link>
                          )}
                          <Link
                            href="/my-bookings"
                            onClick={() => setUserMenuOpen(false)}
                            className="flex items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-semibold text-[#5C4D44] hover:bg-[#FAF2EC] hover:text-[#231C18] transition-colors"
                          >
                            <Calendar className="h-3.5 w-3.5 text-[#E07A5F]" />
                            My Bookings
                          </Link>
                          <Link
                            href="/my-listings"
                            onClick={() => setUserMenuOpen(false)}
                            className="flex items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-semibold text-[#5C4D44] hover:bg-[#FAF2EC] hover:text-[#231C18] transition-colors"
                          >
                            <Layers className="h-3.5 w-3.5 text-[#E07A5F]" />
                            My Listings
                          </Link>
                          <Link
                            href="/list-item"
                            onClick={() => setUserMenuOpen(false)}
                            className="flex items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-semibold text-[#5C4D44] hover:bg-[#FAF2EC] hover:text-[#231C18] transition-colors"
                          >
                            <PlusCircle className="h-3.5 w-3.5 text-[#E07A5F]" />
                            List an Item
                          </Link>
                          <Link
                            href="/products"
                            onClick={() => setUserMenuOpen(false)}
                            className="flex items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-medium text-[#5C4D44] hover:bg-[#FAF2EC] hover:text-[#231C18] transition-colors"
                          >
                            <Compass className="h-3.5 w-3.5 text-[#8A776D]" />
                            Explore Gear
                          </Link>
                        </div>

                        <div className="pt-1 border-t border-[#F4DDD0]/60">
                          <button
                            type="button"
                            onClick={handleSignOut}
                            disabled={isLoggingOut}
                            className="flex w-full items-center gap-2 rounded-xl px-2.5 py-2 text-xs font-medium text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <LogOut className="h-3.5 w-3.5" />
                            <span>{isLoggingOut ? 'Signing out...' : 'Sign Out'}</span>
                          </button>
                        </div>
                      </div>
                    </>
                  )}
                </div>
              </div>
              ) : (
                <Link
                  href="/login"
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#E07A5F] px-4 py-2 text-xs font-semibold text-white shadow-2xs hover:bg-[#CC684E] active:scale-[0.98] transition-all ml-1"
                >
                  <LogIn className="h-3.5 w-3.5" />
                  Sign In
                </Link>
              )}
            </div>

            {/* ── Mobile Actions ── */}
            <div className="flex items-center gap-2 md:hidden">
              {user && <NotificationBell user={user} />}
              <button
                onClick={() => setMenuOpen((prev) => !prev)}
                aria-label={menuOpen ? 'Close navigation' : 'Open navigation'}
                className="flex h-10 w-10 items-center justify-center rounded-full border border-[#F4DDD0] bg-white text-[#5C4D44] shadow-2xs transition-colors hover:bg-[#FAF2EC]"
              >
                {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
              </button>
            </div>
          </div>
        </div>
      </nav>

      {/* ── Mobile Slideout Navigation ── */}
      {menuOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <div
            className="fixed inset-0 bg-[#231C18]/40 backdrop-blur-2xs transition-opacity"
            onClick={() => setMenuOpen(false)}
          />

          <div className="fixed inset-y-0 right-0 w-full max-w-xs bg-[#FDF9F6] p-6 shadow-2xl flex flex-col justify-between">
            <div>
              <div className="flex items-center justify-between pb-5 border-b border-[#F4DDD0]">
                <div className="flex items-center gap-2">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#E07A5F] text-white">
                    <span className="font-bold text-sm">R</span>
                  </div>
                  <span className="font-bold text-lg text-[#231C18]">RentIt</span>
                </div>
                <button
                  onClick={() => setMenuOpen(false)}
                  className="rounded-full p-1.5 text-[#8A776D] hover:text-[#231C18]"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Mobile Search */}
              <form onSubmit={handleSearch} className="mt-5 relative">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-[#8A776D]" />
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="What do you want to rent?"
                  className="w-full rounded-xl border border-[#F4DDD0] bg-white py-2.5 pl-10 pr-4 text-xs text-[#231C18] placeholder:text-[#8A776D] focus:outline-none focus:ring-2 focus:ring-[#E07A5F]/20"
                />
              </form>

              {/* Navigation Links */}
              <div className="mt-6 flex flex-col space-y-1">
                {navLinks.map((link) => {
                  const Icon = link.icon;
                  return (
                    <Link
                      key={link.label}
                      href={link.href}
                      onClick={() => setMenuOpen(false)}
                      className={`flex items-center gap-3 rounded-xl px-4 py-3 text-sm font-semibold transition-colors ${isActive(link.href)
                          ? 'bg-[#FAF2EC] text-[#A44C34]'
                          : 'text-[#5C4D44] hover:bg-[#FAF2EC]/60'
                        }`}
                    >
                      <Icon className="h-4 w-4 text-[#E07A5F]" />
                      {link.label}
                    </Link>
                  );
                })}

                <Link
                  href="/products"
                  onClick={() => setMenuOpen(false)}
                  className="flex items-center gap-3 rounded-xl px-4 py-3 text-sm font-semibold text-[#5C4D44] hover:bg-[#FAF2EC]/60"
                >
                  <Compass className="h-4 w-4 text-[#E07A5F]" />
                  All Categories
                </Link>
              </div>
            </div>

            {/* Bottom Actions */}
            <div className="pt-6 border-t border-[#F4DDD0] space-y-2.5">
              <Link
                href="/list-item"
                onClick={() => setMenuOpen(false)}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#E07A5F] py-3 text-xs font-bold text-white shadow-xs hover:bg-[#CC684E]"
              >
                <PlusCircle className="h-4 w-4" />
                List Your Item (Earn ₹)
              </Link>

              {user ? (
                <div className="rounded-2xl border border-[#F4DDD0] bg-white p-3 space-y-2.5">
                  <div className="flex items-center gap-2.5">
                    <div className="flex h-9 w-9 items-center justify-center rounded-full bg-[#E07A5F] text-white font-bold text-sm">
                      {displayInitial}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-bold text-[#231C18] truncate">{displayName}</p>
                      <p className="text-[11px] text-[#8A776D] truncate">{user.email}</p>
                    </div>
                    <span className="rounded-md bg-[#FAF2EC] px-2 py-0.5 text-[10px] font-bold text-[#A44C34]">
                      {roleLabel}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 pt-1 border-t border-[#F4DDD0]/60">
                    <Link
                      href="/my-bookings"
                      onClick={() => setMenuOpen(false)}
                      className="flex items-center justify-center gap-1.5 rounded-xl border border-[#F4DDD0] bg-[#FAF2EC] py-2 text-xs font-semibold text-[#5C4D44] hover:bg-[#F4DDD0]"
                    >
                      <Calendar className="h-3.5 w-3.5 text-[#E07A5F]" />
                      My Bookings
                    </Link>
                    <Link
                      href="/my-listings"
                      onClick={() => setMenuOpen(false)}
                      className="flex items-center justify-center gap-1.5 rounded-xl border border-[#F4DDD0] bg-[#FAF2EC] py-2 text-xs font-semibold text-[#5C4D44] hover:bg-[#F4DDD0]"
                    >
                      <Layers className="h-3.5 w-3.5 text-[#E07A5F]" />
                      My Listings
                    </Link>
                  </div>

                  {profile?.role === 'admin' && (
                    <Link
                      href="/admin"
                      onClick={() => setMenuOpen(false)}
                      className="flex w-full items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50 py-2.5 text-xs font-bold text-rose-800 hover:bg-rose-100 transition-colors"
                    >
                      <ShieldCheck className="h-4 w-4 text-rose-600" />
                      Admin Dashboard
                    </Link>
                  )}

                  <button
                    type="button"
                    onClick={handleSignOut}
                    disabled={isLoggingOut}
                    className="flex w-full items-center justify-center gap-2 rounded-xl border border-rose-200 bg-rose-50/60 py-2 text-xs font-semibold text-rose-700 hover:bg-rose-100/70 transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>{isLoggingOut ? 'Signing out...' : 'Sign Out'}</span>
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-2 gap-2">
                  <Link
                    href="/login"
                    onClick={() => setMenuOpen(false)}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-[#F4DDD0] bg-white py-2.5 text-xs font-semibold text-[#5C4D44] hover:bg-[#FAF2EC]"
                  >
                    <LogIn className="h-3.5 w-3.5" />
                    Sign In
                  </Link>
                  <Link
                    href="/register"
                    onClick={() => setMenuOpen(false)}
                    className="flex items-center justify-center gap-1.5 rounded-xl border border-[#F4DDD0] bg-white py-2.5 text-xs font-semibold text-[#5C4D44] hover:bg-[#FAF2EC]"
                  >
                    <UserPlus className="h-3.5 w-3.5" />
                    Sign Up
                  </Link>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Spacer */}
      <div className="h-20" />
    </>
  );
}
