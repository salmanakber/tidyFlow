import { getGoogleMapsApiKey } from '@/lib/google-maps-key';

export type PlacePrediction = { description: string; place_id: string };

export type PlaceDetails = {
  formattedAddress: string | null;
  latitude: number | null;
  longitude: number | null;
  postcode: string | null;
};

function publicPlacesError(status: string | undefined, googleMessage?: string | null): string {
  const detail = String(googleMessage || '').trim();
  if (status === 'REQUEST_DENIED' || /api key not valid|invalid/i.test(detail)) {
    return detail
      ? `Google Maps key rejected: ${detail}`
      : 'Google Maps key rejected — enable Places API and billing in Google Cloud, or update the key in admin settings.';
  }
  return detail || `Places request failed (${status || 'unknown'})`;
}

async function classicAutocomplete(apiKey: string, input: string, countryCode?: string) {
  const params = new URLSearchParams({ input, key: apiKey });
  if (countryCode) params.set('components', `country:${countryCode.toLowerCase()}`);
  const response = await fetch(`https://maps.googleapis.com/maps/api/place/autocomplete/json?${params.toString()}`);
  return response.json();
}

async function newAutocomplete(apiKey: string, input: string, countryCode?: string) {
  const response = await fetch('https://places.googleapis.com/v1/places:autocomplete', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': apiKey,
      'X-Goog-FieldMask': 'suggestions.placePrediction.placeId,suggestions.placePrediction.text',
    },
    body: JSON.stringify({
      input,
      ...(countryCode ? { includedRegionCodes: [countryCode.toLowerCase()] } : {}),
    }),
  });
  const json = await response.json().catch(() => ({}));
  return { ok: response.ok, status: response.status, json };
}

export async function autocompletePlaces(input: string, countryCode?: string): Promise<
  { ok: true; predictions: PlacePrediction[] } | { ok: false; status: number; message: string }
> {
  const apiKey = await getGoogleMapsApiKey();
  if (!apiKey) return { ok: false, status: 503, message: 'Google Maps API key is not configured on the server' };

  const readClassic = async (withCountry: boolean) => classicAutocomplete(apiKey, input, withCountry ? countryCode : undefined);

  let data = await readClassic(Boolean(countryCode));
  if (
    (data.status === 'ZERO_RESULTS' || (data.status === 'OK' && (!data.predictions || data.predictions.length === 0))) &&
    countryCode
  ) {
    data = await readClassic(false);
  }

  if (data.status === 'OK' || data.status === 'ZERO_RESULTS') {
    return {
      ok: true,
      predictions: (data.predictions || []).map((row: { description?: string; place_id?: string }) => ({
        description: String(row.description || ''),
        place_id: String(row.place_id || ''),
      })).filter((row: PlacePrediction) => row.description && row.place_id),
    };
  }

  const fallback = await newAutocomplete(apiKey, input, countryCode);
  if (fallback.ok) {
    const predictions = (fallback.json.suggestions || [])
      .map((row: { placePrediction?: { placeId?: string; text?: { text?: string } } }) => ({
        description: String(row.placePrediction?.text?.text || ''),
        place_id: String(row.placePrediction?.placeId || ''),
      }))
      .filter((row: PlacePrediction) => row.description && row.place_id);
    return { ok: true, predictions };
  }

  console.warn('[places/autocomplete]', data.status, data.error_message, fallback.json?.error?.message);
  return {
    ok: false,
    status: 502,
    message: publicPlacesError(data.status, data.error_message || fallback.json?.error?.message),
  };
}

async function classicDetails(apiKey: string, placeId: string) {
  const params = new URLSearchParams({
    place_id: placeId,
    fields: 'geometry,address_components,formatted_address',
    key: apiKey,
  });
  const response = await fetch(`https://maps.googleapis.com/maps/api/place/details/json?${params.toString()}`);
  return response.json();
}

async function newDetails(apiKey: string, placeId: string) {
  const id = placeId.replace(/^places\//, '');
  const response = await fetch(`https://places.googleapis.com/v1/places/${encodeURIComponent(id)}`, {
    headers: {
      'X-Goog-Api-Key': apiKey,
      'X-Goog-FieldMask': 'formattedAddress,location,addressComponents',
    },
  });
  const json = await response.json().catch(() => ({}));
  return { ok: response.ok, json };
}

export async function placeDetails(placeId: string): Promise<
  { ok: true; details: PlaceDetails } | { ok: false; status: number; message: string }
> {
  const apiKey = await getGoogleMapsApiKey();
  if (!apiKey) return { ok: false, status: 503, message: 'Google Maps API key is not configured on the server' };

  const data = await classicDetails(apiKey, placeId);
  if (data.status === 'OK' && data.result) {
    const postcode = data.result.address_components?.find((component: { types: string[] }) =>
      component.types.includes('postal_code')
    )?.long_name || null;
    return {
      ok: true,
      details: {
        formattedAddress: data.result.formatted_address || null,
        latitude: data.result.geometry?.location?.lat ?? null,
        longitude: data.result.geometry?.location?.lng ?? null,
        postcode,
      },
    };
  }

  const fallback = await newDetails(apiKey, placeId);
  if (fallback.ok) {
    const postcode = (fallback.json.addressComponents || []).find((component: { types?: string[] }) =>
      component.types?.includes('postal_code')
    )?.longText || null;
    return {
      ok: true,
      details: {
        formattedAddress: fallback.json.formattedAddress || null,
        latitude: fallback.json.location?.latitude ?? null,
        longitude: fallback.json.location?.longitude ?? null,
        postcode,
      },
    };
  }

  return {
    ok: false,
    status: 404,
    message: data.error_message || fallback.json?.error?.message || 'Place details not found',
  };
}
