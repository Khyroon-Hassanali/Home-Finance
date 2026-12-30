"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  Banknote,
  Coins,
  Gem,
  Globe,
  Loader2,
  Pencil,
  Plus,
  Trash2,
  TrendingUp,
} from "lucide-react";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { createClient } from "@/lib/supabase/client";
import {
  ASSET_CATALOG,
  getAssetMeta,
  type HouseholdAssetRecord,
} from "@/lib/finance/assets";
import { FIAT_CURRENCY_CODES, formatMoney } from "@/lib/finance/money";

export interface EnrichedAssetItem extends HouseholdAssetRecord {
  worthInBase: number;
  liveUnitPriceInBase: number | null;
  purchaseInBase: number;
}

export interface PortfolioHoldingItem {
  symbol: string;
  label: string;
  quantity: number;
  worthInBase: number;
  unitPriceInBase: number | null;
}

interface AssetsPortfolioProps {
  householdId: string;
  baseCurrency: string;
  declaredAssets: string[];
  canManage: boolean;
  hideCrypto: boolean;
  hideFx: boolean;
  savingsTotalBase: number;
  physicalCashTotalBase?: number;
  physicalCashHoldings?: PortfolioHoldingItem[];
  assetsTotalBase: number;
  cryptoTotalBase: number;
  fxTotalBase: number;
  assets: EnrichedAssetItem[];
  cryptoHoldings: PortfolioHoldingItem[];
  fxHoldings: PortfolioHoldingItem[];
  marketSource: "live" | "fallback";
}

