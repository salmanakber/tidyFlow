import prisma from '@/lib/prisma';
import { decryptStoredSecret } from '@/lib/encrypt';

function usableGoogleKey(value: string | null | undefined): string | null {
  const key = String(value || '').trim();
  if (!key) return null;
  if (/your-google-maps-api-key|changeme|placeholder/i.test(key)) return null;
  return key;
}

export async function getGoogleMapsApiKey(): Promise<string | null> {
  const keysToTry = ['google_maps_api_key', 'google_places_api_key', 'GOOGLE_MAPS_API_KEY'];

  for (const key of keysToTry) {
    const apiKeySetting = await prisma.systemSetting.findUnique({
      where: { key },
    });
    if (!apiKeySetting?.value) continue;
    const raw = apiKeySetting.isEncrypted || /^[a-f0-9]{32}:[a-f0-9]+$/i.test(apiKeySetting.value.trim())
      ? decryptStoredSecret(apiKeySetting.value)
      : apiKeySetting.value;
    const usable = usableGoogleKey(raw);
    if (usable) return usable;
  }

  return (
    usableGoogleKey(process.env.GOOGLE_MAPS_API_KEY) ||
    usableGoogleKey(process.env.GOOGLE_PLACES_API_KEY)
  );
}
