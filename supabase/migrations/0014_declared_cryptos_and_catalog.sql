-- Vellum Migration 0014: Expanded Fiat & Crypto Currency Catalog + household.declared_cryptos
-- ZERO destructive DROP statements.

-- 1. Expand global fiat currencies catalog
INSERT INTO public.currencies (code, name, symbol, decimals, is_crypto) VALUES
  ('QAR', 'Qatari Riyal', 'QR', 2, false),
  ('SAR', 'Saudi Riyal', 'SR', 2, false),
  ('EGP', 'Egyptian Pound', 'E£', 2, false),
  ('MAD', 'Moroccan Dirham', 'MAD', 2, false),
  ('GHS', 'Ghanaian Cedi', 'GH₵', 2, false),
  ('ETB', 'Ethiopian Birr', 'Br', 2, false),
  ('MWK', 'Malawian Kwacha', 'MK', 2, false),
  ('ZMW', 'Zambian Kwacha', 'ZK', 2, false),
  ('BWP', 'Botswana Pula', 'P', 2, false),
  ('SGD', 'Singapore Dollar', 'S$', 2, false),
  ('HKD', 'Hong Kong Dollar', 'HK$', 2, false),
  ('NZD', 'New Zealand Dollar', 'NZ$', 2, false),
  ('SEK', 'Swedish Krona', 'kr', 2, false),
  ('NOK', 'Norwegian Krone', 'kr', 2, false),
  ('TRY', 'Turkish Lira', '₺', 2, false),
  ('BRL', 'Brazilian Real', 'R$', 2, false),
  ('MXN', 'Mexican Peso', 'MX$', 2, false),
  ('MYR', 'Malaysian Ringgit', 'RM', 2, false),
  ('THB', 'Thai Baht', '฿', 2, false),
  ('PHP', 'Philippine Peso', '₱', 2, false)
ON CONFLICT (code) DO NOTHING;

-- 2. Expand global crypto assets catalog
INSERT INTO public.currencies (code, name, symbol, decimals, is_crypto) VALUES
  ('USDC', 'USD Coin', '$', 2, true),
  ('SOL', 'Solana', '◎', 6, true),
  ('BNB', 'BNB', 'BNB', 6, true),
  ('XRP', 'XRP', 'XRP', 6, true),
  ('ADA', 'Cardano', '₳', 6, true),
  ('LTC', 'Litecoin', 'Ł', 8, true),
  ('DOGE', 'Dogecoin', 'Ð', 4, true),
  ('MATIC', 'Polygon', 'MATIC', 6, true),
  ('TRX', 'TRON', 'TRX', 6, true),
  ('TON', 'Toncoin', 'TON', 6, true)
ON CONFLICT (code) DO NOTHING;

-- 3. Add declared_cryptos array to households
ALTER TABLE public.households
  ADD COLUMN IF NOT EXISTS declared_cryptos text[] NOT NULL DEFAULT ARRAY['BTC', 'ETH', 'USDT']::text[];
