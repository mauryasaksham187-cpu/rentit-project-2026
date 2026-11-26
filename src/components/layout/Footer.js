'use client';

import { useState } from 'react';
import Link from 'next/link';
import { ShieldCheck, Sparkles, MapPin, ArrowRight, X, FileText, Lock } from 'lucide-react';
import { APP_TAGLINE } from '@/constants/config';
import { categories } from '@/constants/categories';

export default function Footer() {
  const [modalType, setModalType] = useState(null);
  const launchCategories = categories.slice(0, 4);

  return (
    <>
      <footer className="border-t border-[#F4DDD0] bg-[#F7ECE4] text-[#5C4D44]">
        {/* ── Trust Banner Strip in Soft Peach Tint ── */}
        <div className="border-b border-[#F4DDD0] bg-[#FAF2EC] py-4">
          <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
            <div className="flex flex-wrap items-center justify-between gap-4 text-xs font-semibold text-[#A44C34]">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-[#E07A5F]" />
                <span>
                  <strong className="text-[#231C18]">TrustShield Protected:</strong> 100% ID verification, digital contracts & refundable deposits in Gurugram.
                </span>
              </div>
              <div className="flex items-center gap-4 text-[#7E6C61]">
                <span className="flex items-center gap-1">
                  <MapPin className="h-3.5 w-3.5 text-[#E07A5F]" />
                  Gurugram, NCR
                </span>
                <span className="flex items-center gap-1">
                  <Sparkles className="h-3.5 w-3.5 text-[#E07A5F]" />
                  Hyperlocal Community
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* ── Main Footer Grid ── */}
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8 lg:py-20">
          <div className="grid grid-cols-1 gap-12 sm:grid-cols-2 lg:grid-cols-5">
            {/* Brand Column */}
            <div className="lg:col-span-2">
              <Link href="/" className="inline-flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#E07A5F] text-white">
                  <span className="font-extrabold text-lg">R</span>
                </div>
                <span className="text-2xl font-bold tracking-tight text-[#231C18]">
                  Rent<span className="text-[#E07A5F]">It</span>
                </span>
              </Link>

              <p className="mt-3 text-sm font-semibold text-[#231C18]">
                {APP_TAGLINE}
              </p>

              <p className="mt-2 max-w-sm text-xs leading-relaxed text-[#7E6C61]">
                Hyperlocal peer-to-peer rental marketplace launching in Gurugram. Rent cameras, creator equipment, laptops, and gaming consoles from trusted people around you.
              </p>

              <div className="mt-6 flex flex-wrap items-center gap-3">
                <Link
                  href="/register?role=host"
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#E07A5F] px-4 py-2 text-xs font-bold text-white hover:bg-[#CC684E] transition-colors"
                >
                  <span>List Your Item</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
                <Link
                  href="/products"
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#F4DDD0] bg-white px-4 py-2 text-xs font-bold text-[#231C18] hover:bg-[#FAF2EC] transition-colors"
                >
                  Browse Rentals
                </Link>
              </div>
            </div>

            {/* Launch Categories */}
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#231C18]">
                Target Categories
              </h3>
              <ul className="mt-4 space-y-2.5 text-xs">
                {launchCategories.map((cat) => (
                  <li key={cat.slug}>
                    <Link
                      href={`/products?category=${cat.slug}`}
                      className="text-[#5C4D44] hover:text-[#E07A5F] transition-colors font-medium"
                    >
                      {cat.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>

            {/* Platform Links */}
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#231C18]">
                RentIt Platform
              </h3>
              <ul className="mt-4 space-y-2.5 text-xs font-medium">
                <li>
                  <Link href="/products" className="text-[#5C4D44] hover:text-[#E07A5F]">
                    About RentIt
                  </Link>
                </li>
                <li>
                  <Link href="/#trustshield" className="text-[#5C4D44] hover:text-[#E07A5F]">
                    TrustShield
                  </Link>
                </li>
                <li>
                  <Link href="/#campus" className="text-[#5C4D44] hover:text-[#E07A5F]">
                    RentIt Campus
                  </Link>
                </li>
                <li>
                  <Link href="/#how-it-works" className="text-[#5C4D44] hover:text-[#E07A5F]">
                    How It Works
                  </Link>
                </li>
                <li>
                  <Link href="/list-item" className="text-[#5C4D44] hover:text-[#E07A5F]">
                    List Your Item
                  </Link>
                </li>
              </ul>
            </div>

            {/* Trust & Legal */}
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wider text-[#231C18]">
                Contact & Legal
              </h3>
              <ul className="mt-4 space-y-2.5 text-xs font-medium">
                <li>
                  <a
                    href="mailto:support@rentit.in"
                    className="text-[#5C4D44] hover:text-[#E07A5F] transition-colors"
                  >
                    Contact Support
                  </a>
                </li>
                <li>
                  <Link href="/login" className="text-[#5C4D44] hover:text-[#E07A5F]">
                    User Sign In
                  </Link>
                </li>
                <li>
                  <Link href="/register" className="text-[#5C4D44] hover:text-[#E07A5F]">
                    Create Account
                  </Link>
                </li>
                <li>
                  <button
                    onClick={() => setModalType('terms')}
                    className="text-[#5C4D44] hover:text-[#E07A5F] transition-colors cursor-pointer text-left"
                  >
                    Terms of Service
                  </button>
                </li>
                <li>
                  <button
                    onClick={() => setModalType('privacy')}
                    className="text-[#5C4D44] hover:text-[#E07A5F] transition-colors cursor-pointer text-left"
                  >
                    Privacy Policy
                  </button>
                </li>
              </ul>
            </div>
          </div>

          {/* ── Sub-Footer Strip ── */}
          <div className="mt-14 border-t border-[#F4DDD0] pt-8 flex flex-col sm:flex-row items-center justify-between gap-4 text-xs text-[#7E6C61]">
            <p>
              &copy; 2026 RentIt Marketplace Technologies Pvt. Ltd. Gurugram, India. All rights reserved.
            </p>
            <div className="flex items-center gap-6">
              <span>Don&apos;t Buy. Just Rent.</span>
              <span>•</span>
              <span>Verified Peer-to-Peer</span>
            </div>
          </div>
        </div>
      </footer>

      {/* ── Interactive Legal Modal (Terms / Privacy) ── */}
      {modalType && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="fixed inset-0 bg-[#231C18]/50 backdrop-blur-xs transition-opacity"
            onClick={() => setModalType(null)}
          />
          <div className="relative w-full max-w-lg rounded-3xl bg-white p-6 sm:p-8 shadow-2xl border border-[#F4DDD0] z-10">
            <div className="flex items-center justify-between pb-4 border-b border-[#F4DDD0]">
              <div className="flex items-center gap-2">
                {modalType === 'terms' ? (
                  <FileText className="h-5 w-5 text-[#E07A5F]" />
                ) : (
                  <Lock className="h-5 w-5 text-[#E07A5F]" />
                )}
                <h3 className="text-base font-bold text-[#231C18]">
                  {modalType === 'terms' ? 'RentIt Terms of Service' : 'RentIt Privacy Policy'}
                </h3>
              </div>
              <button
                onClick={() => setModalType(null)}
                aria-label="Close"
                className="rounded-full p-1 text-[#8A776D] hover:text-[#231C18] cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="mt-4 max-h-[60vh] overflow-y-auto space-y-4 text-xs leading-relaxed text-[#5C4D44] pr-2">
              {modalType === 'terms' ? (
                <>
                  <p>
                    <strong>1. P2P Marketplace:</strong> RentIt facilitates peer-to-peer equipment rentals between verified renters and equipment owners across Gurugram and Delhi NCR.
                  </p>
                  <p>
                    <strong>2. Identity Verification:</strong> All participants must pass phone OTP and Government ID verification before initiating reservations or handovers.
                  </p>
                  <p>
                    <strong>3. Digital Rental Agreement:</strong> Each rental generates a legally structured contract recording device serial numbers, condition timestamps, and rental duration.
                  </p>
                  <p>
                    <strong>4. Security Deposit & Returns:</strong> Refundable security deposits are held in escrow and released within 2 hours of verified item return in original condition.
                  </p>
                  <p>
                    <strong>5. TrustShield Cover:</strong> Rentals include up to ₹50,000 damage coverage subject to standard operational terms.
                  </p>
                </>
              ) : (
                <>
                  <p>
                    <strong>1. Information Collection:</strong> We collect only necessary details (Full name, verified email, phone number, and location neighborhood) to enable secure local rentals.
                  </p>
                  <p>
                    <strong>2. Privacy & Data Safety:</strong> Your private contact information is never sold to third parties or advertisers. Contact exchange occurs solely upon confirmed booking.
                  </p>
                  <p>
                    <strong>3. Verification Records:</strong> Identity verification documents are encrypted and processed through compliant verification infrastructure.
                  </p>
                  <p>
                    <strong>4. Location Privacy:</strong> Exact addresses are kept private until a reservation handover is accepted; only neighborhood areas are publicly visible on listings.
                  </p>
                </>
              )}
            </div>

            <div className="mt-6 pt-4 border-t border-[#F4DDD0] flex justify-end">
              <button
                onClick={() => setModalType(null)}
                className="rounded-full bg-[#E07A5F] px-5 py-2 text-xs font-bold text-white hover:bg-[#CC684E] transition-colors cursor-pointer"
              >
                Understood & Close
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
