-- HR and admin can schedule office holidays.
-- A closed holiday is not an absence. On a working day, employees, managers,
-- and HR with no check-in are marked absent only after their shift has ended.

CREATE TABLE IF NOT EXISTS public.company_holidays (
    id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    company_id    UUID NOT NULL REFERENCES public.companies(id) ON DELETE CASCADE,
    holiday_date  DATE NOT NULL,
    name          TEXT NOT NULL,
    office_closed BOOLEAN NOT NULL DEFAULT true,
    note          TEXT,
    created_by    UUID REFERENCES public.users(id) ON DELETE SET NULL,
    created_at    TIMESTAMPTZ NOT NULL DEFAULT timezone('utc'::text, now()),
    UNIQUE (company_id, holiday_date)
);

CREATE INDEX IF NOT EXISTS idx_company_holidays_company_date
    ON public.company_holidays(company_id, holiday_date);

ALTER TABLE public.company_holidays ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS company_holidays_read ON public.company_holidays;
CREATE POLICY company_holidays_read ON public.company_holidays
    FOR SELECT TO authenticated
    USING (company_id = public.current_company_id());

DROP POLICY IF EXISTS company_holidays_write ON public.company_holidays;
CREATE POLICY company_holidays_write ON public.company_holidays
    FOR ALL TO authenticated
    USING (
        company_id = public.current_company_id()
        AND public.is_admin(auth.uid())
    )
    WITH CHECK (
        company_id = public.current_company_id()
        AND public.is_admin(auth.uid())
    );

GRANT SELECT, INSERT, UPDATE, DELETE ON public.company_holidays TO authenticated;

CREATE OR REPLACE FUNCTION public.clear_auto_absent_on_closed_holiday()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    IF TG_OP = 'DELETE' THEN
        RETURN OLD;
    END IF;

    IF NEW.office_closed THEN
        DELETE FROM public.attendance_records ar
        USING public.users u
        WHERE ar.user_id = u.id
          AND u.company_id = NEW.company_id
          AND ar.attendance_date = NEW.holiday_date
          AND ar.status = 'absent'
          AND ar.clock_in_at IS NULL;
    END IF;

    IF TG_OP = 'UPDATE'
       AND OLD.office_closed
       AND OLD.holiday_date IS DISTINCT FROM NEW.holiday_date THEN
        DELETE FROM public.attendance_records ar
        USING public.users u
        WHERE ar.user_id = u.id
          AND u.company_id = OLD.company_id
          AND ar.attendance_date = OLD.holiday_date
          AND ar.status = 'absent'
          AND ar.clock_in_at IS NULL;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS company_holidays_clear_auto_absent ON public.company_holidays;
CREATE TRIGGER company_holidays_clear_auto_absent
    AFTER INSERT OR UPDATE ON public.company_holidays
    FOR EACH ROW
    EXECUTE FUNCTION public.clear_auto_absent_on_closed_holiday();

CREATE OR REPLACE FUNCTION public.mark_absences_after_shift_end(p_company_id UUID DEFAULT NULL)
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_user RECORD;
    v_company UUID := p_company_id;
    v_tz TEXT;
    v_today DATE;
    v_date DATE;
    v_start TIME;
    v_end_t TIME;
    v_days INTEGER[];
    v_end TIMESTAMPTZ;
    v_dow INTEGER;
    n INTEGER := 0;
    d INTEGER;
