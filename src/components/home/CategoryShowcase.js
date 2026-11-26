import Link from 'next/link';
import Image from 'next/image';
import { ArrowRight, Sparkles } from 'lucide-react';
import CategoryIcon from '@/components/ui/CategoryIcon';
import { getCategories } from '@/lib/supabase/marketplace';

export default async function CategoryShowcase() {
  const allCategories = await getCategories();
  // Focus prominently on our 4 launch categories
  const primaryCategories = allCategories.slice(0, 4);

  return (
    <section className="bg-white py-16 lg:py-20 border-t border-stone-200/60">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* Heading & View All Header */}
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 mb-10">
          <div>
            <div className="inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[#E07A5F]">
              <Sparkles className="h-3.5 w-3.5" />
              Launch Focus Categories
            </div>
            <h2 className="mt-1 text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight text-[#231C18]">
              Explore by Category
            </h2>
            <p className="mt-1.5 text-sm text-[#5C4D44]">
              High-value gear curated for college students, creators, gamers, and working professionals in Gurugram
            </p>
          </div>

          <Link
            href="/products"
            className="inline-flex items-center gap-1.5 text-xs font-bold text-[#E07A5F] hover:text-[#CC684E] hover:underline transition-colors shrink-0"
          >
            Browse all equipment
            <ArrowRight className="h-3.5 w-3.5" />
          </Link>
        </div>

        {/* 4 Visually Attractive Hero Category Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {primaryCategories.map((cat) => (
            <Link
              key={cat.slug}
              href={`/products?category=${cat.slug}`}
              className="group relative flex flex-col justify-between overflow-hidden rounded-3xl border border-[#F4DDD0] bg-[#FAF9F6] p-5 shadow-2xs transition-all duration-300 hover:-translate-y-1.5 hover:border-[#E07A5F]/50 hover:shadow-lg"
            >
              {/* Category Image Header Container */}
              <div className="relative aspect-16/10 w-full overflow-hidden rounded-2xl bg-stone-100">
                <Image
                  src={cat.image}
                  alt={cat.name}
                  fill
                  className="object-cover transition-transform duration-500 ease-out group-hover:scale-105"
                  sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
                />
                <div className="absolute inset-0 bg-linear-to-t from-black/60 via-black/10 to-transparent" />

                {/* Inset Icon Badge */}
                <div className="absolute top-3 left-3 flex h-9 w-9 items-center justify-center rounded-xl bg-white/95 backdrop-blur-md text-[#E07A5F] shadow-xs">
                  <CategoryIcon name={cat.icon} className="h-4.5 w-4.5" />
                </div>

                {/* Count badge */}
                <span className="absolute bottom-3 left-3 rounded-full bg-white/90 px-2.5 py-0.5 text-[11px] font-bold text-stone-900 backdrop-blur-md">
                  {cat.productCount > 0
                    ? `${cat.productCount} ${cat.productCount === 1 ? 'listing' : 'listings'}`
                    : 'Explore category'}
                </span>
              </div>

              {/* Text Info */}
              <div className="mt-4 flex-1 flex flex-col justify-between">
                <div>
                  <h3 className="text-base font-bold text-[#231C18] group-hover:text-[#E07A5F] transition-colors">
                    {cat.name}
                  </h3>
                  <p className="mt-1 text-xs text-[#5C4D44] line-clamp-2 leading-relaxed">
                    {cat.description}
                  </p>
                </div>

                {/* Popular Item Tags */}
                {cat.popularItems && (
                  <div className="mt-4 pt-3 border-t border-[#F4DDD0]/60">
                    <span className="block text-[10px] font-bold uppercase tracking-wider text-[#A44C34] mb-1.5">
                      Popular Rentals:
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {cat.popularItems.slice(0, 3).map((item) => (
                        <span
                          key={item}
                          className="rounded-md bg-[#FAF2EC] px-2 py-0.5 text-[10px] font-medium text-[#7E6C61]"
                        >
                          {item}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* Explore Link */}
                <div className="mt-4 flex items-center gap-1 text-xs font-bold text-[#E07A5F] group-hover:translate-x-1 transition-transform">
                  <span>Explore rentals</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </div>
              </div>
            </Link>
          ))}
        </div>
      </div>
    </section>
  );
}
