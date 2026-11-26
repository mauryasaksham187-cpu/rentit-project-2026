'use client';

import { useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Image from 'next/image';
import Link from 'next/link';
import {
  Search,
  MapPin,
  Sparkles,
  ShieldCheck,
  ArrowRight,
  Camera,
  Laptop,
  Video,
  Gamepad2,
} from 'lucide-react';
import { GURUGRAM_NEIGHBORHOODS } from '@/constants/config';

export default function Hero() {
  const router = useRouter();
  const searchParams = useSearchParams();

  // Read initial parameters from URL to maintain controlled state
  const urlLoc = searchParams.get('loc') || 'All Gurugram';
  const urlQ = searchParams.get('q') || '';
  const urlCat = searchParams.get('category') || 'all';

  const [keyword, setKeyword] = useState(urlQ);
  const [location, setLocation] = useState(urlLoc);
  const [activeTab, setActiveTab] = useState(urlCat);
  const [prevParams, setPrevParams] = useState(searchParams.toString());

  // React 19 pattern: sync state with URL query during render without cascading effects
  const currentParams = searchParams.toString();
  if (currentParams !== prevParams) {
    setPrevParams(currentParams);
    setLocation(urlLoc);
    setKeyword(urlQ);
    setActiveTab(urlCat);
  }

  const handleSearch = (e) => {
    if (e) {
      e.preventDefault();
      e.stopPropagation();
    }

    const params = new URLSearchParams();
    if (keyword.trim()) params.set('q', keyword.trim());
    if (location && location !== 'All Gurugram') params.set('loc', location);
    if (activeTab && activeTab !== 'all') params.set('category', activeTab);

    const queryString = params.toString();
    // Update URL without a full-page reload
    router.push(queryString ? `/?${queryString}` : '/', { scroll: false });

    // Smooth scroll to the rentals discovery grid
    setTimeout(() => {
      const rentalsElem = document.getElementById('rentals');
      if (rentalsElem) {
        rentalsElem.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }, 50);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      handleSearch(e);
    }
  };

  const handleTabChange = (cat) => {
    setActiveTab(cat);
    const params = new URLSearchParams(searchParams.toString());
    if (cat === 'all') {
      params.delete('category');
    } else {
      params.set('category', cat);
    }
    const queryString = params.toString();
    router.push(queryString ? `/?${queryString}` : '/', { scroll: false });
  };

  const quickSearches = [
    { label: 'Canon EOS R5', query: 'canon' },
    { label: 'Sony FX3', query: 'sony' },
    { label: 'MacBook M3 Max', query: 'macbook' },
    { label: 'DJI Mavic 3', query: 'dji' },
    { label: 'PlayStation 5', query: 'ps5' },
    { label: 'RTX 4080 Laptop', query: 'laptop' },
  ];

  return (
    <section className="relative overflow-hidden bg-[#FDF9F6] pt-8 pb-16 lg:pt-14 lg:pb-24">
      {/* ── Soft Warm Peach & Skin Ambient Blurs ── */}
      <div className="pointer-events-none absolute -top-40 right-10 h-125 w-125 rounded-full bg-[#FCEEE6] blur-3xl opacity-75" />
      <div className="pointer-events-none absolute top-1/3 -left-36 h-112.5 w-112.5 rounded-full bg-[#F6E6DC] blur-3xl opacity-70" />

      <div className="relative mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* ── Top Pill Announcement ── */}
        <div className="flex justify-center">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#F4DDD0] bg-[#FAF2EC] px-4 py-1.5 text-xs font-semibold text-[#A44C34] shadow-2xs">
            <Sparkles className="h-3.5 w-3.5 text-[#E07A5F]" />
            <span>Gurugram&apos;s Verified Peer-to-Peer Rental Network</span>
            <span className="hidden sm:inline text-[#DEB8A0]">•</span>
            <span className="hidden sm:inline font-medium text-[#7E6C61]">Zero Buying Cost</span>
          </div>
        </div>

        {/* ── Main Editorial Headline ── */}
        <div className="mt-7 text-center max-w-3xl mx-auto">
          <h1 className="text-4xl font-extrabold tracking-tight text-[#231C18] sm:text-6xl lg:text-7xl leading-[1.08]">
            Access More.{' '}
            <span className="inline-block relative text-[#E07A5F]">
              Own Less.
              <span className="absolute -bottom-1 left-0 right-0 h-2.5 bg-[#F8DFD2] -z-10 rounded-full" />
            </span>
          </h1>

          <p className="mt-5 text-base sm:text-lg text-[#5C4D44] max-w-2xl mx-auto leading-relaxed font-normal">
            Rent cameras, laptops, gaming gear and creator equipment from trusted people around you.
          </p>
        </div>

        {/* ── Ultra-Professional Unified Search Console ── */}
        <div className="mt-10 max-w-3xl mx-auto">
          {/* Category Tabs above search */}
          <div className="flex items-center justify-center gap-1.5 mb-3 flex-wrap">
            <button
              type="button"
              onClick={() => handleTabChange('all')}
              className={`rounded-full px-4 py-1.5 text-xs font-bold transition-all cursor-pointer ${activeTab === 'all'
                ? 'bg-[#E07A5F] text-white shadow-xs'
                : 'bg-white/80 text-[#5C4D44] hover:bg-white hover:text-[#231C18] border border-[#F4DDD0]/80'
                }`}
            >
              All Gear
            </button>
            <button
              type="button"
              onClick={() => handleTabChange('cameras')}
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-bold transition-all cursor-pointer ${activeTab === 'cameras'
                ? 'bg-[#E07A5F] text-white shadow-xs'
                : 'bg-white/80 text-[#5C4D44] hover:bg-white hover:text-[#231C18] border border-[#F4DDD0]/80'
                }`}
            >
              <Camera className="h-3 w-3" />
              Cameras & Photo
            </button>
            <button
              type="button"
              onClick={() => handleTabChange('creator')}
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-bold transition-all cursor-pointer ${activeTab === 'creator'
                ? 'bg-[#E07A5F] text-white shadow-xs'
                : 'bg-white/80 text-[#5C4D44] hover:bg-white hover:text-[#231C18] border border-[#F4DDD0]/80'
                }`}
            >
              <Video className="h-3 w-3" />
              Creator & Drones
            </button>
            <button
              type="button"
              onClick={() => handleTabChange('electronics')}
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-bold transition-all cursor-pointer ${activeTab === 'electronics'
                ? 'bg-[#E07A5F] text-white shadow-xs'
                : 'bg-white/80 text-[#5C4D44] hover:bg-white hover:text-[#231C18] border border-[#F4DDD0]/80'
                }`}
            >
              <Laptop className="h-3 w-3" />
              Laptops & Tech
            </button>
            <button
              type="button"
              onClick={() => handleTabChange('gaming')}
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-bold transition-all cursor-pointer ${activeTab === 'gaming'
                ? 'bg-[#E07A5F] text-white shadow-xs'
                : 'bg-white/80 text-[#5C4D44] hover:bg-white hover:text-[#231C18] border border-[#F4DDD0]/80'
                }`}
            >
              <Gamepad2 className="h-3 w-3" />
              Gaming
            </button>
          </div>

          {/* Unified Sleek Search Bar */}
          <form
            onSubmit={handleSearch}
            className="relative flex flex-col sm:flex-row items-stretch sm:items-center rounded-2xl sm:rounded-full bg-white p-2 border border-[#F0DDD0] shadow-xl shadow-stone-900/5 hover:border-[#E07A5F]/40 hover:shadow-2xl transition-all duration-300"
          >
            {/* Search Icon Badge */}
            <div className="hidden sm:flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#FAF2EC] text-[#E07A5F] ml-1">
              <Search className="h-5 w-5" />
            </div>

            {/* Keyword Input */}
            <div className="flex-1 px-3 py-2 sm:py-0">
              <input
                type="text"
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
                onKeyDown={handleKeyDown}
                placeholder="Search gear, camera, bike, or laptop..."
                className="w-full bg-transparent text-sm sm:text-base font-medium text-[#231C18] placeholder:text-[#8A776D] focus:outline-none"
              />
            </div>

            {/* Inset Gurugram Location Selector Pill */}
            <div className="sm:border-l sm:border-[#F4DDD0] px-3 py-1.5 sm:py-0 flex items-center gap-1.5 shrink-0 bg-[#FAF2EC]/60 sm:bg-transparent rounded-xl sm:rounded-none mb-2 sm:mb-0">
              <MapPin className="h-4 w-4 text-[#E07A5F] shrink-0" />
              <select
                value={location}
                onChange={(e) => {
                  setLocation(e.target.value);
                }}
                onKeyDown={handleKeyDown}
                className="bg-transparent text-xs sm:text-sm font-semibold text-[#231C18] focus:outline-none cursor-pointer pr-1"
                aria-label="Select Neighborhood in Gurugram"
              >
                {GURUGRAM_NEIGHBORHOODS.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>

            {/* Submit Button */}
            <button
              type="submit"
              className="inline-flex items-center justify-center gap-2 rounded-xl sm:rounded-full bg-[#E07A5F] hover:bg-[#CC684E] active:scale-[0.98] px-6 sm:px-7 py-3 text-sm font-bold text-white shadow-md shadow-[#E07A5F]/20 transition-all cursor-pointer shrink-0"
            >
              <span>Search</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          </form>

          {/* Quick Tag Pills */}
          <div className="mt-4 flex flex-wrap items-center justify-center gap-1.5 sm:gap-2 text-xs text-[#8A776D]">
            <span className="font-semibold text-[#5C4D44]">Popular:</span>
            {quickSearches.map((pill) => (
              <button
                key={pill.label}
                type="button"
                onClick={() => {
                  setKeyword(pill.query);
                  const params = new URLSearchParams(searchParams.toString());
                  params.set('q', pill.query);
                  const queryString = params.toString();
                  router.push(queryString ? `/?${queryString}` : '/', { scroll: false });
                  setTimeout(() => {
                    document.getElementById('rentals')?.scrollIntoView({ behavior: 'smooth' });
                  }, 50);
                }}
                className="rounded-full border border-[#F4DDD0] bg-white/90 px-3 py-1 text-xs font-medium text-[#5C4D44] hover:border-[#E07A5F] hover:text-[#A44C34] hover:bg-[#FAF2EC] transition-all cursor-pointer shadow-2xs"
              >
                {pill.label}
              </button>
            ))}
          </div>
        </div>

        {/* ── Key Metrics Strip in Skin & Peach ── */}
        <div className="mt-14 border-y border-[#F4DDD0]/80 py-5 max-w-5xl mx-auto">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-6 text-center">
            <div className="flex flex-col items-center">
              <span className="text-xl sm:text-2xl font-extrabold text-[#E07A5F]">₹50,000</span>
              <span className="text-xs text-[#5C4D44] font-medium mt-0.5">TrustShield Cover</span>
            </div>
            <div className="flex flex-col items-center">
              <span className="text-xl sm:text-2xl font-extrabold text-[#E07A5F]">100%</span>
              <span className="text-xs text-[#5C4D44] font-medium mt-0.5">Govt ID Verified</span>
            </div>
            <div className="flex flex-col items-center">
              <span className="text-xl sm:text-2xl font-extrabold text-[#E07A5F]">30 Mins</span>
              <span className="text-xs text-[#5C4D44] font-medium mt-0.5">Average Response</span>
            </div>
            <div className="flex flex-col items-center">
              <span className="text-xl sm:text-2xl font-extrabold text-[#E07A5F]">4.9 / 5</span>
              <span className="text-xs text-[#5C4D44] font-medium mt-0.5">Renter Rating</span>
            </div>
          </div>
        </div>

        {/* ── Visual Split Hero Showcase ── */}
        <div className="mt-12 rounded-3xl overflow-hidden border border-[#F0DDD0] bg-white shadow-sm p-5 sm:p-7 lg:p-9">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-5 space-y-4">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-[#FAF2EC] px-3.5 py-1 text-xs font-bold text-[#A44C34] border border-[#F4DDD0]">
                <ShieldCheck className="h-3.5 w-3.5 text-[#E07A5F]" />
                100% Insured Equipment
              </div>
              <h2 className="text-2xl sm:text-3xl font-extrabold text-[#231C18] leading-tight">
                Access top-tier creative and lifestyle gear without buying.
              </h2>
              <p className="text-sm text-[#5C4D44] leading-relaxed font-normal">
                Rent directly from verified creators, students, and professionals in Gurugram. Digital rental agreements and refundable security deposits managed automatically.
              </p>
              <div className="pt-2 flex flex-wrap gap-3">
                <Link
                  href="/products"
                  className="inline-flex items-center gap-2 rounded-full bg-[#E07A5F] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#CC684E] shadow-sm transition-all"
                >
                  Explore Catalog
                  <ArrowRight className="h-4 w-4" />
                </Link>
                <Link
                  href="/register"
                  className="inline-flex items-center gap-2 rounded-full border border-[#F4DDD0] bg-white px-5 py-2.5 text-xs font-bold text-[#231C18] hover:bg-[#FAF2EC] transition-all"
                >
                  List Your Gear & Earn
                </Link>
              </div>
            </div>

            <div className="lg:col-span-7 relative aspect-16/10 sm:aspect-video rounded-2xl overflow-hidden shadow-md">
              <Image
                src="https://images.unsplash.com/photo-1516035069371-29a1b244cc32?auto=format&fit=crop&w=1200&q=80"
                alt="RentIt Gurugram Equipment"
                fill
                priority
                className="object-cover"
                sizes="(max-width: 1024px) 100vw, 60vw"
              />
              <div className="absolute inset-0 bg-linear-to-t from-black/40 via-transparent to-transparent" />
              <div className="absolute bottom-4 left-4 right-4 flex items-center justify-between text-white text-xs font-medium">
                <span className="rounded-full bg-black/60 backdrop-blur-md px-3 py-1">
                  Verified Pro Camera &amp; Creator Gear • Gurugram
                </span>
                <span className="font-bold text-[#F8DFD2] hidden sm:inline">
                  TrustShield Insured
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
