export type ExtendedIconCategory =
  | "all"
  | "home"
  | "food"
  | "transport"
  | "family"
  | "health"
  | "finance"
  | "crypto"
  | "faith"
  | "platforms"
  | "local_banks"
  | "mobile_money"
  | "lifestyle";

export type CustomSvgKind =
  | "mosque"
  | "crescent"
  | "zakat"
  | "quran"
  | "hajj"
  | "qurbani"
  | "cross"
  | "church"
  | "tithe"
  | "bible"
  | "christmas"
  | "star_david"
  | "menorah"
  | "synagogue"
  | "torah"
  | "shabbat"
  | "btc"
  | "eth"
  | "usdt"
  | "sol";

export interface BrandBadgeSpec {
  abbr: string;
  bg: string;
  fg?: string;
}

export interface CatalogIconDef {
  key: string;
  label: string;
  category: Exclude<ExtendedIconCategory, "all">;
  keywords?: string;
  /** If omitted, visible in every country. If present, visible only in matching ISO-2 country codes. */
  countries?: readonly string[];
  svg?: CustomSvgKind;
  badge?: BrandBadgeSpec;
}

export const CATALOG_ICONS: readonly CatalogIconDef[] = [
  // =========================================================================
  // CRYPTO (Global unless hidden by Super Admin hide_crypto)
  // =========================================================================
  { key: "crypto_btc", label: "Bitcoin (BTC)", category: "crypto", svg: "btc", keywords: "bitcoin btc crypto coin wallet" },
  { key: "crypto_eth", label: "Ethereum (ETH)", category: "crypto", svg: "eth", keywords: "ethereum eth crypto gas web3" },
  { key: "crypto_usdt", label: "Tether (USDT)", category: "crypto", svg: "usdt", keywords: "tether usdt stablecoin crypto dollar" },
  { key: "crypto_usdc", label: "USD Coin (USDC)", category: "crypto", badge: { abbr: "US$", bg: "#2775CA" }, keywords: "usdc circle stablecoin crypto" },
  { key: "crypto_bnb", label: "BNB", category: "crypto", badge: { abbr: "BNB", bg: "#F3BA2F", fg: "#181A20" }, keywords: "binance bnb crypto" },
  { key: "crypto_sol", label: "Solana (SOL)", category: "crypto", svg: "sol", keywords: "solana sol crypto" },
  { key: "crypto_xrp", label: "XRP", category: "crypto", badge: { abbr: "XRP", bg: "#23292F" }, keywords: "ripple xrp crypto" },
  { key: "crypto_ada", label: "Cardano (ADA)", category: "crypto", badge: { abbr: "ADA", bg: "#0033AD" }, keywords: "cardano ada crypto" },
  { key: "crypto_doge", label: "Dogecoin (DOGE)", category: "crypto", badge: { abbr: "Ð", bg: "#C2A633" }, keywords: "doge dogecoin crypto" },
  { key: "crypto_ton", label: "Toncoin (TON)", category: "crypto", badge: { abbr: "TON", bg: "#0098EA" }, keywords: "ton telegram crypto" },
  { key: "crypto_trx", label: "TRON (TRX)", category: "crypto", badge: { abbr: "TRX", bg: "#EF0027" }, keywords: "tron trx trc20 crypto" },
  { key: "crypto_matic", label: "Polygon (POL)", category: "crypto", badge: { abbr: "POL", bg: "#8247E5" }, keywords: "polygon matic pol crypto" },
  { key: "crypto_ledger", label: "Hardware Wallet", category: "crypto", badge: { abbr: "HW", bg: "#1E293B" }, keywords: "ledger trezor cold wallet seed" },

  // =========================================================================
  // FAITH & COMMUNITY (Muslim, Christian, Jewish)
  // =========================================================================
  // Muslim
  { key: "faith_mosque", label: "Mosque / Masjid", category: "faith", svg: "mosque", keywords: "muslim islam masjid mosque jamat donation" },
  { key: "faith_crescent", label: "Ramadan / Eid", category: "faith", svg: "crescent", keywords: "muslim islam ramadan eid crescent moon star" },
  { key: "faith_zakat", label: "Zakat / Sadaqah", category: "faith", svg: "zakat", keywords: "muslim islam zakat sadaqah khums fitrah charity" },
  { key: "faith_quran", label: "Quran / Madressa", category: "faith", svg: "quran", keywords: "muslim islam quran madressa classes" },
  { key: "faith_hajj", label: "Hajj / Umrah", category: "faith", svg: "hajj", keywords: "muslim islam hajj umrah makkah kaaba pilgrimage" },
  { key: "faith_qurbani", label: "Qurbani / Udhiyah", category: "faith", svg: "qurbani", keywords: "muslim islam qurbani udhiyah eid adha sacrifice" },

  // Christian
  { key: "faith_cross", label: "Christian / Faith", category: "faith", svg: "cross", keywords: "christian jesus cross faith prayer" },
  { key: "faith_church", label: "Church", category: "faith", svg: "church", keywords: "christian church parish sunday chapel" },
  { key: "faith_tithe", label: "Tithe / Offering", category: "faith", svg: "tithe", keywords: "christian tithe offering donation tenth" },
  { key: "faith_bible", label: "Bible / Fellowship", category: "faith", svg: "bible", keywords: "christian bible study scripture youth" },
  { key: "faith_christmas", label: "Christmas / Easter", category: "faith", svg: "christmas", keywords: "christian christmas easter holiday gifts" },

  // Jewish
  { key: "faith_star_david", label: "Star of David", category: "faith", svg: "star_david", keywords: "jewish judaism star david magen" },
  { key: "faith_menorah", label: "Menorah / Hanukkah", category: "faith", svg: "menorah", keywords: "jewish judaism menorah hanukkah chanukah candles" },
  { key: "faith_synagogue", label: "Synagogue / Tzedakah", category: "faith", svg: "synagogue", keywords: "jewish judaism synagogue shul tzedakah dues" },
  { key: "faith_torah", label: "Torah / Mitzvah", category: "faith", svg: "torah", keywords: "jewish judaism torah bar bat mitzvah" },
  { key: "faith_shabbat", label: "Shabbat / Kosher", category: "faith", svg: "shabbat", keywords: "jewish judaism shabbat sabbath passover pesach kosher" },

  // =========================================================================
  // GLOBAL PAYMENT PLATFORMS & SIDE BUSINESS
  // =========================================================================
  { key: "plat_stripe", label: "Stripe", category: "platforms", badge: { abbr: "St", bg: "#635BFF" }, keywords: "stripe payment merchant side business saas" },
  { key: "plat_paypal", label: "PayPal", category: "platforms", badge: { abbr: "PP", bg: "#003087" }, keywords: "paypal invoice freelance online payment" },
  { key: "plat_wise", label: "Wise", category: "platforms", badge: { abbr: "W", bg: "#9FE870", fg: "#163300" }, keywords: "wise transferwise fx remittance" },
  { key: "plat_payoneer", label: "Payoneer", category: "platforms", badge: { abbr: "Po", bg: "#FF4800" }, keywords: "payoneer freelance global payouts" },
  { key: "plat_square", label: "Square", category: "platforms", badge: { abbr: "Sq", bg: "#0F172A" }, keywords: "square pos card reader business" },
  { key: "plat_revolut", label: "Revolut", category: "platforms", badge: { abbr: "R", bg: "#191C1F" }, keywords: "revolut fintech bank card fx" },
  { key: "plat_shopify", label: "Shopify", category: "platforms", badge: { abbr: "Sh", bg: "#5E8E3E" }, keywords: "shopify ecommerce store payouts" },
  { key: "plat_pesapal", label: "Pesapal", category: "platforms", badge: { abbr: "Pe", bg: "#0056A3" }, keywords: "pesapal east africa checkout business" },
  { key: "plat_flutterwave", label: "Flutterwave", category: "platforms", badge: { abbr: "Fw", bg: "#F5A623", fg: "#1E1713" }, keywords: "flutterwave africa payments business" },
  { key: "plat_paystack", label: "Paystack", category: "platforms", badge: { abbr: "Ps", bg: "#00C3F7", fg: "#011B33" }, keywords: "paystack africa stripe payments" },
  { key: "plat_selcom", label: "Selcom", category: "platforms", badge: { abbr: "Se", bg: "#E31E24" }, keywords: "selcom tanzania lipa business" },
  { key: "plat_apple_pay", label: "Apple Pay", category: "platforms", badge: { abbr: "AP", bg: "#111827" }, keywords: "apple pay wallet nfc" },
  { key: "plat_google_pay", label: "Google Pay", category: "platforms", badge: { abbr: "GP", bg: "#1A73E8" }, keywords: "google pay gpay wallet" },
  { key: "plat_business", label: "Side Business", category: "platforms", badge: { abbr: "BZ", bg: "#334155" }, keywords: "side hustle business revenue store merchant" },

  // =========================================================================
  // LOCAL BANKS (Filtered by Country)
  // =========================================================================
  // Tanzania (TZ)
  { key: "bank_crdb", label: "CRDB Bank", category: "local_banks", countries: ["TZ"], badge: { abbr: "CR", bg: "#008542" }, keywords: "crdb tanzania bank" },
  { key: "bank_nmb", label: "NMB Bank", category: "local_banks", countries: ["TZ"], badge: { abbr: "NM", bg: "#F36F21" }, keywords: "nmb tanzania bank" },
  { key: "bank_dtb", label: "DTB Bank", category: "local_banks", countries: ["TZ", "KE", "UG"], badge: { abbr: "DTB", bg: "#EC008C" }, keywords: "diamond trust bank dtb" },
  { key: "bank_nbc", label: "NBC Bank", category: "local_banks", countries: ["TZ"], badge: { abbr: "NBC", bg: "#003B71" }, keywords: "national bank of commerce tanzania" },
  { key: "bank_stanbic", label: "Stanbic Bank", category: "local_banks", countries: ["TZ", "KE", "UG", "ZA", "NG", "ZM", "GH", "BW"], badge: { abbr: "SB", bg: "#0033A1" }, keywords: "stanbic standard bank" },
  { key: "bank_absa", label: "Absa Bank", category: "local_banks", countries: ["TZ", "KE", "UG", "ZA", "GH", "ZM", "BW"], badge: { abbr: "AB", bg: "#BE0028" }, keywords: "absa barclays africa bank" },
  { key: "bank_exim", label: "Exim Bank", category: "local_banks", countries: ["TZ"], badge: { abbr: "EX", bg: "#004B87" }, keywords: "exim tanzania bank" },
  { key: "bank_azania", label: "Azania Bank", category: "local_banks", countries: ["TZ"], badge: { abbr: "AZ", bg: "#1B75BC" }, keywords: "azania tanzania bank" },
  { key: "bank_pbz", label: "PBZ Bank", category: "local_banks", countries: ["TZ"], badge: { abbr: "PBZ", bg: "#0B5D3B" }, keywords: "peoples bank of zanzibar" },
  { key: "bank_amana", label: "Amana Bank", category: "local_banks", countries: ["TZ"], badge: { abbr: "AM", bg: "#00693E" }, keywords: "amana islamic bank tanzania" },
  { key: "bank_sc", label: "Standard Chartered", category: "local_banks", countries: ["TZ", "KE", "UG", "ZA", "NG", "GH", "AE", "IN", "SG", "HK", "GB"], badge: { abbr: "SC", bg: "#0473EA" }, keywords: "standard chartered bank" },
  { key: "bank_im", label: "I&M Bank", category: "local_banks", countries: ["TZ", "KE", "RW", "UG"], badge: { abbr: "I&M", bg: "#003A70" }, keywords: "im bank east africa" },
  { key: "bank_ncba", label: "NCBA Bank", category: "local_banks", countries: ["TZ", "KE", "UG", "RW"], badge: { abbr: "NC", bg: "#002B49" }, keywords: "ncba loop bank" },

  // Kenya (KE) & East Africa
  { key: "bank_equity", label: "Equity Bank", category: "local_banks", countries: ["KE", "TZ", "UG", "RW", "CD"], badge: { abbr: "EQ", bg: "#A32A29" }, keywords: "equity bank eazzy" },
  { key: "bank_kcb", label: "KCB Bank", category: "local_banks", countries: ["KE", "TZ", "UG", "RW"], badge: { abbr: "KCB", bg: "#54B948" }, keywords: "kcb kenya commercial bank" },
  { key: "bank_coop_ke", label: "Co-op Bank", category: "local_banks", countries: ["KE"], badge: { abbr: "CO", bg: "#006837" }, keywords: "cooperative bank kenya" },
  { key: "bank_family_ke", label: "Family Bank", category: "local_banks", countries: ["KE"], badge: { abbr: "FB", bg: "#004B87" }, keywords: "family bank kenya pesapap" },
  { key: "bank_centenary", label: "Centenary Bank", category: "local_banks", countries: ["UG"], badge: { abbr: "CN", bg: "#004F9F" }, keywords: "centenary uganda bank" },
  { key: "bank_dfcu", label: "dfcu Bank", category: "local_banks", countries: ["UG"], badge: { abbr: "DF", bg: "#005596" }, keywords: "dfcu uganda bank" },
  { key: "bank_bk_rw", label: "Bank of Kigali", category: "local_banks", countries: ["RW"], badge: { abbr: "BK", bg: "#003366" }, keywords: "bank of kigali rwanda" },

  // USA (US)
  { key: "bank_chase", label: "Chase", category: "local_banks", countries: ["US"], badge: { abbr: "CH", bg: "#117ACA" }, keywords: "jpmorgan chase usa bank" },
  { key: "bank_bofa", label: "Bank of America", category: "local_banks", countries: ["US"], badge: { abbr: "BoA", bg: "#E31837" }, keywords: "bank of america boa usa" },
  { key: "bank_wells", label: "Wells Fargo", category: "local_banks", countries: ["US"], badge: { abbr: "WF", bg: "#D71E28" }, keywords: "wells fargo usa bank" },
  { key: "bank_citi", label: "Citi", category: "local_banks", countries: ["US", "GB", "AE", "SG", "HK"], badge: { abbr: "Ct", bg: "#003B70" }, keywords: "citibank citi" },
  { key: "bank_capone", label: "Capital One", category: "local_banks", countries: ["US", "CA"], badge: { abbr: "C1", bg: "#004977" }, keywords: "capital one bank" },
  { key: "bank_usbank", label: "U.S. Bank", category: "local_banks", countries: ["US"], badge: { abbr: "US", bg: "#0C2074" }, keywords: "us bank usa" },
  { key: "bank_pnc", label: "PNC Bank", category: "local_banks", countries: ["US"], badge: { abbr: "PNC", bg: "#F58025" }, keywords: "pnc bank usa" },
  { key: "bank_td", label: "TD Bank", category: "local_banks", countries: ["US", "CA"], badge: { abbr: "TD", bg: "#008A00" }, keywords: "td bank canada trust" },
  { key: "bank_amex", label: "American Express", category: "local_banks", countries: ["US", "GB", "CA", "AU"], badge: { abbr: "AX", bg: "#006FCF" }, keywords: "amex american express card" },
  { key: "bank_sofi", label: "SoFi", category: "local_banks", countries: ["US"], badge: { abbr: "SF", bg: "#00A2C7" }, keywords: "sofi checking savings usa" },
  { key: "bank_schwab", label: "Charles Schwab", category: "local_banks", countries: ["US"], badge: { abbr: "CS", bg: "#00A0DF" }, keywords: "schwab bank brokerage usa" },
  { key: "bank_ally", label: "Ally Bank", category: "local_banks", countries: ["US"], badge: { abbr: "Al", bg: "#650360" }, keywords: "ally bank savings usa" },

  // UK (GB)
  { key: "bank_barclays", label: "Barclays", category: "local_banks", countries: ["GB"], badge: { abbr: "Ba", bg: "#00AEEF", fg: "#002B49" }, keywords: "barclays uk bank" },
  { key: "bank_hsbc", label: "HSBC", category: "local_banks", countries: ["GB", "HK", "SG", "AE", "US", "CA"], badge: { abbr: "HS", bg: "#DB0011" }, keywords: "hsbc bank" },
  { key: "bank_lloyds", label: "Lloyds Bank", category: "local_banks", countries: ["GB"], badge: { abbr: "LL", bg: "#006A4D" }, keywords: "lloyds uk bank" },
  { key: "bank_natwest", label: "NatWest", category: "local_banks", countries: ["GB"], badge: { abbr: "NW", bg: "#42145F" }, keywords: "natwest uk bank" },
  { key: "bank_monzo", label: "Monzo", category: "local_banks", countries: ["GB"], badge: { abbr: "Mz", bg: "#FF4D4D" }, keywords: "monzo uk neobank" },
  { key: "bank_starling", label: "Starling Bank", category: "local_banks", countries: ["GB"], badge: { abbr: "St", bg: "#6935D3" }, keywords: "starling uk bank" },
  { key: "bank_halifax", label: "Halifax", category: "local_banks", countries: ["GB"], badge: { abbr: "HX", bg: "#005EB8" }, keywords: "halifax uk bank" },

  // Canada (CA)
  { key: "bank_rbc", label: "RBC", category: "local_banks", countries: ["CA"], badge: { abbr: "RBC", bg: "#0051A5" }, keywords: "royal bank of canada" },
  { key: "bank_scotia", label: "Scotiabank", category: "local_banks", countries: ["CA"], badge: { abbr: "Sc", bg: "#EC111A" }, keywords: "scotiabank canada" },
  { key: "bank_bmo", label: "BMO", category: "local_banks", countries: ["CA"], badge: { abbr: "BMO", bg: "#0079C1" }, keywords: "bank of montreal" },
  { key: "bank_cibc", label: "CIBC", category: "local_banks", countries: ["CA"], badge: { abbr: "CI", bg: "#9B1D20" }, keywords: "cibc canada" },

  // UAE & Saudi (AE, SA)
  { key: "bank_enbd", label: "Emirates NBD", category: "local_banks", countries: ["AE"], badge: { abbr: "EN", bg: "#003366" }, keywords: "emirates nbd dubai uae" },
  { key: "bank_adcb", label: "ADCB", category: "local_banks", countries: ["AE"], badge: { abbr: "AD", bg: "#D71920" }, keywords: "abu dhabi commercial bank" },
  { key: "bank_fab", label: "FAB", category: "local_banks", countries: ["AE"], badge: { abbr: "FAB", bg: "#00205B" }, keywords: "first abu dhabi bank" },
  { key: "bank_dib", label: "Dubai Islamic", category: "local_banks", countries: ["AE"], badge: { abbr: "DIB", bg: "#007A33" }, keywords: "dubai islamic bank" },
  { key: "bank_wio", label: "Wio Bank", category: "local_banks", countries: ["AE"], badge: { abbr: "Wio", bg: "#1E1B4B" }, keywords: "wio uae digital bank" },
  { key: "bank_alrajhi", label: "Al Rajhi Bank", category: "local_banks", countries: ["SA"], badge: { abbr: "AR", bg: "#221F73" }, keywords: "al rajhi saudi islamic bank" },
  { key: "bank_snb", label: "SNB", category: "local_banks", countries: ["SA"], badge: { abbr: "SNB", bg: "#006C35" }, keywords: "saudi national bank" },

  // South Africa (ZA) & Nigeria (NG)
  { key: "bank_fnb", label: "FNB", category: "local_banks", countries: ["ZA", "BW", "ZM"], badge: { abbr: "FNB", bg: "#00A9A5" }, keywords: "first national bank south africa" },
  { key: "bank_nedbank", label: "Nedbank", category: "local_banks", countries: ["ZA"], badge: { abbr: "NB", bg: "#006341" }, keywords: "nedbank south africa" },
  { key: "bank_capitec", label: "Capitec", category: "local_banks", countries: ["ZA"], badge: { abbr: "CP", bg: "#004884" }, keywords: "capitec south africa" },
  { key: "bank_gtb", label: "GTBank", category: "local_banks", countries: ["NG", "GH"], badge: { abbr: "GT", bg: "#DD4F05" }, keywords: "guaranty trust gtbank nigeria" },
  { key: "bank_access", label: "Access Bank", category: "local_banks", countries: ["NG", "GH", "ZM", "ZA", "KE"], badge: { abbr: "Ac", bg: "#003B71" }, keywords: "access bank nigeria africa" },
  { key: "bank_zenith", label: "Zenith Bank", category: "local_banks", countries: ["NG", "GH"], badge: { abbr: "ZB", bg: "#C8102E" }, keywords: "zenith bank nigeria" },
  { key: "bank_uba", label: "UBA", category: "local_banks", countries: ["NG", "GH", "KE", "TZ", "UG"], badge: { abbr: "UBA", bg: "#D20000" }, keywords: "united bank for africa" },
  { key: "bank_kuda", label: "Kuda", category: "local_banks", countries: ["NG"], badge: { abbr: "Kd", bg: "#40196D" }, keywords: "kuda bank nigeria" },

  // India (IN)
  { key: "bank_hdfc", label: "HDFC Bank", category: "local_banks", countries: ["IN"], badge: { abbr: "HD", bg: "#004C8F" }, keywords: "hdfc india bank" },
  { key: "bank_icici", label: "ICICI Bank", category: "local_banks", countries: ["IN"], badge: { abbr: "IC", bg: "#F37E20" }, keywords: "icici india bank" },
  { key: "bank_sbi", label: "SBI", category: "local_banks", countries: ["IN"], badge: { abbr: "SBI", bg: "#22409A" }, keywords: "state bank of india" },
  { key: "bank_axis", label: "Axis Bank", category: "local_banks", countries: ["IN"], badge: { abbr: "Ax", bg: "#97144D" }, keywords: "axis india bank" },
  { key: "bank_kotak", label: "Kotak Bank", category: "local_banks", countries: ["IN"], badge: { abbr: "Kt", bg: "#ED1C24" }, keywords: "kotak mahindra india" },

  // Europe (DE, FR, NL, ES, IT, IE)
  { key: "bank_deutsche", label: "Deutsche Bank", category: "local_banks", countries: ["DE"], badge: { abbr: "DB", bg: "#0018A8" }, keywords: "deutsche bank germany" },
  { key: "bank_n26", label: "N26", category: "local_banks", countries: ["DE", "FR", "NL", "ES", "IT", "IE"], badge: { abbr: "N26", bg: "#36A18B" }, keywords: "n26 europe digital bank" },
  { key: "bank_ing", label: "ING", category: "local_banks", countries: ["NL", "DE", "ES"], badge: { abbr: "ING", bg: "#FF6200" }, keywords: "ing bank europe" },
  { key: "bank_bnp", label: "BNP Paribas", category: "local_banks", countries: ["FR"], badge: { abbr: "BNP", bg: "#00965E" }, keywords: "bnp paribas france" },
  { key: "bank_santander", label: "Santander", category: "local_banks", countries: ["ES", "GB", "US"], badge: { abbr: "Sn", bg: "#EC0000" }, keywords: "santander bank" },
  { key: "bank_bunq", label: "bunq", category: "local_banks", countries: ["NL", "DE", "FR", "ES", "IT", "IE"], badge: { abbr: "bq", bg: "#22C55E" }, keywords: "bunq europe bank" },

  // Australia (AU)
  { key: "bank_commbank", label: "CommBank", category: "local_banks", countries: ["AU"], badge: { abbr: "CB", bg: "#FFCC00", fg: "#111827" }, keywords: "commonwealth bank australia" },
  { key: "bank_anz", label: "ANZ", category: "local_banks", countries: ["AU", "NZ"], badge: { abbr: "ANZ", bg: "#007DBA" }, keywords: "anz bank australia" },
  { key: "bank_westpac", label: "Westpac", category: "local_banks", countries: ["AU", "NZ"], badge: { abbr: "WP", bg: "#D5002B" }, keywords: "westpac bank australia" },
  { key: "bank_nab", label: "NAB", category: "local_banks", countries: ["AU"], badge: { abbr: "NAB", bg: "#C20000" }, keywords: "national australia bank" },

  // =========================================================================
  // LOCAL MOBILE MONEY (Filtered by Country)
  // =========================================================================
  { key: "mm_mpesa", label: "M-Pesa", category: "mobile_money", countries: ["TZ", "KE", "MZ", "CD", "EG", "ET", "GH"], badge: { abbr: "M-P", bg: "#E60000" }, keywords: "mpesa vodacom safaricom mobile money" },
  { key: "mm_mixx", label: "Mixx by Yas (Tigo)", category: "mobile_money", countries: ["TZ"], badge: { abbr: "MY", bg: "#00377B" }, keywords: "mixx yas tigo pesa tanzania mobile money" },
  { key: "mm_airtel", label: "Airtel Money", category: "mobile_money", countries: ["TZ", "KE", "UG", "RW", "ZM", "MW", "NG", "CD"], badge: { abbr: "AM", bg: "#ED1C24" }, keywords: "airtel money mobile" },
  { key: "mm_halopesa", label: "HaloPesa", category: "mobile_money", countries: ["TZ"], badge: { abbr: "HP", bg: "#F58220" }, keywords: "halopesa halotel tanzania" },
  { key: "mm_azampesa", label: "AzamPesa", category: "mobile_money", countries: ["TZ"], badge: { abbr: "AzP", bg: "#0066B3" }, keywords: "azampesa tanzania mobile money" },
  { key: "mm_tpesa", label: "T-Pesa", category: "mobile_money", countries: ["TZ"], badge: { abbr: "TP", bg: "#00A651" }, keywords: "tpesa ttcl tanzania" },
  { key: "mm_tkash", label: "T-Kash", category: "mobile_money", countries: ["KE"], badge: { abbr: "TK", bg: "#00AEEF" }, keywords: "tkash telkom kenya" },
  { key: "mm_equitel", label: "Equitel", category: "mobile_money", countries: ["KE"], badge: { abbr: "Eq", bg: "#8B1D24" }, keywords: "equitel equity kenya" },
  { key: "mm_mtn_momo", label: "MTN MoMo", category: "mobile_money", countries: ["UG", "RW", "GH", "ZM", "CM", "CI", "NG", "ZA"], badge: { abbr: "Mo", bg: "#FFCB05", fg: "#111827" }, keywords: "mtn momo mobile money" },
  { key: "mm_telecel", label: "Telecel Cash", category: "mobile_money", countries: ["GH"], badge: { abbr: "TC", bg: "#E30613" }, keywords: "telecel vodafone cash ghana" },
  { key: "mm_opay", label: "OPay", category: "mobile_money", countries: ["NG"], badge: { abbr: "OP", bg: "#00B875" }, keywords: "opay nigeria wallet" },
  { key: "mm_palmpay", label: "PalmPay", category: "mobile_money", countries: ["NG", "GH"], badge: { abbr: "PP", bg: "#6F3FF5" }, keywords: "palmpay nigeria wallet" },
  { key: "mm_vodapay", label: "VodaPay", category: "mobile_money", countries: ["ZA"], badge: { abbr: "VP", bg: "#E60000" }, keywords: "vodapay vodacom south africa" },
  { key: "mm_snapscan", label: "SnapScan", category: "mobile_money", countries: ["ZA"], badge: { abbr: "SS", bg: "#00AEEF" }, keywords: "snapscan south africa qr" },
  // USA P2P / Mobile Money Apps
  { key: "mm_zelle", label: "Zelle", category: "mobile_money", countries: ["US"], badge: { abbr: "Z", bg: "#6D1ED4" }, keywords: "zelle usa instant transfer mobile money" },
  { key: "mm_venmo", label: "Venmo", category: "mobile_money", countries: ["US"], badge: { abbr: "V", bg: "#008CFF" }, keywords: "venmo usa p2p mobile money" },
  { key: "mm_cashapp", label: "Cash App", category: "mobile_money", countries: ["US", "GB"], badge: { abbr: "$", bg: "#00D632", fg: "#0A2A12" }, keywords: "cash app cashapp square usa" },
  // India, Philippines, Brazil, Egypt, Pakistan, Bangladesh, China
  { key: "mm_upi", label: "UPI", category: "mobile_money", countries: ["IN"], badge: { abbr: "UPI", bg: "#5F259F" }, keywords: "upi india bhims" },
  { key: "mm_phonepe", label: "PhonePe", category: "mobile_money", countries: ["IN"], badge: { abbr: "Pe", bg: "#5F259F" }, keywords: "phonepe india upi" },
  { key: "mm_paytm", label: "Paytm", category: "mobile_money", countries: ["IN"], badge: { abbr: "Pt", bg: "#00BAF2", fg: "#002E6E" }, keywords: "paytm india upi" },
  { key: "mm_gcash", label: "GCash", category: "mobile_money", countries: ["PH"], badge: { abbr: "GC", bg: "#007DFE" }, keywords: "gcash philippines" },
  { key: "mm_maya", label: "Maya", category: "mobile_money", countries: ["PH"], badge: { abbr: "My", bg: "#00D68F", fg: "#062B1E" }, keywords: "maya paymaya philippines" },
  { key: "mm_pix", label: "Pix", category: "mobile_money", countries: ["BR"], badge: { abbr: "Pix", bg: "#32BCAD" }, keywords: "pix brazil instant" },
  { key: "mm_vodacash_eg", label: "Vodafone Cash", category: "mobile_money", countries: ["EG"], badge: { abbr: "VC", bg: "#E60000" }, keywords: "vodafone cash egypt" },
  { key: "mm_instapay", label: "InstaPay", category: "mobile_money", countries: ["EG"], badge: { abbr: "IP", bg: "#4F2D7F" }, keywords: "instapay egypt" },
  { key: "mm_jazzcash", label: "JazzCash", category: "mobile_money", countries: ["PK"], badge: { abbr: "JC", bg: "#D71920" }, keywords: "jazzcash pakistan" },
  { key: "mm_easypaisa", label: "easypaisa", category: "mobile_money", countries: ["PK"], badge: { abbr: "EP", bg: "#00A859" }, keywords: "easypaisa pakistan" },
  { key: "mm_bkash", label: "bKash", category: "mobile_money", countries: ["BD"], badge: { abbr: "bK", bg: "#E2136E" }, keywords: "bkash bangladesh" },
  { key: "mm_nagad", label: "Nagad", category: "mobile_money", countries: ["BD"], badge: { abbr: "Ng", bg: "#F6921E" }, keywords: "nagad bangladesh" },
  { key: "mm_wechat", label: "WeChat Pay", category: "mobile_money", countries: ["CN"], badge: { abbr: "WX", bg: "#07C160" }, keywords: "wechat pay china" },
  { key: "mm_alipay", label: "Alipay", category: "mobile_money", countries: ["CN"], badge: { abbr: "Ali", bg: "#1677FF" }, keywords: "alipay china" },
];

