import Link from 'next/link';
import { ArrowLeft, Compass } from 'lucide-react';
import Button from '@/components/ui/Button';

export default function NotFound() {
  return (
    <div className="min-h-[75vh] flex flex-col items-center justify-center px-4 py-20 text-center bg-[#FBFBFA]">
      <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-[#FAF2EC] text-[#E07A5F] mb-6 shadow-2xs">
        <Compass className="h-8 w-8" />
      </div>

      <span className="text-xs font-bold uppercase tracking-wider text-[#E07A5F]">
        Error 404
      </span>

      <h1 className="mt-2 text-3xl sm:text-4xl font-extrabold tracking-tight text-stone-900">
        Listing Not Found
      </h1>

      <p className="mt-3 max-w-md text-xs sm:text-sm text-stone-500 font-normal leading-relaxed">
        The rental listing or page you are looking for has either been moved, rented out, or does not exist.
      </p>

      <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
        <Button href="/" variant="primary" size="md">
          <ArrowLeft className="h-4 w-4" />
          Back to Homepage
        </Button>
        <Button href="/products" variant="secondary" size="md">
          Explore All Rentals
        </Button>
      </div>
    </div>
  );
}
