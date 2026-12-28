import { redirect } from "next/navigation";
import { createServerSupabaseClient, isServerSupabaseConfigured } from "@/lib/supabase/server";

export default async function HomePage() {
  if (!isServerSupabaseConfigured()) {
    redirect("/login?setup=missing-env");
  }

  const supabase = await createServerSupabaseClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect("/login");
  }

  const { data: membership } = await supabase
    .from("household_members")
    .select("household_id")
    .eq("user_id", user.id)
    .eq("status", "active")
    .limit(1)
    .maybeSingle();

  if (membership?.household_id) {
    redirect("/dashboard");
  }

  redirect("/onboarding");
}
