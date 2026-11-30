-- Scorr has two platform owners. Existing owner flags stay.
-- info@walfia.ai and samiya@walfia.ai both count as owners.

CREATE OR REPLACE FUNCTION public.is_platform_owner_email(p_email TEXT)
RETURNS BOOLEAN
LANGUAGE sql
IMMUTABLE
AS $$
    SELECT lower(btrim(coalesce(p_email, ''))) IN ('info@walfia.ai', 'samiya@walfia.ai');
$$;

CREATE OR REPLACE FUNCTION public.platform_owner_email()
RETURNS TEXT
LANGUAGE sql
STABLE
AS $$
    SELECT 'info@walfia.ai'::TEXT;
$$;

CREATE OR REPLACE FUNCTION public.is_platform_owner(p_user_id UUID DEFAULT auth.uid())
RETURNS BOOLEAN
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
    RETURN EXISTS (
        SELECT 1 FROM public.users u
        WHERE u.id = p_user_id
          AND (
              u.is_platform_owner = true
              OR public.is_platform_owner_email(u.email)
          )
    );
END;
$$;

UPDATE public.users
SET is_platform_owner = true
WHERE public.is_platform_owner_email(email);

DO $$
DECLARE
    v_company UUID;
BEGIN
    SELECT id INTO v_company FROM public.companies WHERE slug = 'walfia-default' LIMIT 1;
    IF v_company IS NOT NULL THEN
        UPDATE public.users
        SET company_id = v_company
        WHERE public.is_platform_owner_email(email)
          AND company_id IS NULL;
    END IF;
END $$;

-- Teach signup to treat either owner email as a platform owner.
DO $$
DECLARE
    def TEXT;
BEGIN
    def := pg_get_functiondef('public.handle_new_user()'::regprocedure);
    def := replace(
        def,
        'lower(NEW.email) = lower(public.platform_owner_email())',
        'public.is_platform_owner_email(NEW.email)'
    );
    def := replace(
        def,
        'the Scorr owner (info@walfia.ai)',
        'a Scorr owner (info@walfia.ai or samiya@walfia.ai)'
    );
    EXECUTE def;
EXCEPTION
    WHEN undefined_function THEN
        RAISE NOTICE 'handle_new_user is not installed yet';
END $$;

GRANT EXECUTE ON FUNCTION public.is_platform_owner_email(TEXT) TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_platform_owner(UUID) TO authenticated;
