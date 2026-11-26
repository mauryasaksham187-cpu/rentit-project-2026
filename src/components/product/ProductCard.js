'use client';

import { useState } from 'react';
import Link from 'next/link';
import Image from 'next/image';
import { Heart, MapPin, ShieldCheck, Star } from 'lucide-react';
import Badge from '@/components/ui/Badge';

/**
 * Airbnb-inspired product card with large imagery, interactive wishlist heart,
 * subtle hover animations, clear location badges and availability indicators.
 */
export default function ProductCard({ product }) {
  const [isWishlisted, setIsWishlisted] = useState(false);
  const [imgError, setImgError] = useState(false);

  const {
    slug,
    title,
    categoryName,
    price,
    rating,
    reviewCount,
    location,
    owner,
    condition,
    image,
    available,
  } = product;

  const toggleWishlist = (e) => {
    e.preventDefault();
    e.stopPropagation();
    setIsWishlisted((prev) => !prev);
  };

  return (
    <Link
      href={`/products/${slug}`}
      className="group flex flex-col rounded-2xl border border-[#F4DDD0]/80 bg-white p-3 shadow-2xs transition-all duration-300 hover:-translate-y-1 hover:border-[#E07A5F]/40 hover:shadow-md"
    >
      {/* ── Image Container ───────────────────────── */}
      <div className="relative aspect-[4/3] w-full overflow-hidden rounded-xl bg-stone-100">
        {image && !imgError ? (
          <Image
            src={image}
            alt={title}
            fill
            sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 25vw"
            className="object-cover transition-transform duration-500 ease-out group-hover:scale-105"
            onError={() => setImgError(true)}
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-stone-200 text-stone-400">
            <span className="text-xs font-medium">Rental Item</span>
          </div>
        )}

        {/* Top Badges: Category & Condition */}
        <div className="absolute left-3 top-3 flex flex-wrap gap-1.5">
          <Badge variant="white">
            {categoryName}
          </Badge>
          {condition && (
            <span className="rounded-full bg-stone-900/70 px-2 py-0.5 text-[11px] font-medium text-white backdrop-blur-md">
              {condition}
            </span>
          )}
        </div>

        {/* Top Right: Wishlist Button */}
        <button
          onClick={toggleWishlist}
          aria-label={isWishlisted ? 'Remove from wishlist' : 'Add to wishlist'}
          className="absolute right-3 top-3 flex h-8 w-8 items-center justify-center rounded-full bg-white/90 backdrop-blur-md shadow-xs transition-transform duration-200 hover:scale-110 active:scale-95 cursor-pointer"
        >
          <Heart
            className={`h-4 w-4 transition-colors ${
              isWishlisted
                ? 'fill-rose-500 text-rose-500'
                : 'text-stone-700 hover:text-stone-950'
            }`}
          />
        </button>

        {/* Bottom Badges on Image: Location & Availability Indicator */}
        <div className="absolute bottom-2.5 left-2.5 right-2.5 flex items-center justify-between gap-1.5">
          {/* Location Badge */}
          <span className="inline-flex items-center gap-1 rounded-full bg-white/90 backdrop-blur-md px-2.5 py-1 text-[11px] font-semibold text-[#231C18] shadow-xs">
            <MapPin className="h-3 w-3 text-[#E07A5F]" />
            <span className="truncate max-w-[120px]">{location.area}</span>
          </span>

          {/* Availability Indicator */}
          {available ? (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FAF2EC]/95 backdrop-blur-md px-2.5 py-1 text-[11px] font-bold text-[#A44C34] border border-[#F4DDD0] shadow-xs">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse" />
              Available
            </span>
          ) : (
            <span className="rounded-full bg-stone-900/80 backdrop-blur-md px-2.5 py-1 text-[11px] font-semibold text-white">
              Rented
            </span>
          )}
        </div>

        {/* Status overlay if unavailable */}
        {!available && (
          <div className="absolute inset-0 flex items-center justify-center bg-stone-900/50 backdrop-blur-2xs">
            <span className="rounded-full bg-white px-3 py-1 text-xs font-semibold text-stone-800">
              Currently Rented
            </span>
          </div>
        )}
      </div>

      {/* ── Card Content ──────────────────────────── */}
      <div className="flex flex-1 flex-col pt-3 pb-1 px-1">
        {/* Rating & City Header */}
        <div className="flex items-center justify-between gap-2 text-xs text-[#7E6C61]">
          <div className="flex items-center gap-1 truncate font-medium">
            <span>{location.city}, Gurugram</span>
          </div>

          <div className="flex items-center gap-1 shrink-0 font-semibold text-[#231C18]">
            <Star className="h-3.5 w-3.5 fill-amber-400 text-amber-500" />
            <span>{Number(rating).toFixed(1)}</span>
            <span className="text-stone-400 font-normal">({reviewCount})</span>
          </div>
        </div>

        {/* Title */}
        <h3 className="mt-1.5 line-clamp-1 text-sm font-semibold text-[#231C18] transition-colors group-hover:text-[#E07A5F]">
          {title}
        </h3>

        {/* Owner Info with verified shield */}
        <div className="mt-1 flex items-center gap-1.5 text-xs text-[#7E6C61]">
          <span>Hosted by {owner?.name?.split(' ')[0] || 'Owner'}</span>
          {owner?.verified && (
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
          )}
        </div>

        {/* Pricing line (Airbnb style) */}
        <div className="mt-3 flex items-baseline justify-between border-t border-[#F4DDD0]/60 pt-2.5">
          <div>
            <span className="text-base font-bold text-[#E07A5F]">
              ₹{price.daily.toLocaleString('en-IN')}
            </span>
            <span className="text-xs text-[#7E6C61] font-normal"> / day</span>
          </div>

          {price.weekly && (
            <span className="text-[11px] font-medium text-stone-400">
              ₹{price.weekly.toLocaleString('en-IN')} / wk
            </span>
          )}
        </div>
      </div>
    </Link>
  );
}
