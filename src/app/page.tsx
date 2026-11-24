import { FinalCta, Footer, Honest } from "@/components/landing/Closing";
import Features from "@/components/landing/Features";
import Header from "@/components/landing/Header";
import Hero from "@/components/landing/Hero";
import HowItWorks from "@/components/landing/HowItWorks";
import Problem from "@/components/landing/Problem";
import RecordMarquee from "@/components/landing/RecordMarquee";
import Roles from "@/components/landing/Roles";

export default function Home() {
  return (
    <>
      <Header />
      <main>
        <Hero />
        <RecordMarquee />
        <Problem />
        <HowItWorks />
        <Features />
        <Roles />
        <Honest />
        <FinalCta />
      </main>
      <Footer />
    </>
  );
}
