'use client';

import { useState, useEffect, useMemo, Suspense } from 'react';
import { useSearchParams, useRouter } from 'next/navigation';
import {
  Search,
  SlidersHorizontal,
  X,
  ArrowUpDown,
  MapPin,
  RotateCcw,
  ShieldCheck,
  Check,
} from 'lucide-react';
import ProductGrid from '@/components/product/ProductGrid';
import CategoryIcon from '@/components/ui/CategoryIcon';
import { categories as staticCategories } from '@/constants/categories';
import { getCategories, getPublicListings } from '@/lib/supabase/marketplace';
import {
  PRICE_RANGES,
  SORT_OPTIONS,
  CONDITIONS,
  GURUGRAM_NEIGHBORHOODS,
  matchesLocation,
} from '@/constants/config';

function ProductsContent() {
  const searchParams = useSearchParams();
  const router = useRouter();

  // Live database state (never seeded with fictional demo products)
  const [categories, setCategories] = useState(() =>
    staticCategories.map((cat) => ({ ...cat, productCount: 0 }))
  );
  const [products, setProducts] = useState([]);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    let isMounted = true;
    async function fetchCatalogData() {
      try {
        const [cats, items] = await Promise.all([
          getCategories(),
          getPublicListings(),
        ]);
        if (isMounted) {
          if (cats && cats.length > 0) setCategories(cats);
          setProducts(Array.isArray(items) ? items : []);
        }
      } catch (err) {
        console.warn('Failed to fetch live catalog from Supabase:', err);
        if (isMounted) {
          setProducts([]);
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }
    fetchCatalogData();
    return () => {
      isMounted = false;
    };
  }, []);

  // Query parameter inputs
  const initialCategory = searchParams.get('category') || 'all';
  const initialQuery = searchParams.get('q') || '';
  const initialLoc = searchParams.get('loc') || '';

  // State management
  const [searchQuery, setSearchQuery] = useState(initialQuery);
  const [selectedCategory, setSelectedCategory] = useState(initialCategory);
  const [selectedLocation, setSelectedLocation] = useState(initialLoc);
  const [selectedPriceIdx, setSelectedPriceIdx] = useState(null);
  const [selectedCondition, setSelectedCondition] = useState('all');
  const [sortBy, setSortBy] = useState('recommended');
  const [mobileFilterOpen, setMobileFilterOpen] = useState(false);
  const [prevParams, setPrevParams] = useState(searchParams.toString());

  // React-recommended pattern for syncing controlled inputs with URL changes during render
  const currentParams = searchParams.toString();
  if (currentParams !== prevParams) {
    setPrevParams(currentParams);
    setSelectedLocation(initialLoc);
    setSearchQuery(initialQuery);
    setSelectedCategory(initialCategory);
  }

  const handleCategorySelect = (slug) => {
    setSelectedCategory(slug);
    const params = new URLSearchParams(searchParams.toString());
    if (slug === 'all') {
      params.delete('category');
    } else {
      params.set('category', slug);
    }
    router.replace(`/products?${params.toString()}`, { scroll: false });
  };

  const handleLocationSelect = (loc) => {
    setSelectedLocation(loc);
    const params = new URLSearchParams(searchParams.toString());
    if (!loc || loc === 'All Gurugram') {
      params.delete('loc');
    } else {
      params.set('loc', loc);
    }
    router.replace(`/products?${params.toString()}`, { scroll: false });
  };

  const handleSearchSubmit = (e) => {
    if (e) e.preventDefault();
    const params = new URLSearchParams(searchParams.toString());
    if (searchQuery.trim()) {
      params.set('q', searchQuery.trim());
    } else {
      params.delete('q');
    }
    router.replace(`/products?${params.toString()}`, { scroll: false });
  };

  const resetFilters = () => {
    setSearchQuery('');
    setSelectedCategory('all');
    setSelectedLocation('');
    setSelectedPriceIdx(null);
    setSelectedCondition('all');
    setSortBy('recommended');
    router.replace('/products', { scroll: false });
  };

  // Filter products
  const filteredProducts = useMemo(() => {
    return products
      .filter((product) => {
        // Search filter
        if (searchQuery.trim()) {
          const q = searchQuery.toLowerCase().trim();
          const matchTitle = product.title.toLowerCase().includes(q);
          const matchDesc = product.description.toLowerCase().includes(q);
          const matchCategory = product.categoryName.toLowerCase().includes(q);
          const matchLoc = `${product.location.area} ${product.location.city}`
            .toLowerCase()
            .includes(q);
          if (!matchTitle && !matchDesc && !matchCategory && !matchLoc) return false;
        }

        // Neighborhood filter with intelligent matching
        if (selectedLocation && selectedLocation !== 'All Gurugram') {
          if (!matchesLocation(product.location, selectedLocation)) {
            return false;
          }
        }

        // Category filter
        if (selectedCategory !== 'all') {
          if (selectedCategory === 'creator') {
            if (product.category !== 'creator' && product.category !== 'content-creation') return false;
          } else if (product.category !== selectedCategory) {
            return false;
          }
        }

        // Price filter
        if (selectedPriceIdx !== null) {
          const range = PRICE_RANGES[selectedPriceIdx];
          if (
            product.price.daily < range.min ||
            product.price.daily > range.max
          ) {
            return false;
          }
        }

        // Condition filter
        if (
          selectedCondition !== 'all' &&
          product.condition !== selectedCondition
        ) {
          return false;
        }

        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'price-asc') return a.price.daily - b.price.daily;
        if (sortBy === 'price-desc') return b.price.daily - a.price.daily;
        if (sortBy === 'rating') return b.rating - a.rating;
        if (sortBy === 'reviews') return b.reviewCount - a.reviewCount;
        return 0;
      });
  }, [
    products,
    searchQuery,
    selectedCategory,
    selectedLocation,
    selectedPriceIdx,
    selectedCondition,
    sortBy,
  ]);

  const activeFiltersCount =
    (selectedCategory !== 'all' ? 1 : 0) +
    (selectedLocation && selectedLocation !== 'All Gurugram' ? 1 : 0) +
    (selectedPriceIdx !== null ? 1 : 0) +
    (selectedCondition !== 'all' ? 1 : 0) +
    (searchQuery ? 1 : 0);

  return (
    <div className="min-h-screen bg-[#FBFBFA] pb-24">
      {/* ── Top Airbnb-style Category Navigation Bar ── */}
      <div className="sticky top-16 z-30 border-b border-stone-200/80 bg-[#FBFBFA]/95 backdrop-blur-md pt-4 pb-2">
        <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-6 overflow-x-auto scrollbar-none pb-1">
            <button
              onClick={() => handleCategorySelect('all')}
              className={`flex flex-col items-center gap-1.5 pb-2 transition-all cursor-pointer shrink-0 border-b-2 text-xs font-semibold ${
                selectedCategory === 'all'
                  ? 'border-[#E07A5F] text-[#E07A5F]'
                  : 'border-transparent text-stone-500 hover:text-stone-900 hover:border-stone-300'
              }`}
            >
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-stone-100">
                <span className="font-bold text-xs">All</span>
              </div>
              <span className="whitespace-nowrap">All Rentals</span>
            </button>

            {categories.map((cat) => (
              <button
                key={cat.slug}
                onClick={() => handleCategorySelect(cat.slug)}
                className={`flex flex-col items-center gap-1.5 pb-2 transition-all cursor-pointer shrink-0 border-b-2 text-xs font-semibold ${
                  selectedCategory === cat.slug
                    ? 'border-[#E07A5F] text-[#E07A5F]'
                    : 'border-transparent text-stone-500 hover:text-stone-900 hover:border-stone-300'
                }`}
              >
                <div className={`flex h-7 w-7 items-center justify-center rounded-lg ${
                  selectedCategory === cat.slug ? 'bg-[#FAF2EC] text-[#E07A5F]' : 'text-stone-500'
                }`}>
                  <CategoryIcon name={cat.icon} className="h-4 w-4" />
                </div>
                <span className="whitespace-nowrap">{cat.name}</span>
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* ── Main Catalog Container ── */}
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8 pt-8">
        {/* Controls Bar */}
        <div className="mb-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          {/* Live Search Input Form */}
          <form onSubmit={handleSearchSubmit} className="relative flex-1 max-w-md flex items-center">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-stone-400" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search gear, brand, or sector..."
              className="w-full rounded-full border border-stone-200/90 bg-white py-2.5 pl-10 pr-22 text-xs font-medium text-stone-900 placeholder:text-stone-400 shadow-2xs focus:border-[#E07A5F] focus:outline-none focus:ring-2 focus:ring-[#E07A5F]/20"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setSearchQuery('');
                  const params = new URLSearchParams(searchParams.toString());
                  params.delete('q');
                  router.replace(`/products?${params.toString()}`, { scroll: false });
                }}
                className="absolute right-14 top-1/2 -translate-y-1/2 text-stone-400 hover:text-stone-700 p-1 cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
            <button
              type="submit"
              aria-label="Submit search"
              className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-full bg-[#E07A5F] px-3 py-1 text-[11px] font-bold text-white hover:bg-[#CC684E] transition-colors cursor-pointer"
            >
              Search
            </button>
          </form>

          {/* Location & Sort Controls */}
          <div className="flex items-center gap-2.5 flex-wrap justify-between sm:justify-end">
            {/* Neighborhood Pill Select */}
            <div className="flex items-center gap-1.5 rounded-full border border-stone-200/90 bg-white px-3.5 py-2 text-xs font-semibold text-stone-700 shadow-2xs">
              <MapPin className="h-3.5 w-3.5 text-[#E07A5F]" />
              <select
                value={selectedLocation}
                onChange={(e) => handleLocationSelect(e.target.value)}
                className="bg-transparent text-xs font-semibold text-stone-800 focus:outline-none cursor-pointer"
              >
                {GURUGRAM_NEIGHBORHOODS.map((n) => (
                  <option key={n} value={n === 'All Gurugram' ? '' : n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>

            {/* Mobile Filter Toggle */}
            <button
              onClick={() => setMobileFilterOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full border border-stone-200/90 bg-white px-3.5 py-2 text-xs font-semibold text-stone-700 shadow-2xs lg:hidden hover:bg-stone-50"
            >
              <SlidersHorizontal className="h-3.5 w-3.5 text-stone-500" />
              <span>Filters</span>
              {activeFiltersCount > 0 && (
                <span className="flex h-4 w-4 items-center justify-center rounded-full bg-[#E07A5F] text-[10px] font-bold text-white">
                  {activeFiltersCount}
                </span>
              )}
            </button>

            {/* Sort Select */}
            <div className="flex items-center gap-1.5 rounded-full border border-stone-200/90 bg-white px-3.5 py-2 text-xs font-semibold text-stone-700 shadow-2xs">
              <ArrowUpDown className="h-3.5 w-3.5 text-stone-400 hidden sm:block" />
              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                className="bg-transparent text-xs font-semibold text-stone-800 focus:outline-none cursor-pointer"
              >
                {SORT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        {/* Active Filters Pill Row */}
        {activeFiltersCount > 0 && (
          <div className="mb-6 flex flex-wrap items-center gap-2">
            <span className="text-xs font-medium text-stone-400">Active filters:</span>
            {selectedCategory !== 'all' && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#FAF2EC] px-3 py-1 text-xs font-semibold text-[#A44C34] border border-[#F4DDD0]">
                Category: {selectedCategory}
                <button onClick={() => handleCategorySelect('all')} className="hover:opacity-75">
                  <X className="h-3 w-3" />
                </button>
              </span>
            )}
            {selectedLocation && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#FAF2EC] px-3 py-1 text-xs font-semibold text-[#A44C34] border border-[#F4DDD0]">
                Area: {selectedLocation}
                <button onClick={() => setSelectedLocation('')} className="hover:opacity-75">
                  <X className="h-3 w-3" />
                </button>
              </span>
            )}
            {selectedPriceIdx !== null && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#FAF2EC] px-3 py-1 text-xs font-semibold text-[#A44C34] border border-[#F4DDD0]">
                Price: {PRICE_RANGES[selectedPriceIdx].label}
                <button onClick={() => setSelectedPriceIdx(null)} className="hover:opacity-75">
                  <X className="h-3 w-3" />
                </button>
              </span>
            )}
            {selectedCondition !== 'all' && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#FAF2EC] px-3 py-1 text-xs font-semibold text-[#A44C34] border border-[#F4DDD0]">
                Condition: {selectedCondition}
                <button onClick={() => setSelectedCondition('all')} className="hover:opacity-75">
                  <X className="h-3 w-3" />
                </button>
              </span>
            )}
            <button
              onClick={resetFilters}
              className="inline-flex items-center gap-1 text-xs font-bold text-stone-600 hover:text-stone-900 underline ml-1 cursor-pointer"
            >
              <RotateCcw className="h-3 w-3" />
              Reset all
            </button>
          </div>
        )}

        {/* ── Main Grid & Filter Sidebar Layout ── */}
        <div className="grid grid-cols-1 lg:grid-cols-4 gap-8">
          {/* Desktop Filter Sidebar */}
          <aside className="hidden lg:block lg:col-span-1">
            <div className="sticky top-40 space-y-6 rounded-3xl border border-stone-200/80 bg-white p-6 shadow-2xs">
              <div className="flex items-center justify-between pb-4 border-b border-stone-100">
                <div className="flex items-center gap-2">
                  <SlidersHorizontal className="h-4 w-4 text-[#E07A5F]" />
                  <h2 className="text-sm font-bold text-stone-900">Refine Search</h2>
                </div>
                {activeFiltersCount > 0 && (
                  <button
                    onClick={resetFilters}
                    className="text-xs font-bold text-[#E07A5F] hover:underline cursor-pointer"
                  >
                    Clear ({activeFiltersCount})
                  </button>
                )}
              </div>

              {/* Price Tier Selection */}
              <div>
                <h3 className="text-xs font-bold uppercase tracking-wider text-stone-400 mb-3">
                  Daily Rental Rate
                </h3>
                <div className="space-y-2">
                  <label className="flex items-center gap-2 text-xs font-medium text-stone-700 cursor-pointer hover:text-stone-950">
                    <input
                      type="radio"
                      name="price"
                      checked={selectedPriceIdx === null}
                      onChange={() => setSelectedPriceIdx(null)}
                      className="accent-[#E07A5F]"
                    />
                    <span>All Price Ranges</span>
                  </label>
                  {PRICE_RANGES.map((range, idx) => (
                    <label
                      key={range.label}
                      className="flex items-center gap-2 text-xs font-medium text-stone-700 cursor-pointer hover:text-stone-950"
                    >
                      <input
                        type="radio"
                        name="price"
                        checked={selectedPriceIdx === idx}
                        onChange={() => setSelectedPriceIdx(idx)}
                        className="accent-[#E07A5F]"
                      />
                      <span>{range.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Item Condition */}
              <div className="pt-4 border-t border-stone-100">
                <h3 className="text-xs font-bold uppercase tracking-wider text-stone-400 mb-3">
                  Condition Rating
                </h3>
                <div className="space-y-2">
                  <label className="flex items-center gap-2 text-xs font-medium text-stone-700 cursor-pointer hover:text-stone-950">
                    <input
                      type="radio"
                      name="cond"
                      checked={selectedCondition === 'all'}
                      onChange={() => setSelectedCondition('all')}
                      className="accent-[#E07A5F]"
                    />
                    <span>Any Condition</span>
                  </label>
                  {CONDITIONS.map((cond) => (
                    <label
                      key={cond}
                      className="flex items-center gap-2 text-xs font-medium text-stone-700 cursor-pointer hover:text-stone-950"
                    >
                      <input
                        type="radio"
                        name="cond"
                        checked={selectedCondition === cond}
                        onChange={() => setSelectedCondition(cond)}
                        className="accent-[#E07A5F]"
                      />
                      <span>{cond}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* TrustShield Guarantee Box */}
              <div className="pt-4 border-t border-stone-100">
                <div className="rounded-2xl bg-[#FAF2EC] border border-[#F4DDD0] p-4 text-xs">
                  <div className="flex items-center gap-1.5 font-bold text-[#A44C34]">
                    <ShieldCheck className="h-4 w-4" />
                    <span>RentIt Safe Guarantee</span>
                  </div>
                  <p className="mt-1 text-stone-600 leading-relaxed font-normal">
                    Every rental includes free damage protection up to ₹50,000 and verified contactless handover.
                  </p>
                </div>
              </div>
            </div>
          </aside>

          {/* Product Cards Grid Area */}
          <main className="lg:col-span-3">
            {/* Header info */}
            <div className="mb-4 flex items-center justify-between text-xs text-stone-500">
              <p>
                Showing{' '}
                <strong className="text-stone-900 font-bold">
                  {filteredProducts.length}
                </strong>{' '}
                {filteredProducts.length === 1 ? 'rental item' : 'rental items'} in Gurugram
              </p>
              <span className="hidden sm:inline text-stone-400">
                Sorted by {SORT_OPTIONS.find((s) => s.value === sortBy)?.label}
              </span>
            </div>

            {/* Loading Skeleton or Product Grid */}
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
            ) : (
              <ProductGrid
                products={filteredProducts}
                emptyTitle={products.length === 0 ? 'No live listings available yet' : 'No rental items found'}
                emptyMessage={
                  products.length === 0
                    ? 'Be the first to list your verified equipment on RentIt and start earning.'
                    : 'No rental listings matched your active filters. Try broadening your price range or clearing search keywords.'
                }
                emptyActionHref="/list-item"
                emptyActionLabel="List Your Item"
              />
            )}
          </main>
        </div>
      </div>

      {/* ── Mobile Filter Drawer ── */}
      {mobileFilterOpen && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div
            className="fixed inset-0 bg-stone-900/40 backdrop-blur-2xs"
            onClick={() => setMobileFilterOpen(false)}
          />
          <div className="fixed inset-y-0 right-0 w-full max-w-xs bg-white p-6 shadow-2xl flex flex-col justify-between overflow-y-auto">
            <div>
              <div className="flex items-center justify-between pb-4 border-b border-stone-100">
                <div className="flex items-center gap-2">
                  <SlidersHorizontal className="h-4 w-4 text-[#E07A5F]" />
                  <h3 className="text-sm font-bold text-stone-900">Filter Rentals</h3>
                </div>
                <button
                  onClick={() => setMobileFilterOpen(false)}
                  className="rounded-full p-1 text-stone-400 hover:text-stone-700"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Location Filter */}
              <div className="mt-5">
                <h4 className="text-xs font-bold uppercase tracking-wider text-stone-400 mb-2.5">
                  Neighborhood
                </h4>
                <div className="flex items-center gap-1.5 rounded-2xl border border-stone-200 bg-stone-50 px-3 py-2 text-xs font-semibold text-stone-700">
                  <MapPin className="h-4 w-4 text-[#E07A5F] shrink-0" />
                  <select
                    value={selectedLocation}
                    onChange={(e) => handleLocationSelect(e.target.value)}
                    className="w-full bg-transparent text-xs font-semibold text-stone-800 focus:outline-none cursor-pointer"
                  >
                    {GURUGRAM_NEIGHBORHOODS.map((n) => (
                      <option key={n} value={n === 'All Gurugram' ? '' : n}>
                        {n}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Price Filter */}
              <div className="mt-5">
                <h4 className="text-xs font-bold uppercase tracking-wider text-stone-400 mb-2.5">
                  Daily Rental Rate
                </h4>
                <div className="space-y-2">
                  <label className="flex items-center gap-2 text-xs font-medium text-stone-700">
                    <input
                      type="radio"
                      name="m-price"
                      checked={selectedPriceIdx === null}
                      onChange={() => setSelectedPriceIdx(null)}
                      className="accent-[#E07A5F]"
                    />
                    <span>All Prices</span>
                  </label>
                  {PRICE_RANGES.map((range, idx) => (
                    <label key={range.label} className="flex items-center gap-2 text-xs font-medium text-stone-700">
                      <input
                        type="radio"
                        name="m-price"
                        checked={selectedPriceIdx === idx}
                        onChange={() => setSelectedPriceIdx(idx)}
                        className="accent-[#E07A5F]"
                      />
                      <span>{range.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              {/* Condition Filter */}
              <div className="mt-6 pt-5 border-t border-stone-100">
                <h4 className="text-xs font-bold uppercase tracking-wider text-stone-400 mb-2.5">
                  Item Condition
                </h4>
                <div className="space-y-2">
                  <label className="flex items-center gap-2 text-xs font-medium text-stone-700">
                    <input
                      type="radio"
                      name="m-cond"
                      checked={selectedCondition === 'all'}
                      onChange={() => setSelectedCondition('all')}
                      className="accent-[#E07A5F]"
                    />
                    <span>All Conditions</span>
                  </label>
                  {CONDITIONS.map((cond) => (
                    <label key={cond} className="flex items-center gap-2 text-xs font-medium text-stone-700">
                      <input
                        type="radio"
                        name="m-cond"
                        checked={selectedCondition === cond}
                        onChange={() => setSelectedCondition(cond)}
                        className="accent-[#E07A5F]"
                      />
                      <span>{cond}</span>
                    </label>
                  ))}
                </div>
              </div>
            </div>

            {/* Apply & Reset Buttons */}
            <div className="pt-6 border-t border-stone-100 space-y-2">
              <button
                onClick={() => setMobileFilterOpen(false)}
                className="w-full rounded-full bg-[#E07A5F] py-3 text-xs font-bold text-white shadow-xs hover:bg-[#CC684E]"
              >
                Apply Filters ({filteredProducts.length} items)
              </button>
              {activeFiltersCount > 0 && (
                <button
                  onClick={resetFilters}
                  className="w-full rounded-full border border-stone-200 py-2.5 text-xs font-semibold text-stone-600 hover:bg-stone-50"
                >
                  Reset All Filters
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default function ProductsPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[#FBFBFA]">
          <div className="h-8 w-8 animate-spin rounded-full border-3 border-[#E07A5F] border-t-transparent" />
        </div>
      }
    >
      <ProductsContent />
    </Suspense>
  );
}
