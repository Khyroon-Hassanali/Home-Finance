-- 0017_invitation_preview_and_pending_list.sql
-- Adds safe, read-only RPCs for one-click invitation preview (/invite/[token])
-- and auto-detecting pending invitations for the signed-in user on onboarding.

CREATE OR REPLACE FUNCTION public.rpc_preview_invitation(p_token text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_user_email text;
  v_inv record;
  v_local text;
  v_domain text;
  v_email_hint text;
  v_status text;
  v_matches boolean := NULL;
BEGIN
  SELECT hi.id, hi.email, hi.role, hi.expires_at, hi.accepted_at, h.name AS household_name
  INTO v_inv
  FROM public.household_invitations hi
  JOIN public.households h ON h.id = hi.household_id
  WHERE hi.token = btrim(p_token);

  IF v_inv.id IS NULL THEN
    RETURN jsonb_build_object('valid', false, 'status', 'invalid');
  END IF;

  v_local := split_part(lower(btrim(v_inv.email)), '@', 1);
  v_domain := split_part(lower(btrim(v_inv.email)), '@', 2);
  IF length(v_local) <= 2 THEN
    v_email_hint := '***@' || v_domain;
  ELSE
    v_email_hint := left(v_local, 1) || '***' || right(v_local, 1) || '@' || v_domain;
  END IF;

  IF v_inv.accepted_at IS NOT NULL THEN
    v_status := 'accepted';
  ELSIF v_inv.expires_at <= now() THEN
    v_status := 'expired';
  ELSE
    v_status := 'pending';
  END IF;

  IF v_uid IS NOT NULL THEN
    SELECT lower(btrim(email)) INTO v_user_email
    FROM auth.users
    WHERE id = v_uid;
    v_matches := (v_user_email IS NOT NULL AND v_user_email = lower(btrim(v_inv.email)));
  END IF;

  RETURN jsonb_build_object(
    'valid', (v_status = 'pending'),
    'status', v_status,
    'household_name', v_inv.household_name,
    'role', v_inv.role,
    'email_hint', v_email_hint,
    'invited_email_matches', v_matches,
    'expires_at', v_inv.expires_at
  );
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_preview_invitation(text) FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    GRANT EXECUTE ON FUNCTION public.rpc_preview_invitation(text) TO anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT EXECUTE ON FUNCTION public.rpc_preview_invitation(text) TO authenticated;
  END IF;
END $$;

CREATE OR REPLACE FUNCTION public.rpc_list_my_pending_invitations()
RETURNS TABLE(
  id uuid,
  household_id uuid,
  household_name text,
  role public.household_role,
  token text,
  expires_at timestamptz,
  created_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_user_email text;
BEGIN
  IF v_uid IS NULL THEN
    RETURN;
  END IF;

  SELECT lower(btrim(u.email)) INTO v_user_email
  FROM auth.users u
  WHERE u.id = v_uid;

  IF v_user_email IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    hi.id,
    hi.household_id,
    h.name AS household_name,
    hi.role,
    hi.token,
    hi.expires_at,
    hi.created_at
  FROM public.household_invitations hi
  JOIN public.households h ON h.id = hi.household_id
  WHERE lower(btrim(hi.email)) = v_user_email
    AND hi.accepted_at IS NULL
    AND hi.expires_at > now()
  ORDER BY hi.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_list_my_pending_invitations() FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    REVOKE EXECUTE ON FUNCTION public.rpc_list_my_pending_invitations() FROM anon;
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    GRANT EXECUTE ON FUNCTION public.rpc_list_my_pending_invitations() TO authenticated;
  END IF;
END $$;
