import ProductCard from './ProductCard';
import { PackageOpen } from 'lucide-react';

/**
 * Responsive product grid with consistent spacing, responsive breakpoints,
 * and warm aesthetic empty state.
 */
export default function ProductGrid({ products = [], emptyMessage }) {
  if (products.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-stone-200 bg-white py-20 px-6 text-center shadow-2xs">
        <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-[#EBF4EF] text-[#0B3B24]">
          <PackageOpen className="h-8 w-8" />
        </div>
        <h3 className="text-base font-bold text-stone-900">No rental items found</h3>
        <p className="mt-1 max-w-sm text-sm text-stone-500">
          {emptyMessage || 'Try modifying your search keywords, price range or category filter.'}
        </p>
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
