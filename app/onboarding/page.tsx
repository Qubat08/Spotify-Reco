import { readProfile, STYLE_CHOICES } from "@/lib/profile";
import OnboardingForm from "./form";
import Nav from "../nav";

export const dynamic = "force-dynamic";

export default async function Onboarding() {
  const profile = await readProfile();
  return (
    <>
      <Nav />
      <main className="narrow">
        <section className="hero">
          <span className="eyebrow">Questions de départ</span>
          <h1>Faisons <span className="gradient-text">connaissance</span></h1>
          <p>Quelques questions pour orienter tes découvertes. Tu pourras les modifier quand tu veux.</p>
        </section>
        <div className="section">
          <OnboardingForm choices={STYLE_CHOICES} initial={profile} />
        </div>
      </main>
    </>
  );
}
