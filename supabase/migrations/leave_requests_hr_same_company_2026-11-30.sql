-- Leave requests stay inside one organization and go to that organization's HR.
-- A company admin is included only when that organization has no HR user.
-- Other organizations are never notified and never emailed.

CREATE OR REPLACE FUNCTION public.leave_request_recipients(p_requester UUID)
RETURNS TABLE(id UUID, email TEXT, full_name TEXT)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
    WITH requester AS (
        SELECT u.id, u.company_id, u.is_demo
        FROM public.users u
        WHERE u.id = p_requester
    ),
    hr AS (
        SELECT u.id, u.email, u.full_name
        FROM public.users u
        JOIN requester r ON true
        WHERE u.id <> r.id
          AND u.role = 'hr'::public.user_role
          AND (
              (r.is_demo AND u.is_demo)
              OR (
                  NOT r.is_demo
                  AND r.company_id IS NOT NULL
                  AND u.company_id = r.company_id
                  AND u.is_demo = false
              )
          )
    )
    SELECT hr.id, hr.email, hr.full_name FROM hr
    UNION ALL
    SELECT u.id, u.email, u.full_name
    FROM public.users u
    JOIN requester r ON true
    WHERE NOT EXISTS (SELECT 1 FROM hr)
      AND u.id <> r.id
      AND u.role = 'admin'::public.user_role
      AND (
          (r.is_demo AND u.is_demo)
          OR (
              NOT r.is_demo
              AND r.company_id IS NOT NULL
              AND u.company_id = r.company_id
              AND u.is_demo = false
          )
      );
$$;

