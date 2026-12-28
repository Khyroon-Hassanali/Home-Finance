export function isPesapalConfigured(): boolean {
  return Boolean(
    process.env.PESAPAL_CONSUMER_KEY?.trim() &&
      process.env.PESAPAL_CONSUMER_SECRET?.trim() &&
      process.env.PESAPAL_IPN_ID?.trim()
  );
}

export function getPesapalBaseUrl(): string {
  return process.env.PESAPAL_ENV?.trim().toLowerCase() === "sandbox"
    ? "https://cybqa.pesapal.com/pesapalv3"
    : "https://pay.pesapal.com/v3";
}

export async function requestPesapalToken(): Promise<string> {
  const consumerKey = process.env.PESAPAL_CONSUMER_KEY?.trim();
  const consumerSecret = process.env.PESAPAL_CONSUMER_SECRET?.trim();
  if (!consumerKey || !consumerSecret) {
    throw new Error("Pesapal API credentials are not configured.");
  }

  const res = await fetch(`${getPesapalBaseUrl()}/api/Auth/RequestToken`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      consumer_key: consumerKey,
      consumer_secret: consumerSecret,
    }),
  });

  const data = (await res.json()) as {
    token?: string;
    error?: { message?: string };
    message?: string;
  };
  if (!res.ok || !data.token) {
    throw new Error(
      data.error?.message || data.message || `Pesapal auth failed (HTTP ${res.status})`
    );
  }
  return data.token;
}

export interface PesapalOrderInput {
  merchantReference: string;
  amount: number;
  currency: string;
  description: string;
  callbackUrl: string;
  email: string;
  phoneNumber?: string;
  firstName?: string;
  countryCode?: string;
}

export async function submitPesapalOrder(input: PesapalOrderInput): Promise<{
  orderTrackingId: string;
  merchantReference: string;
  redirectUrl: string;
}> {
  const ipnId = process.env.PESAPAL_IPN_ID?.trim();
  if (!ipnId) {
    throw new Error("PESAPAL_IPN_ID is not configured.");
  }

  const token = await requestPesapalToken();
  const res = await fetch(`${getPesapalBaseUrl()}/api/Transactions/SubmitOrderRequest`, {
    method: "POST",
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      id: input.merchantReference,
      currency: input.currency.toUpperCase(),
      amount: Number(input.amount.toFixed(2)),
      description: input.description.slice(0, 100),
      callback_url: input.callbackUrl,
      notification_id: ipnId,
      billing_address: {
        email_address: input.email,
        phone_number: input.phoneNumber ?? "",
        country_code: (input.countryCode ?? "TZ").toUpperCase(),
        first_name: input.firstName ?? "Vellum",
        last_name: "Household",
      },
    }),
  });

  const data = (await res.json()) as {
    order_tracking_id?: string;
    merchant_reference?: string;
    redirect_url?: string;
    error?: { message?: string };
    message?: string;
  };

  if (!res.ok || !data.order_tracking_id || !data.redirect_url) {
    throw new Error(
      data.error?.message || data.message || `Pesapal order request failed (HTTP ${res.status})`
    );
  }

  return {
    orderTrackingId: data.order_tracking_id,
    merchantReference: data.merchant_reference ?? input.merchantReference,
    redirectUrl: data.redirect_url,
  };
}

export async function getPesapalTransactionStatus(orderTrackingId: string): Promise<{
  statusCode: number;
  statusDescription: string;
  amount: number;
  currency: string;
  confirmationCode: string | null;
  paymentMethod: string | null;
  merchantReference: string | null;
}> {
  const token = await requestPesapalToken();
  const url = `${getPesapalBaseUrl()}/api/Transactions/GetTransactionStatus?orderTrackingId=${encodeURIComponent(
    orderTrackingId
  )}`;
  const res = await fetch(url, {
    method: "GET",
    headers: {
      Accept: "application/json",
      Authorization: `Bearer ${token}`,
    },
  });

  const data = (await res.json()) as {
    status_code?: number;
    payment_status_description?: string;
    amount?: number;
    currency?: string;
    confirmation_code?: string;
    payment_method?: string;
    merchant_reference?: string;
    error?: { message?: string };
    message?: string;
  };

  if (!res.ok) {
    throw new Error(
      data.error?.message || data.message || `Pesapal status check failed (HTTP ${res.status})`
    );
  }

  return {
    statusCode: Number(data.status_code ?? 0),
    statusDescription: String(data.payment_status_description ?? "UNKNOWN"),
    amount: Number(data.amount ?? 0),
    currency: String(data.currency ?? "TZS").toUpperCase(),
    confirmationCode: data.confirmation_code ?? null,
    paymentMethod: data.payment_method ?? null,
    merchantReference: data.merchant_reference ?? null,
  };
}
