'use client';

import { useState, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowRight, Flame, MapPin, Search, RotateCcw, PlusCircle, PackageOpen } from 'lucide-react';
import ProductGrid from '@/components/product/ProductGrid';
import { matchesLocation } from '@/constants/config';
import { getPublicListings } from '@/lib/supabase/marketplace';

export default function FeaturedProducts() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [products, setProducts] = useState([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let isMounted = true;
    async function loadListings() {
      try {
        const liveItems = await getPublicListings();
        if (isMounted) {
          setProducts(Array.isArray(liveItems) ? liveItems : []);
        }
      } catch (err) {
        console.warn('FeaturedProducts live listing fetch error:', err);
        if (isMounted) {
          setProducts([]);
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }
    loadListings();
    return () => {
      isMounted = false;
    };
  }, []);

  // Read search parameters directly from URL as single source of truth
  const urlLoc = searchParams.get('loc') || '';
  const urlQ = searchParams.get('q') || '';
  const selectedTab = searchParams.get('category') || 'all';

  const filterTabs = [
    { label: 'All Gear', value: 'all' },
    { label: 'Cameras & Photography', value: 'cameras' },
    { label: 'Creator Equipment', value: 'creator' },
    { label: 'Laptops & Tech', value: 'electronics' },
    { label: 'Gaming', value: 'gaming' },
  ];

  const handleTabSelect = (tabValue) => {
    const params = new URLSearchParams(searchParams.toString());
    if (tabValue === 'all') {
      params.delete('category');
    } else {
      params.set('category', tabValue);
    }
    const queryString = params.toString();
    router.push(queryString ? `/?${queryString}` : '/', { scroll: false });
  };

  const handleClearLocation = () => {
    const params = new URLSearchParams(searchParams.toString());
    params.delete('loc');
    const queryString = params.toString();
    router.push(queryString ? `/?${queryString}` : '/', { scroll: false });
  };

  const handleResetAll = () => {
    router.push('/', { scroll: false });
  };

  // Controlled, deterministic filtering logic strictly over approved live DB listings
  const filtered = useMemo(() => {
    return products.filter((product) => {
      // 1. Location filter
      if (urlLoc && urlLoc !== 'All Gurugram') {
        if (!matchesLocation(product.location, urlLoc)) {
          return false;
        }
      }

      // 2. Keyword query filter
      if (urlQ.trim()) {
        const q = urlQ.toLowerCase().trim();
        const matchTitle = product.title.toLowerCase().includes(q);
        const matchDesc = product.description.toLowerCase().includes(q);
        const matchCategory = product.categoryName.toLowerCase().includes(q);
        const matchLoc = `${product.location.area} ${product.location.city}`.toLowerCase().includes(q);
        if (!matchTitle && !matchDesc && !matchCategory && !matchLoc) {
          return false;
        }
      }

      // 3. Category tab filter
      if (selectedTab !== 'all') {
        if (selectedTab === 'creator') {
          if (product.category !== 'creator' && product.category !== 'content-creation') {
            return false;
          }
        } else if (product.category !== selectedTab) {
          return false;
        }
      }

      return true;
    });
  }, [products, urlLoc, urlQ, selectedTab]);

  const isLocationActive = urlLoc && urlLoc !== 'All Gurugram';
  const hasActiveFilters = isLocationActive || urlQ.trim() || selectedTab !== 'all';

  return (
    <section id="rentals" className="bg-[#FBFBFA] py-16 lg:py-24 border-t border-stone-200/60 scroll-mt-12">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* Header & Tabs */}
        <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-10">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#A44C34] bg-[#FAF2EC] px-3 py-1 rounded-full border border-[#F4DDD0]">
              <Flame className="h-3.5 w-3.5 fill-[#E07A5F] text-[#E07A5F]" />
              Verified Local Availability
            </div>
            <h2 className="mt-2 text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight text-[#231C18]">
              Trending Rentals Near You
            </h2>
            <p className="mt-1.5 text-sm text-[#5C4D44] max-w-xl">
              High-rated gear from verified owners in Gurugram with clear daily rates, contactless handover, and free cancellation.
            </p>
          </div>

          <Link
            href="/products"
            className="inline-flex items-center gap-2 rounded-full border border-[#F4DDD0] bg-white px-5 py-2.5 text-xs font-bold text-[#231C18] shadow-2xs hover:border-[#E07A5F] hover:text-[#E07A5F] transition-all self-start md:self-auto shrink-0"
          >
            Explore all rentals
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {/* Category Filter Pills */}
        <div className="mb-6 flex items-center gap-2 overflow-x-auto pb-2 scrollbar-none">
          {filterTabs.map((tab) => (
            <button
              key={tab.value}
              type="button"
              onClick={() => handleTabSelect(tab.value)}
              className={`rounded-full px-4 py-2 text-xs font-semibold whitespace-nowrap transition-all cursor-pointer ${
                selectedTab === tab.value
                  ? 'bg-[#E07A5F] text-white shadow-xs'
                  : 'border border-[#F4DDD0] bg-white text-[#5C4D44] hover:border-stone-300 hover:bg-stone-50'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {/* Active Location Filter Banner if user searched a specific location */}
        {hasActiveFilters && (
          <div className="mb-8 flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#FAF2EC] p-3.5 text-xs border border-[#F4DDD0]">
            <div className="flex flex-wrap items-center gap-2 text-[#5C4D44]">
              <span className="font-bold text-[#231C18]">Active filter:</span>
              {isLocationActive && (
                <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 font-bold text-[#A44C34] border border-[#F4DDD0]">
                  <MapPin className="h-3 w-3 text-[#E07A5F]" />
                  {urlLoc}
                </span>
              )}
              {urlQ && (
                <span className="inline-flex items-center gap-1 rounded-full bg-white px-2.5 py-0.5 font-bold text-[#A44C34] border border-[#F4DDD0]">
                  <Search className="h-3 w-3 text-[#E07A5F]" />
                  &ldquo;{urlQ}&rdquo;
                </span>
              )}
              <span className="text-[#7E6C61]">
                ({filtered.length} {filtered.length === 1 ? 'rental item found' : 'rental items found'})
              </span>
            </div>

            <div className="flex items-center gap-3">
              {isLocationActive && (
                <button
                  type="button"
                  onClick={handleClearLocation}
                  className="font-bold text-[#E07A5F] hover:underline cursor-pointer"
                >
                  Clear location
                </button>
              )}
              <button
                type="button"
                onClick={handleResetAll}
                className="inline-flex items-center gap-1 font-semibold text-[#7E6C61] hover:text-[#231C18] cursor-pointer"
              >
                <RotateCcw className="h-3 w-3" />
                Reset all
              </button>
            </div>
          </div>
        )}

        {/* Loading Skeleton, Product Cards Grid, OR Meaningful Empty State */}
        {isLoading ? (
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {Array.from({ length: 4 }).map((_, idx) => (
              <div
                key={idx}
                className="rounded-2xl border border-[#F4DDD0]/80 bg-white p-3 shadow-2xs animate-pulse"
              >
                <div className="aspect-[4/3] w-full rounded-xl bg-stone-100" />
                <div className="pt-3 pb-1 px-1 space-y-2.5">
                  <div className="h-3 w-1/2 rounded bg-stone-100" />
                  <div className="h-4 w-3/4 rounded bg-stone-200" />
                  <div className="h-3 w-1/3 rounded bg-stone-100" />
                </div>
              </div>
            ))}
          </div>
        ) : filtered.length > 0 ? (
          <ProductGrid products={filtered} />
        ) : products.length === 0 ? (
          <div className="rounded-3xl border border-[#F4DDD0] bg-white p-10 sm:p-14 text-center max-w-lg mx-auto shadow-2xs">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FAF2EC] text-[#E07A5F] mb-4">
              <PackageOpen className="h-7 w-7" />
            </div>

            <h3 className="text-lg font-bold text-[#231C18]">
              No live listings available yet
            </h3>

            <p className="mt-2 text-xs sm:text-sm text-[#5C4D44] leading-relaxed">
              Verified community rentals in Gurugram will appear here once approved. Own a camera, laptop, drone, or console? Be among the first hosts on RentIt.
            </p>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <Link
                href="/list-item"
                className="inline-flex items-center gap-2 rounded-full bg-[#E07A5F] px-6 py-2.5 text-xs font-bold text-white hover:bg-[#CC684E] transition-all shadow-xs"
              >
                <PlusCircle className="h-4 w-4" />
                List Your Item
              </Link>
              <Link
                href="/#how-it-works"
                className="rounded-full border border-[#F4DDD0] bg-white px-5 py-2.5 text-xs font-bold text-[#5C4D44] hover:bg-stone-50 transition-all"
              >
                How Hosting Works
              </Link>
            </div>
          </div>
        ) : (
          <div className="rounded-3xl border border-[#F4DDD0] bg-white p-10 sm:p-14 text-center max-w-lg mx-auto shadow-2xs">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#FAF2EC] text-[#E07A5F] mb-4">
              <MapPin className="h-7 w-7" />
            </div>

            <h3 className="text-lg font-bold text-[#231C18]">
              No rentals found in {urlLoc || 'your search'}
            </h3>

            <p className="mt-2 text-xs sm:text-sm text-[#5C4D44] leading-relaxed">
              We don&apos;t have verified rental items matching this location or keyword yet. Try browsing &ldquo;All Gurugram&rdquo; to view all available equipment.
            </p>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={handleClearLocation}
                className="rounded-full bg-[#E07A5F] px-6 py-2.5 text-xs font-bold text-white hover:bg-[#CC684E] transition-all cursor-pointer shadow-xs"
              >
                View All Gurugram Gear ({products.length} {products.length === 1 ? 'item' : 'items'})
              </button>
              <button
                type="button"
                onClick={handleResetAll}
                className="rounded-full border border-[#F4DDD0] bg-white px-5 py-2.5 text-xs font-bold text-[#5C4D44] hover:bg-stone-50 transition-all cursor-pointer"
              >
                Reset Filters
              </button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
