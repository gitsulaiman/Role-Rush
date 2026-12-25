const { ENV } = require('../config/env');
const { validateExternalUrl } = require('../utils/urlValidator');

const ADAPTER_TIMEOUT_MS = 4500;
const PUBLIC_FEED_CACHE_TTL_MS = 5 * 60 * 1000;
const PUBLIC_FEED_MAX_ENTRIES = 120;
const publicFeedCache = new Map();

async function fetchJsonCached(url, ttlMs = PUBLIC_FEED_CACHE_TTL_MS) {
  const now = Date.now();
  const cached = publicFeedCache.get(url);
  if (cached && cached.expiresAt > now) {
    return cached.data;
  }
  const res = await fetch(url, { signal: AbortSignal.timeout(ADAPTER_TIMEOUT_MS) });
  if (!res.ok) return null;
  const data = await res.json();
  if (publicFeedCache.size >= PUBLIC_FEED_MAX_ENTRIES) {
    const oldestKey = publicFeedCache.keys().next().value;
    if (oldestKey) publicFeedCache.delete(oldestKey);
  }
  publicFeedCache.set(url, { data, expiresAt: now + ttlMs });
  return data;
}

const DEFAULT_INDIAN_GREENHOUSE = [
  'razorpay',
  'browserstack',
  'postman',
  'groww',
  'chargebee',
  'phonepe',
  'meesho',
];
const DEFAULT_INDIAN_LEVER = ['cred', 'zepto', 'swiggy', 'sharechat'];
const DEFAULT_INDIAN_ASHBY = ['postman', 'razorpay', 'deel'];

const PORTAL_HINTS = [
  { match: /naukri\.com|\bnaukri\b/i, platform: 'Naukri' },
  { match: /linkedin\.com|\blinkedin\b/i, platform: 'LinkedIn' },
  { match: /indeed\.co\.in|indeed\.com|\bindeed\b/i, platform: 'Indeed' },
  { match: /wellfound\.com|angel\.co|\bwellfound\b|\bangellist\b/i, platform: 'Wellfound' },
  { match: /cutshort\.io|\bcutshort\b/i, platform: 'Cutshort' },
  { match: /internshala\.com|\binternshala\b/i, platform: 'Internshala' },
  { match: /foundit\.in|monsterindia\.com|\bfoundit\b|\bmonster\b/i, platform: 'Foundit' },
  { match: /instahyre\.com|\binstahyre\b/i, platform: 'Instahyre' },
];

function normalizeSlug(slug) {
  return typeof slug === 'string' && /^[a-zA-Z0-9_-]+$/.test(slug.trim()) ? slug.trim() : '';
}

function safeJobUrl(rawUrl) {
  try {
    return validateExternalUrl(rawUrl);
  } catch {
    return '';
  }
}

function stripHtml(html) {
  if (!html || typeof html !== 'string') return '';
  return html
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1500);
}

function withTimeout(promise, ms = ADAPTER_TIMEOUT_MS) {
  return Promise.race([
    promise,
    new Promise((resolve) => setTimeout(() => resolve([]), ms)),
  ]);
}

/**
 * Classifies a job's sourcePlatform and applyType:
 * - Open ATS forms (Greenhouse, Lever, Ashby) -> "auto_ats"
 * - Login-gated Indian portals -> "portal_handoff" (never attempt headless login)
 */
function detectPlatformAndRouting(rawUrl = '', publisher = '', provider = '') {
  const urlStr = String(rawUrl || '');
  const pubStr = String(publisher || '');
  const combined = `${urlStr} ${pubStr}`;

  if (/greenhouse\.io/i.test(urlStr)) {
    return { sourcePlatform: 'Greenhouse', applyType: 'auto_ats' };
  }
  if (/lever\.co/i.test(urlStr)) {
    return { sourcePlatform: 'Lever', applyType: 'auto_ats' };
  }
  if (/ashbyhq\.com/i.test(urlStr)) {
    return { sourcePlatform: 'Ashby', applyType: 'auto_ats' };
  }

  for (const hint of PORTAL_HINTS) {
    if (hint.match.test(combined)) {
      return { sourcePlatform: hint.platform, applyType: 'portal_handoff' };
    }
  }

  if (provider === 'greenhouse') return { sourcePlatform: 'Greenhouse', applyType: 'auto_ats' };
  if (provider === 'lever') return { sourcePlatform: 'Lever', applyType: 'auto_ats' };
  if (provider === 'ashby') return { sourcePlatform: 'Ashby', applyType: 'auto_ats' };
  if (provider === 'remotive') return { sourcePlatform: 'Remotive', applyType: 'portal_handoff' };
  if (provider === 'arbeitnow') return { sourcePlatform: 'Arbeitnow', applyType: 'portal_handoff' };

  const cleanPub = pubStr.replace(/^via\s+/i, '').trim();
  return {
    sourcePlatform: cleanPub ? cleanPub.slice(0, 40) : 'Direct',
    applyType: 'portal_handoff',
  };
}

