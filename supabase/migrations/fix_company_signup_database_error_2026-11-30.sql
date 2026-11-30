-- Company registration failed in Auth as "Database error saving new user".
-- companies.timezone is NOT NULL and its default was removed, but handle_new_user
-- stopped writing the timezone collected on the Register Company form. The insert
-- raised, and Supabase rolled the new auth user back.
--
-- This restores the approval-required signup path and always stores a timezone.
-- Inbox and starter-department inserts are isolated so a secondary failure cannot
-- roll back the new account.

ALTER TABLE public.companies
  ADD COLUMN IF NOT EXISTS timezone TEXT;

UPDATE public.companies
SET timezone = 'UTC'
WHERE timezone IS NULL OR btrim(timezone) = '';

ALTER TABLE public.companies
  ALTER COLUMN timezone SET DEFAULT 'UTC';

ALTER TABLE public.companies
  ALTER COLUMN timezone SET NOT NULL;

CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_company_name TEXT;
    v_company_id UUID;
    v_dept_id UUID;
    v_slug TEXT;
    v_role public.user_role;
    v_company_id_meta UUID;
    v_manager_id UUID;
    v_dept_id_meta UUID;
    v_job_title TEXT;
    v_sub public.subscription_plan;
    v_notify_msg TEXT;
    v_tz TEXT;
