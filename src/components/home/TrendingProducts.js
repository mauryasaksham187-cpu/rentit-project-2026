import Link from 'next/link';
import { Flame, ArrowRight, Zap } from 'lucide-react';
import ProductGrid from '@/components/product/ProductGrid';
import { sampleProducts } from '@/constants/products';
import { getPublicListings } from '@/lib/supabase/marketplace';

export default async function TrendingProducts() {
  const allListings = await getPublicListings();
  const trending = (allListings && allListings.length > 0)
    ? allListings.filter((p) => p.trending).slice(0, 4)
    : sampleProducts.filter((p) => p.trending).slice(0, 4);

  return (
    <section className="bg-[#FAF8F5] py-16 lg:py-24 border-t border-stone-200/60">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* Banner header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
          <div>
            <div className="inline-flex items-center gap-1.5 rounded-full bg-amber-100/70 px-3 py-1 text-xs font-bold text-amber-900 mb-2">
              <Flame className="h-3.5 w-3.5 fill-amber-500 text-amber-500" />
              High Demand This Week
            </div>
            <h2 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-stone-900">
              Trending Near You
            </h2>
            <p className="mt-1 text-sm text-stone-500">
              Booked most frequently by creators, developers, and weekend travelers in Delhi NCR
            </p>
          </div>

          <Link
            href="/products"
            className="inline-flex items-center gap-1 text-xs font-bold text-[#E07A5F] hover:underline shrink-0"
          >
            See all trending items
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {/* Grid of trending products */}
        <ProductGrid products={trending} />

        {/* Micro Guarantee Banner */}
        <div className="mt-12 rounded-2xl border border-[#F4DDD0] bg-[#FAF2EC] p-5 sm:p-6">
          <div className="flex flex-col sm:flex-row items-center justify-between gap-4 text-center sm:left">
            <div className="flex items-center gap-3.5">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#E07A5F] text-white">
                <Zap className="h-5 w-5" />
              </div>
              <div>
                <h4 className="text-sm font-bold text-stone-900">Need something urgently today?</h4>
                <p className="text-xs text-stone-600">
                  Select listings support 2-hour doorstep delivery across DLF, Cyber City, and Golf Course Road.
                </p>
              </div>
            </div>

            <Link
              href="/products"
              className="rounded-full bg-[#E07A5F] px-5 py-2.5 text-xs font-bold text-white hover:bg-[#CC684E] transition-all whitespace-nowrap shadow-2xs"
            >
              Find Quick Handover
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
