-- One organization cannot read, change, or notify another organization.
-- Old rules treated every non-demo admin as allowed to see every company.

CREATE OR REPLACE FUNCTION public.same_demo_scope(p_target_user_id UUID)
RETURNS BOOLEAN AS $$
BEGIN
    IF auth.uid() IS NULL OR p_target_user_id IS NULL THEN RETURN FALSE; END IF;
    IF p_target_user_id = auth.uid() THEN RETURN TRUE; END IF;
    IF public.is_demo_user(auth.uid()) THEN
        RETURN public.is_demo_user(p_target_user_id);
    END IF;
    RETURN public.same_company(p_target_user_id);
END;
$$ LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public;

-- People-linked rows: own row, or someone in the same organization the caller may see.
DROP POLICY IF EXISTS "Users view own submissions, managers view team submissions, adm" ON public.kpi_submissions;
DROP POLICY IF EXISTS "Users view own submissions, managers view team submissions, admins view all" ON public.kpi_submissions;
CREATE POLICY "Users view own submissions, managers view team submissions, admins view all"
    ON public.kpi_submissions FOR SELECT
    USING (public.can_access_user_data(user_id));

DROP POLICY IF EXISTS points_ledger_select ON public.points_ledger;
CREATE POLICY points_ledger_select ON public.points_ledger
    FOR SELECT USING (public.can_access_user_data(employee_id));

DROP POLICY IF EXISTS redemptions_select ON public.reward_redemptions;
CREATE POLICY redemptions_select ON public.reward_redemptions
    FOR SELECT USING (public.can_access_user_data(employee_id));

DROP POLICY IF EXISTS redemptions_admin_update ON public.reward_redemptions;
CREATE POLICY redemptions_admin_update ON public.reward_redemptions
    FOR UPDATE USING (public.is_admin(auth.uid()) AND public.can_access_user_data(employee_id))
    WITH CHECK (public.is_admin(auth.uid()) AND public.can_access_user_data(employee_id));

DROP POLICY IF EXISTS redemptions_manager_update ON public.reward_redemptions;
CREATE POLICY redemptions_manager_update ON public.reward_redemptions
    FOR UPDATE USING (public.is_manager_of(auth.uid(), employee_id) AND public.can_access_user_data(employee_id))
    WITH CHECK (public.is_manager_of(auth.uid(), employee_id) AND public.can_access_user_data(employee_id));

DROP POLICY IF EXISTS "Users view own tasks, managers view team tasks, admins view all" ON public.tasks;
CREATE POLICY "Users view own tasks, managers view team tasks, admins view all"
    ON public.tasks FOR SELECT
    USING (public.can_access_user_data(user_id));

DROP POLICY IF EXISTS "Managers and admins can manage all tasks" ON public.tasks;
CREATE POLICY "Managers and admins can manage all tasks"
    ON public.tasks FOR ALL
    USING (
        public.can_access_user_data(user_id)
        AND (public.is_admin(auth.uid()) OR public.is_manager_of(auth.uid(), user_id))
    )
    WITH CHECK (
        public.can_access_user_data(user_id)
        AND (public.is_admin(auth.uid()) OR public.is_manager_of(auth.uid(), user_id))
    );

DROP POLICY IF EXISTS daily_work_reports_select ON public.daily_work_reports;
DROP POLICY IF EXISTS "daily_work_reports_select" ON public.daily_work_reports;
CREATE POLICY daily_work_reports_select ON public.daily_work_reports
    FOR SELECT USING (
        user_id = auth.uid()
        OR public.can_access_user_data(user_id)
    );

DROP POLICY IF EXISTS "Admins and system can manage notifications" ON public.notifications;

DROP POLICY IF EXISTS attendance_visits_select ON public.attendance_visit_segments;
CREATE POLICY attendance_visits_select ON public.attendance_visit_segments
    FOR SELECT USING (
        user_id = auth.uid()
        OR public.can_access_user_data(user_id)
    );

DROP POLICY IF EXISTS employee_location_pings_select ON public.employee_location_pings;
CREATE POLICY employee_location_pings_select ON public.employee_location_pings
    FOR SELECT USING (
        user_id = auth.uid()
        OR public.can_access_user_data(user_id)
    );

DROP POLICY IF EXISTS employee_work_sites_select ON public.employee_work_sites;
CREATE POLICY employee_work_sites_select ON public.employee_work_sites
    FOR SELECT USING (
        user_id = auth.uid()
        OR public.can_access_user_data(user_id)
    );

DROP POLICY IF EXISTS kpi_assignment_edits_select ON public.kpi_assignment_edits;
CREATE POLICY kpi_assignment_edits_select ON public.kpi_assignment_edits
    FOR SELECT USING (
        editor_id = auth.uid()
        OR employee_id = auth.uid()
        OR public.can_access_user_data(employee_id)
        OR (
            company_id IS NOT NULL
            AND company_id = public.current_company_id()
            AND public.is_admin(auth.uid())
        )
    );

DROP POLICY IF EXISTS employee_shift_assignments_insert ON public.employee_shift_assignments;
CREATE POLICY employee_shift_assignments_insert ON public.employee_shift_assignments
    FOR INSERT TO authenticated
    WITH CHECK (
        public.is_manager_of(auth.uid(), user_id)
        OR (public.can_manage_org_shifts(auth.uid()) AND public.same_company(user_id))
    );

