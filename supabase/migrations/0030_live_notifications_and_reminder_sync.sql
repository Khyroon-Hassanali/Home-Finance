-- Vellum Migration 0030: Realtime Notifications, Ledger Activity Alerts & On-Demand Reminder Sync
-- Strictly additive & idempotent — zero destructive DDL.

-- =============================================================================
-- 1. ENABLE SUPABASE REALTIME ON public.notifications
-- =============================================================================

ALTER TABLE public.notifications REPLICA IDENTITY FULL;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = 'notifications'
    ) THEN
      ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
    END IF;
  END IF;
END $$;

-- =============================================================================
-- 2. SELF-INSERT RLS POLICY (fixes /api/notifications/test for signed-in users)
-- =============================================================================

DROP POLICY IF EXISTS notifications_insert_self ON public.notifications;
CREATE POLICY notifications_insert_self
  ON public.notifications
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = (SELECT auth.uid())
    AND public.is_household_member(household_id)
  );

-- =============================================================================
-- 3. PREFERENCE-AWARE public.create_notification(...)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.create_notification(
  p_household_id uuid,
  p_user_id uuid,
  p_category text,
  p_title text,
  p_body text,
  p_action_url text DEFAULT NULL,
  p_entity_type text DEFAULT NULL,
  p_entity_id uuid DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_in_app boolean;
  v_cats jsonb;
BEGIN
  SELECT in_app_enabled, enabled_categories
  INTO v_in_app, v_cats
  FROM public.notification_preferences
  WHERE household_id = p_household_id
    AND user_id = p_user_id
  LIMIT 1;

  IF FOUND THEN
    IF v_in_app IS FALSE THEN
      RETURN;
    END IF;
    IF v_cats IS NOT NULL
       AND v_cats ? p_category
       AND lower(COALESCE(v_cats ->> p_category, 'true')) = 'false' THEN
      RETURN;
    END IF;
  END IF;

  INSERT INTO public.notifications (
    household_id, user_id, category, title, body, action_url, entity_type, entity_id
  ) VALUES (
    p_household_id, p_user_id, p_category, p_title, p_body, p_action_url, p_entity_type, p_entity_id
  );
END;
$$;

-- =============================================================================
-- 4. AUTOMATIC ACTIVITY NOTIFICATIONS ON LEDGER TRANSACTIONS
-- =============================================================================

CREATE OR REPLACE FUNCTION public.notify_on_ledger_transaction()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_actor text;
  v_amt_text text;
  v_restrict_to_admin boolean := false;
  v_hide_crypto boolean := false;
  v_hh_creator uuid;
  v_member record;
  v_env record;
  v_env_post_bal numeric;
  v_env_bal_text text;
BEGIN
  IF NEW.status <> 'completed' THEN
    RETURN NEW;
  END IF;

  IF NEW.tx_type NOT IN ('income', 'expense', 'envelope_allocation', 'savings_contribution') THEN
    RETURN NEW;
  END IF;

  BEGIN
    SELECT
      h.created_by,
      COALESCE((h.hidden_features ->> 'hide_crypto')::boolean, false)
    INTO v_hh_creator, v_hide_crypto
    FROM public.households h
    WHERE h.id = NEW.household_id;

    -- Do not leak hidden-by-super-admin or hidden-crypto transactions to regular members
    IF EXISTS (
      SELECT 1
      FROM public.financial_accounts fa
      WHERE fa.household_id = NEW.household_id
        AND fa.ledger_account_id IN (NEW.source_ledger_account_id, NEW.destination_ledger_account_id)
        AND (
          fa.is_hidden_by_super_admin = true
          OR (
            v_hide_crypto = true
            AND (
              fa.account_type::text = 'crypto'
              OR EXISTS (
                SELECT 1 FROM public.currencies c
                WHERE c.code = fa.currency AND c.is_crypto = true
              )
            )
          )
        )
    ) THEN
      v_restrict_to_admin := true;
    END IF;

    SELECT COALESCE(NULLIF(btrim(p.full_name), ''), split_part(COALESCE(p.email, ''), '@', 1), 'A member')
    INTO v_actor
    FROM public.profiles p
    WHERE p.id = NEW.initiated_by;
    v_actor := COALESCE(NULLIF(btrim(v_actor), ''), 'A member');

    v_amt_text := rtrim(rtrim(to_char(round(NEW.amount, 2), 'FM999,999,999,990.00'), '0'), '.')
      || ' ' || NEW.currency;

    IF NEW.tx_type = 'income' THEN
      FOR v_member IN
        SELECT hm.user_id, hm.is_super_admin
        FROM public.household_members hm
        WHERE hm.household_id = NEW.household_id
          AND hm.status = 'active'
      LOOP
        IF v_restrict_to_admin AND NOT (v_member.is_super_admin OR v_member.user_id = v_hh_creator) THEN
          CONTINUE;
        END IF;
        PERFORM public.create_notification(
          NEW.household_id,
          v_member.user_id,
          'salary_reminder',
          'Income recorded',
          v_actor || ' recorded ' || v_amt_text || ' — ' || COALESCE(NULLIF(btrim(NEW.description), ''), 'Household income'),
          '/income',
          'ledger_transaction',
          NEW.id
        );
      END LOOP;

    ELSIF NEW.tx_type = 'envelope_allocation' THEN
      FOR v_member IN
        SELECT hm.user_id, hm.is_super_admin
        FROM public.household_members hm
        WHERE hm.household_id = NEW.household_id
          AND hm.status = 'active'
      LOOP
        IF v_restrict_to_admin AND NOT (v_member.is_super_admin OR v_member.user_id = v_hh_creator) THEN
          CONTINUE;
        END IF;
        PERFORM public.create_notification(
          NEW.household_id,
          v_member.user_id,
          'budget_allocation',
          'Budget allocated',
          v_actor || ' allocated ' || v_amt_text || ' — ' || COALESCE(NULLIF(btrim(NEW.description), ''), 'Envelope allocation'),
          '/envelopes',
          'ledger_transaction',
          NEW.id
        );
      END LOOP;

    ELSIF NEW.tx_type = 'savings_contribution' THEN
      FOR v_member IN
        SELECT hm.user_id, hm.is_super_admin
        FROM public.household_members hm
        WHERE hm.household_id = NEW.household_id
          AND hm.status = 'active'
      LOOP
        IF v_restrict_to_admin AND NOT (v_member.is_super_admin OR v_member.user_id = v_hh_creator) THEN
          CONTINUE;
        END IF;
        PERFORM public.create_notification(
          NEW.household_id,
          v_member.user_id,
          'savings_approval',
          'Savings contribution',
          v_actor || ' added ' || v_amt_text || ' to savings — ' || COALESCE(NULLIF(btrim(NEW.description), ''), 'Savings deposit'),
          '/savings',
          'ledger_transaction',
          NEW.id
        );
      END LOOP;

    ELSIF NEW.tx_type = 'expense' THEN
      -- Notify other active household members about the expense
      FOR v_member IN
        SELECT hm.user_id, hm.is_super_admin
        FROM public.household_members hm
        WHERE hm.household_id = NEW.household_id
          AND hm.status = 'active'
          AND hm.user_id <> NEW.initiated_by
      LOOP
        IF v_restrict_to_admin AND NOT (v_member.is_super_admin OR v_member.user_id = v_hh_creator) THEN
          CONTINUE;
        END IF;
        PERFORM public.create_notification(
          NEW.household_id,
          v_member.user_id,
          'expense_reminder',
          'Expense recorded',
          v_actor || ' spent ' || v_amt_text || ' — ' || COALESCE(NULLIF(btrim(NEW.description), ''), 'Expense'),
          '/expenses',
          'ledger_transaction',
          NEW.id
        );
      END LOOP;

      -- Notify everyone if the source envelope is now depleted (<= 0)
      IF NEW.source_ledger_account_id IS NOT NULL THEN
        SELECT e.id, e.name, e.currency, la.cached_balance
        INTO v_env
        FROM public.envelopes e
        JOIN public.ledger_accounts la ON la.id = e.ledger_account_id
        WHERE e.household_id = NEW.household_id
          AND e.ledger_account_id = NEW.source_ledger_account_id
          AND e.status = 'active'
        LIMIT 1;

        -- Note: AFTER INSERT on ledger_transactions runs BEFORE ledger_entries
        -- updates cached_balance inside post_double_entry_tx, so subtract NEW.amount
        -- to get the exact post-expense balance.
        IF FOUND THEN
          v_env_post_bal := v_env.cached_balance - NEW.amount;
          IF v_env_post_bal <= 0 THEN
            v_env_bal_text := rtrim(rtrim(to_char(round(v_env_post_bal, 2), 'FM999,999,999,990.00'), '0'), '.')
              || ' ' || v_env.currency;
            FOR v_member IN
              SELECT hm.user_id, hm.is_super_admin
              FROM public.household_members hm
              WHERE hm.household_id = NEW.household_id
                AND hm.status = 'active'
            LOOP
              PERFORM public.create_notification(
                NEW.household_id,
                v_member.user_id,
                'underfunded_envelope',
                'Envelope depleted: ' || v_env.name,
                v_env.name || ' is now at ' || v_env_bal_text || '.',
                '/envelopes/' || v_env.id::text,
                'envelope',
                v_env.id
              );
            END LOOP;
          END IF;
        END IF;
      END IF;
    END IF;
  EXCEPTION WHEN OTHERS THEN
    -- Never roll back a valid financial transaction because of notification delivery
    NULL;
  END;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.notify_on_ledger_transaction() FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION public.notify_on_ledger_transaction() FROM authenticated;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE EXECUTE ON FUNCTION public.notify_on_ledger_transaction() FROM anon';
  END IF;
END $$;

DROP TRIGGER IF EXISTS trg_notify_on_ledger_transaction ON public.ledger_transactions;
CREATE TRIGGER trg_notify_on_ledger_transaction
  AFTER INSERT ON public.ledger_transactions
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_on_ledger_transaction();

-- =============================================================================
-- 5. ON-DEMAND DAILY REMINDER SYNC RPC (deduplicated once per day per user)
-- =============================================================================

CREATE OR REPLACE FUNCTION public.rpc_sync_household_reminders(
  p_household_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_today date := current_date;
  v_day_start timestamptz := date_trunc('day', now());
  v_soon date := current_date + 7;
  v_base_ccy text;
  v_salary_day integer;
  v_start_day integer;
  v_today_day integer := EXTRACT(DAY FROM current_date)::integer;
  v_created integer := 0;
  v_before integer := 0;
  v_after integer := 0;
  v_member record;
  v_row record;
  v_title text;
  v_body text;
  v_underfunded_count integer := 0;
  v_underfunded_shortfall numeric := 0;
  v_pending_sav integer := 0;
  v_pending_reimb integer := 0;
  v_overdue_missions integer := 0;
BEGIN
  IF v_uid IS NOT NULL AND NOT public.is_household_member(p_household_id) THEN
    RAISE EXCEPTION 'Unauthorized: household membership required.';
  END IF;

  SELECT base_currency, expected_salary_day, budget_start_day
  INTO v_base_ccy, v_salary_day, v_start_day
  FROM public.households
  WHERE id = p_household_id;

  IF v_base_ccy IS NULL THEN
    RETURN jsonb_build_object('created', 0);
  END IF;

  SELECT count(*)::integer INTO v_before
  FROM public.notifications
  WHERE household_id = p_household_id
    AND created_at >= v_day_start;

  -- A. Upcoming / overdue scheduled envelope payment cycles (within 7 days)
  FOR v_row IN
    SELECT spc.id, spc.due_date, spc.target_amount, spc.currency, e.name AS env_name, e.id AS env_id
    FROM public.scheduled_payment_cycles spc
    JOIN public.envelopes e ON e.id = spc.envelope_id
    WHERE spc.household_id = p_household_id
      AND spc.status IN ('upcoming', 'overdue')
      AND spc.due_date <= v_soon
    ORDER BY spc.due_date ASC
    LIMIT 10
  LOOP
    v_title := CASE
      WHEN v_row.due_date < v_today THEN 'Overdue payment: ' || v_row.env_name
      ELSE 'Upcoming payment: ' || v_row.env_name
    END;
    v_body := rtrim(rtrim(to_char(round(v_row.target_amount, 2), 'FM999,999,999,990.00'), '0'), '.')
      || ' ' || v_row.currency || ' due ' || to_char(v_row.due_date, 'DD Mon YYYY') || '.';

    FOR v_member IN
      SELECT user_id FROM public.household_members
      WHERE household_id = p_household_id AND status = 'active'
    LOOP
      IF NOT EXISTS (
        SELECT 1 FROM public.notifications n
        WHERE n.household_id = p_household_id
          AND n.user_id = v_member.user_id
          AND n.category = 'upcoming_payment'
          AND n.title = v_title
          AND n.created_at >= v_day_start
      ) THEN
        PERFORM public.create_notification(
          p_household_id, v_member.user_id, 'upcoming_payment',
          v_title, v_body, '/envelopes/' || v_row.env_id::text, 'scheduled_payment_cycle', v_row.id
        );
        v_created := v_created + 1;
      END IF;
    END LOOP;
  END LOOP;

  -- B. Underfunded active envelopes summary (base currency)
  SELECT
    count(*)::integer,
    COALESCE(SUM(GREATEST(0, e.monthly_target - la.cached_balance)), 0)
  INTO v_underfunded_count, v_underfunded_shortfall
  FROM public.envelopes e
  JOIN public.ledger_accounts la ON la.id = e.ledger_account_id
  WHERE e.household_id = p_household_id
    AND e.status = 'active'
    AND e.currency = v_base_ccy
    AND e.monthly_target > 0
    AND la.cached_balance < e.monthly_target;

  IF v_underfunded_count > 0 THEN
    v_title := 'Underfunded envelopes (' || v_underfunded_count::text || ')';
    v_body := 'Total shortfall of '
      || rtrim(rtrim(to_char(round(v_underfunded_shortfall, 2), 'FM999,999,999,990.00'), '0'), '.')
      || ' ' || v_base_ccy || ' across ' || v_underfunded_count::text || ' active envelope(s).';

    FOR v_member IN
      SELECT user_id FROM public.household_members
      WHERE household_id = p_household_id AND status = 'active'
    LOOP
      IF NOT EXISTS (
        SELECT 1 FROM public.notifications n
        WHERE n.household_id = p_household_id
          AND n.user_id = v_member.user_id
          AND n.category = 'underfunded_envelope'
          AND n.title = v_title
          AND n.created_at >= v_day_start
      ) THEN
        PERFORM public.create_notification(
          p_household_id, v_member.user_id, 'underfunded_envelope',
          v_title, v_body, '/envelopes', 'household', p_household_id
        );
        v_created := v_created + 1;
      END IF;
    END LOOP;
  END IF;

  -- C. Upcoming / overdue recurring bills (within 7 days)
  IF to_regclass('public.recurring_bills') IS NOT NULL THEN
    FOR v_row IN
      SELECT id, name, next_due_date, expected_amount, currency
      FROM public.recurring_bills
      WHERE household_id = p_household_id
        AND status = 'active'
        AND next_due_date <= v_soon
      ORDER BY next_due_date ASC
      LIMIT 10
    LOOP
      v_title := CASE
        WHEN v_row.next_due_date < v_today THEN 'Overdue bill: ' || v_row.name
        ELSE 'Upcoming bill: ' || v_row.name
      END;
      v_body := rtrim(rtrim(to_char(round(v_row.expected_amount, 2), 'FM999,999,999,990.00'), '0'), '.')
        || ' ' || v_row.currency || ' due ' || to_char(v_row.next_due_date, 'DD Mon YYYY') || '.';

      FOR v_member IN
        SELECT user_id FROM public.household_members
        WHERE household_id = p_household_id AND status = 'active'
      LOOP
        IF NOT EXISTS (
          SELECT 1 FROM public.notifications n
          WHERE n.household_id = p_household_id
            AND n.user_id = v_member.user_id
            AND n.category = 'upcoming_payment'
            AND n.title = v_title
            AND n.created_at >= v_day_start
        ) THEN
          PERFORM public.create_notification(
            p_household_id, v_member.user_id, 'upcoming_payment',
            v_title, v_body, '/bills', 'recurring_bill', v_row.id
          );
          v_created := v_created + 1;
        END IF;
      END LOOP;
    END LOOP;
  END IF;

  -- D. Pending savings withdrawal approvals
  SELECT count(*)::integer INTO v_pending_sav
  FROM public.savings_withdrawal_requests
  WHERE household_id = p_household_id
    AND status = 'pending_approval';

  IF v_pending_sav > 0 THEN
    v_title := 'Pending savings approvals (' || v_pending_sav::text || ')';
    v_body := 'There are ' || v_pending_sav::text || ' savings withdrawal request(s) awaiting approval.';
    FOR v_member IN
      SELECT user_id FROM public.household_members
      WHERE household_id = p_household_id AND status = 'active'
    LOOP
      IF NOT EXISTS (
        SELECT 1 FROM public.notifications n
        WHERE n.household_id = p_household_id
          AND n.user_id = v_member.user_id
          AND n.category = 'savings_approval'
          AND n.title = v_title
          AND n.created_at >= v_day_start
      ) THEN
        PERFORM public.create_notification(
          p_household_id, v_member.user_id, 'savings_approval',
          v_title, v_body, '/savings', 'household', p_household_id
        );
        v_created := v_created + 1;
      END IF;
    END LOOP;
  END IF;

  -- E. Pending reimbursements
  SELECT count(*)::integer INTO v_pending_reimb
  FROM public.reimbursements
  WHERE household_id = p_household_id
    AND status IN ('pending', 'awaiting_cash_transfer', 'awaiting_confirmation');

  IF v_pending_reimb > 0 THEN
    v_title := 'Pending reimbursements (' || v_pending_reimb::text || ')';
    v_body := v_pending_reimb::text || ' envelope reimbursement(s) need settlement or confirmation.';
    FOR v_member IN
      SELECT user_id FROM public.household_members
      WHERE household_id = p_household_id AND status = 'active'
    LOOP
      IF NOT EXISTS (
        SELECT 1 FROM public.notifications n
        WHERE n.household_id = p_household_id
          AND n.user_id = v_member.user_id
          AND n.category = 'reimbursement'
          AND n.title = v_title
          AND n.created_at >= v_day_start
      ) THEN
        PERFORM public.create_notification(
          p_household_id, v_member.user_id, 'reimbursement',
          v_title, v_body, '/custody', 'household', p_household_id
        );
        v_created := v_created + 1;
      END IF;
    END LOOP;
  END IF;

  -- F. Overdue spending missions
  SELECT count(*)::integer INTO v_overdue_missions
  FROM public.spending_missions
  WHERE household_id = p_household_id
    AND status IN ('open', 'partially_settled')
    AND expected_completion_date < v_today;

  IF v_overdue_missions > 0 THEN
    v_title := 'Unsettled spending missions (' || v_overdue_missions::text || ')';
    v_body := v_overdue_missions::text || ' cash spending mission(s) passed their expected completion date.';
    FOR v_member IN
      SELECT user_id FROM public.household_members
      WHERE household_id = p_household_id AND status = 'active'
    LOOP
      IF NOT EXISTS (
        SELECT 1 FROM public.notifications n
        WHERE n.household_id = p_household_id
          AND n.user_id = v_member.user_id
          AND n.category = 'cash_custody'
          AND n.title = v_title
          AND n.created_at >= v_day_start
      ) THEN
        PERFORM public.create_notification(
          p_household_id, v_member.user_id, 'cash_custody',
          v_title, v_body, '/custody', 'household', p_household_id
        );
        v_created := v_created + 1;
      END IF;
    END LOOP;
  END IF;

  -- G. Salary / budget start day reminder (within 1 day)
  IF (v_salary_day IS NOT NULL AND abs(v_today_day - v_salary_day) <= 1) THEN
    v_title := 'Salary funding check-in';
    v_body := 'Your expected salary day is around day ' || v_salary_day::text || '. Record income and allocate your envelopes.';
    FOR v_member IN
      SELECT user_id FROM public.household_members
      WHERE household_id = p_household_id AND status = 'active'
    LOOP
      IF NOT EXISTS (
        SELECT 1 FROM public.notifications n
        WHERE n.household_id = p_household_id
          AND n.user_id = v_member.user_id
          AND n.category = 'salary_reminder'
          AND n.title = v_title
          AND n.created_at >= v_day_start
      ) THEN
        PERFORM public.create_notification(
          p_household_id, v_member.user_id, 'salary_reminder',
          v_title, v_body, '/income', 'household', p_household_id
        );
        v_created := v_created + 1;
      END IF;
    END LOOP;
  ELSIF (v_start_day IS NOT NULL AND abs(v_today_day - v_start_day) <= 1) THEN
    v_title := 'New budget period starting';
    v_body := 'Review unused envelope balances and allocate funds for your new budget period.';
    FOR v_member IN
      SELECT user_id FROM public.household_members
      WHERE household_id = p_household_id AND status = 'active'
    LOOP
      IF NOT EXISTS (
        SELECT 1 FROM public.notifications n
        WHERE n.household_id = p_household_id
          AND n.user_id = v_member.user_id
          AND n.category = 'budget_allocation'
          AND n.title = v_title
          AND n.created_at >= v_day_start
      ) THEN
        PERFORM public.create_notification(
          p_household_id, v_member.user_id, 'budget_allocation',
          v_title, v_body, '/envelopes', 'household', p_household_id
        );
        v_created := v_created + 1;
      END IF;
    END LOOP;
  END IF;

  SELECT count(*)::integer INTO v_after
  FROM public.notifications
  WHERE household_id = p_household_id
    AND created_at >= v_day_start;

  v_created := GREATEST(0, v_after - v_before);
  RETURN jsonb_build_object('created', v_created);
END;
$$;

REVOKE ALL ON FUNCTION public.rpc_sync_household_reminders(uuid) FROM PUBLIC;
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE EXECUTE ON FUNCTION public.rpc_sync_household_reminders(uuid) FROM anon';
  END IF;
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.rpc_sync_household_reminders(uuid) TO authenticated';
  END IF;
END $$;

DO $$
BEGIN
  PERFORM pg_notify('pgrst', 'reload schema');
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;
