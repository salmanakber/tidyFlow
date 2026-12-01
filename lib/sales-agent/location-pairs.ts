/**
 * Prevent bad search chunks like "Manchester United States"
 * by pairing each city only with the country it belongs to.
 */

const CITY_TO_COUNTRY: Record<string, string[]> = {
  // United Kingdom / UK
  london: ['united kingdom', 'uk'],
  manchester: ['united kingdom', 'uk'],
  birmingham: ['united kingdom', 'uk'],
  leeds: ['united kingdom', 'uk'],
  glasgow: ['united kingdom', 'uk'],
  bristol: ['united kingdom', 'uk'],
  edinburgh: ['united kingdom', 'uk'],
  liverpool: ['united kingdom', 'uk'],
  sheffield: ['united kingdom', 'uk'],
  cardiff: ['united kingdom', 'uk'],
  belfast: ['united kingdom', 'uk'],
  newcastle: ['united kingdom', 'uk'],
  // United States
  'new york': ['united states', 'usa', 'us'],
  'los angeles': ['united states', 'usa', 'us'],
  chicago: ['united states', 'usa', 'us'],
  houston: ['united states', 'usa', 'us'],
  dallas: ['united states', 'usa', 'us'],
  atlanta: ['united states', 'usa', 'us'],
  miami: ['united states', 'usa', 'us'],
  seattle: ['united states', 'usa', 'us'],
  boston: ['united states', 'usa', 'us'],
  denver: ['united states', 'usa', 'us'],
  phoenix: ['united states', 'usa', 'us'],
  philadelphia: ['united states', 'usa', 'us'],
  // UAE
  dubai: ['united arab emirates', 'uae'],
  'abu dhabi': ['united arab emirates', 'uae'],
  sharjah: ['united arab emirates', 'uae'],
  ajman: ['united arab emirates', 'uae'],
  // Saudi
  riyadh: ['saudi arabia'],
  jeddah: ['saudi arabia'],
  dammam: ['saudi arabia'],
  khobar: ['saudi arabia'],
  // Common EU / others
  berlin: ['germany'],
  munich: ['germany'],
  hamburg: ['germany'],
  frankfurt: ['germany'],
  paris: ['france'],
  lyon: ['france'],
  madrid: ['spain'],
  barcelona: ['spain'],
  amsterdam: ['netherlands'],
  toronto: ['canada'],
  vancouver: ['canada'],
  montreal: ['canada'],
  sydney: ['australia'],
  melbourne: ['australia'],
  dublin: ['ireland'],
  cork: ['ireland'],
  mumbai: ['india'],
  delhi: ['india'],
  bangalore: ['india'],
  karachi: ['pakistan'],
  lahore: ['pakistan'],
};

function norm(s: string) {
  return String(s || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function countryAliases(country: string): string[] {
  const c = norm(country);
  if (c === 'uk' || c === 'united kingdom' || c === 'great britain') {
    return ['united kingdom', 'uk', 'great britain'];
  }
  if (c === 'us' || c === 'usa' || c === 'united states' || c === 'united states of america') {
    return ['united states', 'usa', 'us'];
  }
  if (c === 'uae' || c === 'united arab emirates') {
    return ['united arab emirates', 'uae'];
  }
  return [c];
}

export function cityBelongsToCountry(city: string, country: string): boolean {
  const cityKey = norm(city);
  const aliases = countryAliases(country);
  const mapped = CITY_TO_COUNTRY[cityKey];
  if (!mapped) return false;
  return mapped.some((m) => aliases.includes(m));
}

export type LocationCombo = { country?: string; city?: string };

/**
 * Build keyword search location combos without cross-pairing
 * (no Manchester + United States).
 */
export function buildLocationCombos(input: {
  countries?: string[];
  cities?: string[];
  citiesByCountry?: Record<string, string[]> | null;
}): LocationCombo[] {
  const countries = (input.countries || []).map((c) => c.trim()).filter(Boolean);
  const cities = (input.cities || []).map((c) => c.trim()).filter(Boolean);
  const byCountry = input.citiesByCountry || null;

  const countryList = countries.length ? countries : [undefined];
  const combos: LocationCombo[] = [];

  for (const country of countryList) {
    let cityList: Array<string | undefined> = [undefined];

    if (country && byCountry) {
      const keyed =
        byCountry[country] ||
        byCountry[Object.keys(byCountry).find((k) => norm(k) === norm(country)) || ''];
      if (Array.isArray(keyed) && keyed.length) {
        cityList = keyed.map((c) => String(c).trim()).filter(Boolean);
      }
    } else if (country && cities.length) {
      const matched = cities.filter((c) => cityBelongsToCountry(c, country));
      // Unknown cities (not in map): only use when a single country is selected
      const unknown = cities.filter((c) => !Object.keys(CITY_TO_COUNTRY).includes(norm(c)));
      if (matched.length) {
        cityList = matched;
      } else if (countries.length === 1 && (unknown.length || cities.length)) {
        cityList = cities;
      } else {
        cityList = [undefined]; // country-wide — avoid wrong city×country
      }
    } else if (!country && cities.length) {
      cityList = cities;
    }

    if (!cityList.length) cityList = [undefined];

    for (const city of cityList) {
      combos.push({ country, city });
    }
  }

  // Dedup
  const seen = new Set<string>();
  return combos.filter((c) => {
    const key = `${c.country || ''}::${c.city || ''}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
