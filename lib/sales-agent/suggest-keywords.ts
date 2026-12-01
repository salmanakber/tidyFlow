import { salesAgentChat, parseJsonLoose } from './ai-provider';
import { saLog } from './logger';
import { cityBelongsToCountry } from './location-pairs';

export interface KeywordSuggestions {
  keywords: string[];
  cities: string[];
  /** Balanced city lists keyed by country name (when available) */
  citiesByCountry?: Record<string, string[]>;
  rationale: string;
}

export interface SearchDirectiveSuggestions {
  directives: string[];
  rationale: string;
}

const MAX_KEYWORDS = 40;
const MAX_CITIES = 60;
const CITIES_PER_COUNTRY = 8;

/** Fallback metros so every country gets cities even if the model skews to the first one */
const FALLBACK_CITIES: Record<string, string[]> = {
  'united kingdom': ['London', 'Manchester', 'Birmingham', 'Leeds', 'Glasgow', 'Bristol', 'Edinburgh', 'Liverpool'],
  uk: ['London', 'Manchester', 'Birmingham', 'Leeds', 'Glasgow', 'Bristol', 'Edinburgh', 'Liverpool'],
  'united states': ['New York', 'Los Angeles', 'Chicago', 'Houston', 'Dallas', 'Atlanta', 'Miami', 'Seattle'],
  usa: ['New York', 'Los Angeles', 'Chicago', 'Houston', 'Dallas', 'Atlanta', 'Miami', 'Seattle'],
  uae: ['Dubai', 'Abu Dhabi', 'Sharjah', 'Ajman'],
  'united arab emirates': ['Dubai', 'Abu Dhabi', 'Sharjah', 'Ajman'],
  'saudi arabia': ['Riyadh', 'Jeddah', 'Dammam', 'Khobar', 'Mecca'],
  germany: ['Berlin', 'Munich', 'Hamburg', 'Frankfurt', 'Cologne', 'Stuttgart'],
  france: ['Paris', 'Lyon', 'Marseille', 'Toulouse', 'Lille', 'Nice'],
  spain: ['Madrid', 'Barcelona', 'Valencia', 'Seville', 'Bilbao'],
  canada: ['Toronto', 'Vancouver', 'Montreal', 'Calgary', 'Ottawa'],
  australia: ['Sydney', 'Melbourne', 'Brisbane', 'Perth', 'Adelaide'],
  ireland: ['Dublin', 'Cork', 'Galway', 'Limerick'],
  netherlands: ['Amsterdam', 'Rotterdam', 'The Hague', 'Utrecht'],
  india: ['Mumbai', 'Delhi', 'Bangalore', 'Hyderabad', 'Chennai', 'Pune'],
  pakistan: ['Karachi', 'Lahore', 'Islamabad', 'Rawalpindi', 'Faisalabad'],
};