/**
 * Zero-key Indian tech company Greenhouse boards (skips 404s gracefully).
 */
async function fetchFromGreenhouse(profile) {
  const configured = (profile.greenhouseBoards || []).map(normalizeSlug).filter(Boolean);
  const boards = (configured.length > 0 ? configured : DEFAULT_INDIAN_GREENHOUSE).slice(0, 8);

  const settled = await Promise.allSettled(
    boards.map(async (board) => {
      const apiUrl = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(board)}/jobs?content=true`;
      const data = await fetchJsonCached(apiUrl);
      if (!data) return [];
      const jobs = Array.isArray(data?.jobs) ? data.jobs : [];
      return jobs.slice(0, 20).map((job) => {
        const url = safeJobUrl(job.absolute_url);
        if (!url) return null;
        const locName = job.location?.name || '';
        const routing = detectPlatformAndRouting(url, 'Greenhouse', 'greenhouse');
        return {
          externalId: String(job.id || ''),
          provider: 'greenhouse',
          ...routing,
          company: board.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
          role: String(job.title || '').trim(),
          location: locName,
          remote: /remote/i.test(locName) || /remote/i.test(job.title || ''),
          jobUrl: url,
          description: stripHtml(job.content || ''),
        };
      }).filter(Boolean);
    })
  );

  return settled.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
}

/**
 * Zero-key Indian tech company Lever boards (skips 404s gracefully).
 */
async function fetchFromLever(profile) {
  const configured = (profile.leverSites || []).map(normalizeSlug).filter(Boolean);
  const sites = (configured.length > 0 ? configured : DEFAULT_INDIAN_LEVER).slice(0, 8);

  const settled = await Promise.allSettled(
    sites.map(async (site) => {
      const apiUrl = `https://api.lever.co/v0/postings/${encodeURIComponent(site)}?mode=json`;
      const jobs = await fetchJsonCached(apiUrl);
      if (!Array.isArray(jobs)) return [];
      return jobs.slice(0, 20).map((job) => {
        const url = safeJobUrl(job.hostedUrl || job.applyUrl);
        if (!url) return null;
        const locName = job.categories?.location || '';
        const workplace = job.workplaceType || '';
        const routing = detectPlatformAndRouting(url, 'Lever', 'lever');
        return {
          externalId: String(job.id || ''),
          provider: 'lever',
          ...routing,
          company: site.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
          role: String(job.text || '').trim(),
          location: locName,
          remote: /remote/i.test(locName) || /remote/i.test(workplace),
          jobUrl: url,
          description: stripHtml(job.descriptionPlain || job.description || ''),
        };
      }).filter(Boolean);
    })
  );

  return settled.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
}

/**
 * Zero-key Ashby public job boards (skips 404s gracefully).
 */
async function fetchFromAshby(profile) {
  const configured = (profile.ashbyBoards || []).map(normalizeSlug).filter(Boolean);
  const boards = (configured.length > 0 ? configured : DEFAULT_INDIAN_ASHBY).slice(0, 6);

  const settled = await Promise.allSettled(
    boards.map(async (board) => {
      const apiUrl = `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(board)}`;
      const data = await fetchJsonCached(apiUrl);
      if (!data) return [];
      const jobs = Array.isArray(data?.jobs) ? data.jobs : [];
      return jobs.slice(0, 20).map((job) => {
        const url = safeJobUrl(job.jobUrl || job.applyUrl);
        if (!url) return null;
        const locName = String(job.location || '').trim();
        const routing = detectPlatformAndRouting(url, 'Ashby', 'ashby');
        return {
          externalId: String(job.id || ''),
          provider: 'ashby',
          ...routing,
          company: board.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()),
          role: String(job.title || '').trim(),
          location: locName,
          remote: Boolean(job.isRemote) || /remote/i.test(locName),
          jobUrl: url,
          description: stripHtml(job.descriptionPlain || job.descriptionHtml || ''),
        };
      }).filter(Boolean);
    })
  );

  return settled.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
}