export const ALL_ICON_CATEGORY_META: Array<{ key: ExtendedIconCategory; baseLabel: string }> = [
  { key: "all", baseLabel: "All" },
  { key: "home", baseLabel: "Home" },
  { key: "food", baseLabel: "Food" },
  { key: "transport", baseLabel: "Transport" },
  { key: "family", baseLabel: "Family" },
  { key: "health", baseLabel: "Health" },
  { key: "finance", baseLabel: "Finance" },
  { key: "platforms", baseLabel: "Platforms" },
  { key: "local_banks", baseLabel: "Local Banks" },
  { key: "mobile_money", baseLabel: "Mobile Money" },
  { key: "crypto", baseLabel: "Crypto" },
  { key: "faith", baseLabel: "Faith & Giving" },
  { key: "lifestyle", baseLabel: "Lifestyle" },
];

export function isIconVisibleForRegion(
  icon: Pick<CatalogIconDef, "category" | "countries">,
  countryCode: string,
  options?: { hideCrypto?: boolean }
): boolean {
  if (icon.category === "crypto" && options?.hideCrypto) return false;
  if (!icon.countries || icon.countries.length === 0) return true;
  return icon.countries.includes((countryCode || "TZ").toUpperCase());
}

export function getVisibleCatalogIcons(
  countryCode: string,
  options?: { hideCrypto?: boolean }
): CatalogIconDef[] {
  return CATALOG_ICONS.filter((item) =>
    isIconVisibleForRegion(item, countryCode, options)
  );
}

export function getVisibleIconCategories(
  countryCode: string,
  options?: { hideCrypto?: boolean }
): Array<{ key: ExtendedIconCategory; label: string }> {
  const cc = (countryCode || "TZ").toUpperCase();
  const visible = getVisibleCatalogIcons(cc, options);
  const hasBanks = visible.some((i) => i.category === "local_banks");
  const hasMobileMoney = visible.some((i) => i.category === "mobile_money");

  return ALL_ICON_CATEGORY_META.filter((cat) => {
    if (cat.key === "crypto" && options?.hideCrypto) return false;
    if (cat.key === "local_banks" && !hasBanks) return false;
    if (cat.key === "mobile_money" && !hasMobileMoney) return false;
    return true;
  }).map((cat) => ({
    key: cat.key,
    label:
      cat.key === "local_banks"
        ? `Banks (${cc})`
        : cat.key === "mobile_money"
          ? `Mobile Money (${cc})`
          : cat.baseLabel,
  }));
}
