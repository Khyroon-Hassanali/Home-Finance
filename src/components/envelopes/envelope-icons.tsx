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
  type LucideIcon,
} from "lucide-react";
import { Input } from "@/components/ui/input";

export type IconCategory =
  | "all"
  | "home"
  | "food"
  | "transport"
  | "family"
  | "health"
  | "finance"
  | "lifestyle";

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
  { key: "lifestyle", label: "Lifestyle" },
];

/**
 * Curated 68-icon library used across Envelopes, Accounts, Expenses, Income, and Savings.
 * All original 13 legacy keys are preserved for full backward compatibility.
 */
export const ENVELOPE_ICONS: readonly AppIconDef[] = [
  // Finance & Income (legacy: wallet, insurance, schedule)
  { key: "wallet", label: "Wallet", category: "finance", icon: Wallet, keywords: "cash purse pocket" },
  { key: "bank", label: "Bank", category: "finance", icon: Landmark, keywords: "dtb crdb nmb account" },
  { key: "card", label: "Card", category: "finance", icon: CreditCard, keywords: "debit visa topup" },
  { key: "banknote", label: "Cash / Salary", category: "finance", icon: Banknote, keywords: "salary wage money" },
  { key: "coins", label: "Coins / Pool", category: "finance", icon: Coins, keywords: "change pool allocation" },
  { key: "piggy_bank", label: "Savings", category: "finance", icon: PiggyBank, keywords: "goal emergency reserve" },
  { key: "trending_up", label: "Income / Growth", category: "finance", icon: TrendingUp, keywords: "profit side bonus" },
  { key: "trending_down", label: "Expense / Outflow", category: "finance", icon: TrendingDown, keywords: "spending cost" },
  { key: "briefcase", label: "Work / Business", category: "finance", icon: Briefcase, keywords: "salary office gig" },
  { key: "laptop", label: "Freelance / Tech", category: "finance", icon: Laptop, keywords: "consulting software remote" },
  { key: "receipt", label: "Receipt / Bill", category: "finance", icon: Receipt, keywords: "invoice expense tax" },
  { key: "document", label: "Fees / Docs", category: "finance", icon: FileText, keywords: "legal tax paper" },
  { key: "dollar", label: "Currency / FX", category: "finance", icon: DollarSign, keywords: "usd eur fx" },
  { key: "insurance", label: "Insurance", category: "finance", icon: Shield, keywords: "cover policy protection" },
  { key: "security", label: "Emergency Fund", category: "finance", icon: ShieldCheck, keywords: "safety reserve" },
  { key: "award", label: "Bonus / Reward", category: "finance", icon: Award, keywords: "prize incentive" },
  { key: "schedule", label: "Membership / Bill", category: "finance", icon: CalendarClock, keywords: "subscription annual monthly" },

  // Home & Utilities (legacy: rent, electricity, water, maintenance)
  { key: "rent", label: "Home / Rent", category: "home", icon: Home, keywords: "house mortgage landlord" },
  { key: "building", label: "Apartment / Office", category: "home", icon: Building2, keywords: "property commercial" },
  { key: "key", label: "Keys / Lease", category: "home", icon: KeyRound, keywords: "deposit rent" },
  { key: "electricity", label: "Electricity / Luku", category: "home", icon: Zap, keywords: "power tanesco energy" },
  { key: "water", label: "Water / Dawasa", category: "home", icon: Droplets, keywords: "maji utility bill" },
  { key: "wifi", label: "WiFi / Internet", category: "home", icon: Wifi, keywords: "fiber broadband data" },
  { key: "phone", label: "Landline / Call", category: "home", icon: Phone, keywords: "telecom airtime" },
  { key: "mobile", label: "Mobile / Airtime", category: "home", icon: Smartphone, keywords: "mpesa tigopesa airtel data" },
  { key: "tv", label: "TV / Streaming", category: "home", icon: Tv, keywords: "dstv netflix cable" },
  { key: "cooking_gas", label: "Cooking Gas", category: "home", icon: Flame, keywords: "lpg stove kitchen" },
  { key: "waste", label: "Waste / Cleaning", category: "home", icon: Trash2, keywords: "maji taka garbage sanitation" },
  { key: "furniture", label: "Furniture", category: "home", icon: Sofa, keywords: "decor living room" },
  { key: "lighting", label: "Appliances", category: "home", icon: Lamp, keywords: "bulb electronics" },
  { key: "maintenance", label: "Maintenance", category: "home", icon: Wrench, keywords: "repair service fix" },
  { key: "renovation", label: "Renovation", category: "home", icon: Hammer, keywords: "build hardware paint" },

  // Food & Dining (legacy: groceries)
  { key: "groceries", label: "Groceries", category: "food", icon: ShoppingBasket, keywords: "market food pantry" },
  { key: "cart", label: "Supermarket", category: "food", icon: ShoppingCart, keywords: "shoppers hypermarket" },
  { key: "dining", label: "Dining Out", category: "food", icon: Utensils, keywords: "restaurant meal lunch dinner" },
  { key: "coffee", label: "Coffee / Cafe", category: "food", icon: Coffee, keywords: "tea snack bakery" },
  { key: "produce", label: "Fruits & Veggies", category: "food", icon: Apple, keywords: "fresh market organic" },
  { key: "drinks", label: "Drinks / Treats", category: "food", icon: Wine, keywords: "juice beverage hosting" },

  // Transport & Travel (legacy: transport)
  { key: "transport", label: "Car / Transport", category: "transport", icon: Car, keywords: "uber bolt taxi commute" },
  { key: "fuel", label: "Fuel / Petrol", category: "transport", icon: Fuel, keywords: "gas diesel station" },
  { key: "bus", label: "Bus / Public", category: "transport", icon: Bus, keywords: "daladala transit" },
  { key: "flight", label: "Flights / Travel", category: "transport", icon: Plane, keywords: "holiday ticket airport" },
  { key: "bike", label: "Boda / Bike", category: "transport", icon: Bike, keywords: "motorcycle bicycle" },
  { key: "train", label: "Rail / Commute", category: "transport", icon: Train, keywords: "sgr metro ticket" },
  { key: "globe", label: "International", category: "transport", icon: Globe, keywords: "visa abroad trip" },

  // Family, Education & Giving (legacy: education)
  { key: "education", label: "School / Fees", category: "family", icon: GraduationCap, keywords: "tuition university exam" },
  { key: "books", label: "Books / Supplies", category: "family", icon: BookOpen, keywords: "madressa stationery uniform" },
  { key: "baby", label: "Baby / Kids", category: "family", icon: Baby, keywords: "diapers childcare nursery" },
  { key: "family", label: "Household / Family", category: "family", icon: Users, keywords: "parents relatives support" },
  { key: "charity", label: "Charity / Zakat", category: "family", icon: HeartHandshake, keywords: "donation sadaka tithe giving" },
  { key: "love", label: "Care / Support", category: "family", icon: Heart, keywords: "anniversary spouse" },
  { key: "pets", label: "Pets", category: "family", icon: PawPrint, keywords: "vet dog cat food" },

  // Health & Wellness (legacy: health)
  { key: "health", label: "Health", category: "health", icon: HeartPulse, keywords: "medical clinic wellness" },
  { key: "doctor", label: "Doctor / Hospital", category: "health", icon: Stethoscope, keywords: "checkup consultation" },
  { key: "pharmacy", label: "Pharmacy / Meds", category: "health", icon: Pill, keywords: "medicine prescriptions" },
  { key: "fitness", label: "Gym / Fitness", category: "health", icon: Dumbbell, keywords: "sport workout" },

  // Lifestyle & Shopping (legacy: shopping, fun)
  { key: "shopping", label: "Shopping", category: "lifestyle", icon: ShoppingBag, keywords: "retail mall goods" },
  { key: "clothing", label: "Clothing / Shoes", category: "lifestyle", icon: Shirt, keywords: "fashion apparel laundry" },
  { key: "accessories", label: "Accessories", category: "lifestyle", icon: Watch, keywords: "jewelry watch" },
  { key: "gift", label: "Gifts / Events", category: "lifestyle", icon: Gift, keywords: "birthday wedding eid" },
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

export function EnvelopeIcon({
  name,
  className = "h-4 w-4",
}: {
  name?: string | null;
  className?: string;
}) {
  const match = name ? ENVELOPE_ICONS.find((i) => i.key === name) : undefined;
  const Icon = match?.icon ?? Wallet;
  return <Icon className={className} />;
}

export const AppIcon = EnvelopeIcon;

interface IconPickerProps {
  value: string;
  onChange: (key: string) => void;
  accentColor?: string;
  defaultCategory?: IconCategory;
}

export function IconPicker({
  value,
  onChange,
  accentColor,
  defaultCategory = "all",
}: IconPickerProps) {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<IconCategory>(defaultCategory);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return ENVELOPE_ICONS.filter((item) => {
      if (category !== "all" && item.category !== category) return false;
      if (!q) return true;
      return (
        item.label.toLowerCase().includes(q) ||
        item.key.toLowerCase().includes(q) ||
        (item.keywords ?? "").toLowerCase().includes(q)
      );
    });
  }, [search, category]);

  const selectedLabel = ENVELOPE_ICONS.find((i) => i.key === value)?.label ?? "Wallet";

  return (
    <div className="space-y-2 rounded-lg border border-border bg-secondary/20 p-2.5">
      <div className="flex items-center gap-2">
        <div
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-white shadow-xs"
          style={{ backgroundColor: accentColor || "var(--primary, #0f766e)" }}
          title={selectedLabel}
        >
          <EnvelopeIcon name={value} className="h-4 w-4" />
        </div>
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-2.5 top-2 h-3.5 w-3.5 text-muted-foreground" />
          <Input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search icons (rent, food, luku, car...)"
            className="h-8 pl-8 text-xs"
          />
        </div>
      </div>

      <div className="flex flex-wrap gap-1">
        {ICON_CATEGORIES.map((cat) => (
          <button
            key={cat.key}
            type="button"
            onClick={() => setCategory(cat.key)}
            className={`rounded-full px-2 py-0.5 text-[10px] font-medium transition-colors cursor-pointer ${
              category === cat.key
                ? "bg-primary text-primary-foreground"
                : "bg-background text-muted-foreground border border-border hover:bg-secondary"
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      <div className="grid max-h-40 grid-cols-8 sm:grid-cols-10 gap-1 overflow-y-auto pr-0.5">
        {filtered.length === 0 ? (
          <p className="col-span-full py-3 text-center text-xs text-muted-foreground">
            No icons match &ldquo;{search}&rdquo;
          </p>
        ) : (
          filtered.map((item) => {
            const Icon = item.icon;
            const active = value === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => onChange(item.key)}
                title={item.label}
                aria-label={item.label}
                className={`flex h-8 w-8 items-center justify-center rounded-md border transition-colors cursor-pointer ${
                  active
                    ? "border-primary bg-primary text-primary-foreground shadow-xs"
                    : "border-transparent bg-background/80 text-muted-foreground hover:border-border hover:text-foreground hover:bg-secondary"
                }`}
              >
                <Icon className="h-4 w-4" />
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}
