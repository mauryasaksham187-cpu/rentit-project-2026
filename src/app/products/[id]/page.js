import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { sampleProducts } from '@/constants/products';
import ProductDetailClient from './ProductDetailClient';
import { getListingBySlugOrId, getRelatedListings } from '@/lib/supabase/marketplace';

export function generateStaticParams() {
  return sampleProducts.map((product) => ({
    id: product.slug,
  }));
}

async function ProductDetailLoader({ params }) {
  const { id } = await params;

  // 1. First attempt to resolve live database listing from Supabase
  let product = null;
  let relatedProducts = [];

  try {
    product = await getListingBySlugOrId(id);
    if (product) {
      relatedProducts = await getRelatedListings(product.id, product.category, 4);
    }
  } catch (err) {
    console.warn('Error querying Supabase for listing detail:', err);
  }

  // 2. Safe fallback: match against static sampleProducts
  if (!product) {
    product =
      sampleProducts.find((p) => p.slug === id || p.id === id) ||
      sampleProducts[0];
  }

  if (!product) {
    notFound();
  }

  // 3. Fallback related products if database returned empty
  if (!relatedProducts || relatedProducts.length === 0) {
    relatedProducts = sampleProducts
      .filter((p) => p.id !== product.id && p.category === product.category)
      .slice(0, 4);
  }

  return <ProductDetailClient product={product} relatedProducts={relatedProducts} />;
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
