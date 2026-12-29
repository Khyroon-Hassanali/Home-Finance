"use client";

import { createContext, useContext } from "react";

interface HouseholdRegionContextValue {
  countryCode: string;
  hideCrypto: boolean;
}

const HouseholdRegionContext = createContext<HouseholdRegionContextValue>({
  countryCode: "TZ",
  hideCrypto: false,
});

export function HouseholdRegionProvider({
  countryCode,
  hideCrypto = false,
  children,
}: {
  countryCode: string;
  hideCrypto?: boolean;
  children: React.ReactNode;
}) {
  return (
    <HouseholdRegionContext.Provider
      value={{
        countryCode: (countryCode || "TZ").toUpperCase(),
        hideCrypto: Boolean(hideCrypto),
      }}
    >
      {children}
    </HouseholdRegionContext.Provider>
  );
}

export function useHouseholdRegion(): HouseholdRegionContextValue {
  return useContext(HouseholdRegionContext);
}
