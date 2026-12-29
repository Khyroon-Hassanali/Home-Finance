import webpush from "web-push";

export interface WebPushSubscriptionPayload {
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
}

export function isWebPushConfigured(): boolean {
  return Boolean(
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY
  );
}

export async function sendWebPushAlert(
  subscription: WebPushSubscriptionPayload,
  payload: { title: string; body: string; url?: string }
): Promise<{ ok: boolean; error?: string }> {
  const pub = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
  const priv = process.env.VAPID_PRIVATE_KEY;
  const subject = process.env.VAPID_SUBJECT ?? "mailto:noreply@vellum.brandsphere.co.tz";

  if (!pub || !priv) {
    return { ok: false, error: "VAPID keys are not configured." };
  }

  try {
    webpush.setVapidDetails(subject, pub, priv);
    await webpush.sendNotification(
      subscription,
      JSON.stringify({
        title: payload.title,
        body: payload.body,
        url: payload.url ?? "/notifications",
      })
    );
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Failed to dispatch web push.",
    };
  }
}
