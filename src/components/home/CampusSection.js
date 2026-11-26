import Link from 'next/link';
import Image from 'next/image';
import { GraduationCap, ArrowRight, Laptop, Camera, Gamepad2, Sparkles, CheckCircle2 } from 'lucide-react';

export default function CampusSection() {
  const perks = [
    {
      icon: Laptop,
      title: 'Project & Semester Submissions',
      description:
        'Need a high-performance M3 Max or RTX workstation to render 3D CAD models, code, or edit 4K video? Rent for just the days you need.',
      tag: 'Tech for Final Projects',
    },
    {
      icon: Camera,
      title: 'Media Projects & College Fests',
      description:
        'Capture campus events, short films, or portfolio shoots with professional Canon and Sony mirrorless cameras without buying expensive gear.',
      tag: 'Creator Kits',
    },
    {
      icon: Gamepad2,
      title: 'Hostel Weekend Tournaments',
      description:
        'Split the rental with your roommates. Rent a PlayStation 5 with FIFA, Tekken, and extra DualSense controllers for an epic weekend.',
      tag: 'Weekend Gaming',
    },
  ];

  return (
    <section id="campus" className="bg-[#FAF8F5] py-16 lg:py-24 border-t border-stone-200/60">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="relative overflow-hidden rounded-3xl border border-[#F4DDD0] bg-white p-8 sm:p-12 lg:p-16 shadow-sm">
          {/* Subtle Ambient Background Gradient */}
          <div className="pointer-events-none absolute -top-32 -right-32 h-80 w-80 rounded-full bg-[#FAF2EC] blur-3xl opacity-80" />
          <div className="pointer-events-none absolute -bottom-32 -left-32 h-80 w-80 rounded-full bg-[#FCEEE6] blur-3xl opacity-80" />

          <div className="relative">
            {/* Tag & Heading */}
            <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 mb-12">
              <div>
                <div className="inline-flex items-center gap-2 rounded-full border border-[#F4DDD0] bg-[#FAF2EC] px-3.5 py-1 text-xs font-bold text-[#A44C34]">
                  <GraduationCap className="h-4 w-4 text-[#E07A5F]" />
                  <span>RentIt Campus</span>
                </div>
                <h2 className="mt-3 text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight text-[#231C18]">
                  Student life gets easier when you rent instead of buying.
                </h2>
                <p className="mt-2 text-sm text-[#5C4D44] max-w-2xl leading-relaxed">
                  Colleges across Delhi NCR and Gurugram choose RentIt for flexible, zero-debt access to high-end academic and creator equipment.
                </p>
              </div>

              <Link
                href="/products"
                className="inline-flex items-center gap-2 rounded-full bg-[#E07A5F] px-6 py-3 text-xs font-bold text-white shadow-xs hover:bg-[#CC684E] transition-all self-start md:self-auto shrink-0"
              >
                <span>Browse Student Rentals</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </div>

            {/* 3 Student Columns */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              {perks.map((perk) => {
                const Icon = perk.icon;
                return (
                  <div
                    key={perk.title}
                    className="flex flex-col justify-between rounded-2xl border border-stone-200/80 bg-[#FAF9F6] p-6 transition-all duration-300 hover:border-[#E07A5F]/40 hover:bg-white hover:shadow-xs group"
                  >
                    <div>
                      <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#FAF2EC] text-[#E07A5F] group-hover:bg-[#E07A5F] group-hover:text-white transition-colors duration-200">
                        <Icon className="h-5 w-5" />
                      </div>

                      <span className="mt-4 block text-[11px] font-bold uppercase tracking-wider text-[#A44C34]">
                        {perk.tag}
                      </span>

                      <h3 className="mt-1 text-base font-bold text-[#231C18]">
                        {perk.title}
                      </h3>

                      <p className="mt-2 text-xs text-[#5C4D44] leading-relaxed font-normal">
                        {perk.description}
                      </p>
                    </div>

                    <div className="mt-6 flex items-center gap-1.5 text-xs font-semibold text-[#E07A5F] group-hover:translate-x-0.5 transition-transform">
                      <Link href="/products" className="inline-flex items-center gap-1">
                        View available gear <ArrowRight className="h-3 w-3" />
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Bottom Student Trust Strip */}
            <div className="mt-8 flex flex-wrap items-center justify-between gap-4 rounded-2xl bg-[#FAF2EC] p-4 text-xs font-medium text-[#7E6C61] border border-[#F4DDD0]">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 text-[#E07A5F]" />
                <span className="font-bold text-[#231C18]">Student Friendly:</span>
                <span>Flexible deposit policies with verified college ID</span>
              </div>
              <div className="flex items-center gap-2">
                <Sparkles className="h-3.5 w-3.5 text-[#E07A5F]" />
                <span>Available for pickup across Gurugram & Delhi NCR</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
