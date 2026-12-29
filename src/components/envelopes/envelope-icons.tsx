"use client";

import { useMemo, useState } from "react";
import {
  Wallet,
  ShoppingBasket,
  ShoppingCart,
  Utensils,
  Coffee,
  Apple,
  Flame,
  Wine,
  Car,
  Bus,
  Fuel,
  Plane,
  Bike,
  Train,
  Zap,
  Droplets,
  Wifi,
  Phone,
  Smartphone,
  Tv,
  Home,
  Building2,
  KeyRound,
  Sofa,
  Lamp,
  Trash2,
  Wrench,
  Hammer,
  GraduationCap,
  BookOpen,
  Baby,
  Users,
  Heart,
  PawPrint,
  HeartPulse,
  Stethoscope,
  Pill,
  Dumbbell,
  Shield,
  ShieldCheck,
  ShoppingBag,
  Shirt,
  Watch,
  Gift,
  Sparkles,
  Music,
  Film,
  Gamepad2,
  Camera,
  CalendarClock,
  Landmark,
  CreditCard,
  Banknote,
  Coins,
  PiggyBank,
  TrendingUp,
  TrendingDown,
  Briefcase,
  Laptop,
  Receipt,
  FileText,
  DollarSign,
  Award,
  Globe,
  Sun,
  Umbrella,
  HeartHandshake,
  Search,
  WashingMachine,
  Sprout,
  Cctv,
  SunMedium,
  HandHelping,
  Snowflake,
  CookingPot,
  ParkingCircle,
  CarFront,
  Repeat,
  Gem,
  MapPin,
  Package,
  type LucideIcon,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { useHouseholdRegion } from "@/components/layout/region-context";
import {
  CATALOG_ICONS,
  getVisibleCatalogIcons,
  getVisibleIconCategories,
  type BrandBadgeSpec,
  type CustomSvgKind,
  type ExtendedIconCategory,
} from "@/lib/icons/catalog";

export type IconCategory = ExtendedIconCategory;

export interface AppIconDef {
  key: string;
  label: string;
  category: Exclude<IconCategory, "all">;
  icon: LucideIcon;
  keywords?: string;
}

export const ICON_CATEGORIES: Array<{ key: IconCategory; label: string }> = [
  { key: "all", label: "All" },
  { key: "home", label: "Home" },
  { key: "food", label: "Food" },
  { key: "transport", label: "Transport" },
  { key: "family", label: "Family" },
  { key: "health", label: "Health" },
  { key: "finance", label: "Finance" },
  { key: "platforms", label: "Platforms" },
  { key: "local_banks", label: "Local Banks" },
  { key: "mobile_money", label: "Mobile Money" },
  { key: "crypto", label: "Crypto" },
  { key: "faith", label: "Faith & Giving" },
  { key: "lifestyle", label: "Lifestyle" },
];

/**
 * Core + extended household Lucide icons (all 68 legacy keys preserved + 16 new household icons).
 */
export const ENVELOPE_ICONS: readonly AppIconDef[] = [
  // Finance & Income
  { key: "wallet", label: "Wallet", category: "finance", icon: Wallet, keywords: "cash purse pocket" },
  { key: "bank", label: "Bank", category: "finance", icon: Landmark, keywords: "account checking savings" },
  { key: "card", label: "Card", category: "finance", icon: CreditCard, keywords: "debit visa topup credit" },
  { key: "banknote", label: "Cash / Salary", category: "finance", icon: Banknote, keywords: "salary wage money" },
  { key: "coins", label: "Coins / Pool", category: "finance", icon: Coins, keywords: "change pool allocation" },
  { key: "piggy_bank", label: "Savings", category: "finance", icon: PiggyBank, keywords: "goal emergency reserve" },
  { key: "trending_up", label: "Income / Growth", category: "finance", icon: TrendingUp, keywords: "profit side bonus" },
  { key: "trending_down", label: "Expense / Outflow", category: "finance", icon: TrendingDown, keywords: "spending cost" },
  { key: "briefcase", label: "Work / Business", category: "finance", icon: Briefcase, keywords: "salary office gig side" },
  { key: "laptop", label: "Freelance / Tech", category: "finance", icon: Laptop, keywords: "consulting software remote" },
  { key: "receipt", label: "Receipt / Bill", category: "finance", icon: Receipt, keywords: "invoice expense tax" },
  { key: "document", label: "Fees / Docs", category: "finance", icon: FileText, keywords: "legal tax paper" },
  { key: "dollar", label: "Currency / FX", category: "finance", icon: DollarSign, keywords: "usd eur fx" },
  { key: "insurance", label: "Insurance", category: "finance", icon: Shield, keywords: "cover policy protection" },
  { key: "security", label: "Emergency Fund", category: "finance", icon: ShieldCheck, keywords: "safety reserve" },
  { key: "award", label: "Bonus / Reward", category: "finance", icon: Award, keywords: "prize incentive" },
  { key: "schedule", label: "Membership / Bill", category: "finance", icon: CalendarClock, keywords: "subscription annual monthly" },
  { key: "subscriptions", label: "Subscriptions / SaaS", category: "finance", icon: Repeat, keywords: "recurring app netflix software" },
  { key: "gold_asset", label: "Gold / Bullion", category: "finance", icon: Gem, keywords: "gold silver jewelry asset reserve" },
  { key: "land_property", label: "Land / Real Estate", category: "finance", icon: MapPin, keywords: "plot land house deed property" },

  // Home & Utilities
  { key: "rent", label: "Home / Rent", category: "home", icon: Home, keywords: "house mortgage landlord" },
  { key: "building", label: "Apartment / Office", category: "home", icon: Building2, keywords: "property commercial" },
  { key: "key", label: "Keys / Lease", category: "home", icon: KeyRound, keywords: "deposit rent" },
  { key: "electricity", label: "Electricity / Power", category: "home", icon: Zap, keywords: "luku power tanesco energy" },
  { key: "solar", label: "Solar / Inverter", category: "home", icon: SunMedium, keywords: "solar battery backup power" },
  { key: "water", label: "Water Utility", category: "home", icon: Droplets, keywords: "maji dawasa plumbing bill" },
  { key: "plumbing", label: "Plumbing / Pipes", category: "home", icon: Wrench, keywords: "leak plumber tank water" },
  { key: "wifi", label: "WiFi / Internet", category: "home", icon: Wifi, keywords: "fiber broadband data" },
  { key: "phone", label: "Landline / Call", category: "home", icon: Phone, keywords: "telecom airtime" },
  { key: "mobile", label: "Mobile / Airtime", category: "home", icon: Smartphone, keywords: "mpesa tigopesa airtel data" },
  { key: "tv", label: "TV / Streaming", category: "home", icon: Tv, keywords: "dstv netflix cable" },
  { key: "cooking_gas", label: "Cooking Gas", category: "home", icon: Flame, keywords: "lpg stove kitchen" },
  { key: "kitchen", label: "Kitchen / Cookware", category: "home", icon: CookingPot, keywords: "utensils pots pans stove" },
  { key: "laundry", label: "Laundry / Washing", category: "home", icon: WashingMachine, keywords: "wash detergent dryclean" },
  { key: "garden", label: "Garden / Yard", category: "home", icon: Sprout, keywords: "lawn plants compound outdoor" },
  { key: "cctv", label: "Security / Guard", category: "home", icon: Cctv, keywords: "askari alarm fence camera" },
  { key: "ac_heating", label: "AC / Heating", category: "home", icon: Snowflake, keywords: "cooling hvac fan climate" },
  { key: "waste", label: "Waste / Cleaning", category: "home", icon: Trash2, keywords: "maji taka garbage sanitation" },
  { key: "furniture", label: "Furniture", category: "home", icon: Sofa, keywords: "decor living room" },
  { key: "lighting", label: "Appliances", category: "home", icon: Lamp, keywords: "bulb electronics" },
  { key: "maintenance", label: "Maintenance", category: "home", icon: Wrench, keywords: "repair service fix" },
  { key: "renovation", label: "Renovation", category: "home", icon: Hammer, keywords: "build hardware paint" },
  { key: "storage", label: "Storage / Moving", category: "home", icon: Package, keywords: "boxes delivery relocation" },

  // Food & Dining
  { key: "groceries", label: "Groceries", category: "food", icon: ShoppingBasket, keywords: "market food pantry" },
  { key: "cart", label: "Supermarket", category: "food", icon: ShoppingCart, keywords: "shoppers hypermarket" },
  { key: "dining", label: "Dining Out", category: "food", icon: Utensils, keywords: "restaurant meal lunch dinner" },
  { key: "coffee", label: "Coffee / Cafe", category: "food", icon: Coffee, keywords: "tea snack bakery" },
  { key: "produce", label: "Fruits & Veggies", category: "food", icon: Apple, keywords: "fresh market organic" },
  { key: "drinks", label: "Drinks / Treats", category: "food", icon: Wine, keywords: "juice beverage hosting" },

  // Transport & Travel
  { key: "transport", label: "Car / Transport", category: "transport", icon: Car, keywords: "uber bolt taxi commute" },
  { key: "fuel", label: "Fuel / Petrol", category: "transport", icon: Fuel, keywords: "gas diesel station" },
  { key: "parking", label: "Parking / Tolls", category: "transport", icon: ParkingCircle, keywords: "toll garage ticket" },
  { key: "car_wash", label: "Car Wash / Service", category: "transport", icon: CarFront, keywords: "wash detail tires oil" },
  { key: "bus", label: "Bus / Public", category: "transport", icon: Bus, keywords: "daladala transit" },
  { key: "school_bus", label: "School Bus", category: "transport", icon: Bus, keywords: "kids shuttle school transport" },
  { key: "flight", label: "Flights / Travel", category: "transport", icon: Plane, keywords: "holiday ticket airport" },
  { key: "bike", label: "Boda / Bike", category: "transport", icon: Bike, keywords: "motorcycle bicycle" },
  { key: "train", label: "Rail / Commute", category: "transport", icon: Train, keywords: "sgr metro ticket" },
  { key: "globe", label: "International", category: "transport", icon: Globe, keywords: "visa abroad trip" },

  // Family, Education & Giving
  { key: "education", label: "School / Fees", category: "family", icon: GraduationCap, keywords: "tuition university exam" },
  { key: "books", label: "Books / Supplies", category: "family", icon: BookOpen, keywords: "madressa stationery uniform" },
  { key: "baby", label: "Baby / Kids", category: "family", icon: Baby, keywords: "diapers childcare nursery" },
  { key: "helper", label: "Helper / Nanny", category: "family", icon: HandHelping, keywords: "househelp maid caretaker salary" },
  { key: "family", label: "Household / Family", category: "family", icon: Users, keywords: "parents relatives support" },
  { key: "charity", label: "Charity / Giving", category: "family", icon: HeartHandshake, keywords: "donation sadaka tithe tzedakah" },
  { key: "love", label: "Care / Support", category: "family", icon: Heart, keywords: "anniversary spouse" },
  { key: "pets", label: "Pets", category: "family", icon: PawPrint, keywords: "vet dog cat food" },

  // Health & Wellness
  { key: "health", label: "Health", category: "health", icon: HeartPulse, keywords: "medical clinic wellness" },
  { key: "doctor", label: "Doctor / Hospital", category: "health", icon: Stethoscope, keywords: "checkup consultation" },
  { key: "pharmacy", label: "Pharmacy / Meds", category: "health", icon: Pill, keywords: "medicine prescriptions" },
  { key: "fitness", label: "Gym / Fitness", category: "health", icon: Dumbbell, keywords: "sport workout" },

  // Lifestyle & Shopping
  { key: "shopping", label: "Shopping", category: "lifestyle", icon: ShoppingBag, keywords: "retail mall goods" },
  { key: "clothing", label: "Clothing / Shoes", category: "lifestyle", icon: Shirt, keywords: "fashion apparel laundry" },
  { key: "accessories", label: "Accessories", category: "lifestyle", icon: Watch, keywords: "jewelry watch" },
  { key: "gift", label: "Gifts / Events", category: "lifestyle", icon: Gift, keywords: "birthday wedding eid" },
  { key: "wedding", label: "Wedding / Celebration", category: "lifestyle", icon: Sparkles, keywords: "party event nikah ceremony" },
  { key: "fun", label: "Flexible / Fun", category: "lifestyle", icon: Sparkles, keywords: "misc leisure treat" },
  { key: "music", label: "Music / Events", category: "lifestyle", icon: Music, keywords: "concert spotify" },
  { key: "movies", label: "Movies / Cinema", category: "lifestyle", icon: Film, keywords: "entertainment show" },
  { key: "gaming", label: "Gaming / Hobbies", category: "lifestyle", icon: Gamepad2, keywords: "hobby toy" },
  { key: "camera", label: "Photos / Media", category: "lifestyle", icon: Camera, keywords: "video memory" },
  { key: "holiday", label: "Holiday / Beach", category: "lifestyle", icon: Sun, keywords: "vacation summer" },
  { key: "rainy_day", label: "Rainy Day", category: "lifestyle", icon: Umbrella, keywords: "backup buffer" },
];

export const APP_ICONS = ENVELOPE_ICONS;

export const ENVELOPE_COLORS = [
  "#0f766e",
  "#059669",
  "#16a34a",
  "#0284c7",
  "#2563eb",
  "#4f46e5",
  "#7c3aed",
  "#9333ea",
  "#db2777",
  "#e11d48",
  "#dc2626",
  "#ea580c",
  "#d97706",
  "#ca8a04",
  "#78350f",
  "#475569",
];

function CustomVectorGlyph({ kind, className }: { kind: CustomSvgKind; className: string }) {
  switch (kind) {
    // Muslim
    case "mosque":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
          <path d="M12 3c2 2 5 4.2 5 8H7c0-3.8 3-6 5-8Z" />
          <path d="M5 20V11h14v9" />
          <path d="M3 20h18" />
          <path d="M10 20v-4a2 2 0 1 1 4 0v4" />
          <path d="M12 2v1" />
        </svg>
      );
    case "crescent":
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
          <path d="M15.5 18.2A7 7 0 0 1 10.7 5.1a7.6 7.6 0 1 0 7.9 11.4 6.9 6.9 0 0 1-3.1 1.7Z" />
          <path d="M17.5 6.5l.6 1.5 1.6.1-1.2 1 .4 1.6-1.4-.9-1.4.9.4-1.6-1.2-1 1.6-.1.6-1.5Z" />
        </svg>
      );
    case "zakat":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
          <circle cx="12" cy="7" r="3" />
          <path d="M4 17l3-3h5a2 2 0 0 1 0 4H9" />
          <path d="M12 18l5-2a2 2 0 0 1 2 2l-7 3-6-2v-3" />
        </svg>
      );
    case "quran":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
          <path d="M4 5l8 5 8-5" />
          <path d="M5 19l7-6 7 6" />
          <path d="M12 10v4" />
        </svg>
      );
    case "hajj":
      return (
        <svg viewBox="0 0 24 24" fill="currentColor" className={className}>
          <path d="M12 3L4 7.5v9L12 21l8-4.5v-9L12 3Zm0 2.1l5.9 3.3L12 11.7 6.1 8.4 12 5.1Zm-6 5.2l5 2.8v5.5l-5-2.8v-5.5Zm7 8.3v-5.5l5-2.8v5.5l-5 2.8Z" />
        </svg>
      );
    case "qurbani":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
          <circle cx="12" cy="12" r="7" />
          <path d="M9 10a2 2 0 1 1 3-1.7A2 2 0 1 1 15 10" />
          <path d="M9.5 14.5h5" />
        </svg>
      );

    // Christian
    case "cross":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" className={className}>
          <path d="M12 3v18" />
          <path d="M6.5 9h11" />
        </svg>
      );
    case "church":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
          <path d="M12 3v4M10 5h4" />
          <path d="M7 11l5-4 5 4v9H7v-9Z" />
          <path d="M4 20h16" />
          <path d="M10.5 20v-4a1.5 1.5 0 0 1 3 0v4" />
        </svg>
      );
    case "tithe":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
          <path d="M12 3v7M10 5h4" />
          <rect x="4" y="10" width="16" height="10" rx="2" />
          <path d="M9 15h6" />
        </svg>
      );
    case "bible":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
          <path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 0-3 0V4Z" />
          <path d="M12 8v6M10 10h4" />
        </svg>
      );
    case "christmas":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
          <path d="M12 3l-5 7h3l-4 7h12l-4-7h3l-5-7Z" />
          <path d="M12 17v4" />
        </svg>
      );

    // Jewish
    case "star_david":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" className={className}>
          <polygon points="12,3 20,17 4,17" />
          <polygon points="12,21 20,7 4,7" />
        </svg>
      );
    case "menorah":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className={className}>
          <path d="M12 4v16M8 20h8" />
          <path d="M5 6v2a7 7 0 0 0 14 0V6" />
          <path d="M8.5 6v2a3.5 3.5 0 0 0 7 0V6" />
        </svg>
      );
    case "synagogue":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" className={className}>
          <path d="M4 20V10l8-6 8 6v10H4Z" />
          <polygon points="12,9.5 14.5,14 9.5,14" />
          <polygon points="12,15.5 14.5,11 9.5,11" />
        </svg>
      );
    case "torah":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
          <rect x="4" y="4" width="3" height="16" rx="1" />
          <rect x="17" y="4" width="3" height="16" rx="1" />
          <path d="M7 7h10M7 17h10M9.5 10.5h5M9.5 13.5h5" />
        </svg>
      );
    case "shabbat":
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>
          <path d="M8 10v10M6 20h4" />
          <path d="M16 10v10M14 20h4" />
          <path d="M8 7c-.8-1 .8-2.5 0-3.5M16 7c-.8-1 .8-2.5 0-3.5" />
        </svg>
      );

    // Crypto
    case "btc":
      return (
        <span
          className={`inline-flex items-center justify-center rounded-full font-bold leading-none select-none ${className}`}
          style={{ backgroundColor: "#F7931A", color: "#FFFFFF", fontSize: "0.7em" }}
        >
          ₿
        </span>
      );
    case "eth":
      return (
        <span
          className={`inline-flex items-center justify-center rounded-full font-bold leading-none select-none ${className}`}
          style={{ backgroundColor: "#627EEA", color: "#FFFFFF", fontSize: "0.7em" }}
        >
          Ξ
        </span>
      );
    case "usdt":
      return (
        <span
          className={`inline-flex items-center justify-center rounded-full font-bold leading-none select-none ${className}`}
          style={{ backgroundColor: "#26A17B", color: "#FFFFFF", fontSize: "0.7em" }}
        >
          ₮
        </span>
      );
    case "sol":
      return (
        <span
          className={`inline-flex items-center justify-center rounded-full font-bold leading-none select-none ${className}`}
          style={{ backgroundColor: "#9945FF", color: "#14F195", fontSize: "0.52em" }}
        >
          ◎
        </span>
      );
  }
}

