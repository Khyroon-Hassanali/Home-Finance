export interface AssetCatalogItem {
  code: string;
  name: string;
  defaultUnit: string;
  category: "precious_metal" | "property" | "investment" | "physical" | "other";
  supportsLivePrice: boolean;
}

export const ASSET_CATALOG: readonly AssetCatalogItem[] = [
  { code: "GOLD", name: "Gold", defaultUnit: "grams", category: "precious_metal", supportsLivePrice: true },
  { code: "SILVER", name: "Silver", defaultUnit: "grams", category: "precious_metal", supportsLivePrice: true },
  { code: "PLATINUM", name: "Platinum", defaultUnit: "grams", category: "precious_metal", supportsLivePrice: true },
  { code: "LAND", name: "Land / Plots", defaultUnit: "acres", category: "property", supportsLivePrice: false },
  { code: "REAL_ESTATE", name: "Real Estate", defaultUnit: "units", category: "property", supportsLivePrice: false },
  { code: "STOCKS", name: "Stocks & ETFs", defaultUnit: "shares", category: "investment", supportsLivePrice: false },
  { code: "BONDS", name: "Bonds & Treasury", defaultUnit: "units", category: "investment", supportsLivePrice: false },
  { code: "MUTUAL_FUNDS", name: "Mutual Funds / UTT", defaultUnit: "units", category: "investment", supportsLivePrice: false },
  { code: "VEHICLE", name: "Vehicles", defaultUnit: "units", category: "physical", supportsLivePrice: false },
  { code: "LIVESTOCK", name: "Livestock / Farm", defaultUnit: "head", category: "physical", supportsLivePrice: false },
  { code: "BUSINESS", name: "Business Equity", defaultUnit: "shares", category: "investment", supportsLivePrice: false },
  { code: "JEWELRY", name: "Jewelry & Collectibles", defaultUnit: "pieces", category: "physical", supportsLivePrice: false },
];

export const DEFAULT_DECLARED_ASSETS = ["GOLD", "SILVER", "LAND", "REAL_ESTATE"];

export function getAssetMeta(code: string): AssetCatalogItem {
  const upper = code.trim().toUpperCase();
  return (
    ASSET_CATALOG.find((a) => a.code === upper) ?? {
      code: upper,
      name: upper.replace(/_/g, " "),
      defaultUnit: "units",
      category: "other",
      supportsLivePrice: false,
    }
  );
}

export interface HouseholdAssetRecord {
  id: string;
  household_id: string;
  asset_code: string;
  name: string;
  quantity: number;
  unit: string;
  purchase_price_total: number;
  current_unit_price: number;
  valuation_currency: string;
  use_live_price: boolean;
  notes: string | null;
  acquired_at: string | null;
}