BEGIN
    IF auth.uid() IS NOT NULL THEN
        IF v_company IS NULL THEN
            v_company := public.current_company_id(auth.uid());
        END IF;
        IF v_company IS NULL THEN
            RETURN 0;
        END IF;
        IF v_company IS DISTINCT FROM public.current_company_id(auth.uid())
           AND NOT public.is_platform_owner(auth.uid()) THEN
            RAISE EXCEPTION 'Not authorized';
        END IF;
    END IF;

    FOR v_user IN
        SELECT u.id, u.company_id
        FROM public.users u
        WHERE u.company_id IS NOT NULL
          AND COALESCE(u.is_demo, false) = false
          AND u.role::text IN ('employee', 'manager', 'hr')
          AND (v_company IS NULL OR u.company_id = v_company)
    LOOP
        BEGIN
            v_tz := public.assert_valid_iana_timezone(
                COALESCE(NULLIF(btrim(public.company_timezone(v_user.company_id)), ''), 'UTC')
            );
        EXCEPTION WHEN OTHERS THEN
            v_tz := 'UTC';
        END;

        v_today := (timezone('utc'::text, now()) AT TIME ZONE v_tz)::DATE;

        FOR d IN 0..1 LOOP
            v_date := v_today - d;
            v_start := NULL;
            v_end_t := NULL;
            v_days := NULL;

            SELECT s.start_time, s.end_time, s.days_of_week
            INTO v_start, v_end_t, v_days
            FROM public.get_active_shift_for_user(v_user.id, v_date) s
            LIMIT 1;

            IF NOT FOUND OR v_start IS NULL OR v_end_t IS NULL THEN
                CONTINUE;
            END IF;

            v_days := COALESCE(v_days, ARRAY[1, 2, 3, 4, 5]);
            v_dow := EXTRACT(ISODOW FROM v_date)::INTEGER;
            IF NOT (v_dow = ANY (v_days)) THEN
                CONTINUE;
            END IF;

            IF EXISTS (
                SELECT 1
                FROM public.company_holidays h
                WHERE h.company_id = v_user.company_id
                  AND h.holiday_date = v_date
                  AND h.office_closed
            ) THEN
                DELETE FROM public.attendance_records ar
                WHERE ar.user_id = v_user.id
                  AND ar.attendance_date = v_date
                  AND ar.status = 'absent'
                  AND ar.clock_in_at IS NULL;
                CONTINUE;
            END IF;

            v_end := (v_date + v_end_t) AT TIME ZONE v_tz;
            IF v_end_t <= v_start THEN
                v_end := v_end + INTERVAL '1 day';
            END IF;

            IF timezone('utc'::text, now()) < v_end THEN
                CONTINUE;
            END IF;
            IF v_end < timezone('utc'::text, now()) - INTERVAL '36 hours' THEN
                CONTINUE;
            END IF;

            IF EXISTS (
                SELECT 1
                FROM public.leave_requests lr
                WHERE lr.user_id = v_user.id
                  AND lr.status = 'approved'
                  AND v_date BETWEEN lr.start_date AND lr.end_date
            ) THEN
                CONTINUE;
            END IF;

            IF EXISTS (
                SELECT 1
                FROM public.attendance_records ar
                WHERE ar.user_id = v_user.id
                  AND ar.attendance_date = v_date
                  AND (
                      ar.clock_in_at IS NOT NULL
                      OR ar.status IS DISTINCT FROM 'absent'
                  )
            ) THEN
                CONTINUE;
            END IF;

            INSERT INTO public.attendance_records (
                user_id, attendance_date, status, approval_status, notes, reviewed_at
            ) VALUES (
                v_user.id,
                v_date,
                'absent',
                'approved',
                'Auto-absent after shift end',
                timezone('utc'::text, now())
            )
            ON CONFLICT (user_id, attendance_date) DO NOTHING;

            IF FOUND THEN
                n := n + 1;
            END IF;
        END LOOP;
    END LOOP;

    RETURN n;
END;
$$;

REVOKE ALL ON FUNCTION public.mark_absences_after_shift_end(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.mark_absences_after_shift_end(UUID) TO authenticated, service_role;

-- Opening attendance still closes ended shifts, and now also records weekday absences.
CREATE OR REPLACE FUNCTION public.reconcile_ended_shift_attendance()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_role public.user_role;
    v_company UUID;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;

    SELECT role INTO v_role FROM public.users WHERE id = v_uid;
    v_company := public.current_company_id(v_uid);
    PERFORM public.mark_absences_after_shift_end(v_company);

    IF NOT (
        public.is_admin(v_uid)
        OR v_role IN ('manager'::public.user_role, 'hr'::public.user_role)
    ) THEN
        RETURN public.close_open_attendance_if_shift_ended(v_uid, NULL, NULL);
    END IF;

    RETURN public.close_all_ended_shift_attendance();
END;
$$;

GRANT EXECUTE ON FUNCTION public.reconcile_ended_shift_attendance() TO authenticated;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
        BEGIN
            PERFORM cron.unschedule(jobid)
            FROM cron.job
            WHERE jobname = 'scorr-mark-absences-after-shift';
        EXCEPTION WHEN OTHERS THEN
            BEGIN
                PERFORM cron.unschedule('scorr-mark-absences-after-shift');
            EXCEPTION WHEN OTHERS THEN
                NULL;
            END;
        END;

        PERFORM cron.schedule(
            'scorr-mark-absences-after-shift',
            '*/5 * * * *',
            $cron$SELECT public.mark_absences_after_shift_end(NULL);$cron$
        );
    END IF;
EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'pg_cron schedule skipped: %', SQLERRM;
END;
$$;

NOTIFY pgrst, 'reload schema';
