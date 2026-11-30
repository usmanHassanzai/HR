-- Registration order: employee plan + Payoneer subscription token.
-- The token is created by Scorr for the selected order. It is not a card number.

ALTER TABLE public.companies
    ADD COLUMN IF NOT EXISTS payment_method TEXT,
    ADD COLUMN IF NOT EXISTS subscription_token TEXT,
    ADD COLUMN IF NOT EXISTS intended_plan TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS companies_subscription_token_uidx
    ON public.companies (subscription_token)
    WHERE subscription_token IS NOT NULL;

CREATE OR REPLACE FUNCTION public.attach_payoneer_subscription()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
    meta jsonb;
BEGIN
    SELECT u.raw_user_meta_data INTO meta
    FROM auth.users u
    WHERE u.id = NEW.id;

    IF NEW.company_id IS NULL OR meta IS NULL THEN
        RETURN NEW;
    END IF;
    IF COALESCE(meta->>'registration_type', '') <> 'company' THEN
        RETURN NEW;
    END IF;

    UPDATE public.companies
    SET
        payment_method = COALESCE(NULLIF(btrim(meta->>'payment_method'), ''), 'payoneer'),
        subscription_token = NULLIF(btrim(meta->>'subscription_token'), ''),
        intended_plan = NULLIF(btrim(meta->>'intended_plan'), ''),
        employee_count = COALESCE(NULLIF(btrim(meta->>'employee_count'), ''), employee_count)
    WHERE id = NEW.company_id;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS users_attach_payoneer_subscription ON public.users;
CREATE TRIGGER users_attach_payoneer_subscription
    AFTER INSERT ON public.users
    FOR EACH ROW
    EXECUTE FUNCTION public.attach_payoneer_subscription();

NOTIFY pgrst, 'reload schema';