export function AssetsPortfolio({
  householdId,
  baseCurrency,
  declaredAssets,
  canManage,
  hideCrypto,
  hideFx,
  savingsTotalBase,
  physicalCashTotalBase = 0,
  physicalCashHoldings = [],
  assetsTotalBase,
  cryptoTotalBase,
  fxTotalBase,
  assets,
  cryptoHoldings,
  fxHoldings,
  marketSource,
}: AssetsPortfolioProps) {
  const router = useRouter();
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<EnrichedAssetItem | null>(null);
  const [busy, setBusy] = useState(false);

  const [assetCode, setAssetCode] = useState(declaredAssets[0] ?? "GOLD");
  const [name, setName] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [unit, setUnit] = useState(getAssetMeta(declaredAssets[0] ?? "GOLD").defaultUnit);
  const [purchaseTotal, setPurchaseTotal] = useState("0");
  const [unitPrice, setUnitPrice] = useState("0");
  const [valCurrency, setValCurrency] = useState(baseCurrency);
  const [useLive, setUseLive] = useState(getAssetMeta(declaredAssets[0] ?? "GOLD").supportsLivePrice);
  const [notes, setNotes] = useState("");

  const combinedWealth =
    savingsTotalBase +
    physicalCashTotalBase +
    assetsTotalBase +
    (hideCrypto ? 0 : cryptoTotalBase) +
    (hideFx ? 0 : fxTotalBase);

  const selectableCodes = Array.from(
    new Set([...declaredAssets, ...ASSET_CATALOG.map((a) => a.code)])
  );

  function openNew() {
    const code = declaredAssets[0] ?? "GOLD";
    const meta = getAssetMeta(code);
    setEditing(null);
    setAssetCode(code);
    setName(meta.name);
    setQuantity("1");
    setUnit(meta.defaultUnit);
    setPurchaseTotal("0");
    setUnitPrice("0");
    setValCurrency(baseCurrency);
    setUseLive(meta.supportsLivePrice);
    setNotes("");
    setDialogOpen(true);
  }

  function openEdit(item: EnrichedAssetItem) {
    setEditing(item);
    setAssetCode(item.asset_code);
    setName(item.name);
    setQuantity(String(item.quantity));
    setUnit(item.unit);
    setPurchaseTotal(String(item.purchase_price_total));
    setUnitPrice(String(item.current_unit_price));
    setValCurrency(item.valuation_currency);
    setUseLive(item.use_live_price);
    setNotes(item.notes ?? "");
    setDialogOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const payload = {
        household_id: householdId,
        asset_code: assetCode.toUpperCase(),
        name: name.trim() || getAssetMeta(assetCode).name,
        quantity: Number(quantity || 0),
        unit: unit.trim() || "units",
        purchase_price_total: Number(purchaseTotal || 0),
        current_unit_price: Number(unitPrice || 0),
        valuation_currency: valCurrency,
        use_live_price: useLive && getAssetMeta(assetCode).supportsLivePrice,
        notes: notes.trim() || null,
        updated_at: new Date().toISOString(),
      };
      const supabase = createClient();
      const { error } = editing
        ? await supabase.from("household_assets").update(payload).eq("id", editing.id)
        : await supabase.from("household_assets").insert(payload);
      if (error) throw new Error(error.message);
      toast.success(editing ? "Asset updated" : "Asset added to portfolio");
      setDialogOpen(false);
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to save asset");
    } finally {
      setBusy(false);
    }
  }

  async function handleDelete(id: string) {
    setBusy(true);
    try {
      const { error } = await createClient().from("household_assets").delete().eq("id", id);
      if (error) throw new Error(error.message);
      toast.success("Asset removed");
      router.refresh();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete asset");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Wealth Summary Strip in Base Currency */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 md:gap-4 lg:grid-cols-3 xl:grid-cols-5">
        <Card className="border-primary/30 bg-accent/25">
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5">
              <TrendingUp className="h-4 w-4 text-primary" />
              Total Wealth Portfolio
            </CardDescription>
            <CardTitle className="text-2xl font-bold tabular-nums">
              {formatMoney(combinedWealth, baseCurrency)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Savings + Cash + Assets{!hideCrypto ? " + Crypto" : ""}{!hideFx ? " + FX" : ""} ({baseCurrency})
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5">
              <Banknote className="h-4 w-4 text-success" />
              Physical Cash Savings
            </CardDescription>
            <CardTitle className="text-2xl font-bold tabular-nums">
              {formatMoney(physicalCashTotalBase, baseCurrency)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {physicalCashHoldings.length > 0
              ? physicalCashHoldings.map((p) => formatMoney(p.quantity, p.symbol)).join(" · ")
              : "No physical cash savings yet"}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1.5">
              <Gem className="h-4 w-4 text-warning" />
              Physical &amp; Other Assets
            </CardDescription>
            <CardTitle className="text-2xl font-bold tabular-nums">
              {formatMoney(assetsTotalBase, baseCurrency)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            {assets.length} holding{assets.length === 1 ? "" : "s"} · Market prices: {marketSource}
          </CardContent>
        </Card>

        {!hideCrypto ? (
          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center gap-1.5">
                <Coins className="h-4 w-4 text-info" />
                Crypto Worth (Est.)
              </CardDescription>
              <CardTitle className="text-2xl font-bold tabular-nums">
                {formatMoney(cryptoTotalBase, baseCurrency)}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              {cryptoHoldings.length > 0
                ? cryptoHoldings.map((c) => `${c.quantity} ${c.symbol}`).join(" · ")
                : "Tracked separately from fiat"}
            </CardContent>
          </Card>
        ) : null}

        {!hideFx ? (
          <Card>
            <CardHeader className="pb-2">
              <CardDescription className="flex items-center gap-1.5">
                <Globe className="h-4 w-4 text-success" />
                Foreign Currency Holdings
              </CardDescription>
              <CardTitle className="text-2xl font-bold tabular-nums">
                {formatMoney(fxTotalBase, baseCurrency)}
              </CardTitle>
            </CardHeader>
            <CardContent className="text-xs text-muted-foreground">
              {fxHoldings.length > 0
                ? fxHoldings.map((f) => `${formatMoney(f.quantity, f.symbol)}`).join(" · ")
                : "No foreign balances yet"}
            </CardContent>
          </Card>
        ) : null}
      </div>

      {/* Assets Holdings Table */}
      <Card>
        <CardHeader className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle className="flex items-center gap-2">
              <Gem className="h-5 w-5 text-primary" />
              Assets (Gold, Silver, Land &amp; Investments)
            </CardTitle>
            <CardDescription>
              Estimated worth in {baseCurrency} using live spot prices where available or your latest valuation.
            </CardDescription>
          </div>
          {canManage ? (
            <Button type="button" size="sm" onClick={openNew}>
              <Plus className="h-4 w-4" />
              Add Asset
            </Button>
          ) : null}
        </CardHeader>
        <CardContent className="overflow-x-auto">
          {assets.length === 0 ? (
            <p className="text-sm text-muted-foreground py-6 text-center">
              No assets recorded yet. Add Gold, Silver, Land, Real Estate, or Stocks to track total worth.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Asset</TableHead>
                  <TableHead>Quantity</TableHead>
                  <TableHead className="text-right">Cost Basis</TableHead>
                  <TableHead className="text-right">Current Worth ({baseCurrency})</TableHead>
                  <TableHead className="text-right">Gain / Loss</TableHead>
                  {canManage ? <TableHead className="text-right">Actions</TableHead> : null}
                </TableRow>
              </TableHeader>
              <TableBody>
                {assets.map((item) => {
                  const diff = item.purchaseInBase > 0 ? item.worthInBase - item.purchaseInBase : 0;
                  return (
                    <TableRow key={item.id}>
                      <TableCell>
                        <div className="flex items-center gap-2">
                          <span className="font-medium">{item.name}</span>
                          <Badge variant="outline" className="text-[10px]">
                            {item.asset_code}
                          </Badge>
                          {item.use_live_price && item.liveUnitPriceInBase ? (
                            <Badge variant="info" className="text-[10px]">Live</Badge>
                          ) : null}
                        </div>
                        {item.notes ? (
                          <p className="text-xs text-muted-foreground truncate max-w-xs">{item.notes}</p>
                        ) : null}
                      </TableCell>
                      <TableCell className="tabular-nums text-sm">
                        {item.quantity} {item.unit}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-xs text-muted-foreground">
                        {item.purchase_price_total > 0
                          ? formatMoney(item.purchase_price_total, item.valuation_currency)
                          : "—"}
                      </TableCell>
                      <TableCell className="text-right tabular-nums font-semibold">
                        {formatMoney(item.worthInBase, baseCurrency)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums text-xs">
                        {item.purchaseInBase > 0 ? (
                          <span className={diff >= 0 ? "text-success font-medium" : "text-destructive font-medium"}>
                            {diff >= 0 ? "+" : ""}
                            {formatMoney(diff, baseCurrency)}
                          </span>
                        ) : (
                          "—"
                        )}
                      </TableCell>
                      {canManage ? (
                        <TableCell className="text-right">
                          <div className="inline-flex items-center gap-1">
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8"
                              title="Edit asset"
                              onClick={() => openEdit(item)}
                            >
                              <Pencil className="h-3.5 w-3.5" />
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8"
                              title="Delete asset"
                              disabled={busy}
                              onClick={() => void handleDelete(item.id)}
                            >
                              <Trash2 className="h-3.5 w-3.5 text-destructive" />
                            </Button>
                          </div>
                        </TableCell>
                      ) : null}
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {/* Crypto & Foreign Currency Breakdown Cards */}
      {(!hideCrypto && cryptoHoldings.length > 0) || (!hideFx && fxHoldings.length > 0) ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {!hideCrypto && cryptoHoldings.length > 0 ? (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Crypto Valuation ({baseCurrency})</CardTitle>
                <CardDescription className="text-xs">
                  Quantities preserved separately · Estimated base value via live market price
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {cryptoHoldings.map((c) => (
                  <div
                    key={c.symbol}
                    className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-sm"
                  >
                    <div>
                      <p className="font-semibold">{c.symbol}</p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {c.quantity} {c.symbol}
                      </p>
                    </div>
                    <div className="text-right tabular-nums">
                      <p className="font-semibold">{formatMoney(c.worthInBase, baseCurrency)}</p>
                      {c.unitPriceInBase ? (
                        <p className="text-[11px] text-muted-foreground">
                          ≈ {formatMoney(c.unitPriceInBase, baseCurrency)} / {c.symbol}
                        </p>
                      ) : null}
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : null}

          {!hideFx && fxHoldings.length > 0 ? (
            <Card>
              <CardHeader className="pb-2">
                <CardTitle className="text-base">Foreign Currency Worth ({baseCurrency})</CardTitle>
                <CardDescription className="text-xs">
                  Original foreign balances converted at live FX rates
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-2">
                {fxHoldings.map((f) => (
                  <div
                    key={f.symbol}
                    className="flex items-center justify-between rounded-lg border border-border px-3 py-2 text-sm"
                  >
                    <div>
                      <p className="font-semibold">{f.symbol}</p>
                      <p className="text-xs text-muted-foreground tabular-nums">
                        {formatMoney(f.quantity, f.symbol)}
                      </p>
                    </div>
                    <div className="text-right tabular-nums">
                      <p className="font-semibold">{formatMoney(f.worthInBase, baseCurrency)}</p>
                      {f.unitPriceInBase ? (
                        <p className="text-[11px] text-muted-foreground">
                          1 {f.symbol} ≈ {f.unitPriceInBase.toFixed(2)} {baseCurrency}
                        </p>
                      ) : null}
                    </div>
                  </div>
                ))}
              </CardContent>
            </Card>
          ) : null}
        </div>
      ) : null}

      {/* Add / Edit Asset Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit Asset" : "Add Asset"}</DialogTitle>
            <DialogDescription>
              Track Gold, Silver, Land, Real Estate, Stocks, or any other household asset.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleSave} className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Asset Type</Label>
                <Select
                  value={assetCode}
                  onValueChange={(code) => {
                    const meta = getAssetMeta(code);
                    setAssetCode(code);
                    if (!editing) {
                      setName(meta.name);
                      setUnit(meta.defaultUnit);
                    }
                    setUseLive(meta.supportsLivePrice);
                  }}
                >
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {selectableCodes.map((code) => (
                      <SelectItem key={code} value={code}>
                        {getAssetMeta(code).name} ({code})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Valuation currency</Label>
                <Select value={valCurrency} onValueChange={setValCurrency}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {FIAT_CURRENCY_CODES.map((c) => (
                      <SelectItem key={c} value={c}>{c}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1.5">
              <Label>Asset name</Label>
              <Input required value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. 24K Gold Bars / Kigamboni Plot" />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Quantity</Label>
                <Input type="number" step="any" min="0" required value={quantity} onChange={(e) => setQuantity(e.target.value)} />
              </div>
              <div className="space-y-1.5">
                <Label>Unit</Label>
                <Input value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="grams / acres / units" />
              </div>
            </div>

            {getAssetMeta(assetCode).supportsLivePrice ? (
              <div className="flex items-center justify-between rounded-lg border border-border p-3">
                <div>
                  <p className="text-xs font-semibold">Use live market spot price</p>
                  <p className="text-[11px] text-muted-foreground">Auto-calculates worth per gram in {baseCurrency}.</p>
                </div>
                <Switch checked={useLive} onCheckedChange={setUseLive} />
              </div>
            ) : null}

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Purchase total ({valCurrency})</Label>
                <Input type="number" step="any" min="0" value={purchaseTotal} onChange={(e) => setPurchaseTotal(e.target.value)} />
              </div>
              {!(useLive && getAssetMeta(assetCode).supportsLivePrice) ? (
                <div className="space-y-1.5">
                  <Label>Current price / {unit}</Label>
                  <Input type="number" step="any" min="0" value={unitPrice} onChange={(e) => setUnitPrice(e.target.value)} />
                </div>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <Label>Notes (optional)</Label>
              <Input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Location, serial #, broker..." />
            </div>

            <DialogFooter>
              <Button type="submit" disabled={busy}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {editing ? "Save Changes" : "Add Asset"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
