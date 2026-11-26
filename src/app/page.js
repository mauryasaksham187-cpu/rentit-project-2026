import { Suspense } from "react";
import Hero from "@/components/home/Hero";
import TrustSection from "@/components/home/TrustSection";
import CategoryShowcase from "@/components/home/CategoryShowcase";
import FeaturedProducts from "@/components/home/FeaturedProducts";
import CampusSection from "@/components/home/CampusSection";
import HowItWorks from "@/components/home/HowItWorks";
import Testimonials from "@/components/home/Testimonials";
import CTASection from "@/components/home/CTASection";

export default function Home() {
  return (
    <Suspense fallback={null}>
      {/* 1. Hero Section: "Access More. Own Less." */}
      <Hero />

      {/* 2. Trust Section: TrustShield Verification & Safety */}
      <TrustSection />

      {/* 3. Category Section: 4 Core Categories */}
      <CategoryShowcase />

      {/* 4. Discovery Section: "Trending Rentals Near You" */}
      <FeaturedProducts />

      {/* 5. Student Section: RentIt Campus */}
      <CampusSection />

      {/* 6. How It Works: Separate 3-step journeys for Renters & Owners */}
      <HowItWorks />

      {/* 7. Community Stories & Testimonials */}
      <Testimonials />

      {/* 8. Owner Section: "Have equipment sitting unused? Turn it into income." */}
      <CTASection />
    </Suspense>
  );
}
