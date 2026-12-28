CREATE OR REPLACE FUNCTION public.send_private_message(
  _receiver uuid,
  _content text,
  _attachment jsonb DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  _sender uuid := auth.uid();
  _body text := btrim(COALESCE(_content, ''));
  _safe_attachment jsonb;
  _latitude double precision;
  _longitude double precision;
  _label text;
  _donation_id uuid;
  _donation record;
  _image_data text;
  _message_id uuid;
BEGIN
  IF _sender IS NULL OR COALESCE((auth.jwt() ->> 'is_anonymous')::boolean, false) THEN
    RAISE EXCEPTION 'Sign in to send a private message';
  END IF;
  IF _receiver IS NULL OR _receiver = _sender OR NOT EXISTS (
    SELECT 1 FROM public.profiles WHERE user_id = _receiver
  ) THEN
    RAISE EXCEPTION 'Choose another active community member';
  END IF;
  IF length(_body) > 1000 THEN
    RAISE EXCEPTION 'Messages must be 1000 characters or fewer';
  END IF;
  IF _attachment IS NOT NULL THEN
    IF jsonb_typeof(_attachment) <> 'object' THEN
      RAISE EXCEPTION 'Invalid attachment';
    END IF;
    IF _attachment ->> 'kind' = 'location' THEN
      IF jsonb_typeof(_attachment -> 'latitude') <> 'number'
        OR jsonb_typeof(_attachment -> 'longitude') <> 'number' THEN
        RAISE EXCEPTION 'Location coordinates are required';
      END IF;
      _latitude := (_attachment ->> 'latitude')::double precision;
      _longitude := (_attachment ->> 'longitude')::double precision;
      IF _latitude NOT BETWEEN -90 AND 90 OR _longitude NOT BETWEEN -180 AND 180 THEN
        RAISE EXCEPTION 'Location coordinates are out of range';
      END IF;
      _label := left(btrim(COALESCE(_attachment ->> 'label', 'Shared location')), 100);
      _safe_attachment := jsonb_build_object(
        'kind', 'location', 'latitude', _latitude, 'longitude', _longitude, 'label', _label
      );
      IF _body = '' THEN _body := _label; END IF;
    ELSIF _attachment ->> 'kind' = 'donation' THEN
      BEGIN
        _donation_id := (_attachment ->> 'donation_id')::uuid;
      EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'Choose a valid donation';
      END;
      SELECT id, title, food_type, quantity, location, status, urgency, donor_id, recipient_id
      INTO _donation
      FROM public.donations
      WHERE id = _donation_id
        AND is_seed = false
        AND (donor_id = _sender OR recipient_id = _sender);
      IF NOT FOUND THEN
        RAISE EXCEPTION 'You can only share a donation you own or received';
      END IF;
      _safe_attachment := jsonb_build_object(
        'kind', 'donation',
        'donation_id', _donation.id,
        'title', _donation.title,
        'food_type', _donation.food_type,
        'quantity', _donation.quantity,
        'location', _donation.location,
        'status', _donation.status,
        'urgency', _donation.urgency
      );
      IF _body = '' THEN _body := 'Shared a food donation'; END IF;
    ELSIF _attachment ->> 'kind' = 'image' THEN
      IF jsonb_typeof(_attachment -> 'data') IS DISTINCT FROM 'string' THEN
        RAISE EXCEPTION 'Choose a valid image';
      END IF;
      _image_data := _attachment ->> 'data';
      IF length(_image_data) > 800000
        OR _image_data !~ '^data:image/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$' THEN
        RAISE EXCEPTION 'Images must be compressed JPEG, PNG, or WebP files under 800 KB';
      END IF;
      _safe_attachment := jsonb_build_object('kind', 'image', 'data', _image_data);
      IF _body = '' THEN _body := 'Shared an image'; END IF;
    ELSE
      RAISE EXCEPTION 'Unsupported attachment type';
    END IF;
  ELSIF _body = '' THEN
    RAISE EXCEPTION 'Write a message or choose an attachment';
  END IF;

  INSERT INTO public.messages (sender_id, receiver_id, content, message_scope, attachment)
  VALUES (_sender, _receiver, _body, 'private', _safe_attachment)
  RETURNING id INTO _message_id;

  RETURN _message_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.send_private_message(uuid, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.send_private_message(uuid, text, jsonb) TO authenticated;