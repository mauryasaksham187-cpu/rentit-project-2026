import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import ProductDetailClient from './ProductDetailClient';
import { getListingBySlugOrId, getRelatedListings } from '@/lib/supabase/marketplace';

async function ProductDetailLoader({ params }) {
  const { id } = await params;

  let product = null;
  let relatedProducts = [];

  try {
    product = await getListingBySlugOrId(id);
    if (product && product.isLive && product.available) {
      relatedProducts = await getRelatedListings(product.id, product.category, 4);
    }
  } catch (err) {
    console.warn('Error querying Supabase for listing detail:', err);
  }

  // Strictly block nonexistent, demo, pending, rejected, or inactive listings
  if (!product || !product.isLive || !product.available) {
    notFound();
  }

  return <ProductDetailClient product={product} relatedProducts={relatedProducts || []} />;
}

export default function ProductDetailPage({ params }) {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen flex items-center justify-center bg-[#FBFBFA]">
          <div className="h-8 w-8 animate-spin rounded-full border-3 border-[#E07A5F] border-t-transparent" />
        </div>
      }
    >
      <ProductDetailLoader params={params} />
    </Suspense>
  );
}
