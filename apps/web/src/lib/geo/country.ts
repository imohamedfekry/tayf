const STORAGE_KEY = 'tayf:country';
const CACHE_TTL_MS = 24 * 60 * 60 * 1000;
const LOOKUP_TIMEOUT_MS = 3_000;
const CODE_PATTERN = /^[A-Z]{2}$/;

export function normalizeCountryCode(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const code = value.trim().toUpperCase();
  return CODE_PATTERN.test(code) ? code : null;
}

type GeoLookup = {
  url: string;
  pick: (payload: unknown) => unknown;
};

/* Free, key-less IP lookups with CORS. The second one covers a failure of
   the first; both return the visitor's country as an ISO 3166-1 code. */
const LOOKUPS: GeoLookup[] = [
  {
    url: 'https://api.country.is/',
    pick: (payload) => (payload as { country?: unknown } | null)?.country,
  },
  {
    url: 'https://ipwho.is/?fields=success,country_code',
    pick: (payload) => {
      const result = payload as {
        success?: unknown;
        country_code?: unknown;
      } | null;
      return result?.success === true ? result.country_code : null;
    },
  },
];

async function fetchCountry({ url, pick }: GeoLookup): Promise<string | null> {
  try {
    const response = await fetch(url, {
      signal: AbortSignal.timeout(LOOKUP_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    return normalizeCountryCode(pick(await response.json()));
  } catch {
    return null;
  }
}

function readStoredCountry(): string | null {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return null;
    const parsed = JSON.parse(stored) as { code?: unknown; at?: unknown };
    if (typeof parsed.at !== 'number' || Date.now() - parsed.at > CACHE_TTL_MS) {
      return null;
    }
    return normalizeCountryCode(parsed.code);
  } catch {
    return null;
  }
}

function storeCountry(code: string): void {
  try {
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ code, at: Date.now() }),
    );
  } catch {
    // Private mode or full storage: the in-memory cache still works.
  }
}

let cached: string | null = null;
let pending: Promise<string | null> | null = null;

/** Country code of the visitor's public IP, cached on the device for a day. */
export function resolveCountry(): Promise<string | null> {
  if (cached) return Promise.resolve(cached);
  if (pending) return pending;
  pending = (async () => {
    const stored = typeof window === 'undefined' ? null : readStoredCountry();
    if (stored) {
      cached = stored;
      return stored;
    }
    for (const lookup of LOOKUPS) {
      const code = await fetchCountry(lookup);
      if (!code) continue;
      cached = code;
      storeCountry(code);
      return code;
    }
    return null;
  })().finally(() => {
    pending = null;
  });
  return pending;
}

let regionNames: Intl.DisplayNames | null | undefined;

function getRegionNames(): Intl.DisplayNames | null {
  if (regionNames === undefined) {
    try {
      regionNames = new Intl.DisplayNames(['ar'], { type: 'region' });
    } catch {
      regionNames = null;
    }
  }
  return regionNames;
}

/** Arabic country name from the browser's CLDR data, e.g. EG → مصر. */
export function countryNameAr(value: unknown): string | null {
  const code = normalizeCountryCode(value);
  if (!code) return null;
  try {
    const name = getRegionNames()?.of(code);
    return name && name !== code ? name : null;
  } catch {
    return null;
  }
}

/** Small flag image for a country code, or null when the code is invalid. */
export function countryFlagUrl(value: unknown): string | null {
  const code = normalizeCountryCode(value);
  return code ? `https://flagcdn.com/w40/${code.toLowerCase()}.png` : null;
}