REVOKE ALL ON FUNCTION public.leave_request_recipients(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.leave_request_recipients(UUID) FROM anon, authenticated;

CREATE OR REPLACE FUNCTION public.submit_leave_request(
    p_leave_type public.leave_type,
    p_start DATE,
    p_end DATE,
    p_reason TEXT DEFAULT NULL,
    p_custom_type TEXT DEFAULT NULL
)
RETURNS JSONB AS $$
DECLARE
    v_days NUMERIC;
    v_id UUID;
    v_year INTEGER := EXTRACT(YEAR FROM p_start)::INTEGER;
    v_bal public.leave_balances%ROWTYPE;
    v_emp_name TEXT;
    v_role public.user_role;
    v_company UUID;
    v_demo BOOLEAN;
    v_custom TEXT := NULLIF(btrim(COALESCE(p_custom_type, '')), '');
    v_label TEXT;
    v_recipients JSONB := '[]'::jsonb;
    v_rec RECORD;
BEGIN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;
    IF p_end < p_start THEN RAISE EXCEPTION 'End date must be on or after start date'; END IF;
    v_days := public.count_weekdays(p_start, p_end);
    IF v_days <= 0 THEN RAISE EXCEPTION 'Leave must include at least one weekday'; END IF;

    IF p_leave_type = 'other' THEN
        IF v_custom IS NULL THEN
            RAISE EXCEPTION 'Please write the type of leave';
        END IF;
        IF char_length(v_custom) > 80 THEN
            RAISE EXCEPTION 'Leave type must be 80 characters or fewer';
        END IF;
    ELSE
        v_custom := NULL;
    END IF;

    SELECT full_name, role, company_id, COALESCE(is_demo, false)
    INTO v_emp_name, v_role, v_company, v_demo
    FROM public.users
    WHERE id = auth.uid();

    IF NOT v_demo AND v_company IS NULL THEN
        RAISE EXCEPTION 'Account not linked to a company';
    END IF;

    PERFORM public.ensure_leave_balance(auth.uid(), v_year);
    SELECT * INTO v_bal FROM public.leave_balances WHERE user_id = auth.uid() AND year = v_year FOR UPDATE;

    IF p_leave_type = 'annual' AND (v_bal.annual_allowance - v_bal.annual_used) < v_days THEN
        RAISE EXCEPTION 'Not enough annual leave (need %, have % remaining)', v_days, (v_bal.annual_allowance - v_bal.annual_used);
    END IF;
    IF p_leave_type = 'sick' AND (v_bal.sick_allowance - v_bal.sick_used) < v_days THEN
        RAISE EXCEPTION 'Not enough sick leave (need %, have % remaining)', v_days, (v_bal.sick_allowance - v_bal.sick_used);
    END IF;

    INSERT INTO public.leave_requests (user_id, leave_type, start_date, end_date, days_count, reason, leave_custom_type)
    VALUES (auth.uid(), p_leave_type, p_start, p_end, v_days, p_reason, v_custom)
    RETURNING id INTO v_id;

    v_label := CASE
        WHEN p_leave_type = 'other' THEN v_custom
        ELSE p_leave_type::TEXT
    END;

    FOR v_rec IN
        SELECT r.id, r.email, r.full_name
        FROM public.leave_request_recipients(auth.uid()) r
    LOOP
        v_recipients := v_recipients || jsonb_build_array(
            jsonb_build_object('email', v_rec.email, 'name', COALESCE(v_rec.full_name, 'HR'))
        );
        PERFORM public.create_system_notification(
            v_rec.id,
            'Leave Request',
            COALESCE(v_emp_name, 'A team member') || ' requested ' || v_label || ' leave (' || v_days || ' days).',
            'info'::notification_type,
            jsonb_build_object(
                'kind', 'leave',
                'leaveId', v_id,
                'userId', auth.uid(),
                'search', COALESCE(v_emp_name, ''),
                'adminTab', 'leave'
            )
        );
    END LOOP;

    RETURN jsonb_build_object(
        'request_id', v_id,
        'employee_name', v_emp_name,
        'leave_type', p_leave_type,
        'leave_custom_type', v_custom,
        'start_date', p_start,
        'end_date', p_end,
        'days_count', v_days,
        'reason', p_reason,
        'requester_role', v_role,
        'manager_email', NULL,
        'manager_name', NULL,
        'hr_recipients', v_recipients,
        'admin_recipients', v_recipients
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

GRANT EXECUTE ON FUNCTION public.submit_leave_request(public.leave_type, DATE, DATE, TEXT, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.review_leave_request(
    p_request_id UUID,
    p_approve BOOLEAN,
    p_notes TEXT DEFAULT NULL
)
RETURNS VOID AS $$
DECLARE
    req public.leave_requests%ROWTYPE;
    v_year INTEGER;
    v_label TEXT;
BEGIN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;

    SELECT * INTO req FROM public.leave_requests WHERE id = p_request_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Request not found'; END IF;
    IF to_regprocedure('public.enforce_demo_isolation(uuid)') IS NOT NULL THEN
        PERFORM public.enforce_demo_isolation(req.user_id);
    END IF;
    IF req.status <> 'pending' THEN RAISE EXCEPTION 'Request already reviewed'; END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.leave_request_recipients(req.user_id) r
        WHERE r.id = auth.uid()
    ) THEN
        RAISE EXCEPTION 'Leave is reviewed by HR in this organization';
    END IF;

    v_label := CASE
        WHEN req.leave_type = 'other' THEN COALESCE(NULLIF(btrim(req.leave_custom_type), ''), 'other')
        ELSE req.leave_type::TEXT
    END;

    IF p_approve THEN
        v_year := EXTRACT(YEAR FROM req.start_date)::INTEGER;
        PERFORM public.ensure_leave_balance(req.user_id, v_year);
        IF req.leave_type = 'annual' THEN
            UPDATE public.leave_balances SET annual_used = annual_used + req.days_count
            WHERE user_id = req.user_id AND year = v_year;
        ELSIF req.leave_type = 'sick' THEN
            UPDATE public.leave_balances SET sick_used = sick_used + req.days_count
            WHERE user_id = req.user_id AND year = v_year;
        END IF;

        INSERT INTO public.attendance_records (
            user_id, attendance_date, status, approval_status, marked_by, reviewed_by, reviewed_at, notes
        )
        SELECT
            req.user_id,
            d::DATE,
            'absent',
            'approved',
            auth.uid(),
            auth.uid(),
            timezone('utc'::text, now()),
            'Approved leave: ' || v_label
        FROM generate_series(req.start_date, req.end_date, '1 day'::interval) d
        ON CONFLICT (user_id, attendance_date) DO UPDATE
        SET
            status = 'absent',
            approval_status = 'approved',
            notes = EXCLUDED.notes,
            reviewed_by = EXCLUDED.reviewed_by,
            reviewed_at = EXCLUDED.reviewed_at
        WHERE public.attendance_records.clock_in_at IS NULL;
    END IF;

    UPDATE public.leave_requests SET
        status = CASE WHEN p_approve THEN 'approved'::public.approval_status ELSE 'rejected'::public.approval_status END,
        reviewed_by = auth.uid(),
        reviewed_at = timezone('utc'::text, now()),
        review_notes = p_notes
    WHERE id = p_request_id;

    PERFORM public.create_system_notification(
        req.user_id,
        CASE WHEN p_approve THEN 'Leave Approved' ELSE 'Leave Rejected' END,
        CASE
            WHEN p_approve THEN
                'Your ' || v_label || ' leave (' || req.start_date::TEXT || ' to ' || req.end_date::TEXT
                || ') was approved. Each selected day is marked as leave.'
            ELSE
                'Your ' || v_label || ' leave (' || req.start_date::TEXT || ' to ' || req.end_date::TEXT || ') was rejected.'
        END,
        CASE WHEN p_approve THEN 'info'::notification_type ELSE 'alert'::notification_type END,
        jsonb_build_object('kind', 'leave', 'leaveId', p_request_id, 'userId', req.user_id, 'adminTab', 'leave')
    );
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

GRANT EXECUTE ON FUNCTION public.review_leave_request(UUID, BOOLEAN, TEXT) TO authenticated;

DROP FUNCTION IF EXISTS public.get_pending_leave_requests();

CREATE OR REPLACE FUNCTION public.get_pending_leave_requests()
RETURNS TABLE(
    id UUID,
    user_id UUID,
    leave_type public.leave_type,
    leave_custom_type TEXT,
    start_date DATE,
    end_date DATE,
    days_count NUMERIC,
    reason TEXT,
    status public.approval_status,
    created_at TIMESTAMPTZ,
    employee_name TEXT,
    employee_email TEXT,
    employee_role TEXT
) AS $$
BEGIN
    IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Not authenticated'; END IF;

    RETURN QUERY
    SELECT
        lr.id, lr.user_id, lr.leave_type, lr.leave_custom_type, lr.start_date, lr.end_date,
        lr.days_count, lr.reason, lr.status, lr.created_at,
        u.full_name, u.email, u.role::TEXT
    FROM public.leave_requests lr
    JOIN public.users u ON u.id = lr.user_id
    WHERE lr.status = 'pending'::public.approval_status
      AND EXISTS (
          SELECT 1
          FROM public.leave_request_recipients(lr.user_id) r
          WHERE r.id = auth.uid()
      )
    ORDER BY lr.created_at DESC;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

GRANT EXECUTE ON FUNCTION public.get_pending_leave_requests() TO authenticated;

NOTIFY pgrst, 'reload schema';