function BrandBadgeGlyph({ badge, className }: { badge: BrandBadgeSpec; className: string }) {
  const fontSize = badge.abbr.length >= 3 ? "0.42em" : badge.abbr.length === 2 ? "0.52em" : "0.66em";
  return (
    <span
      className={`inline-flex items-center justify-center rounded-md font-extrabold tracking-tight leading-none select-none shrink-0 ${className}`}
      style={{
        backgroundColor: badge.bg,
        color: badge.fg ?? "#FFFFFF",
        fontSize,
        minWidth: "1.15em",
        minHeight: "1.15em",
      }}
    >
      {badge.abbr}
    </span>
  );
}

const CATALOG_BY_KEY = new Map(CATALOG_ICONS.map((c) => [c.key, c]));
const LUCIDE_BY_KEY = new Map(ENVELOPE_ICONS.map((i) => [i.key, i]));

export function EnvelopeIcon({
  name,
  className = "h-4 w-4",
}: {
  name?: string | null;
  className?: string;
}) {
  if (name) {
    const catMatch = CATALOG_BY_KEY.get(name);
    if (catMatch) {
      if (catMatch.svg) {
        return <CustomVectorGlyph kind={catMatch.svg} className={className} />;
      }
      if (catMatch.badge) {
        return <BrandBadgeGlyph badge={catMatch.badge} className={className} />;
      }
    }
    const lucideMatch = LUCIDE_BY_KEY.get(name);
    if (lucideMatch) {
      const Icon = lucideMatch.icon;
      return <Icon className={className} />;
    }
  }
  return <Wallet className={className} />;
}

