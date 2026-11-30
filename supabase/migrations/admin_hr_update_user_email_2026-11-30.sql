-- Admin and HR can change the login email of a person in their own organization.

CREATE OR REPLACE FUNCTION public.admin_update_user_email(
    p_user_id UUID,
    p_email TEXT
)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, auth
AS $$
DECLARE
    v_uid UUID := auth.uid();
    v_email TEXT := lower(trim(COALESCE(p_email, '')));
    v_old TEXT;
    v_target public.users%ROWTYPE;
    v_company UUID;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Not authenticated';
    END IF;
    IF NOT public.is_admin(v_uid) THEN
        RAISE EXCEPTION 'Only company admin or HR can change an email';
    END IF;
    IF v_email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' THEN
        RAISE EXCEPTION 'Enter a valid email address';
    END IF;

    SELECT * INTO v_target FROM public.users WHERE id = p_user_id;
    IF NOT FOUND THEN
        RAISE EXCEPTION 'User not found';
    END IF;

    IF COALESCE(v_target.is_platform_owner, false) OR public.is_platform_owner(p_user_id) THEN
        RAISE EXCEPTION 'This account email cannot be changed here';
    END IF;

    v_company := public.current_company_id();
    IF public.is_demo_user(v_uid) THEN
        IF NOT COALESCE(v_target.is_demo, false) THEN
            RAISE EXCEPTION 'User is not in your organization';
        END IF;
    ELSIF v_company IS NULL
       OR v_target.company_id IS DISTINCT FROM v_company
       OR COALESCE(v_target.is_demo, false) THEN
        RAISE EXCEPTION 'User is not in your organization';
    END IF;

    v_old := lower(trim(COALESCE(v_target.email, '')));
    IF v_old = v_email THEN
        RETURN;
    END IF;

    IF EXISTS (
        SELECT 1 FROM auth.users au
        WHERE lower(au.email) = v_email AND au.id <> p_user_id
    ) OR EXISTS (
        SELECT 1 FROM public.users u
        WHERE lower(u.email) = v_email AND u.id <> p_user_id
    ) THEN
        RAISE EXCEPTION 'That email is already used';
    END IF;

    UPDATE auth.users
    SET
        email = v_email,
        email_confirmed_at = COALESCE(email_confirmed_at, now()),
        email_change = '',
        email_change_sent_at = NULL,
        email_change_token_new = '',
        email_change_token_current = '',
        email_change_confirm_status = 0,
        raw_user_meta_data = COALESCE(raw_user_meta_data, '{}'::jsonb) || jsonb_build_object('email', v_email),
        updated_at = now()
    WHERE id = p_user_id;

    UPDATE auth.identities
    SET
        provider_id = CASE WHEN lower(provider_id) = v_old THEN v_email ELSE provider_id END,
        identity_data = jsonb_set(COALESCE(identity_data, '{}'::jsonb), '{email}', to_jsonb(v_email), true),
        updated_at = now()
    WHERE user_id = p_user_id
      AND provider = 'email';

    UPDATE public.users
    SET email = v_email
    WHERE id = p_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_user_email(UUID, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_update_user_email(UUID, TEXT) TO authenticated;

NOTIFY pgrst, 'reload schema';
