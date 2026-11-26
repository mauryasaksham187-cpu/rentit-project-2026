'use client';

import { Star } from 'lucide-react';

const sizeMap = {
  xs: 'w-3 h-3',
  sm: 'w-3.5 h-3.5',
  md: 'w-4 h-4',
  lg: 'w-5 h-5',
};

/**
 * Airbnb-style rating display with crisp star iconography.
 */
export default function StarRating({
  rating = 0,
  maxStars = 5,
  size = 'sm',
  showValue = true,
  reviewCount,
  compact = false,
}) {
  const iconSize = sizeMap[size] || sizeMap.sm;

  if (compact) {
    return (
      <div className="inline-flex items-center gap-1 text-xs font-semibold text-stone-800">
        <Star className={`${iconSize} fill-stone-900 text-stone-900`} />
        <span>{Number(rating).toFixed(2)}</span>
        {reviewCount !== undefined && (
          <span className="text-stone-400 font-normal">({reviewCount})</span>
        )}
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1.5">
      <div className="flex gap-0.5">
        {Array.from({ length: maxStars }, (_, i) => {
          const filled = i < Math.round(rating);
          return (
            <Star
              key={i}
              className={`${iconSize} ${
                filled
                  ? 'fill-amber-400 text-amber-500'
                  : 'fill-stone-200 text-stone-200'
              }`}
            />
          );
        })}
      </div>

      {showValue && (
        <span className="text-xs font-semibold text-stone-800 ml-0.5">
          {Number(rating).toFixed(2)}
        </span>
      )}

      {reviewCount !== undefined && (
        <span className="text-xs text-stone-400">
          ({reviewCount} {reviewCount === 1 ? 'review' : 'reviews'})
        </span>
      )}
    </div>
  );
}
