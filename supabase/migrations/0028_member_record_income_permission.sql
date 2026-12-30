-- Vellum Migration 0028: Allow Approver and Member roles to record income / salary
-- Keeps Viewer strictly read-only ('view_reports') and preserves per-member JSONB overrides.

CREATE OR REPLACE FUNCTION public.has_household_permission(
  p_household_id uuid,
  p_permission text
)
RETURNS boolean
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_role public.household_role;
  v_perms jsonb;
BEGIN
  SELECT hm.role, hm.permissions
  INTO v_role, v_perms
  FROM public.household_members hm
  WHERE hm.household_id = p_household_id
    AND hm.user_id = auth.uid()
    AND hm.status = 'active'
  LIMIT 1;

  IF v_role IS NULL THEN
    RETURN false;
  END IF;

  -- Explicit per-member JSONB override takes precedence (except non-bypassable RPC checks)
  IF v_perms ? p_permission THEN
    RETURN COALESCE((v_perms ->> p_permission)::boolean, false);
  END IF;

  IF v_role = 'owner' THEN
    RETURN true;
  END IF;

  IF v_role = 'approver' THEN
    RETURN p_permission = ANY (ARRAY[
      'manage_accounts',
      'record_income',
      'transfer_funds',
      'allocate_budget',
      'start_mission',
      'record_expense',
      'transfer_cash',
      'settle_reimbursement',
      'request_savings_withdrawal',
      'approve_savings_withdrawal',
      'execute_savings_withdrawal',
      'create_money_request',
      'approve_money_request',
      'submit_reconciliation',
      'resolve_discrepancy',
      'view_reports'
    ]);
  END IF;

  IF v_role = 'member' THEN
    RETURN p_permission = ANY (ARRAY[
      'record_income',
      'start_mission',
      'record_expense',
      'transfer_cash',
      'settle_reimbursement',
      'request_savings_withdrawal',
      'create_money_request',
      'submit_reconciliation',
      'view_reports'
    ]);
  END IF;

  -- viewer
  RETURN p_permission = 'view_reports';
END;
$$;

DO $$
BEGIN
  PERFORM pg_notify('pgrst', 'reload schema');
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;