/**
 * JSearch (RapidAPI) aggregator — sends 1 clean combined query per matcher run
 * respecting RapidAPI's free-tier rate limits, with safe diagnostic logging.
 */
async function executeJSearchQuery({ queryText, country = 'in', datePosted = 'month' }) {
  const apiKey = (
    process.env.RAPIDAPI_KEY?.trim() ||
    process.env.X_RAPIDAPI_KEY?.trim() ||
    process.env.JSEARCH_API_KEY?.trim() ||
    ENV.JSEARCH_API_KEY ||
    ''
  ).trim();
  const keyConfigured = Boolean(apiKey);

  if (!keyConfigured) {
    console.log(`[JSearch] Key present: false | Query: ${queryText} | HTTP Status: 0 | Jobs returned: 0`);
    return {
      keyConfigured: false,
      status: 0,
      rawCount: 0,
      items: [],
      errorMessage: 'RAPIDAPI_KEY / X_RAPIDAPI_KEY / JSEARCH_API_KEY is not configured.',
    };
  }

  const params = new URLSearchParams({
    query: queryText,
    page: '1',
    num_pages: '1',
    country,
    date_posted: datePosted,
  });

  const endpointUrls = [
    `https://jsearch.p.rapidapi.com/search-v2?${params.toString()}`,
    `https://jsearch.p.rapidapi.com/search?${params.toString()}`,
  ];

  try {
    let res = null;
    for (const url of endpointUrls) {
      res = await fetch(url, {
        headers: {
          'x-rapidapi-key': apiKey,
          'x-rapidapi-host': 'jsearch.p.rapidapi.com',
        },
        signal: AbortSignal.timeout(ADAPTER_TIMEOUT_MS),
      });
      if (res.status !== 404) break;
    }

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      console.log(
        `[JSearch] Key present: true | Query: ${queryText} | HTTP Status: ${res.status} | Jobs returned: 0`
      );
      if (errText) {
        console.warn(`[JSearch] Error response body: ${errText.slice(0, 400)}`);
      }
      let errMsg = `JSearch returned HTTP ${res.status}`;
      try {
        const parsedErr = JSON.parse(errText);
        if (parsedErr?.message) errMsg = `${errMsg}: ${String(parsedErr.message).slice(0, 180)}`;
      } catch {
        if (errText) errMsg = `${errMsg}: ${errText.slice(0, 180)}`;
      }
      if (res.status === 403) {
        errMsg = `${errMsg} (Check RapidAPI JSearch subscription activation)`;
      } else if (res.status === 429) {
        errMsg = `${errMsg} (RapidAPI rate limit reached)`;
      }
      return {
        keyConfigured: true,
        status: res.status,
        rawCount: 0,
        items: [],
        errorMessage: errMsg,
      };
    }

    const json = await res.json();
    const items = Array.isArray(json?.data)
      ? json.data
      : Array.isArray(json?.data?.jobs)
      ? json.data.jobs
      : [];
    console.log(
      `[JSearch] Key present: true | Query: ${queryText} | HTTP Status: ${res.status} | Jobs returned: ${items.length}`
    );
    return {
      keyConfigured: true,
      status: res.status,
      rawCount: items.length,
      items,
      errorMessage: '',
    };
  } catch (err) {
    console.log(
      `[JSearch] Key present: true | Query: ${queryText} | HTTP Status: 0 | Jobs returned: 0`
    );
    console.warn('[JSearch] Fetch exception:', err.message);
    return {
      keyConfigured: true,
      status: 0,
      rawCount: 0,
      items: [],
      errorMessage: err.message || 'Network request to JSearch failed.',
    };
  }
}