export const AppIcon = EnvelopeIcon;

function getIconLabel(key: string): string {
  return CATALOG_BY_KEY.get(key)?.label ?? LUCIDE_BY_KEY.get(key)?.label ?? "Wallet";
}

interface IconPickerProps {
  value: string;
  onChange: (key: string) => void;
  accentColor?: string;
  defaultCategory?: IconCategory;
  countryCode?: string;
  hideCrypto?: boolean;
}

export function IconPicker({
  value,
  onChange,
  accentColor,
  defaultCategory = "all",
  countryCode,
  hideCrypto,
}: IconPickerProps) {
  const region = useHouseholdRegion();
  const effectiveCountry = (countryCode ?? region.countryCode ?? "TZ").toUpperCase();
  const effectiveHideCrypto = hideCrypto ?? region.hideCrypto;

  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<IconCategory>(defaultCategory);

  const visibleCategories = useMemo(
    () =>
      getVisibleIconCategories(effectiveCountry, {
        hideCrypto: effectiveHideCrypto,
      }),
    [effectiveCountry, effectiveHideCrypto]
  );

  const regionalCatalogIcons = useMemo(
    () =>
      getVisibleCatalogIcons(effectiveCountry, {
        hideCrypto: effectiveHideCrypto,
      }),
    [effectiveCountry, effectiveHideCrypto]
  );

  // If the current category got hidden by region/settings, fall back to "all"
  const activeCategory: IconCategory = visibleCategories.some((c) => c.key === category)
    ? category
    : "all";

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const combined: Array<{ key: string; label: string; category: string; keywords: string }> = [
      ...ENVELOPE_ICONS.map((i) => ({
        key: i.key,
        label: i.label,
        category: i.category,
        keywords: i.keywords ?? "",
      })),
      ...regionalCatalogIcons.map((c) => ({
        key: c.key,
        label: c.label,
        category: c.category,
        keywords: c.keywords ?? "",
      })),
    ];

    return combined.filter((item) => {
      if (activeCategory !== "all" && item.category !== activeCategory) return false;
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q) ||
        item.key.toLowerCase().includes(q) ||
        item.keywords.toLowerCase().includes(q)
      );
    });
  }, [search, activeCategory, regionalCatalogIcons]);

  const selectedLabel = getIconLabel(value);

  return (
    <div className="space-y-2 rounded-lg border border-border bg-secondary/20 p-2.5">
      <div className="flex items-center gap-2">
        <div
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-white shadow-xs"
          style={{ backgroundColor: accentColor || "var(--primary, #0f766e)" }}
          title={selectedLabel}
        >
          <EnvelopeIcon name={value} className="h-4.5 w-4.5" />
        </div>
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search icons (stripe, mosque, church, chase, m-pesa...)"
            className="h-8 pl-8 text-xs"
          />
        </div>
      </div>

      <div className="flex flex-wrap gap-1">
        {visibleCategories.map((cat) => (
          <button
            key={cat.key}
            type="button"
            onClick={() => setCategory(cat.key)}
            className={`rounded-full px-2 py-0.5 text-[10px] font-medium transition-colors cursor-pointer ${
              activeCategory === cat.key
                ? "bg-primary text-primary-foreground"
                : "bg-background text-muted-foreground border border-border hover:bg-secondary"
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      <div className="grid max-h-48 grid-cols-7 sm:grid-cols-9 gap-1 overflow-y-auto pr-0.5">
        {filtered.length === 0 ? (
          <p className="col-span-full py-3 text-center text-xs text-muted-foreground">
            No icons match &ldquo;{search}&rdquo;
          </p>
        ) : (
          filtered.map((item) => {
            const active = value === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => onChange(item.key)}
                title={item.label}
                aria-label={item.label}
                className={`flex h-9 w-full items-center justify-center rounded-md border transition-colors cursor-pointer ${
                  active
                    ? "border-primary bg-primary/15 text-foreground ring-1 ring-primary shadow-xs"
                    : "border-transparent bg-background/80 text-muted-foreground hover:border-border hover:text-foreground hover:bg-secondary"
                }`}
              >
                <EnvelopeIcon name={item.key} className="h-5 w-5" />
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
