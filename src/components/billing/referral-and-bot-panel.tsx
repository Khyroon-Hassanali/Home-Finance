"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Bot,
  Check,
  Copy,
  Gift,
  Loader2,
  MessageCircle,
  Plus,
  Share2,
  Trash2,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { createClient } from "@/lib/supabase/client";
import { formatDateTime } from "@/lib/utils";

export interface BotIntegrationItem {
  id: string;
  platform: "telegram" | "whatsapp";
  label: string;
  default_account_id: string | null;
  is_active: boolean;
  last_used_at: string | null;
  created_at: string;
}

interface ReferralAndBotPanelProps {
  householdId: string;
  householdName: string;
  initialReferralCode: string | null;
  usesCount: number;
  rewardDays: number;
  alreadyRedeemed: boolean;
  initialBotIntegrations: BotIntegrationItem[];
  accounts: Array<{ id: string; name: string; currency: string }>;
}

const APP_ORIGIN = "https://vellum.brandsphere.co.tz";

export function ReferralAndBotPanel({
  householdId,
  householdName,
  initialReferralCode,
  usesCount,
  rewardDays,
  alreadyRedeemed,
  initialBotIntegrations,
  accounts,
}: ReferralAndBotPanelProps) {
  const router = useRouter();
  const [referralCode, setReferralCode] = useState(initialReferralCode);
  const [genBusy, setGenBusy] = useState(false);
  const [redeemInput, setRedeemInput] = useState("");
  const [redeemBusy, setRedeemBusy] = useState(false);
  const [redeemed, setRedeemed] = useState(alreadyRedeemed);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  // Bot token state
  const [integrations, setIntegrations] = useState<BotIntegrationItem[]>(initialBotIntegrations);
  const [platform, setPlatform] = useState<"telegram" | "whatsapp">("telegram");
  const [botLabel, setBotLabel] = useState("");
  const [defaultAccountId, setDefaultAccountId] = useState<string>("__auto__");
  const [botBusy, setBotBusy] = useState(false);
  const [newPlainToken, setNewPlainToken] = useState<string | null>(null);

  const inviteLink = referralCode ? `${APP_ORIGIN}/register?ref=${referralCode}` : "";
  const webhookUrl = `${APP_ORIGIN}/api/bot/quick-log`;

  async function copyText(text: string, key: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      toast.success("Copied to clipboard");
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      toast.error("Could not copy — please select and copy manually.");
    }
  }

  async function handleGenerateCode() {
    setGenBusy(true);
    try {
      const supabase = createClient();
      const { data, error } = await supabase.rpc("rpc_get_or_create_referral_code", {
        p_household_id: householdId,
      });
      if (error) throw error;
      setReferralCode(String(data));
      toast.success("Your household referral code is ready!");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to generate referral code.");
    } finally {
      setGenBusy(false);
    }
  }

  async function handleRedeem(e: React.FormEvent) {
    e.preventDefault();
    const code = redeemInput.trim().toUpperCase();
    if (!code) return;
    setRedeemBusy(true);
    try {
      const supabase = createClient();
      const { error } = await supabase.rpc("rpc_redeem_referral_code", {
        p_code: code,
        p_referred_household_id: householdId,
      });
      if (error) throw error;
      setRedeemed(true);
      setRedeemInput("");
      toast.success("Referral code applied! Both households earned +30 days.");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to redeem referral code.");
    } finally {
      setRedeemBusy(false);
    }
  }

  async function handleCreateBotToken(e: React.FormEvent) {
    e.preventDefault();
    setBotBusy(true);
    setNewPlainToken(null);
    try {
      const res = await fetch("/api/bot/tokens", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          householdId,
          platform,
          label: botLabel.trim() || undefined,
          defaultAccountId: defaultAccountId === "__auto__" ? null : defaultAccountId,
        }),
      });
      const json = (await res.json()) as {
        integration?: BotIntegrationItem;
        plainToken?: string;
        error?: string;
      };
      if (!res.ok) throw new Error(json.error ?? "Failed to create bot token.");
      if (json.integration) {
        setIntegrations((prev) => [json.integration!, ...prev]);
      }
      if (json.plainToken) {
        setNewPlainToken(json.plainToken);
      }
      setBotLabel("");
      toast.success("Bot token generated — copy it now (shown only once).");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to create bot token.");
    } finally {
      setBotBusy(false);
    }
  }

  async function handleRevokeBotToken(id: string) {
    try {
      const res = await fetch(`/api/bot/tokens?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      if (!res.ok) {
        const json = (await res.json()) as { error?: string };
        throw new Error(json.error ?? "Failed to revoke token.");
      }
      setIntegrations((prev) => prev.filter((item) => item.id !== id));
      toast.success("Bot token revoked");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to revoke token.");
    }
  }

  const whatsappShareUrl = referralCode
    ? `https://wa.me/?text=${encodeURIComponent(
        `We use Vellum to manage our household budget, cash envelopes, and shared savings. Join with my code ${referralCode} and we both get 1 month free: ${inviteLink}`
      )}`
    : "#";

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
      {/* Refer a Household */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Gift className="h-4 w-4 text-primary" />
            Refer a Household — Give 1 Month, Get 1 Month
          </CardTitle>
          <CardDescription>
            Share your code with another household. When they redeem it, both workspaces receive +{rewardDays} days free automatically.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {referralCode ? (
            <div className="space-y-3 rounded-xl border border-primary/25 bg-accent/25 p-4">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-[11px] uppercase tracking-wider text-muted-foreground font-semibold">
                    Your Code ({householdName})
                  </p>
                  <p className="text-2xl font-bold tracking-widest tabular-nums mt-0.5">
                    {referralCode}
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void copyText(referralCode, "code")}
                >
                  {copiedKey === "code" ? (
                    <Check className="h-3.5 w-3.5 text-primary" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  Copy Code
                </Button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void copyText(inviteLink, "link")}
                >
                  {copiedKey === "link" ? (
                    <Check className="h-3.5 w-3.5 text-primary" />
                  ) : (
                    <Share2 className="h-3.5 w-3.5" />
                  )}
                  Copy Invite Link
                </Button>
                <Button asChild size="sm" variant="default">
                  <a href={whatsappShareUrl} target="_blank" rel="noopener noreferrer">
                    <MessageCircle className="h-3.5 w-3.5" />
                    Share on WhatsApp
                  </a>
                </Button>
              </div>

              <div className="flex items-center gap-3 pt-1 text-xs text-muted-foreground">
                <Badge variant="outline" className="tabular-nums">
                  {usesCount} {usesCount === 1 ? "referral" : "referrals"}
                </Badge>
                <span className="tabular-nums font-medium text-foreground">
                  {usesCount * rewardDays} bonus days earned
                </span>
              </div>
            </div>
          ) : (
            <Button onClick={() => void handleGenerateCode()} disabled={genBusy}>
              {genBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Gift className="h-4 w-4" />}
              Generate Referral Code
            </Button>
          )}

          <div className="border-t border-border pt-4 space-y-2">
            <Label>Redeem a friend&apos;s referral code</Label>
            {redeemed ? (
              <p className="text-xs text-muted-foreground">
                This household has already redeemed a referral bonus (+30 days applied).
              </p>
            ) : (
              <form onSubmit={(e) => void handleRedeem(e)} className="flex items-center gap-2">
                <Input
                  placeholder="VLM-XXXXXX"
                  value={redeemInput}
                  onChange={(e) => setRedeemInput(e.target.value.toUpperCase())}
                  className="uppercase tracking-wider"
                />
                <Button type="submit" variant="outline" disabled={redeemBusy || !redeemInput.trim()}>
                  {redeemBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  Apply
                </Button>
              </form>
            )}
          </div>
        </CardContent>
      </Card>

      {/* WhatsApp & Telegram Quick-Log Bot */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base flex items-center gap-2">
            <Bot className="h-4 w-4 text-primary" />
            WhatsApp &amp; Telegram Quick-Log Bot
          </CardTitle>
          <CardDescription>
            Log expenses from chat with shorthand like <code className="text-xs">78000 groceries shoppers #weekly</code> or pasted M-Pesa / bank SMS alerts.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="rounded-lg border border-border bg-secondary/40 p-3 space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold text-foreground">Webhook Endpoint</span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-6 px-2 text-[11px]"
                onClick={() => void copyText(webhookUrl, "webhook")}
              >
                {copiedKey === "webhook" ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                Copy URL
              </Button>
            </div>
            <p className="font-mono text-[11px] break-all text-muted-foreground">
              POST {webhookUrl}
            </p>
            <p className="font-mono text-[10px] text-muted-foreground pt-1">
              Header: Authorization: Bearer &lt;token&gt; · Body: &#123;&quot;message&quot;:&quot;78000 groceries #weekly&quot;&#125;
            </p>
          </div>

          <form onSubmit={(e) => void handleCreateBotToken(e)} className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <Select
              value={platform}
              onValueChange={(v) => setPlatform(v as "telegram" | "whatsapp")}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="telegram">Telegram</SelectItem>
                <SelectItem value="whatsapp">WhatsApp</SelectItem>
              </SelectContent>
            </Select>
            <Input
              placeholder="Label (e.g. My Phone)"
              value={botLabel}
              onChange={(e) => setBotLabel(e.target.value)}
            />
            <Select value={defaultAccountId} onValueChange={setDefaultAccountId}>
              <SelectTrigger>
                <SelectValue placeholder="Default account" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__auto__">Auto account / pool</SelectItem>
                {accounts.map((a) => (
                  <SelectItem key={a.id} value={a.id}>
                    {a.name} ({a.currency})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Button type="submit" size="sm" className="sm:col-span-3" disabled={botBusy}>
              {botBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
              Generate Bot Token
            </Button>
          </form>

          {newPlainToken ? (
            <div className="rounded-lg border border-primary/40 bg-accent/35 p-3 space-y-2 text-xs">
              <p className="font-semibold text-foreground">
                Copy this token now — it is hashed in Postgres and will never be shown again:
              </p>
              <div className="flex items-center gap-2">
                <code className="flex-1 rounded bg-card px-2 py-1.5 font-mono text-[11px] break-all border border-border">
                  {newPlainToken}
                </code>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void copyText(newPlainToken, "token")}
                >
                  {copiedKey === "token" ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                </Button>
              </div>
            </div>
          ) : null}

          {integrations.length > 0 ? (
            <div className="space-y-2 pt-1">
              {integrations.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <Badge variant="outline" className="capitalize text-[10px]">
                        {item.platform}
                      </Badge>
                      <span className="font-medium truncate">{item.label}</span>
                    </div>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      {item.last_used_at
                        ? `Last used: ${formatDateTime(item.last_used_at)}`
                        : "Never used yet"}
                    </p>
                  </div>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 text-destructive hover:text-destructive"
                    title="Revoke token"
                    onClick={() => void handleRevokeBotToken(item.id)}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ))}
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