async function fetchFromJSearch(profile) {
  const primaryRole = (profile.targetJobTitles?.[0] || 'Software Developer').trim();
  const rawCity = (profile.preferredLocations?.[0] || '').trim();
  const primaryIndianCity = rawCity.replace(/^remote\s*-\s*india$/i, 'India').trim();
  const queryText = `${primaryRole} in ${primaryIndianCity || 'India'}`;
  const country = /^[a-z]{2}$/.test(profile.country || '') ? profile.country : 'in';

  const result = await executeJSearchQuery({ queryText, country, datePosted: 'month' });
  if (result.items.length === 0) {
    if (result.keyConfigured) {
      console.info(`[jobFetcher] JSearch returned ${result.rawCount} raw job(s), 0 kept.`);
    }
    return [];
  }

  const mapped = result.items
    .map((item) => {
      const url = safeJobUrl(
        item.job_apply_link || item.apply_options?.[0]?.apply_link || item.job_google_link
      );
      if (!url) return null;
      const loc =
        item.job_location ||
        [item.job_city, item.job_state, item.job_country].filter(Boolean).join(', ');
      const routing = detectPlatformAndRouting(url, item.job_publisher || '', 'jsearch');
      return {
        externalId: String(item.job_id || ''),
        provider: 'jsearch',
        ...routing,
        company: String(item.employer_name || 'Unknown Company').trim(),
        role: String(item.job_title || '').trim(),
        location: loc,
        remote: Boolean(item.job_is_remote),
        jobUrl: url,
        description: stripHtml(item.job_description || ''),
      };
    })
    .filter(Boolean);

  console.info(
    `[jobFetcher] JSearch returned ${result.rawCount} raw job(s), ${mapped.length} valid after URL filtering.`
  );
  return mapped;
}

/**
 * Diagnostic helper for GET /api/automation/test-jsearch.
 */
async function testJSearchConnection() {
  const result = await executeJSearchQuery({
    queryText: 'Software Developer in Bengaluru',
    country: 'in',
    datePosted: 'month',
  });
  const firstValid = result.items.find((item) => Boolean(safeJobUrl(item.job_apply_link || item.job_google_link)));
  return {
    keyConfigured: result.keyConfigured,
    status: result.status,
    count: result.rawCount,
    sampleTitle: firstValid ? String(firstValid.job_title || '').trim() : null,
    errorMessage: result.errorMessage || null,
  };
}

/**
 * SerpApi Google Jobs India (gl: "in") aggregating Naukri, LinkedIn, Indeed, Wellfound, Cutshort, Internshala, Foundit, Instahyre.
 */
async function fetchFromSerpApi(profile) {
  if (!ENV.SERPAPI_KEY) return [];
  const queryTitle = profile.targetJobTitles?.[0] || 'Software Engineer';
  const queryLoc = profile.preferredLocations?.[0] || 'Bengaluru';
  const q = encodeURIComponent(`${queryTitle} ${queryLoc} India`.trim());
  const gl = /^[a-z]{2}$/.test(profile.country || '') ? profile.country : 'in';

  try {
    const apiUrl = `https://serpapi.com/search.json?engine=google_jobs&q=${q}&gl=${encodeURIComponent(
      gl
    )}&hl=en&api_key=${encodeURIComponent(ENV.SERPAPI_KEY)}`;
    const res = await fetch(apiUrl, { signal: AbortSignal.timeout(ADAPTER_TIMEOUT_MS) });
    if (!res.ok) return [];
    const data = await res.json();
    const jobs = Array.isArray(data?.jobs_results) ? data.jobs_results : [];

    return jobs
      .map((job) => {
        const applyOpt = Array.isArray(job.apply_options) ? job.apply_options[0] : null;
        const related = Array.isArray(job.related_links) ? job.related_links[0] : null;
        const rawLink = applyOpt?.link || related?.link || job.share_link || '';
        const url = safeJobUrl(rawLink);
        if (!url) return null;

        const publisher = applyOpt?.title || job.via || '';
        const routing = detectPlatformAndRouting(url, publisher, 'serpapi');
        const loc = String(job.location || '').trim();
        return {
          externalId: String(job.job_id || ''),
          provider: 'serpapi',
          ...routing,
          company: String(job.company_name || 'Unknown Company').trim(),
          role: String(job.title || '').trim(),
          location: loc,
          remote: /remote|work from home/i.test(`${loc} ${job.title || ''}`),
          jobUrl: url,
          description: stripHtml(job.description || ''),
        };
      })
      .filter(Boolean);
  } catch (err) {
    console.warn('[jobFetcher] SerpApi Google Jobs fetch failed:', err.message);
    return [];
  }
}