function normalizeCountryKey(name: string) {
  return String(name || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

function fallbackCitiesFor(country: string, limit = CITIES_PER_COUNTRY): string[] {
  const key = normalizeCountryKey(country);
  const known = FALLBACK_CITIES[key];
  if (known?.length) return known.slice(0, limit);
  // Last resort: use the country name itself so discovery still has a location token
  return [country].slice(0, limit);
}

/**
 * Build a balanced flat city list covering EVERY country.
 * Prefers AI citiesByCountry → AI flat cities tagged with country → fallbacks.
 */
function balanceCitiesAcrossCountries(
  countries: string[],
  aiCities: string[],
  citiesByCountry?: Record<string, string[]> | null
): { cities: string[]; citiesByCountry: Record<string, string[]> } {
  const perCountry: Record<string, string[]> = {};
  const want = Math.max(4, Math.min(CITIES_PER_COUNTRY, Math.floor(MAX_CITIES / Math.max(1, countries.length))));

  for (const country of countries) {
    const fromMap =
      citiesByCountry?.[country] ||
      citiesByCountry?.[Object.keys(citiesByCountry || {}).find((k) => normalizeCountryKey(k) === normalizeCountryKey(country)) || ''] ||
      [];
    const cleaned = (Array.isArray(fromMap) ? fromMap : [])
      .map((c) => String(c).trim())
      .filter(Boolean);
    perCountry[country] = Array.from(new Set(cleaned)).slice(0, want);
  }

  // Assign leftover flat cities only to a country they belong to (never Manchester → United States)
  const leftovers = aiCities.map((c) => String(c).trim()).filter(Boolean);
  for (const city of leftovers) {
    for (const country of countries) {
      if (perCountry[country].length >= want) continue;
      if (!cityBelongsToCountry(city, country)) continue;
      if (!perCountry[country].includes(city)) perCountry[country].push(city);
      break;
    }
  }

  // Guarantee every country has cities
  for (const country of countries) {
    if (perCountry[country].length < Math.min(4, want)) {
      for (const fb of fallbackCitiesFor(country, want)) {
        if (!perCountry[country].includes(fb)) perCountry[country].push(fb);
        if (perCountry[country].length >= want) break;
      }
    }
  }

  // Interleave so UI / discovery don't look like "only first country"
  const cities: string[] = [];
  const maxLen = Math.max(...countries.map((c) => perCountry[c].length), 0);
  for (let i = 0; i < maxLen; i++) {
    for (const country of countries) {
      const city = perCountry[country][i];
      if (city && !cities.includes(city)) cities.push(city);
    }
  }

  return { cities: cities.slice(0, MAX_CITIES), citiesByCountry: perCountry };
}

/** Use AI to suggest high-intent cleaning-company search keywords for given countries. */
export async function suggestDiscoveryKeywords(input: {
  countries: string[];
  cities?: string[];
  industry?: string;
  notes?: string;
}): Promise<KeywordSuggestions> {
  const countries = input.countries.filter(Boolean);
  if (!countries.length) {
    throw new Error('Add at least one country for AI suggestions');
  }

  const perCountryTarget = Math.max(
    4,
    Math.min(CITIES_PER_COUNTRY, Math.floor(MAX_CITIES / countries.length))
  );

  const result = await salesAgentChat(
    [
      {
        role: 'system',
        content: `You help a B2B SaaS (TidyFlow) find cleaning / janitorial / facilities companies to contact.
Return JSON only:
{
  "keywords": ["18-30 search phrases that find cleaning businesses — shared across countries, plus local-language variants when useful"],
  "citiesByCountry": {
    "ExactCountryNameFromInput": ["${perCountryTarget} cities for THIS country only"]
  },
  "cities": ["flat list — same cities, interleaved across countries"],
  "rationale": "one short sentence"
}
CRITICAL:
- Include EVERY country from the user input as a key in citiesByCountry (use the exact spelling from input).
- Give each country about ${perCountryTarget} cities (major + secondary metros). Do NOT dump all cities into the first country.
- Prefer commercial/office/industrial cleaning operators over freelancers.
- Keywords should work in Google Places or web search.
- Cover niche terms: commercial cleaning, janitorial, office cleaning, carpet cleaning, post-construction, medical facility, industrial, strata, end-of-tenancy, etc.`,
      },
      {
        role: 'user',
        content: JSON.stringify({
          countries,
          existingCities: input.cities || [],
          industry: input.industry || 'cleaning companies',
          notes: input.notes || '',
          citiesNeededPerCountry: perCountryTarget,
        }),
      },
    ],
    { action: 'suggest_keywords', jsonMode: true }
  );

  const parsed = parseJsonLoose<KeywordSuggestions & { citiesByCountry?: Record<string, string[]> }>(
    result.text
  );
  const keywords = Array.isArray(parsed.keywords)
    ? parsed.keywords.map((k) => String(k).trim()).filter(Boolean).slice(0, MAX_KEYWORDS)
    : [];
  const aiCities = Array.isArray(parsed.cities)
    ? parsed.cities.map((c) => String(c).trim()).filter(Boolean)
    : [];

  const balanced = balanceCitiesAcrossCountries(countries, aiCities, parsed.citiesByCountry || null);

  await saLog({
    category: 'ai',
    action: 'suggest_keywords',
    message: `Suggested ${keywords.length} keywords, ${balanced.cities.length} cities for ${countries.join(', ')}`,
    details: {
      countries,
      keywordCount: keywords.length,
      cityCount: balanced.cities.length,
      citiesByCountry: Object.fromEntries(
        Object.entries(balanced.citiesByCountry).map(([k, v]) => [k, v.length])
      ),
    },
  });

  if (!keywords.length) {
    return {
      keywords: countries
        .flatMap((c) => [
          `Cleaning Company ${c}`,
          `Commercial Cleaning ${c}`,
          `Office Cleaning ${c}`,
          `Janitorial Services ${c}`,
          `Industrial Cleaning ${c}`,
          `Facilities Cleaning ${c}`,
        ])
        .slice(0, 24),
      cities: balanced.cities,
      citiesByCountry: balanced.citiesByCountry,
      rationale: 'Fallback keywords (AI returned empty list)',
    };
  }

  return {
    keywords,
    cities: balanced.cities,
    citiesByCountry: balanced.citiesByCountry,
    rationale: parsed.rationale || 'AI keyword suggestions',
  };
}

/** Generate AI Search Directives lines tailored to current keywords & countries. */
export async function suggestSearchDirectives(input: {
  countries?: string[];
  cities?: string[];
  keywords?: string[];
  industry?: string;
  existingNotes?: string;
}): Promise<SearchDirectiveSuggestions> {
  const countries = (input.countries || []).filter(Boolean);
  const keywords = (input.keywords || []).filter(Boolean);

  const result = await salesAgentChat(
    [
      {
        role: 'system',
        content: `You write short "search directives" for a lead-discovery agent finding cleaning companies.
Return JSON only: { "directives": ["line1", "line2", ...], "rationale": "short" }
Each directive is one line, actionable (geo, niche, language, exclude freelancers). Max 8 lines.`,
      },
      {
        role: 'user',
        content: JSON.stringify({
          countries,
          cities: input.cities || [],
          keywords,
          industry: input.industry || 'cleaning companies',
          existingNotes: input.existingNotes || '',
        }),
      },
    ],
    { action: 'suggest_directives', jsonMode: true }
  );

  const parsed = parseJsonLoose<SearchDirectiveSuggestions>(result.text);
  const directives = Array.isArray(parsed.directives)
    ? parsed.directives.map((d) => String(d).trim()).filter(Boolean).slice(0, 8)
    : [];

  await saLog({
    category: 'ai',
    action: 'suggest_directives',
    message: `Suggested ${directives.length} search directives`,
    details: { countries, keywordCount: keywords.length },
  });

  return {
    directives:
      directives.length > 0
        ? directives
        : [
            'Prefer commercial / office / industrial cleaning companies with a website',
            'Skip freelancers, directories, and job boards',
            countries.length ? `Focus markets: ${countries.join(', ')}` : 'Focus on listed countries',
          ],
    rationale: parsed.rationale || 'AI search directives',
  };
}
