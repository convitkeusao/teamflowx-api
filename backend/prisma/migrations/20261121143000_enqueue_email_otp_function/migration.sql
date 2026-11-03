CREATE FUNCTION public.enqueue_email_otp(
  p_id uuid,
  p_email text,
  p_request_ip_hash text,
  p_deletion_session_id uuid,
  p_code_hash text,
  p_code_encrypted text,
  p_ttl_ms integer,
  p_resend_delay_ms integer,
  p_max_per_email integer,
  p_max_per_ip integer
)
RETURNS boolean
LANGUAGE plpgsql
VOLATILE
SECURITY INVOKER
SET search_path = pg_catalog
AS $function$
DECLARE
  issued_at timestamptz;
  email_count bigint;
  ip_count bigint;
  last_matching_request timestamptz;
BEGIN
  -- Preserve lock order and read the rate limits after both locks are acquired.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_request_ip_hash, 0));
  PERFORM pg_advisory_xact_lock(hashtext(p_email));
  issued_at := clock_timestamp();

  SELECT count(*), max(created_at) FILTER (
    WHERE (deletion_session_id IS NULL) = (p_deletion_session_id IS NULL)
  )
  INTO email_count, last_matching_request
  FROM (
    SELECT created_at, deletion_session_id
    FROM public.email_otps
    WHERE email = p_email AND created_at > issued_at - INTERVAL '1 hour'
    ORDER BY created_at DESC
    LIMIT p_max_per_email
  ) AS recent_email;

  IF email_count >= p_max_per_email OR
     last_matching_request > issued_at - p_resend_delay_ms * INTERVAL '1 millisecond' THEN
    RETURN false;
  END IF;

  SELECT count(*) INTO ip_count
  FROM (
    SELECT 1
    FROM public.email_otps
    WHERE request_ip_hash = p_request_ip_hash
      AND created_at > issued_at - INTERVAL '1 hour'
    LIMIT p_max_per_ip
  ) AS recent_ip;

  IF ip_count >= p_max_per_ip THEN
    RETURN false;
  END IF;

  UPDATE public.email_otps
  SET revoked_at = issued_at, code_encrypted = NULL
  WHERE email = p_email AND consumed_at IS NULL AND revoked_at IS NULL
    AND deletion_session_id IS NOT DISTINCT FROM p_deletion_session_id;

  INSERT INTO public.email_otps (
    id, email, request_ip_hash, deletion_session_id, code_hash, code_encrypted, created_at, expires_at
  )
  VALUES (
    p_id, p_email, p_request_ip_hash, p_deletion_session_id, p_code_hash, p_code_encrypted,
    issued_at, issued_at + p_ttl_ms * INTERVAL '1 millisecond'
  );
  RETURN true;
END;
$function$;