/**
 * Adzuna India secondary job board feed.
 */
async function fetchFromAdzuna(profile) {
  if (!ENV.ADZUNA_APP_ID || !ENV.ADZUNA_APP_KEY) return [];
  const what = encodeURIComponent(profile.targetJobTitles?.[0] || 'Software Engineer');
  const where = encodeURIComponent(profile.preferredLocations?.[0] || '');
  const country = /^[a-z]{2}$/.test(profile.country || '') ? profile.country : 'in';
  const url = `https://api.adzuna.com/v1/api/jobs/${country}/search/1?app_id=${encodeURIComponent(
    ENV.ADZUNA_APP_ID
  )}&app_key=${encodeURIComponent(ENV.ADZUNA_APP_KEY)}&results_per_page=15&what=${what}${
    where ? `&where=${where}` : ''
  }`;

  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(ADAPTER_TIMEOUT_MS) });
    if (!res.ok) return [];
    const data = await res.json();
    const items = Array.isArray(data?.results) ? data.results : [];
    return items
      .map((item) => {
        const jobUrl = safeJobUrl(item.redirect_url);
        if (!jobUrl) return null;
        const loc = item.location?.display_name || '';
        const routing = detectPlatformAndRouting(jobUrl, 'Adzuna', 'adzuna');
        return {
          externalId: String(item.id || ''),
          provider: 'adzuna',
          ...routing,
          company: String(item.company?.display_name || 'Unknown Company').trim(),
          role: String(item.title || '').trim(),
          location: loc,
          remote: /remote/i.test(loc) || /remote/i.test(item.title || ''),
          jobUrl,
          description: stripHtml(item.description || ''),
        };
      })
      .filter(Boolean);
  } catch (err) {
    console.warn('[jobFetcher] Adzuna fetch failed:', err.message);
    return [];
  }
}

/**
 * Zero-key Remotive public remote jobs feed.
 */
async function fetchFromRemotive(profile) {
  const searchTerm = profile.targetJobTitles?.[0] || profile.requiredSkills?.[0] || '';
  const baseUrl = 'https://remotive.com/api/remote-jobs';
  const urlsToTry = searchTerm
    ? [`${baseUrl}?search=${encodeURIComponent(searchTerm)}&limit=20`, `${baseUrl}?category=software-dev&limit=20`]
    : [`${baseUrl}?category=software-dev&limit=20`];

  for (const apiUrl of urlsToTry) {
    try {
      const data = await fetchJsonCached(apiUrl);
      if (!data) continue;
      const jobs = Array.isArray(data?.jobs) ? data.jobs : [];
      if (jobs.length === 0) continue;
      return jobs
        .slice(0, 20)
        .map((job) => {
          const url = safeJobUrl(job.url);
          if (!url) return null;
          const loc = String(job.candidate_required_location || 'Remote').trim();
          const routing = detectPlatformAndRouting(url, 'Remotive', 'remotive');
          return {
            externalId: String(job.id || ''),
            provider: 'remotive',
            ...routing,
            company: String(job.company_name || 'Unknown Company').trim(),
            role: String(job.title || '').trim(),
            location: loc || 'Remote',
            remote: true,
            jobUrl: url,
            description: stripHtml(job.description || ''),
          };
        })
        .filter(Boolean);
    } catch (err) {
      console.warn('[jobFetcher] Remotive fetch failed:', err.message);
    }
  }
  return [];
}

/**
 * Zero-key Arbeitnow public jobs feed.
 */
