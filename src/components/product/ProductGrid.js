import Link from 'next/link';
import ProductCard from './ProductCard';
import { PackageOpen, PlusCircle } from 'lucide-react';

/**
 * Responsive product grid with consistent spacing, responsive breakpoints,
 * and warm aesthetic empty state.
 */
export default function ProductGrid({
  products = [],
  emptyTitle = 'No rental items found',
  emptyMessage,
  emptyActionHref = '/list-item',
  emptyActionLabel = 'List Your Item',
}) {
  if (products.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-[#F4DDD0] bg-white py-20 px-6 text-center shadow-2xs">
        <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-[#FAF2EC] text-[#E07A5F]">
          <PackageOpen className="h-8 w-8" />
        </div>
        <h3 className="text-base font-bold text-[#231C18]">{emptyTitle}</h3>
        <p className="mt-1.5 max-w-sm text-sm text-[#5C4D44]">
          {emptyMessage || 'Try modifying your search keywords, price range or category filter.'}
        </p>
        {emptyActionHref && emptyActionLabel && (
          <Link
            href={emptyActionHref}
            className="mt-6 inline-flex items-center gap-2 rounded-full bg-[#E07A5F] px-6 py-2.5 text-xs font-bold text-white shadow-xs hover:bg-[#CC684E] transition-all"
          >
            <PlusCircle className="h-4 w-4" />
            <span>{emptyActionLabel}</span>
          </Link>
        )}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {products.map((product) => (
        <ProductCard key={product.id} product={product} />
      ))}
    </div>
  );
}
