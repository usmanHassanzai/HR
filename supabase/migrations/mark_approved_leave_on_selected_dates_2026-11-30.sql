-- When HR or admin approves leave, mark every selected date as leave.
-- The day after the last selected date stays a normal workday.
-- A day the person already checked in is left as it is.

CREATE OR REPLACE FUNCTION public.review_leave_request(
    p_request_id UUID,
    p_approve BOOLEAN,
    p_notes TEXT DEFAULT NULL
)
RETURNS VOID AS $$
DECLARE
    req public.leave_requests%ROWTYPE;
    req_role public.user_role;
    v_year INTEGER;
    v_label TEXT;
BEGIN
    SELECT * INTO req FROM public.leave_requests WHERE id = p_request_id FOR UPDATE;
    IF NOT FOUND THEN RAISE EXCEPTION 'Request not found'; END IF;
    IF to_regprocedure('public.enforce_demo_isolation(uuid)') IS NOT NULL THEN
        PERFORM public.enforce_demo_isolation(req.user_id);
    END IF;
    IF req.status <> 'pending' THEN RAISE EXCEPTION 'Request already reviewed'; END IF;

    SELECT role INTO req_role FROM public.users WHERE id = req.user_id;

    IF req_role IN ('manager'::public.user_role, 'hr'::public.user_role) THEN
        IF NOT EXISTS (
            SELECT 1 FROM public.users u
            WHERE u.id = auth.uid() AND u.role = 'admin'::public.user_role
        ) THEN
            RAISE EXCEPTION 'Manager/HR leave must be approved by admin';
        END IF;
    ELSE
        IF NOT public.is_admin(auth.uid()) AND NOT public.is_manager_of(auth.uid(), req.user_id) THEN
            RAISE EXCEPTION 'Unauthorized';
        END IF;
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

-- Already-approved leave gets the same day-by-day mark.
INSERT INTO public.attendance_records (
    user_id, attendance_date, status, approval_status, reviewed_by, reviewed_at, notes
)
SELECT
    lr.user_id,
    d::DATE,
    'absent',
    'approved',
    lr.reviewed_by,
    COALESCE(lr.reviewed_at, timezone('utc'::text, now())),
    'Approved leave: ' || CASE
        WHEN lr.leave_type = 'other' THEN COALESCE(NULLIF(btrim(lr.leave_custom_type), ''), 'other')
        ELSE lr.leave_type::TEXT
    END
FROM public.leave_requests lr
CROSS JOIN LATERAL generate_series(lr.start_date, lr.end_date, '1 day'::interval) AS d
WHERE lr.status = 'approved'
ON CONFLICT (user_id, attendance_date) DO UPDATE
SET
    status = 'absent',
    approval_status = 'approved',
    notes = EXCLUDED.notes,
    reviewed_by = COALESCE(EXCLUDED.reviewed_by, public.attendance_records.reviewed_by),
    reviewed_at = EXCLUDED.reviewed_at
WHERE public.attendance_records.clock_in_at IS NULL
  AND COALESCE(public.attendance_records.notes, '') NOT LIKE 'Approved leave:%';

-- Approved leave days are not absences and do not lower the attendance rate.
CREATE OR REPLACE FUNCTION public.get_my_attendance_summary(
    p_year INTEGER DEFAULT EXTRACT(YEAR FROM CURRENT_DATE)::INTEGER,
    p_month INTEGER DEFAULT NULL
)
RETURNS TABLE(
    total_records BIGINT,
    present_approved BIGINT,
    absent BIGINT,
    late BIGINT,
    pending BIGINT,
    attendance_rate NUMERIC
) AS $$
BEGIN
    RETURN QUERY
    SELECT
        COUNT(*)::BIGINT,
        COUNT(*) FILTER (WHERE ar.approval_status = 'approved' AND ar.status IN ('present', 'half_day', 'late'))::BIGINT,
        COUNT(*) FILTER (WHERE ar.status = 'absent' AND ar.approval_status = 'approved')::BIGINT,
        COUNT(*) FILTER (WHERE ar.status = 'late' AND ar.approval_status = 'approved')::BIGINT,
        COUNT(*) FILTER (WHERE ar.approval_status = 'pending')::BIGINT,
        CASE WHEN COUNT(*) FILTER (WHERE ar.approval_status = 'approved') = 0 THEN 100
             ELSE ROUND(
               100.0 * COUNT(*) FILTER (WHERE ar.approval_status = 'approved' AND ar.status IN ('present', 'late', 'half_day'))
               / NULLIF(COUNT(*) FILTER (WHERE ar.approval_status = 'approved'), 0), 1)
        END
    FROM public.attendance_records ar
    WHERE ar.user_id = auth.uid()
      AND EXTRACT(YEAR FROM ar.attendance_date) = p_year
      AND (p_month IS NULL OR EXTRACT(MONTH FROM ar.attendance_date) = p_month)
      AND COALESCE(ar.notes, '') NOT LIKE 'Approved leave:%';
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

GRANT EXECUTE ON FUNCTION public.get_my_attendance_summary(INTEGER, INTEGER) TO authenticated;

NOTIFY pgrst, 'reload schema';
