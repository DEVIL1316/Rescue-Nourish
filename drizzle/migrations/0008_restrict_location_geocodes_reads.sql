DROP POLICY location_geocodes_read_authenticated ON public.location_geocodes;
REVOKE SELECT ON TABLE public.location_geocodes FROM authenticated;