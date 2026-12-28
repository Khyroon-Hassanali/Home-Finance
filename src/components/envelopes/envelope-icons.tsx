"use client";

import {
  Wallet,
  ShoppingBasket,
  Car,
  Zap,
  Droplets,
  Home,
  GraduationCap,
  Shield,
  HeartPulse,
  ShoppingBag,
  Sparkles,
  Wrench,
  CalendarClock,
} from "lucide-react";

export const ENVELOPE_ICONS = [
  { key: "wallet", label: "Wallet", icon: Wallet },
  { key: "groceries", label: "Groceries", icon: ShoppingBasket },
  { key: "transport", label: "Transport", icon: Car },
  { key: "electricity", label: "Electricity", icon: Zap },
  { key: "water", label: "Water", icon: Droplets },
  { key: "rent", label: "Home / Rent", icon: Home },
  { key: "education", label: "School / Fees", icon: GraduationCap },
  { key: "insurance", label: "Insurance", icon: Shield },
  { key: "health", label: "Health", icon: HeartPulse },
  { key: "shopping", label: "Shopping", icon: ShoppingBag },
  { key: "maintenance", label: "Maintenance", icon: Wrench },
  { key: "schedule", label: "Membership", icon: CalendarClock },
  { key: "fun", label: "Flexible", icon: Sparkles },
] as const;

export const ENVELOPE_COLORS = [
  "#0f766e",
  "#0284c7",
  "#4f46e5",
  "#059669",
  "#d97706",
  "#dc2626",
  "#7c3aed",
  "#db2777",
  "#475569",
];

export function EnvelopeIcon({
  name,
  className = "h-4 w-4",
}: {
  name: string;
  className?: string;
}) {
  const match = ENVELOPE_ICONS.find((i) => i.key === name);
  const Icon = match?.icon ?? Wallet;
  return <Icon className={className} />;
}