DROP POLICY IF EXISTS employee_shift_assignments_update ON public.employee_shift_assignments;
CREATE POLICY employee_shift_assignments_update ON public.employee_shift_assignments
    FOR UPDATE TO authenticated
    USING (
        public.is_manager_of(auth.uid(), user_id)
        OR (public.can_manage_org_shifts(auth.uid()) AND public.same_company(user_id))
    )
    WITH CHECK (
        public.is_manager_of(auth.uid(), user_id)
        OR (public.can_manage_org_shifts(auth.uid()) AND public.same_company(user_id))
    );

DROP POLICY IF EXISTS employee_shift_assignments_delete ON public.employee_shift_assignments;
CREATE POLICY employee_shift_assignments_delete ON public.employee_shift_assignments
    FOR DELETE TO authenticated
    USING (
        public.is_manager_of(auth.uid(), user_id)
        OR (public.can_manage_org_shifts(auth.uid()) AND public.same_company(user_id))
    );

-- Reward catalog belongs to one organization. A shared list let one company edit another's rewards.
ALTER TABLE public.rewards_catalog
    ADD COLUMN IF NOT EXISTS company_id UUID REFERENCES public.companies(id);
ALTER TABLE public.rewards_catalog
    ADD COLUMN IF NOT EXISTS is_demo BOOLEAN NOT NULL DEFAULT false;

DO $$
BEGIN
    IF EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = 'public' AND table_name = 'rewards_catalog' AND column_name = 'weightage_required'
    ) THEN
        INSERT INTO public.rewards_catalog (
            name, description, icon, point_cost, active, company_id, is_demo, weightage_required
        )
        SELECT r.name, r.description, r.icon, r.point_cost, r.active, c.id, false, r.weightage_required
        FROM public.rewards_catalog r
        JOIN public.companies c ON true
        WHERE r.company_id IS NULL;
    ELSE
        INSERT INTO public.rewards_catalog (
            name, description, icon, point_cost, active, company_id, is_demo
        )
        SELECT r.name, r.description, r.icon, r.point_cost, r.active, c.id, false
        FROM public.rewards_catalog r
        JOIN public.companies c ON true
        WHERE r.company_id IS NULL;
    END IF;
END $$;

UPDATE public.reward_redemptions rr
SET reward_id = copy.id
FROM public.users u
JOIN public.rewards_catalog old ON true
JOIN public.rewards_catalog copy
  ON copy.company_id = u.company_id
 AND copy.name = old.name
 AND copy.description IS NOT DISTINCT FROM old.description
WHERE rr.employee_id = u.id
  AND rr.reward_id = old.id
  AND old.company_id IS NULL
  AND copy.id <> old.id;

DELETE FROM public.rewards_catalog WHERE company_id IS NULL;

ALTER TABLE public.rewards_catalog ALTER COLUMN company_id SET NOT NULL;

CREATE OR REPLACE FUNCTION public.rewards_catalog_set_company()
RETURNS TRIGGER AS $$
BEGIN
    IF NEW.company_id IS NULL THEN
        NEW.company_id := public.current_company_id();
    END IF;
    IF NEW.company_id IS NULL THEN
        RAISE EXCEPTION 'Reward must belong to your organization';
    END IF;
    IF auth.uid() IS NOT NULL
       AND NOT public.is_platform_owner(auth.uid())
       AND NEW.company_id IS DISTINCT FROM public.current_company_id() THEN
        RAISE EXCEPTION 'Reward must stay in your organization';
    END IF;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql SECURITY DEFINER SET search_path = public;

DROP TRIGGER IF EXISTS rewards_catalog_set_company ON public.rewards_catalog;
CREATE TRIGGER rewards_catalog_set_company
    BEFORE INSERT OR UPDATE OF company_id ON public.rewards_catalog
    FOR EACH ROW EXECUTE FUNCTION public.rewards_catalog_set_company();

DROP POLICY IF EXISTS catalog_read ON public.rewards_catalog;
DROP POLICY IF EXISTS catalog_admin ON public.rewards_catalog;

CREATE POLICY catalog_read ON public.rewards_catalog
    FOR SELECT USING (
        (public.is_demo_user(auth.uid()) AND is_demo = true)
        OR (
            NOT public.is_demo_user(auth.uid())
            AND is_demo = false
            AND company_id = public.current_company_id()
        )
    );

CREATE POLICY catalog_admin ON public.rewards_catalog
    FOR ALL USING (
        public.is_admin(auth.uid())
        AND (
            (public.is_demo_user(auth.uid()) AND is_demo = true)
            OR (
                NOT public.is_demo_user(auth.uid())
                AND is_demo = false
                AND company_id = public.current_company_id()
            )
        )
    )
    WITH CHECK (
        public.is_admin(auth.uid())
        AND (
            (public.is_demo_user(auth.uid()) AND is_demo = true)
            OR (
                NOT public.is_demo_user(auth.uid())
                AND is_demo = false
                AND company_id = public.current_company_id()
            )
        )
    );

CREATE INDEX IF NOT EXISTS rewards_catalog_company_idx ON public.rewards_catalog(company_id);

NOTIFY pgrst, 'reload schema';
