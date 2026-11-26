import Image from 'next/image';
import { Star, ShieldCheck, Quote } from 'lucide-react';

const testimonials = [
  {
    quote:
      'I needed a Canon EOS R5 and G Master lenses for a 3-day luxury car launch in Golf Course Extension. Buying was out of question. RentIt connected me to Rahul in Sector 29 within 20 minutes. Pristine kit, zero hassle.',
    author: 'Ananya Gupta',
    role: 'Commercial Photographer & Filmmaker',
    location: 'DLF Phase 4, Gurugram',
    avatar: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?auto=format&fit=crop&w=150&q=80',
    item: 'Rented Canon EOS R5 Kit',
    rating: 5,
  },
  {
    quote:
      'My MacBook Pro logic board burned 48 hours before my engineering college final project submission. Rented a top-spec M3 Max for 5 days. Rendered my Unity simulations smoothly and saved my semester!',
    author: 'Rohit Sharma',
    role: 'Computer Science Scholar',
    location: 'Sector 56, Gurugram',
    avatar: 'https://images.unsplash.com/photo-1507003211169-0a1dd7228f2d?auto=format&fit=crop&w=150&q=80',
    item: 'Rented MacBook Pro 16"',
    rating: 5,
  },
  {
    quote:
      'I own professional DJ audio gear and two backup cameras that used to sit in storage. Now they earn me ₹28,000 to ₹35,000 every single month on RentIt. The digital legal contracts give total peace of mind.',
    author: 'Deepak Mehra',
    role: 'Independent DJ & Gear Owner',
    location: 'Sushant Lok 1, Gurugram',
    avatar: 'https://images.unsplash.com/photo-1500648767791-00dcc994a43e?auto=format&fit=crop&w=150&q=80',
    item: 'Host: Audio & Video Equipment',
    rating: 5,
  },
];

export default function Testimonials() {
  return (
    <section className="bg-[#FAF8F5] py-16 lg:py-24 border-t border-stone-200/60">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* Header */}
        <div className="text-center max-w-xl mx-auto mb-14">
          <span className="text-xs font-bold uppercase tracking-wider text-[#E07A5F]">
            Community Stories
          </span>
          <h2 className="mt-1 text-3xl sm:text-4xl font-extrabold tracking-tight text-stone-900">
            Trusted by creators and owners across Gurugram
          </h2>
          <p className="mt-2 text-sm text-stone-500">
            Real feedback from verified community members.
          </p>
        </div>

        {/* Testimonials Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {testimonials.map((t) => (
            <div
              key={t.author}
              className="flex flex-col justify-between rounded-3xl border border-stone-200/80 bg-white p-6 sm:p-7 shadow-2xs hover:shadow-sm transition-all duration-300"
            >
              <div>
                {/* Rating & Quote Icon */}
                <div className="flex items-center justify-between mb-4">
                  <div className="flex gap-0.5">
                    {Array.from({ length: t.rating }).map((_, i) => (
                      <Star key={i} className="h-4 w-4 fill-amber-400 text-amber-500" />
                    ))}
                  </div>
                  <Quote className="h-5 w-5 text-stone-300" />
                </div>

                {/* Rental Tag */}
                <div className="inline-block rounded-full bg-[#FAF2EC] px-2.5 py-0.5 text-[11px] font-semibold text-[#A44C34] mb-3">
                  {t.item}
                </div>

                {/* Quote Text */}
                <p className="text-xs sm:text-sm text-stone-700 leading-relaxed font-normal">
                  &ldquo;{t.quote}&rdquo;
                </p>
              </div>

              {/* Author Footer */}
              <div className="mt-6 flex items-center gap-3 border-t border-stone-100 pt-5">
                <div className="relative h-11 w-11 shrink-0 overflow-hidden rounded-full bg-stone-100 border border-stone-200">
                  <Image
                    src={t.avatar}
                    alt={t.author}
                    fill
                    className="object-cover"
                    sizes="44px"
                  />
                </div>
                <div>
                  <div className="flex items-center gap-1.5">
                    <p className="text-xs font-bold text-stone-900">{t.author}</p>
                    <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
                  </div>
                  <p className="text-[11px] text-stone-500">{t.role}</p>
                  <p className="text-[10px] text-stone-400">{t.location}</p>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
