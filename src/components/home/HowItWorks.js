'use client';

import { useState } from 'react';
import {
  Search,
  FileCheck,
  RotateCcw,
  Upload,
  CalendarCheck,
  IndianRupee,
} from 'lucide-react';

export default function HowItWorks() {
  const [activeTab, setActiveTab] = useState('renter');

  const renterSteps = [
    {
      num: '01',
      icon: Search,
      title: 'Discover & Check Dates',
      description:
        'Search verified cameras, laptops, drones, or gaming gear in Gurugram. Compare transparent daily rates and choose your booking duration.',
    },
    {
      num: '02',
      icon: FileCheck,
      title: 'Sign Agreement & Handover',
      description:
        'Complete a 1-minute digital contract. Pick up from your neighbor or request fast doorstep delivery across DLF and Cyber City.',
    },
    {
      num: '03',
      icon: RotateCcw,
      title: 'Seamless Return & Deposit Refund',
      description:
        'Hand back the gear in agreed condition. Your refundable security deposit is automatically released back to your original payment method.',
    },
  ];

  const hostSteps = [
    {
      num: '01',
      icon: Upload,
      title: 'List in 3 Minutes',
      description:
        'Upload photos of your camera kit, drone, laptop, or console. Set your custom daily price, weekly discount, and required deposit.',
    },
    {
      num: '02',
      icon: CalendarCheck,
      title: 'Accept Verified Requests',
      description:
        'Review renter profiles, verified Govt. IDs, and community ratings before accepting. You always have 100% control over bookings.',
    },
    {
      num: '03',
      icon: IndianRupee,
      title: 'Handover & Get Paid Directly',
      description:
        'Sign the digital inspection checklist at item handover. Your rental earnings are transferred directly to your bank account or UPI.',
    },
  ];

  const steps = activeTab === 'renter' ? renterSteps : hostSteps;

  return (
    <section id="how-it-works" className="bg-white py-16 lg:py-24 border-t border-stone-200/60">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        {/* Section Header */}
        <div className="text-center max-w-2xl mx-auto">
          <span className="text-xs font-bold uppercase tracking-wider text-[#E07A5F]">
            Transparent & Secure
          </span>
          <h2 className="mt-1 text-3xl sm:text-4xl font-extrabold tracking-tight text-[#231C18]">
            How RentIt Works
          </h2>
          <p className="mt-2 text-sm text-[#5C4D44]">
            A trusted circular economy built on verified identities, digital agreements, and neighbor-to-neighbor handovers.
          </p>

          {/* Role Switcher Pill */}
          <div className="mt-8 inline-flex items-center rounded-full bg-[#FAF2EC] p-1 border border-[#F4DDD0]">
            <button
              onClick={() => setActiveTab('renter')}
              className={`rounded-full px-6 py-2 text-xs font-bold transition-all cursor-pointer ${
                activeTab === 'renter'
                  ? 'bg-[#E07A5F] text-white shadow-2xs'
                  : 'text-[#5C4D44] hover:text-[#231C18]'
              }`}
            >
              For Renters
            </button>
            <button
              onClick={() => setActiveTab('host')}
              className={`rounded-full px-6 py-2 text-xs font-bold transition-all cursor-pointer ${
                activeTab === 'host'
                  ? 'bg-[#E07A5F] text-white shadow-2xs'
                  : 'text-[#5C4D44] hover:text-[#231C18]'
              }`}
            >
              For Owners
            </button>
          </div>
        </div>

        {/* 3 Steps Grid */}
        <div className="mt-14 grid grid-cols-1 md:grid-cols-3 gap-6">
          {steps.map((step) => {
            const Icon = step.icon;
            return (
              <div
                key={step.num}
                className="relative flex flex-col rounded-2xl border border-[#F4DDD0]/80 bg-[#FAF9F6] p-7 transition-all duration-300 hover:-translate-y-1 hover:border-[#E07A5F]/40 hover:bg-white hover:shadow-xs group"
              >
                {/* Step number badge */}
                <div className="flex items-center justify-between">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#FAF2EC] text-[#E07A5F] transition-transform duration-300 group-hover:scale-105">
                    <Icon className="h-6 w-6" />
                  </div>
                  <span className="text-3xl font-extrabold text-[#F4DDD0] group-hover:text-[#E07A5F]/30 transition-colors">
                    {step.num}
                  </span>
                </div>

                <h3 className="mt-5 text-lg font-bold text-[#231C18]">
                  {step.title}
                </h3>
                <p className="mt-2 text-xs leading-relaxed text-[#5C4D44] font-normal">
                  {step.description}
                </p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
