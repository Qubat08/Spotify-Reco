import { readProfile, STYLE_CHOICES } from "@/lib/profile";
import OnboardingForm from "./form";

export const dynamic = "force-dynamic";

export default async function Onboarding() {
  const profile = await readProfile();
  return (
    <main>
      <h1>Faisons connaissance</h1>
      <p>Quelques questions pour orienter tes découvertes. Tu pourras les modifier quand tu veux.</p>
      <OnboardingForm choices={STYLE_CHOICES} initial={profile} />
    </main>
  );
}