async function fetchFromArbeitnow(profile) {
  try {
    const data = await fetchJsonCached('https://www.arbeitnow.com/api/job-board-api');
    if (!data) return [];
    const jobs = Array.isArray(data?.data) ? data.data : [];
    const keywords = [...(profile.targetJobTitles || []), ...(profile.requiredSkills || [])]
      .map((k) => k.trim().toLowerCase())
      .filter(Boolean);

    const normalized = jobs
      .map((job) => {
        const url = safeJobUrl(job.url);
        if (!url) return null;
        const title = String(job.title || '').trim();
        const desc = stripHtml(job.description || '');
        const tags = Array.isArray(job.tags) ? job.tags.join(' ') : '';
        const haystack = `${title} ${desc} ${tags}`.toLowerCase();
        const relevance = keywords.length === 0 || keywords.some((kw) => haystack.includes(kw));
        const routing = detectPlatformAndRouting(url, 'Arbeitnow', 'arbeitnow');
        return {
          relevance,
          item: {
            externalId: String(job.slug || ''),
            provider: 'arbeitnow',
            ...routing,
            company: String(job.company_name || 'Unknown Company').trim(),
            role: title,
            location: String(job.location || (job.remote ? 'Remote' : '')).trim(),
            remote: Boolean(job.remote) || /remote/i.test(job.location || ''),
            jobUrl: url,
            description: desc,
          },
        };
      })
      .filter(Boolean);

    const preferred = normalized.filter((x) => x.relevance).map((x) => x.item);
    return (preferred.length > 0 ? preferred : normalized.map((x) => x.item)).slice(0, 20);
  } catch (err) {
    console.warn('[jobFetcher] Arbeitnow fetch failed:', err.message);
    return [];
  }
}

const ADAPTERS = {
  greenhouse: fetchFromGreenhouse,
  lever: fetchFromLever,
  ashby: fetchFromAshby,
  jsearch: fetchFromJSearch,
  serpapi: fetchFromSerpApi,
  adzuna: fetchFromAdzuna,
  remotive: fetchFromRemotive,
  arbeitnow: fetchFromArbeitnow,
};

/**
 * Returns non-secret boolean availability for every external job provider & worker.
 */
function getSourcesStatus({ browserAvailable = true } = {}) {
  return {
    jsearch: Boolean(ENV.JSEARCH_API_KEY),
    adzuna: Boolean(ENV.ADZUNA_APP_ID && ENV.ADZUNA_APP_KEY),
    serpapi: Boolean(ENV.SERPAPI_KEY),
    atsBoards: true,
    greenhouse: true,
    lever: true,
    ashby: true,
    remotive: true,
    arbeitnow: true,
    autoApplyWorker: Boolean(browserAvailable),
  };
}

/**
 * Concurrently executes enabled adapters (Promise.allSettled with 8s cap per adapter),
 * validates every URL, and deduplicates across sources.
 */
async function fetchJobsForProfile(profile) {
  const providers =
    Array.isArray(profile.enabledProviders) && profile.enabledProviders.length > 0
      ? profile.enabledProviders
      : ['greenhouse', 'lever', 'ashby', 'remotive', 'arbeitnow', 'jsearch', 'serpapi', 'adzuna'];

  const settled = await Promise.allSettled(
    providers
      .filter((p) => ADAPTERS[p])
      .map((p) => withTimeout(ADAPTERS[p](profile), ADAPTER_TIMEOUT_MS))
  );

  let combined = settled.flatMap((res) => (res.status === 'fulfilled' && Array.isArray(res.value) ? res.value : []));

  if (combined.length === 0 && !providers.includes('remotive')) {
    combined = await withTimeout(fetchFromRemotive(profile), ADAPTER_TIMEOUT_MS);
  }
  if (combined.length === 0 && !providers.includes('arbeitnow')) {
    combined = await withTimeout(fetchFromArbeitnow(profile), ADAPTER_TIMEOUT_MS);
  }

  const seen = new Set();
  const unique = [];
  for (const job of combined) {
    const safeUrl = safeJobUrl(job.jobUrl);
    if (!safeUrl) continue;
    const key = safeUrl.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push({ ...job, jobUrl: safeUrl });
  }
  return unique;
}

module.exports = {
  fetchJobsForProfile,
  fetchJSearchJobs: fetchFromJSearch,
  detectPlatformAndRouting,
  testJSearchConnection,
  getSourcesStatus,
  ADAPTERS,
  DEFAULT_INDIAN_GREENHOUSE,
  DEFAULT_INDIAN_LEVER,
  DEFAULT_INDIAN_ASHBY,
};
