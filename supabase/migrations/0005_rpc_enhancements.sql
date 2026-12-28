-- HearthLedger Migration 0005: RPC Enhancements for Phases 5-8
-- 1. Auto-advance scheduled_payment_cycles & next_payment_date on payment completion
-- 2. rpc_cancel_reimbursement (restores earmarked envelope & zeros clearing)
-- 3. rpc_resolve_discrepancy (optional formal discrepancy_adjustment ledger tx)
-- 4. rpc_accept_invitation (tokenized household invitation acceptance)
-- 5. Configurable non-requester approvals in rpc_create_savings_account (1 for 2-person households, 2+ for larger)

-- 1. Enhanced rpc_record_expense with automatic next scheduled payment cycle creation
CREATE OR REPLACE FUNCTION public.rpc_record_expense(
  p_household_id uuid,
  p_envelope_id uuid,
  p_amount numeric,
  p_currency text,
  p_description text,
  p_mission_id uuid DEFAULT NULL,
  p_source_ledger_account_id uuid DEFAULT NULL,
  p_merchant_name text DEFAULT NULL,
  p_category text DEFAULT NULL,
  p_payment_method text DEFAULT 'cash',
  p_occurred_at timestamptz DEFAULT now(),
  p_receipt_path text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ccy text := upper(p_currency);
  v_expense_sys_id uuid;
  v_clearing_id uuid;
  v_source_id uuid;
  v_target_env record;
  v_mission record;
  v_merchant_id uuid;
  v_tx_id uuid;
  v_earmark_tx_id uuid;
  v_expense_id uuid;
  v_is_wrong_env boolean := false;
  v_remaining numeric;
  v_cash_owner uuid := v_uid;
  v_cycle record;
  v_schedule record;
  v_next_due date;
  v_member record;
BEGIN
  IF v_uid IS NULL OR NOT public.has_household_permission(p_household_id, 'record_expense') THEN
    RAISE EXCEPTION 'Unauthorized: record_expense permission required.';
  END IF;

  IF p_amount IS NULL OR p_amount <= 0 THEN
    RAISE EXCEPTION 'Expense amount must be positive.';
  END IF;

  IF p_envelope_id IS NOT NULL THEN
    SELECT e.*, la.cached_balance INTO v_target_env
    FROM public.envelopes e
    JOIN public.ledger_accounts la ON la.id = e.ledger_account_id
    WHERE e.id = p_envelope_id AND e.household_id = p_household_id;
    IF v_target_env.id IS NULL THEN
      RAISE EXCEPTION 'Envelope not found.';
    END IF;
    IF v_target_env.currency <> v_ccy THEN
      RAISE EXCEPTION 'Expense currency (%) does not match envelope currency (%).', v_ccy, v_target_env.currency;
    END IF;
  END IF;

  IF p_merchant_name IS NOT NULL AND btrim(p_merchant_name) <> '' THEN
    INSERT INTO public.merchants (household_id, name, category)
    VALUES (p_household_id, btrim(p_merchant_name), p_category)
    ON CONFLICT (household_id, name) DO UPDATE SET category = COALESCE(EXCLUDED.category, merchants.category)
    RETURNING id INTO v_merchant_id;
  END IF;

  v_expense_sys_id := public.ensure_system_ledger_account(p_household_id, 'system_expense', v_ccy);

  IF p_mission_id IS NOT NULL THEN
    SELECT * INTO v_mission FROM public.spending_missions
    WHERE id = p_mission_id AND household_id = p_household_id
    FOR UPDATE;

    IF v_mission.id IS NULL THEN
      RAISE EXCEPTION 'Spending mission not found.';
    END IF;

    v_remaining := v_mission.amount_withdrawn - v_mission.amount_spent - v_mission.amount_returned - v_mission.amount_transferred_out;
    IF p_amount > v_remaining THEN
      RAISE EXCEPTION 'Expense (%) exceeds remaining mission cash (%).', p_amount, v_remaining;
    END IF;

    v_source_id := v_mission.custody_ledger_account_id;
    v_cash_owner := v_mission.custodian_user_id;

    IF p_envelope_id IS NOT NULL AND p_envelope_id <> v_mission.source_envelope_id THEN
      v_is_wrong_env := true;
    END IF;
  ELSIF p_source_ledger_account_id IS NOT NULL THEN
    v_source_id := p_source_ledger_account_id;
  ELSIF v_target_env.id IS NOT NULL THEN
    v_source_id := v_target_env.ledger_account_id;
  ELSE
    RAISE EXCEPTION 'An envelope, spending mission, or source account is required.';
  END IF;

  -- Record the actual expense
  v_tx_id := public.post_double_entry_tx(
    p_household_id,
    'expense',
    v_ccy,
    p_amount,
    p_description,
    v_uid,
    v_cash_owner,
    jsonb_build_array(
      jsonb_build_object('ledger_account_id', v_expense_sys_id, 'currency', v_ccy, 'direction', 'debit', 'amount', p_amount),
      jsonb_build_object('ledger_account_id', v_source_id, 'currency', v_ccy, 'direction', 'credit', 'amount', p_amount)
    ),
    v_source_id,
    v_expense_sys_id,
    NULL,
    0,
    p_occurred_at,
    NULL,
    p_idempotency_key,
    jsonb_build_object(
      'envelope_id', p_envelope_id,
      'mission_id', p_mission_id,
      'is_wrong_envelope', v_is_wrong_env
    )
  );

  INSERT INTO public.expenses (
    household_id, transaction_id, envelope_id, mission_id, merchant_id, merchant_name,
    category, amount, currency, payment_method, purchased_by, cash_owner_user_id,
    description, receipt_path, is_wrong_envelope, occurred_at
  ) VALUES (
    p_household_id, v_tx_id, p_envelope_id, p_mission_id, v_merchant_id, p_merchant_name,
    p_category, p_amount, v_ccy, p_payment_method, v_uid, v_cash_owner,
    p_description, p_receipt_path, v_is_wrong_env, p_occurred_at
  )
  RETURNING id INTO v_expense_id;

  -- Update mission spent & settlement status
  IF p_mission_id IS NOT NULL THEN
    v_remaining := v_remaining - p_amount;
    UPDATE public.spending_missions
    SET amount_spent = amount_spent + p_amount,
        status = CASE WHEN v_remaining <= 0 THEN 'settled'::public.mission_status ELSE 'partially_settled'::public.mission_status END,
        settled_at = CASE WHEN v_remaining <= 0 THEN now() ELSE settled_at END,
        updated_at = now()
    WHERE id = p_mission_id;
  END IF;

  -- Wrong-envelope spending: earmark target envelope and create reimbursement obligation
  IF v_is_wrong_env THEN
    v_clearing_id := public.ensure_system_ledger_account(p_household_id, 'system_reimbursement_clearing', v_ccy);

    v_earmark_tx_id := public.post_double_entry_tx(
      p_household_id,
      'reimbursement_earmark',
      v_ccy,
      p_amount,
      'Reimbursement obligation: ' || v_target_env.name || ' -> source envelope for ' || p_description,
      v_uid,
      v_cash_owner,
      jsonb_build_array(
        jsonb_build_object('ledger_account_id', v_clearing_id, 'currency', v_ccy, 'direction', 'debit', 'amount', p_amount),
        jsonb_build_object('ledger_account_id', v_target_env.ledger_account_id, 'currency', v_ccy, 'direction', 'credit', 'amount', p_amount)
      ),
      v_target_env.ledger_account_id,
      v_clearing_id,
      NULL,
      0,
      p_occurred_at,
      v_tx_id,
      CASE WHEN p_idempotency_key IS NOT NULL THEN p_idempotency_key || '_earmark' ELSE NULL END
    );

    INSERT INTO public.reimbursements (
      household_id, mission_id, expense_id, from_envelope_id, to_envelope_id,
      responsible_user_id, currency, amount, status, earmark_transaction_id, notes
    ) VALUES (
      p_household_id, p_mission_id, v_expense_id, p_envelope_id, v_mission.source_envelope_id,
      v_cash_owner, v_ccy, p_amount, 'pending', v_earmark_tx_id,
      'Auto-created from wrong-envelope spending: ' || p_description
    );

    PERFORM public.create_notification(
      p_household_id, v_cash_owner, 'reimbursement',
      'Reimbursement required',
      'Expense "' || p_description || '" (' || p_amount || ' ' || v_ccy || ') was recorded against ' || v_target_env.name || ' using another envelope''s cash advance.',
      '/custody', 'expense', v_expense_id
    );
  END IF;

  -- Complete upcoming scheduled payment cycle and auto-create the NEXT cycle
  IF v_target_env.id IS NOT NULL AND v_target_env.scheduled_funding_enabled THEN
    SELECT * INTO v_cycle
    FROM public.scheduled_payment_cycles
    WHERE envelope_id = v_target_env.id
      AND status IN ('upcoming', 'overdue')
      AND p_amount >= (target_amount * 0.9)
    ORDER BY due_date ASC
    LIMIT 1
    FOR UPDATE;

    IF v_cycle.id IS NOT NULL THEN
      UPDATE public.scheduled_payment_cycles
      SET status = 'completed',
          paid_expense_id = v_expense_id,
          paid_at = p_occurred_at
      WHERE id = v_cycle.id;

      SELECT * INTO v_schedule
      FROM public.envelope_funding_schedules
      WHERE id = v_cycle.schedule_id
      FOR UPDATE;

      IF v_schedule.id IS NOT NULL THEN
        v_next_due := CASE v_schedule.payment_interval
          WHEN 'monthly' THEN (v_cycle.due_date + interval '1 month')::date
          WHEN 'quarterly' THEN (v_cycle.due_date + interval '3 months')::date
          WHEN 'semiannual' THEN (v_cycle.due_date + interval '6 months')::date
          WHEN 'yearly' THEN (v_cycle.due_date + interval '1 year')::date
          WHEN 'custom' THEN (v_cycle.due_date + make_interval(months => COALESCE(v_schedule.custom_interval_months, 1)))::date
          ELSE (v_cycle.due_date + interval '1 year')::date
        END;

        UPDATE public.envelope_funding_schedules
        SET next_payment_date = v_next_due,
            funding_start_date = v_cycle.due_date,
            updated_at = now()
        WHERE id = v_schedule.id;

        INSERT INTO public.scheduled_payment_cycles (
          household_id, envelope_id, schedule_id, due_date, target_amount, currency, status
        ) VALUES (
          p_household_id, v_target_env.id, v_schedule.id, v_next_due,
          v_schedule.target_payment_amount, v_ccy, 'upcoming'
        );

        FOR v_member IN
          SELECT user_id FROM public.household_members
          WHERE household_id = p_household_id AND status = 'active'
        LOOP
          PERFORM public.create_notification(
            p_household_id, v_member.user_id, 'scheduled_payment',
            'Next payment cycle created',
            v_target_env.name || ' payment completed. Next cycle due ' || v_next_due::text || ' (' || v_schedule.target_payment_amount || ' ' || v_ccy || ').',
            '/envelopes/' || v_target_env.id::text, 'envelope', v_target_env.id
          );
        END LOOP;
      END IF;
    END IF;
  END IF;

  RETURN v_expense_id;
END;
$$;

-- 2. Cancel or reject reimbursement and release clearing back to from_envelope
CREATE OR REPLACE FUNCTION public.rpc_cancel_reimbursement(
  p_household_id uuid,
  p_reimbursement_id uuid,
  p_new_status public.reimbursement_status,
  p_reason text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_reimb record;
  v_clearing_id uuid;
  v_from_env_ledger_id uuid;
  v_tx_id uuid;
BEGIN
  IF v_uid IS NULL OR NOT public.has_household_permission(p_household_id, 'settle_reimbursement') THEN
    RAISE EXCEPTION 'Unauthorized: settle_reimbursement permission required.';
  END IF;

  IF p_new_status NOT IN ('rejected', 'cancelled') THEN
    RAISE EXCEPTION 'Invalid cancellation status: %.', p_new_status;
  END IF;

  SELECT * INTO v_reimb FROM public.reimbursements
  WHERE id = p_reimbursement_id AND household_id = p_household_id
  FOR UPDATE;

  IF v_reimb.id IS NULL THEN
    RAISE EXCEPTION 'Reimbursement not found.';
  END IF;

  IF v_reimb.status NOT IN ('pending', 'awaiting_cash_transfer', 'awaiting_confirmation') THEN
    RAISE EXCEPTION 'Reimbursement in status % cannot be cancelled or rejected.', v_reimb.status;
  END IF;

  v_clearing_id := public.ensure_system_ledger_account(p_household_id, 'system_reimbursement_clearing', v_reimb.currency);
  SELECT ledger_account_id INTO v_from_env_ledger_id FROM public.envelopes WHERE id = v_reimb.from_envelope_id;

  v_tx_id := public.post_double_entry_tx(
    p_household_id,
    'reversal',
    v_reimb.currency,
    v_reimb.amount,
    'Reimbursement ' || p_new_status::text || ': ' || COALESCE(p_reason, 'Clearing released'),
    v_uid,
    v_reimb.responsible_user_id,
    jsonb_build_array(
      jsonb_build_object('ledger_account_id', v_from_env_ledger_id, 'currency', v_reimb.currency, 'direction', 'debit', 'amount', v_reimb.amount),
      jsonb_build_object('ledger_account_id', v_clearing_id, 'currency', v_reimb.currency, 'direction', 'credit', 'amount', v_reimb.amount)
    ),
    v_clearing_id,
    v_from_env_ledger_id,
    NULL,
    0,
    now(),
    v_reimb.earmark_transaction_id,
    p_idempotency_key
  );

  UPDATE public.reimbursements
  SET status = p_new_status,
      settlement_transaction_id = v_tx_id,
      notes = COALESCE(p_reason, notes),
      updated_at = now()
  WHERE id = p_reimbursement_id;

  PERFORM public.write_audit_log(
    p_household_id, v_uid, 'reimbursement.' || p_new_status::text,
    'reimbursement', p_reimbursement_id,
    jsonb_build_object('reason', p_reason, 'tx_id', v_tx_id)
  );

  RETURN v_tx_id;
END;
$$;

-- 3. Resolve reconciliation discrepancy with optional formal adjustment transaction
CREATE OR REPLACE FUNCTION public.rpc_resolve_discrepancy(
  p_household_id uuid,
  p_discrepancy_id uuid,
  p_post_adjustment boolean DEFAULT false,
  p_notes text DEFAULT NULL,
  p_idempotency_key text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_disc record;
  v_custody_id uuid;
  v_sys_disc_id uuid;
  v_abs_amt numeric;
  v_tx_id uuid := NULL;
BEGIN
  IF v_uid IS NULL OR NOT public.has_household_permission(p_household_id, 'resolve_discrepancy') THEN
    RAISE EXCEPTION 'Unauthorized: resolve_discrepancy permission required.';
  END IF;

  SELECT * INTO v_disc FROM public.financial_discrepancies
  WHERE id = p_discrepancy_id AND household_id = p_household_id
  FOR UPDATE;

  IF v_disc.id IS NULL THEN
    RAISE EXCEPTION 'Discrepancy not found.';
  END IF;

  IF v_disc.status IN ('adjusted', 'resolved') THEN
    RETURN v_disc.adjustment_transaction_id;
  END IF;

  IF p_post_adjustment AND v_disc.amount <> 0 THEN
    v_abs_amt := ABS(v_disc.amount);
    v_custody_id := public.ensure_custody_ledger_account(p_household_id, v_disc.user_id, v_disc.currency);
    v_sys_disc_id := public.ensure_system_ledger_account(p_household_id, 'system_discrepancy', v_disc.currency);

    IF v_disc.amount > 0 THEN
      -- Physical cash overage: debit custody, credit system_discrepancy
      v_tx_id := public.post_double_entry_tx(
        p_household_id, 'discrepancy_adjustment', v_disc.currency, v_abs_amt,
        'Cash reconciliation overage adjustment: ' || COALESCE(p_notes, 'Approved adjustment'),
        v_uid, v_disc.user_id,
        jsonb_build_array(
          jsonb_build_object('ledger_account_id', v_custody_id, 'currency', v_disc.currency, 'direction', 'debit', 'amount', v_abs_amt),
          jsonb_build_object('ledger_account_id', v_sys_disc_id, 'currency', v_disc.currency, 'direction', 'credit', 'amount', v_abs_amt)
        ),
        v_sys_disc_id, v_custody_id, NULL, 0, now(), NULL, p_idempotency_key
      );
    ELSE
      -- Physical cash shortage: debit system_discrepancy, credit custody
      v_tx_id := public.post_double_entry_tx(
        p_household_id, 'discrepancy_adjustment', v_disc.currency, v_abs_amt,
        'Cash reconciliation shortage adjustment: ' || COALESCE(p_notes, 'Approved adjustment'),
        v_uid, v_disc.user_id,
        jsonb_build_array(
          jsonb_build_object('ledger_account_id', v_sys_disc_id, 'currency', v_disc.currency, 'direction', 'debit', 'amount', v_abs_amt),
          jsonb_build_object('ledger_account_id', v_custody_id, 'currency', v_disc.currency, 'direction', 'credit', 'amount', v_abs_amt)
        ),
        v_custody_id, v_sys_disc_id, NULL, 0, now(), NULL, p_idempotency_key
      );
    END IF;

    UPDATE public.financial_discrepancies
    SET status = 'adjusted',
        adjustment_transaction_id = v_tx_id,
        explanation = COALESCE(p_notes, explanation),
        resolved_by = v_uid,
        resolved_at = now(),
        updated_at = now()
    WHERE id = p_discrepancy_id;
  ELSE
    UPDATE public.financial_discrepancies
    SET status = 'resolved',
        explanation = COALESCE(p_notes, explanation),
        resolved_by = v_uid,
        resolved_at = now(),
        updated_at = now()
    WHERE id = p_discrepancy_id;
  END IF;

  IF v_disc.reconciliation_id IS NOT NULL THEN
    UPDATE public.reconciliation_records
    SET status = 'resolved'
    WHERE id = v_disc.reconciliation_id;
  END IF;

  PERFORM public.write_audit_log(
    p_household_id, v_uid,
    CASE WHEN p_post_adjustment THEN 'discrepancy.adjusted' ELSE 'discrepancy.resolved' END,
    'financial_discrepancy', p_discrepancy_id,
    jsonb_build_object('notes', p_notes, 'adjustment_tx_id', v_tx_id)
  );

  RETURN v_tx_id;
END;
$$;

-- 4. Accept tokenized household invitation
CREATE OR REPLACE FUNCTION public.rpc_accept_invitation(p_token text)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_inv record;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.';
  END IF;

  SELECT * INTO v_inv
  FROM public.household_invitations
  WHERE token = btrim(p_token)
    AND accepted_at IS NULL
    AND expires_at > now()
  FOR UPDATE;

  IF v_inv.id IS NULL THEN
    RAISE EXCEPTION 'Invitation token is invalid, expired, or already used.';
  END IF;

  INSERT INTO public.profiles (id)
  VALUES (v_uid)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.household_members (household_id, user_id, role, status, invited_by)
  VALUES (v_inv.household_id, v_uid, v_inv.role, 'active', v_inv.invited_by)
  ON CONFLICT (household_id, user_id) DO UPDATE
  SET status = 'active', role = EXCLUDED.role, updated_at = now();

  UPDATE public.household_invitations
  SET accepted_by = v_uid, accepted_at = now()
  WHERE id = v_inv.id;

  INSERT INTO public.notification_preferences (household_id, user_id)
  VALUES (v_inv.household_id, v_uid)
  ON CONFLICT (household_id, user_id) DO NOTHING;

  PERFORM public.write_audit_log(
    v_inv.household_id, v_uid, 'household.invitation_accepted',
    'household_invitation', v_inv.id,
    jsonb_build_object('role', v_inv.role, 'email', v_inv.email)
  );

  RETURN v_inv.household_id;
END;
$$;

-- 5. Allow configurable non-requester approvals (1 for 2-person households, 2+ for larger)
CREATE OR REPLACE FUNCTION public.rpc_create_savings_account(
  p_household_id uuid,
  p_name text,
  p_currency text,
  p_savings_type public.savings_type DEFAULT 'emergency',
  p_target_amount numeric DEFAULT NULL,
  p_target_date date DEFAULT NULL,
  p_description text DEFAULT NULL,
  p_is_shared boolean DEFAULT true,
  p_required_approvals integer DEFAULT 2
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ccy text := upper(p_currency);
  v_ledger_id uuid;
  v_savings_id uuid;
  v_req smallint;
BEGIN
  IF v_uid IS NULL OR NOT public.has_household_permission(p_household_id, 'manage_savings') THEN
    RAISE EXCEPTION 'Unauthorized: manage_savings permission required.';
  END IF;

  -- Self-approval is always blocked inside rpc_decide_savings_withdrawal and rpc_execute_savings_withdrawal.
  -- 1 non-requester approval enables dual-party control in 2-member households; 2+ enforces 3+ member quorums.
  v_req := GREATEST(1, COALESCE(p_required_approvals, CASE WHEN p_is_shared THEN 2 ELSE 1 END));

  INSERT INTO public.ledger_accounts (household_id, kind, currency, name, is_system)
  VALUES (p_household_id, 'savings', v_ccy, btrim(p_name) || ' Savings', false)
  RETURNING id INTO v_ledger_id;

  INSERT INTO public.savings_accounts (
    household_id, ledger_account_id, name, savings_type, currency,
    target_amount, target_date, description, is_shared, required_approvals, created_by
  ) VALUES (
    p_household_id, v_ledger_id, btrim(p_name), p_savings_type, v_ccy,
    p_target_amount, p_target_date, p_description, p_is_shared, v_req, v_uid
  )
  RETURNING id INTO v_savings_id;

  RETURN v_savings_id;
END;
$$;

-- 6. Fix explicit enum casts in rpc_return_mission_cash and rpc_reject_cash_transfer
CREATE OR REPLACE FUNCTION public.rpc_return_mission_cash(
  p_household_id uuid,
  p_mission_id uuid,
  p_amount numeric,
  p_return_to_pool boolean DEFAULT false,
  p_idempotency_key text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_mission record;
  v_dest_id uuid;
  v_remaining numeric;
  v_tx_id uuid;
BEGIN
  IF v_uid IS NULL OR NOT public.is_household_member(p_household_id) THEN
    RAISE EXCEPTION 'Unauthorized.';
  END IF;

  SELECT * INTO v_mission FROM public.spending_missions
  WHERE id = p_mission_id AND household_id = p_household_id
  FOR UPDATE;

  IF v_mission.id IS NULL THEN
    RAISE EXCEPTION 'Spending mission not found.';
  END IF;

  v_remaining := v_mission.amount_withdrawn - v_mission.amount_spent - v_mission.amount_returned - v_mission.amount_transferred_out;
  IF p_amount <= 0 OR p_amount > v_remaining THEN
    RAISE EXCEPTION 'Return amount (%) must be between 0 and remaining cash (%).', p_amount, v_remaining;
  END IF;

  IF p_return_to_pool THEN
    SELECT ledger_account_id INTO v_dest_id
    FROM public.financial_accounts
    WHERE household_id = p_household_id AND is_cash_pool = true AND currency = v_mission.currency
    LIMIT 1;
    IF v_dest_id IS NULL THEN
      RAISE EXCEPTION 'Monthly Cash Pool not found for currency %.', v_mission.currency;
    END IF;
  ELSE
    SELECT ledger_account_id INTO v_dest_id
    FROM public.envelopes WHERE id = v_mission.source_envelope_id;
  END IF;

  v_tx_id := public.post_double_entry_tx(
    p_household_id,
    'cash_return',
    v_mission.currency,
    p_amount,
    CASE WHEN p_return_to_pool THEN 'Cash returned from mission to Monthly Cash Pool' ELSE 'Unspent cash returned to source envelope' END,
    v_uid,
    v_mission.custodian_user_id,
    jsonb_build_array(
      jsonb_build_object('ledger_account_id', v_dest_id, 'currency', v_mission.currency, 'direction', 'debit', 'amount', p_amount),
      jsonb_build_object('ledger_account_id', v_mission.custody_ledger_account_id, 'currency', v_mission.currency, 'direction', 'credit', 'amount', p_amount)
    ),
    v_mission.custody_ledger_account_id,
    v_dest_id,
    NULL,
    0,
    now(),
    NULL,
    p_idempotency_key
  );

  v_remaining := v_remaining - p_amount;
  UPDATE public.spending_missions
  SET amount_returned = amount_returned + p_amount,
      status = CASE WHEN v_remaining <= 0 THEN 'settled'::public.mission_status ELSE 'partially_settled'::public.mission_status END,
      settled_at = CASE WHEN v_remaining <= 0 THEN now() ELSE settled_at END,
      updated_at = now()
  WHERE id = p_mission_id;

  INSERT INTO public.receipt_confirmations (
    household_id, entity_type, entity_id, confirmed_by, amount, currency, notes
  ) VALUES (
    p_household_id, 'cash_return', p_mission_id, v_uid, p_amount, v_mission.currency,
    CASE WHEN p_return_to_pool THEN 'Returned to pool' ELSE 'Returned to envelope' END
  );

  RETURN v_tx_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.rpc_reject_cash_transfer(
  p_household_id uuid,
  p_transfer_id uuid,
  p_reason text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ct record;
BEGIN
  IF v_uid IS NULL OR NOT public.is_household_member(p_household_id) THEN
    RAISE EXCEPTION 'Unauthorized.';
  END IF;

  SELECT * INTO v_ct FROM public.cash_transfers
  WHERE id = p_transfer_id AND household_id = p_household_id
  FOR UPDATE;

  IF v_ct.id IS NULL OR v_ct.status <> 'pending' THEN
    RAISE EXCEPTION 'Pending cash transfer not found.';
  END IF;

  IF v_ct.to_user_id <> v_uid AND v_ct.from_user_id <> v_uid THEN
    RAISE EXCEPTION 'Only sender or recipient can cancel/reject this transfer.';
  END IF;

  UPDATE public.cash_transfers
  SET status = CASE WHEN v_uid = v_ct.to_user_id THEN 'rejected'::public.cash_transfer_status ELSE 'cancelled'::public.cash_transfer_status END,
      rejected_reason = p_reason,
      updated_at = now()
  WHERE id = p_transfer_id;
END;
$$;
