import Link from 'next/link';
import { ArrowRight, ShieldCheck, Sparkles, PlusCircle, CheckCircle2 } from 'lucide-react';

export default function CTASection() {
  return (
    <section id="list-item" className="bg-[#FAF8F5] pb-16 lg:pb-24">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#963E27] via-[#A44C34] to-[#7D2D1B] px-6 py-14 sm:px-12 sm:py-20 lg:py-24 text-white shadow-xl">
          {/* Subtle Ambient Lighting */}
          <div className="pointer-events-none absolute -top-40 -right-40 h-96 w-96 rounded-full bg-[#F8DFD2]/20 blur-3xl" />
          <div className="pointer-events-none absolute -bottom-40 -left-40 h-96 w-96 rounded-full bg-[#E07A5F]/30 blur-3xl" />

          <div className="relative mx-auto max-w-3xl text-center">
            {/* Chip */}
            <div className="inline-flex items-center gap-2 rounded-full bg-white/10 px-4 py-1.5 text-xs font-semibold text-[#F8DFD2] backdrop-blur-md mb-6 border border-white/20">
              <Sparkles className="h-3.5 w-3.5" />
              <span>Host Gear in Gurugram</span>
            </div>

            <h2 className="text-3xl sm:text-4xl lg:text-5xl font-extrabold tracking-tight text-white leading-tight">
              Have equipment sitting unused? Turn it into income.
            </h2>

            <p className="mt-4 text-sm sm:text-base text-stone-200 max-w-xl mx-auto leading-relaxed font-normal">
              Don&apos;t let your camera, drone, spare laptop, or gaming console sit in a cupboard. Rent it to verified neighbors in Gurugram and earn safe passive income with complete TrustShield security.
            </p>

            <div className="mt-8 flex flex-col sm:flex-row items-center justify-center gap-3">
              <Link
                href="/register?role=host"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-full bg-white px-8 py-4 text-xs sm:text-sm font-bold text-[#963E27] hover:bg-[#FAF2EC] shadow-lg active:scale-[0.98] transition-all cursor-pointer"
              >
                <PlusCircle className="h-4 w-4" />
                List Your Item
              </Link>
              <Link
                href="/#how-it-works"
                className="w-full sm:w-auto inline-flex items-center justify-center gap-2 rounded-full border border-white/30 bg-white/10 px-7 py-4 text-xs sm:text-sm font-bold text-white hover:bg-white/20 active:scale-[0.98] transition-all cursor-pointer"
              >
                <span>How Lending Works</span>
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>

            {/* Micro assurances */}
            <div className="mt-10 flex flex-wrap items-center justify-center gap-6 text-xs text-stone-200">
              <div className="flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-[#F8DFD2]" />
                <span>100% ID Verified Renters</span>
              </div>
              <div className="flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 text-[#F8DFD2]" />
                <span>Digital Handover Contracts</span>
              </div>
              <div className="flex items-center gap-1.5">
                <ShieldCheck className="h-4 w-4 text-[#F8DFD2]" />
                <span>Escrow-Protected Security Deposits</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
