import Link from "next/link";
import Image from "next/image";
import { createServerSupabaseClient } from "@/lib/supabase/server";
import {
  InviteAcceptClient,
  type InvitationPreview,
} from "@/components/auth/invite-accept-client";

export const dynamic = "force-dynamic";

export default async function InvitePage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  const { token } = await params;
  const supabase = await createServerSupabaseClient();

  const [userRes, previewRes] = await Promise.all([
    supabase.auth.getUser(),
    supabase.rpc("rpc_preview_invitation", { p_token: token }),
  ]);

  const preview: InvitationPreview =
    previewRes.data && typeof previewRes.data === "object" && !previewRes.error
      ? (previewRes.data as InvitationPreview)
      : { valid: false, status: "invalid" };

  return (
    <div className="min-h-screen flex flex-col items-center justify-center bg-background p-4 sm:p-6">
      <div className="w-full max-w-md space-y-6">
        <div className="flex flex-col items-center gap-2 text-center">
          <Link href="/" className="flex items-center gap-2.5 group">
            <Image
              src="/brand/vellum-mark.png"
              alt="Vellum"
              width={40}
              height={40}
              className="rounded-xl shadow-sm transition-transform group-hover:scale-105"
            />
            <span className="font-serif text-2xl tracking-[0.14em] text-foreground">
              VELLUM
            </span>
          </Link>
        </div>

        <InviteAcceptClient
          token={token}
          preview={preview}
          currentUserEmail={userRes.data.user?.email ?? null}
        />
      </div>
    </div>
  );
}
