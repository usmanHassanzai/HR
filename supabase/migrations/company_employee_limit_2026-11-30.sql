-- The team size chosen at registration is the maximum number of users in that organization.

ALTER TABLE public.companies
    ADD COLUMN IF NOT EXISTS employee_limit INTEGER;

COMMENT ON COLUMN public.companies.employee_limit IS
    'Maximum users in this organization, taken from the plan selected at registration.';

CREATE OR REPLACE FUNCTION public.set_company_employee_limit()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
    n INTEGER;
    plan TEXT;
BEGIN
    IF COALESCE(NEW.slug, '') = 'walfia-default'
       OR lower(btrim(COALESCE(NEW.name, ''))) IN ('walfia', 'walfia default') THEN
        RETURN NEW;
    END IF;

    plan := lower(COALESCE(to_jsonb(NEW)->>'intended_plan', ''));
    n := CASE plan
        WHEN 'starter' THEN 10
        WHEN 'professional' THEN 50
        WHEN 'enterprise' THEN 100
        ELSE NULL
    END;

    IF n IS NULL AND COALESCE(NEW.employee_count, '') ~* 'up to[[:space:]]+[0-9]+' THEN
        n := (regexp_match(NEW.employee_count, 'up to[[:space:]]+([0-9]+)', 'i'))[1]::INTEGER;
    END IF;

    IF n IS NOT NULL AND n > 0 THEN
        NEW.employee_limit := n;
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS companies_set_employee_limit ON public.companies;
CREATE TRIGGER companies_set_employee_limit
    BEFORE INSERT OR UPDATE OF employee_count, name, slug
    ON public.companies
    FOR EACH ROW
    EXECUTE FUNCTION public.set_company_employee_limit();

-- Fill the limit for companies that already chose a size.
UPDATE public.companies
SET employee_count = employee_count
WHERE employee_limit IS NULL
  AND COALESCE(slug, '') <> 'walfia-default'
  AND lower(btrim(name)) NOT IN ('walfia', 'walfia default')
  AND employee_count ~* 'up to[[:space:]]+[0-9]+';

DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM information_schema.columns
        WHERE table_schema = 'public'
          AND table_name = 'companies'
          AND column_name = 'intended_plan'
    ) THEN
        UPDATE public.companies
        SET employee_limit = CASE lower(intended_plan)
            WHEN 'starter' THEN 10
            WHEN 'professional' THEN 50
            WHEN 'enterprise' THEN 100
            ELSE employee_limit
        END
        WHERE employee_limit IS NULL
          AND lower(COALESCE(intended_plan, '')) IN ('starter', 'professional', 'enterprise')
          AND COALESCE(slug, '') <> 'walfia-default'
          AND lower(btrim(name)) NOT IN ('walfia', 'walfia default');
    END IF;
END $$;

CREATE OR REPLACE FUNCTION public.enforce_company_user_limit()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    lim INTEGER;
    n INTEGER;
BEGIN
    IF NEW.company_id IS NULL OR COALESCE(NEW.is_demo, false) THEN
        RETURN NEW;
    END IF;

    IF TG_OP = 'UPDATE' AND NEW.company_id IS NOT DISTINCT FROM OLD.company_id THEN
        RETURN NEW;
    END IF;

    SELECT c.employee_limit
    INTO lim
    FROM public.companies c
    WHERE c.id = NEW.company_id
      AND COALESCE(c.slug, '') <> 'walfia-default'
      AND lower(btrim(c.name)) NOT IN ('walfia', 'walfia default');

    IF lim IS NULL OR lim <= 0 THEN
        RETURN NEW;
    END IF;

    SELECT COUNT(*)::INTEGER
    INTO n
    FROM public.users u
    WHERE u.company_id = NEW.company_id
      AND COALESCE(u.is_demo, false) = false
      AND (TG_OP = 'INSERT' OR u.id <> NEW.id);

    IF n >= lim THEN
        RAISE EXCEPTION 'This organization allows up to % users. The selected plan is full.', lim
            USING ERRCODE = 'P0001';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS users_enforce_company_user_limit ON public.users;
CREATE TRIGGER users_enforce_company_user_limit
    BEFORE INSERT OR UPDATE OF company_id
    ON public.users
    FOR EACH ROW
    EXECUTE FUNCTION public.enforce_company_user_limit();

NOTIFY pgrst, 'reload schema';
