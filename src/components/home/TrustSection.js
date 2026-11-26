import { ShieldCheck, UserCheck, BadgeCheck, FileCheck, CheckCircle2 } from 'lucide-react';

export default function TrustSection() {
  const pillars = [
    {
      icon: UserCheck,
      title: 'Verified Users',
      description:
        'Every renter and owner in Gurugram completes mandatory phone OTP and Govt. ID verification before initiating any rental.',
      highlight: '100% ID Check',
    },
    {
      icon: BadgeCheck,
      title: 'Transparent Pricing',
      description:
        'Clear daily rates with upfront duration discounts. Zero surprise platform fees or checkout markups. Refundable deposits held in escrow.',
      highlight: 'Zero Hidden Costs',
    },
    {
      icon: CheckCircle2,
      title: 'Documented Product Condition',
      description:
        'Timestamped pre-rental photos and condition checklists documented at handover to protect both borrower and owner completely.',
      highlight: 'Visual Inspection',
    },
    {
      icon: FileCheck,
      title: 'Secure Booking Process',
      description:
        'Every transaction is backed by a legally structured digital rental contract and safe deposit release upon seamless equipment return.',
      highlight: 'Digital Contract',
    },
  ];

  return (
    <section id="trustshield" className="bg-[#FAF2EC] py-16 lg:py-20 border-y border-[#F4DDD0]">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* Header */}
        <div className="text-center max-w-2xl mx-auto">
          <div className="inline-flex items-center gap-2 rounded-full border border-[#F4DDD0] bg-white px-3.5 py-1 text-xs font-bold text-[#A44C34] shadow-2xs">
            <ShieldCheck className="h-4 w-4 text-[#E07A5F]" />
            <span>TrustShield Protection</span>
          </div>
          <h2 className="mt-3 text-2xl sm:text-3xl lg:text-4xl font-extrabold tracking-tight text-[#231C18]">
            Rent and Lend With Complete Confidence
          </h2>
          <p className="mt-2 text-sm text-[#5C4D44] leading-relaxed">
            RentIt is built specifically for Gurugram with safety, verified identities, and digital transparency at every step.
          </p>
        </div>

        {/* 4 Pillars Grid */}
        <div className="mt-12 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
          {pillars.map((pillar) => {
            const Icon = pillar.icon;
            return (
              <div
                key={pillar.title}
                className="flex flex-col justify-between rounded-2xl border border-[#F4DDD0] bg-white p-6 shadow-2xs hover:shadow-md transition-all duration-300 hover:-translate-y-1 group"
              >
                <div>
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FAF2EC] text-[#E07A5F] group-hover:bg-[#E07A5F] group-hover:text-white transition-all duration-300">
                    <Icon className="h-6 w-6" />
                  </div>

                  <span className="mt-4 inline-block text-[11px] font-bold uppercase tracking-wider text-[#A44C34]">
                    {pillar.highlight}
                  </span>

                  <h3 className="mt-1 text-base font-bold text-[#231C18]">
                    {pillar.title}
                  </h3>

                  <p className="mt-2 text-xs text-[#5C4D44] leading-relaxed font-normal">
                    {pillar.description}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