BEGIN
    v_role := coalesce((NEW.raw_user_meta_data->>'role')::public.user_role, 'employee'::public.user_role);
    v_company_id_meta := NULLIF(NEW.raw_user_meta_data->>'company_id', '')::UUID;
    v_manager_id := NULLIF(NEW.raw_user_meta_data->>'manager_id', '')::UUID;
    v_dept_id_meta := NULLIF(NEW.raw_user_meta_data->>'department_id', '')::UUID;
    v_job_title := NULLIF(trim(COALESCE(NEW.raw_user_meta_data->>'job_title', '')), '');

    IF NEW.raw_user_meta_data->>'registration_type' = 'company' THEN
        v_company_name := trim(coalesce(NEW.raw_user_meta_data->>'company_name', 'New Company'));
        v_slug := lower(regexp_replace(v_company_name, '[^a-zA-Z0-9]+', '-', 'g'));
        v_slug := trim(both '-' from v_slug);
        IF v_slug = '' THEN
            v_slug := 'company';
        END IF;
        v_slug := v_slug || '-' || substr(replace(NEW.id::text, '-', ''), 1, 8);

        v_tz := NULLIF(btrim(COALESCE(NEW.raw_user_meta_data->>'timezone', '')), '');
        IF v_tz IS NULL THEN
            v_tz := 'UTC';
        ELSE
            BEGIN
                PERFORM now() AT TIME ZONE v_tz;
            EXCEPTION WHEN OTHERS THEN
                RAISE WARNING 'handle_new_user: invalid timezone %, using UTC', v_tz;
                v_tz := 'UTC';
            END;
        END IF;

        BEGIN
            v_sub := coalesce(
                NULLIF(trim(NEW.raw_user_meta_data->>'subscription_plan'), '')::public.subscription_plan,
                'trial'::public.subscription_plan
            );
        EXCEPTION WHEN OTHERS THEN
            v_sub := 'trial'::public.subscription_plan;
        END;

        INSERT INTO public.companies (
            name, slug, status, contact_email, contact_name, contact_phone,
            job_title, industry, employee_count, website,
            address_line, city, country, subscription_plan, registration_notes,
            owner_user_id, trial_ends_at, approved_at, timezone
        )
        VALUES (
            v_company_name, v_slug, 'active', NEW.email,
            coalesce(NEW.raw_user_meta_data->>'full_name', NEW.email),
            NULLIF(trim(NEW.raw_user_meta_data->>'phone'), ''),
            NULLIF(trim(NEW.raw_user_meta_data->>'job_title'), ''),
            NULLIF(trim(NEW.raw_user_meta_data->>'industry'), ''),
            NULLIF(trim(NEW.raw_user_meta_data->>'employee_count'), ''),
            NULLIF(trim(NEW.raw_user_meta_data->>'website'), ''),
            NULLIF(trim(NEW.raw_user_meta_data->>'address_line'), ''),
            NULLIF(trim(NEW.raw_user_meta_data->>'city'), ''),
            NULLIF(trim(NEW.raw_user_meta_data->>'country'), ''),
            v_sub,
            NULLIF(trim(NEW.raw_user_meta_data->>'notes'), ''),
            NULL,
            timezone('utc'::text, now()) + interval '3 days',
            timezone('utc'::text, now()),
            v_tz
        )
        RETURNING id INTO v_company_id;

        INSERT INTO public.users (id, email, full_name, role, company_id, is_demo)
        VALUES (
            NEW.id,
            NEW.email,
            coalesce(NEW.raw_user_meta_data->>'full_name', NEW.email),
            'admin',
            v_company_id,
            false
        );

        UPDATE public.companies SET owner_user_id = NEW.id WHERE id = v_company_id;

        v_notify_msg :=
            v_company_name || ' started a 3-day free trial. Admin: '
            || coalesce(NEW.raw_user_meta_data->>'full_name', NEW.email)
            || E'\nEmail: ' || NEW.email
            || coalesce(E'\nPhone: ' || NULLIF(trim(NEW.raw_user_meta_data->>'phone'), ''), '')
            || coalesce(E'\nIndustry: ' || NULLIF(trim(NEW.raw_user_meta_data->>'industry'), ''), '')
            || coalesce(E'\nTeam size: ' || NULLIF(trim(NEW.raw_user_meta_data->>'employee_count'), ''), '')
            || E'\nTimezone: ' || v_tz
            || E'\nTrial ends in 3 days. After that, they pay and you approve continued access.';

        BEGIN
            INSERT INTO public.platform_owner_notifications (company_id, title, message)
            VALUES (v_company_id, 'New company trial — ' || v_company_name, v_notify_msg);
        EXCEPTION WHEN OTHERS THEN
            RAISE WARNING 'handle_new_user: platform notification skipped: %', SQLERRM;
        END;

        BEGIN
            INSERT INTO public.notifications (user_id, title, message, type)
            VALUES (
                NEW.id,
                'Your 3-day trial is active',
                'Thanks for registering ' || v_company_name || '. Your organization can use Scorr now. When the 3-day trial ends, pay to continue. Access opens again after the Scorr owner (info@walfia.ai) approves it.',
                'info'
            );
        EXCEPTION WHEN OTHERS THEN
            RAISE WARNING 'handle_new_user: welcome notification skipped: %', SQLERRM;
        END;

        BEGIN
            INSERT INTO public.departments (name, slug, org_weight_pct, company_id, active, is_demo)
            VALUES (
                'General',
                'general-' || substr(replace(v_company_id::text, '-', ''), 1, 8),
                100.00,
                v_company_id,
                true,
                false
            )
            RETURNING id INTO v_dept_id;

            IF v_dept_id IS NOT NULL AND EXISTS (
                SELECT 1 FROM pg_proc p
                JOIN pg_namespace n ON n.oid = p.pronamespace
                WHERE n.nspname = 'public' AND p.proname = 'seed_default_department_kpis'
            ) THEN
                PERFORM public.seed_default_department_kpis(v_dept_id);
            END IF;
        EXCEPTION WHEN OTHERS THEN
            RAISE WARNING 'handle_new_user: starter department skipped: %', SQLERRM;
        END;

        RETURN NEW;
    END IF;

    IF lower(NEW.email) = lower(public.platform_owner_email()) THEN
        INSERT INTO public.users (id, email, full_name, role, is_platform_owner, is_demo)
        VALUES (NEW.id, NEW.email, coalesce(NEW.raw_user_meta_data->>'full_name', 'Samiya Kayani'), 'admin', true, false);
        RETURN NEW;
    END IF;

    IF NEW.email IN ('admin@walfia.ai', 'manager@walfia.ai', 'employee@walfia.ai')
       OR (NEW.raw_user_meta_data->>'is_demo')::boolean IS true THEN
        INSERT INTO public.users (id, email, full_name, role, is_demo, demo_expires_at)
        VALUES (
            NEW.id, NEW.email,
            coalesce(NEW.raw_user_meta_data->>'full_name', NEW.email),
            v_role, true,
            timezone('utc'::text, now()) + interval '3 days'
        );
        RETURN NEW;
    END IF;

    IF v_company_id_meta IS NULL THEN
        RAISE EXCEPTION 'Company is required to create a user';
    END IF;

    IF v_role IN ('employee'::public.user_role, 'manager'::public.user_role) THEN
        IF v_dept_id_meta IS NULL THEN
            RAISE EXCEPTION 'Department is required for employees and managers';
        END IF;
        IF NOT EXISTS (
            SELECT 1 FROM public.departments d
            WHERE d.id = v_dept_id_meta
              AND d.company_id = v_company_id_meta
              AND COALESCE(d.active, true)
        ) THEN
            RAISE EXCEPTION 'Department must belong to the same company';
        END IF;
    ELSIF v_role = 'hr'::public.user_role THEN
        v_dept_id_meta := NULL;
        IF v_manager_id IS NULL THEN
            RAISE EXCEPTION 'HR must report to a company admin';
        END IF;
        IF NOT EXISTS (
            SELECT 1 FROM public.users m
            WHERE m.id = v_manager_id
              AND m.role = 'admin'::public.user_role
              AND m.company_id = v_company_id_meta
        ) THEN
            RAISE EXCEPTION 'HR must report to a company admin';
        END IF;
    ELSE
        v_dept_id_meta := NULL;
        v_manager_id := NULL;
        v_job_title := NULL;
    END IF;

    INSERT INTO public.users (id, email, full_name, role, company_id, department_id, manager_id, job_title, is_demo)
    VALUES (
        NEW.id, NEW.email,
        coalesce(NEW.raw_user_meta_data->>'full_name', NEW.email),
        v_role, v_company_id_meta,
        v_dept_id_meta,
        v_manager_id,
        v_job_title,
        false
    );

    RETURN NEW;
END;
$$;

DO $$
BEGIN
    EXECUTE 'ALTER FUNCTION public.handle_new_user() OWNER TO postgres';
EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'handle_new_user owner unchanged: %', SQLERRM;
END $$;

DO $$
BEGIN
    EXECUTE 'ALTER FUNCTION public.handle_new_user() SET row_security = off';
EXCEPTION WHEN OTHERS THEN
    RAISE WARNING 'handle_new_user row_security unchanged: %', SQLERRM;
END $$;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'supabase_auth_admin') THEN
        GRANT EXECUTE ON FUNCTION public.handle_new_user() TO supabase_auth_admin;
    END IF;
END $$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE PROCEDURE public.handle_new_user();

NOTIFY pgrst, 'reload schema';
