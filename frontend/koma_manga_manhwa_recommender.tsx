  import React, {
  useState,
  useEffect,
  useRef,
  useCallback,
  KeyboardEvent,
  FormEvent,
} from 'react';

// ============================================================================
// 1. TYPES (maps to src/types.ts)
// ============================================================================

export type SeriesType = 'manga' | 'manhwa' | 'manhua';
export type SeriesTypeFilter = 'all' | SeriesType;
export type SeriesFormat = 'oneshot' | 'short_series' | 'series' | 'unknown';
export type SeriesFormatFilter = 'any' | 'oneshot' | 'short_series' | 'series';
export type ContentRating = 'safe' | 'suggestive' | 'erotica';

export interface Filters {
  type: SeriesTypeFilter;
  include_suggestive: boolean;
  include_mature: boolean;
  readable_only: boolean;
  completed_only?: boolean;
  format: SeriesFormatFilter;
}

export interface SeriesItem {
  id: number;
  title: string;
  type: SeriesType;
  year: number | null;
  status: string | null;
  rating: number | null;
  cover: string | null;
  synopsis: string;
  tags: string[];
  matched_tags: string[];
  content_rating: ContentRating;
  readable: boolean;
  format: SeriesFormat;
}

export interface IntentSummary {
  must: string[];
  boosts: string[];
  excluded?: string[];
  keywords: string[];
  similar_to: string[];
  format: SeriesFormatFilter | null;
  readable_only: boolean;
}

export interface RecommendResponse {
  intent_id: string;
  intent: IntentSummary;
  results: SeriesItem[];
  total: number;
  latency_ms: {
    llm: number;
    db: number;
  };
  degraded: boolean;
  not_found_titles: string[];
  skipped_titles: string[];
}

export interface RecommendRequest {
  text: string;
  filters: Filters;
  seed_titles?: string[];
}

export interface RefilterRequest {
  intent_id: string;
  filters: Filters;
  offset?: number;
}

export interface FeedbackRequest {
  intent_id: string;
  series_id: number;
  vote: 1 | -1;
  note?: string;
}

export interface ShareCreateRequest {
  intent_id: string;
  filters: Filters;
  limit?: number;
  offset?: number;
}

export interface ShareCreateResponse {
  id: string;
  created_at: string;
  expires_at: string;
}

export interface ShareSnapshot {
  id: string;
  prompt: string;
  filters: Filters;
  intent: IntentSummary;
  results: SeriesItem[];
  total: number;
  degraded: boolean;
  not_found_titles: string[];
  skipped_titles: string[];
  can_explore?: boolean;
  created_at: string;
  expires_at: string;
}

export interface ShareExploreRequest {
  filters: Filters;
  limit?: number;
  offset?: number;
}

export interface ShareExploreResponse {
  intent: IntentSummary;
  results: SeriesItem[];
  total: number;
  latency_ms: {
    llm: number;
    db: number;
  };
  degraded: boolean;
  not_found_titles: string[];
  skipped_titles: string[];
}

export interface CommunityComment {
  id: string;
  author_name: string;
  flair: string;
  body: string;
  gif_url?: string | null;
  reply_to_id?: string | null;
  reply_to_author?: string | null;
  reply_to_snippet?: string | null;
  created_at: string;
}

export interface CreateCommentRequest {
  author_name: string;
  flair: string;
  body: string;
  gif_url?: string | null;
  reply_to_id?: string | null;
  reply_to_author?: string | null;
  reply_to_snippet?: string | null;
}

export interface CommentsListResponse {
  comments: CommunityComment[];
  total: number;
}

export interface CommunityPersona {
  author_name: string;
  flair: string;
}

export type UpdateTag = 'Added' | 'Improved' | 'Fixed' | 'Catalog' | 'Note';

export interface DevUpdate {
  id: string;
  tag: UpdateTag | string;
  title: string;
  body: string;
  created_at: string;
}

export interface CreateUpdateRequest {
  tag: UpdateTag;
  title: string;
  body: string;
}

export interface UpdatesListResponse {
  updates: DevUpdate[];
  total: number;
}

export interface GifItem {
  id: string;
  url: string;
  preview_url: string;
  title: string;
}

export interface GifSearchResponse {
  enabled: boolean;
  provider: string | null;
  results: GifItem[];
}

export type LoungeTab = 'general' | 'updates';

export type RequestCategory = 'Feature' | 'Bug' | 'Rec Quality';
export type RequestStatus = 'Open' | 'Planned' | 'In Progress' | 'Shipped';
export type RequestSort = 'top' | 'new';

export interface FeatureRequestItem {
  id: string;
  title: string;
  category: RequestCategory | string;
  description: string;
  status: RequestStatus | string;
  upvotes_count: number;
  author_name: string;
  flair: string;
  context_prompt?: string | null;
  context_intent_id?: string | null;
  created_at: string;
  voted?: boolean;
}

export interface CreateFeatureRequestPayload {
  title: string;
  category: RequestCategory;
  description: string;
  author_name: string;
  flair: string;
  voter_id?: string;
  context_prompt?: string | null;
  context_intent_id?: string | null;
}

export interface FeatureRequestsListResponse {
  requests: FeatureRequestItem[];
  total: number;
}

export interface ToggleVoteResponse {
  id: string;
  upvotes_count: number;
  voted: boolean;
}

export interface ApiErrorPayload {
  error: {
    code: string;
    message: string;
  };
}

export type AppErrorKind = 'rate_limit' | 'busy' | 'network' | 'server';

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly kind: AppErrorKind;
  public readonly retryAfterSeconds?: number;

  constructor(
    message: string,
    status: number,
    code: string,
    kind: AppErrorKind,
    retryAfterSeconds?: number
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.kind = kind;
    this.retryAfterSeconds = retryAfterSeconds;
  }
}

// ============================================================================
// 2. ENVIRONMENT & MOCK FIXTURES (maps to src/fixtures.ts)
// ============================================================================

// Vite only statically replaces literal `import.meta.env.VITE_*` references at build time.
const API_BASE_URL = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');
// Mock mode is strictly opt-in via VITE_MOCK=1
const IS_MOCK_MODE = import.meta.env.VITE_MOCK === '1';

const AGE_STORAGE_KEY = 'koma_age_confirmed_18';
const THEME_STORAGE_KEY = 'koma_theme';

const DEFAULT_FILTERS: Filters = {
  type: 'all',
  include_suggestive: false,
  include_mature: false,
  readable_only: false,
  completed_only: false,
  format: 'any',
};

const EXAMPLE_PLACEHOLDERS: string[] = [
  'a light romance story',
  "like Omniscient Reader's Viewpoint but with a female lead",
  'Female lead falls in love with male lead first',
  'phsycological thrillers with many leads',
  'a well grounded story based on modern world',
  'no weak leads in the story and no overpowered characters with valid power scaling',
  'a cute and light hearted read'];

const HERO_POSTER_WALL: string[] = [
  '/posters/01_solo_leveling.jpg',
  '/posters/02_spirit_fingers.jpg',
  '/posters/03_one_piece.jpg',
  '/posters/04_uma_musume_cinderella_gray.jpg',
  '/posters/05_omniscient_reader.jpg',
  '/posters/06_whale_star.jpg',
  '/posters/07_attack_on_titan.jpg',
  '/posters/08_kaiji_one_poker.jpg',
  '/posters/09_greatest_estate_developer.jpg',
  '/posters/10_crown_princess_scandal.jpg',
];

type AppPage = 'home' | 'requests' | 'community' | 'faqs' | 'snapshot';

const VOTER_ID_KEY = 'koma_voter_id_v1';
const VOTED_REQUESTS_KEY = 'koma_voted_requests_v1';

function getOrCreateVoterId(): string {
  try {
    const existing = window.localStorage.getItem(VOTER_ID_KEY);
    if (existing && existing.length >= 8) return existing;
    const generated =
      typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
        ? crypto.randomUUID()
        : `v-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    window.localStorage.setItem(VOTER_ID_KEY, generated);
    return generated;
  } catch {
    return `v-mem-${Math.random().toString(36).slice(2, 12)}`;
  }
}

function loadVotedRequestIds(): Set<string> {
  try {
    const raw = window.localStorage.getItem(VOTED_REQUESTS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) return new Set(parsed.map(String));
    }
  } catch {
    // Ignore storage errors
  }
  return new Set();
}

function saveVotedRequestIds(ids: Set<string>): void {
  try {
    window.localStorage.setItem(VOTED_REQUESTS_KEY, JSON.stringify(Array.from(ids)));
  } catch {
    // Ignore storage errors
  }
}

const COMMUNITY_PERSONA_KEY = 'koma_community_persona_v1';

interface FlairMeta {
  label: string;
  badgeClass: string;
}

const COMMUNITY_FLAIRS: FlairMeta[] = [
  {
    label: 'Murim Cultivator',
    badgeClass:
      'border-amber-500/35 bg-amber-500/15 text-amber-800 dark:text-amber-300',
  },
  {
    label: 'Romanticist',
    badgeClass:
      'border-rose-500/35 bg-rose-500/15 text-rose-800 dark:text-rose-300',
  },
  {
    label: 'Tower Climber',
    badgeClass:
      'border-indigo-500/35 bg-indigo-500/15 text-indigo-800 dark:text-indigo-300',
  },
  {
    label: 'Regressor',
    badgeClass:
      'border-cyan-500/35 bg-cyan-500/15 text-cyan-800 dark:text-cyan-300',
  },
  {
    label: 'Villainess Tactician',
    badgeClass:
      'border-fuchsia-500/35 bg-fuchsia-500/15 text-fuchsia-800 dark:text-fuchsia-300',
  },
  {
    label: 'Seinen Wanderer',
    badgeClass:
      'border-slate-500/35 bg-slate-500/15 text-slate-800 dark:text-slate-300',
  },
  {
    label: 'Isekai Merchant',
    badgeClass:
      'border-emerald-500/35 bg-emerald-500/15 text-emerald-800 dark:text-emerald-300',
  },
  {
    label: 'Dungeon Cartographer',
    badgeClass:
      'border-violet-500/35 bg-violet-500/15 text-violet-800 dark:text-violet-300',
  },
  {
    label: 'Shoujo Archivist',
    badgeClass:
      'border-pink-500/35 bg-pink-500/15 text-pink-800 dark:text-pink-300',
  },
  {
    label: 'Slice-of-Life Baker',
    badgeClass:
      'border-orange-500/35 bg-orange-500/15 text-orange-800 dark:text-orange-300',
  },
  {
    label: 'Constellation Sponsor',
    badgeClass:
      'border-sky-500/35 bg-sky-500/15 text-sky-800 dark:text-sky-300',
  },
  {
    label: 'Mystery Sleuth',
    badgeClass:
      'border-teal-500/35 bg-teal-500/15 text-teal-800 dark:text-teal-300',
  },
];

const PERSONA_ADJECTIVES = [
  'Silent',
  'Jade',
  'Crimson',
  'Moonlit',
  'Wandering',
  'Starlit',
  'Iron',
  'Velvet',
  'Lantern',
  'Silver',
  'Astral',
  'Paper',
  'Twilight',
  'Emerald',
];

const PERSONA_NOUNS = [
  'Reader',
  'Scribe',
  'Scholar',
  'Disciple',
  'Collector',
  'Archivist',
  'Seeker',
  'Duelist',
  'Dreamer',
  'Voyager',
  'Chronicler',
  'Wanderer',
];

function getFlairBadgeClass(flair: string): string {
  const match = COMMUNITY_FLAIRS.find(
    (item) => item.label.toLowerCase() === flair.trim().toLowerCase()
  );
  return (
    match?.badgeClass ??
    'border-[var(--border-strong)] bg-[var(--bg-subtle)] text-[var(--ink-muted)]'
  );
}

function generateRandomPersona(excludeFlair?: string): CommunityPersona {
  const adj = PERSONA_ADJECTIVES[Math.floor(Math.random() * PERSONA_ADJECTIVES.length)];
  const noun = PERSONA_NOUNS[Math.floor(Math.random() * PERSONA_NOUNS.length)];
  const num = String(Math.floor(10 + Math.random() * 90));
  const pool =
    excludeFlair && COMMUNITY_FLAIRS.length > 1
      ? COMMUNITY_FLAIRS.filter((f) => f.label !== excludeFlair)
      : COMMUNITY_FLAIRS;
  const chosenFlair = pool[Math.floor(Math.random() * pool.length)];
  return {
    author_name: `${adj}${noun}-${num}`,
    flair: chosenFlair.label,
  };
}

function saveCommunityPersona(persona: CommunityPersona): void {
  try {
    window.localStorage.setItem(COMMUNITY_PERSONA_KEY, JSON.stringify(persona));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

function loadOrCreateCommunityPersona(): CommunityPersona {
  try {
    const raw = window.localStorage.getItem(COMMUNITY_PERSONA_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CommunityPersona>;
      if (parsed?.author_name && parsed?.flair) {
        return { author_name: parsed.author_name, flair: parsed.flair };
      }
    }
  } catch {
    // Ignore parse/storage errors
  }
  const fresh = generateRandomPersona();
  saveCommunityPersona(fresh);
  return fresh;
}

const SEEN_UPDATE_KEY = 'koma_seen_update_id_v1';

const MOCK_COMMUNITY_COMMENTS: CommunityComment[] = [
  {
    id: 'mock-c-2',
    author_name: 'VelvetDreamer-19',
    flair: 'Romanticist',
    body: 'Love that I can toggle Official English Only without re-running the AI search. Super fast when browsing shoujo.',
    reply_to_id: 'mock-c-1',
    reply_to_author: 'JadeScholar-42',
    reply_to_snippet: 'Searching "betrayed orthodox disciple seeks revenge"…',
    created_at: new Date(Date.now() - 1000 * 60 * 32).toISOString(),
  },
  {
    id: 'mock-c-1',
    author_name: 'JadeScholar-42',
    flair: 'Murim Cultivator',
    body: 'Searching "betrayed orthodox disciple seeks revenge" with the Manhwa filter gave me 3 bangers I had never heard of.',
    created_at: new Date(Date.now() - 1000 * 60 * 95).toISOString(),
  },
];

const MOCK_DEV_UPDATES: DevUpdate[] = [
  {
    id: 'mock-u-1',
    tag: 'Added',
    title: 'Community chat, GIFs & creator changelog',
    body: 'Added the top-right chat & updates panel so everyone can chat with random reader flairs, reply to each other, drop Tenor/GIPHY GIFs, and see updates I ship from your feedback.',
    created_at: new Date(Date.now() - 1000 * 60 * 60 * 6).toISOString(),
  },
];

const MOCK_FEATURE_REQUESTS: FeatureRequestItem[] = [
  {
    id: 'mock-req-1',
    title: 'Filter out harem / reverse-harem with a 1-click toggle',
    category: 'Feature',
    description: 'Typing "no harem" works well, would love a quick toggle pill right next to Official English.',
    status: 'Planned',
    upvotes_count: 14,
    author_name: 'JadeScholar-42',
    flair: 'Murim Cultivator',
    created_at: new Date(Date.now() - 1000 * 60 * 60 * 24 * 2).toISOString(),
    voted: false,
  },
  {
    id: 'mock-req-2',
    title: 'Improve results for "no overpowered MC, valid power scaling"',
    category: 'Rec Quality',
    description: 'Previous search leaned too much on the word scaling; prioritizing hard-working & tactical leads helps.',
    status: 'Shipped',
    upvotes_count: 9,
    author_name: 'LanternScribe-19',
    flair: 'Tower Climber',
    context_prompt: 'no weak leads in the story and no overpowered characters with valid power scaling',
    created_at: new Date(Date.now() - 1000 * 60 * 60 * 24 * 4).toISOString(),
    voted: false,
  },
];
type FaqCategoryId = 'all' | 'search' | 'filters' | 'safety' | 'community';

interface FaqItem {
  id: string;
  category: Exclude<FaqCategoryId, 'all'>;
  question: string;
  answer: string;
}

const FAQ_CATEGORIES: { id: FaqCategoryId; label: string }[] = [
  { id: 'all', label: 'All topics' },
  { id: 'search', label: 'How Search Works' },
  { id: 'filters', label: 'Filters & Catalog' },
  { id: 'safety', label: 'Safety & Privacy' },
  { id: 'community', label: 'Community & Reading' },
];

const FAQ_ITEMS: FaqItem[] = [
  {
    id: 'no-hallucinations',
    category: 'search',
    question: 'Does the AI invent fake titles or make up recommendations?',
    answer:
      'Never. The AI never names a series—it only translates your sentence into allowed trope tags, exclusions, and keywords. Every recommendation is queried and ranked directly from real indexed works in our MangaBaka-backed catalog.',
  },
  {
    id: 'prompt-tips',
    category: 'search',
    question: 'How do I get the best matches from a search?',
    answer:
      'Describe concrete tropes, character dynamics, or settings—like "betrayed regressor building an empire" or "smart female lead, slow burn romance, no harem". You can exclude tropes with "no overpowered", "no BL", or "no weak leads", and pair up to 3 favorites in "+ I liked..." to anchor the vibe.',
  },
  {
    id: 'seed-titles',
    category: 'search',
    question: 'How does "+ I liked..." work when I add titles?',
    answer:
      'Adding 1 to 3 series you enjoyed pulls their strongest defining tropes into your search (works with English, romanized, or alternate names) and excludes those exact titles from your results so you always get fresh picks.',
  },
  {
    id: 'degraded-mode',
    category: 'search',
    question: 'What does "Results are keyword-based right now" mean?',
    answer:
      'If the AI parser hits its daily cap or upstream rate limits, Koma automatically switches to deterministic keyword and constraint matching so search never goes down.',
  },
  {
    id: 'catalog-freshness',
    category: 'filters',
    question: 'Where does Koma get its titles, and how often is it updated?',
    answer:
      'All 180,000+ manga, manhwa, and manhua records come from MangaBaka’s open community dump (cross-referencing AniList, MyAnimeList, MangaUpdates, Kitsu, Anime-Planet, and Shikimori). The catalog automatically rebuilds from the latest dump every 3 weeks.',
  },
  {
    id: 'instant-refilter',
    category: 'filters',
    question: 'Why are filter toggles so fast after my first search?',
    answer:
      'Once Koma understands your prompt, switching between Manga, Manhwa, Manhua, Format (One-shot / Short / Series), Official English, or content toggles re-queries the database directly without spending another AI call.',
  },
  {
    id: 'official-english',
    category: 'filters',
    question: 'What counts as "Official English only"?',
    answer:
      'Turning this on narrows results to series with a licensed English publisher or official English web platform release recorded in the dataset—handy when you want to avoid dropped fan translations.',
  },
  {
    id: 'safety-and-18-plus',
    category: 'safety',
    question: 'What does "18+ content" include (and what is blocked)?',
    answer:
      'Safe titles are shown by default. Suggestive and 18+ (erotica) titles are strictly opt-in behind blurred covers, and explicit pornographic works are never indexed in Koma at all.',
  },
  {
    id: 'privacy-no-login',
    category: 'safety',
    question: 'Why is there no login, and what data does Koma store?',
    answer:
      'Koma has zero accounts, emails, or tracking profiles. Your 18+ confirmation and random reader alias stay locally in your browser, and public Community messages only store the generated alias, flair, text, and optional GIF.',
  },
  {
    id: 'community-and-updates',
    category: 'community',
    question: 'How do the top-right Chat, GIFs, and Bell Updates work?',
    answer:
      'Click the chat icon in the top bar to open General chat—everyone gets a random reader alias and flair (like Murim Cultivator or Romanticist) with a Reroll button, message replies, and Tenor/GIPHY GIFs. The Bell icon shows creator changelog notes shipped from your feedback.',
  },
  {
    id: 'read-chapters',
    category: 'community',
    question: 'Can I read manga chapters directly on Koma?',
    answer:
      'No—Koma is strictly a non-commercial discovery guide (metadata only, CC BY-NC-SA 4.0). Clicking any series opens a quick web search so you can find the official publisher or reading platform.',
  },
];

const MOCK_CATALOG: SeriesItem[] = [
  {
    id: 1,
    title: 'Reborn Rich',
    type: 'manhwa',
    year: 2022,
    status: 'Ongoing',
    rating: 8.6,
    cover:
      'https://images.unsplash.com/photo-1486406146926-c627a92ad1ab?auto=format&fit=crop&w=480&q=80',
    synopsis:
      'After ten years of loyal service to the Soonyang chaebol empire, Yoon Hyun-woo is framed for embezzlement and assassinated—only to wake up in 1987 as the conglomerate’s youngest grandson with full knowledge of the future.',
    tags: ['regression', 'revenge', 'business', 'chaebol', 'smart mc', 'drama'],
    matched_tags: ['regression', 'revenge', 'tycoon'],
    content_rating: 'safe',
    readable: true,
    format: 'series',
  },
  {
    id: 2,
    title: "Omniscient Reader's Viewpoint",
    type: 'manhwa',
    year: 2020,
    status: 'Ongoing',
    rating: 9.1,
    cover:
      'https://images.unsplash.com/photo-1519681393784-d120267933ba?auto=format&fit=crop&w=480&q=80',
    synopsis:
      'Kim Dokja is the sole reader of an obscure apocalyptic web novel. The moment the final chapter publishes, fiction becomes reality—and his knowledge is the only map to surviving the scenarios.',
    tags: ['apocalypse', 'system', 'constellations', 'meta', 'survival', 'smart mc'],
    matched_tags: ['meta', 'apocalypse', 'system'],
    content_rating: 'safe',
    readable: true,
    format: 'series',
  },
  {
    id: 3,
    title: 'I Stole the First Ranker’s Soul',
    type: 'manhwa',
    year: 2022,
    status: 'Completed',
    rating: 8.4,
    cover:
      'https://images.unsplash.com/photo-1534447677768-be436bb09401?auto=format&fit=crop&w=480&q=80',
    synopsis:
      'An ordinary office worker awakens as a gathering-type hunter inside lethal dungeons. After accidentally binding the ghost of Korea’s #1 hunter to herself, she climbs the tower on her own terms.',
    tags: ['female lead', 'dungeons', 'system', 'hunters', 'comedy', 'action'],
    matched_tags: ['female lead', 'system', 'dungeons'],
    content_rating: 'safe',
    readable: true,
    format: 'series',
  },
  {
    id: 4,
    title: 'Real Man (A Man’s Man)',
    type: 'manhwa',
    year: 2020,
    status: 'Ongoing',
    rating: 8.9,
    cover:
      'https://images.unsplash.com/photo-1507679799987-c73779587ccf?auto=format&fit=crop&w=480&q=80',
    synopsis:
      'Han Yoo-hyun rose to CEO of Hansung Electronics by sacrificing everyone he loved. Given a second chance as a rookie intern twenty years earlier, he dismantles corporate corruption from the inside.',
    tags: ['regression', 'corporate', 'strategy', 'drama', 'smart mc', 'slice of life'],
    matched_tags: ['regression', 'tycoon', 'corporate'],
    content_rating: 'safe',
    readable: true,
    format: 'series',
  },
  {
    id: 5,
    title: 'The Perks of Being an S-Class Heroine',
    type: 'manhwa',
    year: 2022,
    status: 'Ongoing',
    rating: 8.5,
    cover:
      'https://images.unsplash.com/photo-1518709268805-4e9042af9f23?auto=format&fit=crop&w=480&q=80',
    synopsis:
      'Reincarnated into a brutal transmigration-insurance tower world, Ailette purchases an S-class survival package and manipulates constellation sponsors to rewrite a doomed storyline.',
    tags: ['female lead', 'constellations', 'system', 'fantasy', 'transmigration'],
    matched_tags: ['female lead', 'constellations', 'system'],
    content_rating: 'safe',
    readable: true,
    format: 'series',
  },
  {
    id: 6,
    title: 'Look Back',
    type: 'manga',
    year: 2021,
    status: 'Completed',
    rating: 8.8,
    cover:
      'https://images.unsplash.com/photo-1513364776144-60967b0f800f?auto=format&fit=crop&w=480&q=80',
    synopsis:
      'Overly confident fourth-grader Fujino and shut-in prodigy Kyomoto bond over a shared obsession with drawing manga—an unforgettable one-shot portrait of rivalry, devotion, and grief.',
    tags: ['drama', 'slice of life', 'art', 'emotional', 'award-winning'],
    matched_tags: ['emotional', 'drama'],
    content_rating: 'safe',
    readable: true,
    format: 'oneshot',
  },
  {
    id: 7,
    title: 'The Horizon',
    type: 'manhwa',
    year: 2016,
    status: 'Completed',
    rating: 8.9,
    cover:
      'https://images.unsplash.com/photo-1478760329108-5c3ed9d495a0?auto=format&fit=crop&w=480&q=80',
    synopsis:
      'In the quiet aftermath of an unnamed war, a nameless boy and girl walk down an endless highway searching for a place where violence cannot reach them.',
    tags: ['post-apocalyptic', 'psychological', 'tragedy', 'short', 'philosophical'],
    matched_tags: ['apocalypse', 'psychological'],
    content_rating: 'safe',
    readable: true,
    format: 'short_series',
  },
  {
    id: 8,
    title: 'Lord of the Mysteries',
    type: 'manhua',
    year: 2020,
    status: 'Ongoing',
    rating: 8.3,
    cover:
      'https://images.unsplash.com/photo-1509198397868-475647b2a1e5?auto=format&fit=crop&w=480&q=80',
    synopsis:
      'Awakening in a Victorian steampunk world of eldritch potions and secret societies, Zhou Mingrui assumes the identity of Klein Moretti and builds a hidden tarot council from the fog.',
    tags: ['mystery', 'steampunk', 'smart mc', 'occult', 'worldbuilding'],
    matched_tags: ['smart mc', 'mystery', 'worldbuilding'],
    content_rating: 'safe',
    readable: false,
    format: 'series',
  },
  {
    id: 9,
    title: 'Chainsaw Man',
    type: 'manga',
    year: 2018,
    status: 'Ongoing',
    rating: 8.7,
    cover:
      'https://images.unsplash.com/photo-1550684848-fac1c5b4e853?auto=format&fit=crop&w=480&q=80',
    synopsis:
      'Buried in yakuza debt, Denji fuses with his devil dog Pochita and is drafted into Public Safety’s devil hunters—where survival is chaotic, darkly funny, and razor-sharp.',
    tags: ['action', 'dark fantasy', 'demons', 'gore', 'unhinged'],
    matched_tags: ['dark fantasy', 'action'],
    content_rating: 'suggestive',
    readable: true,
    format: 'series',
  },
  {
    id: 10,
    title: 'The Crimson Ledger',
    type: 'manhwa',
    year: 2023,
    status: 'Ongoing',
    rating: 8.1,
    cover:
      'https://images.unsplash.com/photo-1541701494587-cb58502866ab?auto=format&fit=crop&w=480&q=80',
    synopsis:
      'Betrayed by the syndicate heiress who bankrolled his rise, a disgraced fixer returns under a stolen identity to burn down the high-society auction house piece by piece.',
    tags: ['revenge', 'noir', 'romance', 'psychological', 'high society'],
    matched_tags: ['revenge', 'noir', 'betrayal'],
    content_rating: 'suggestive',
    readable: false,
    format: 'series',
  },
  {
    id: 11,
    title: 'The Broken Ring: This Marriage Will Fail Anyway',
    type: 'manhwa',
    year: 2022,
    status: 'Ongoing',
    rating: 8.5,
    cover:
      'https://images.unsplash.com/photo-1490750967868-88aa4486c946?auto=format&fit=crop&w=480&q=80',
    synopsis:
      'After two ruinous lifetimes, Inés arranges a calculated marriage to a notoriously reckless nobleman—expecting a quiet divorce, only to uncover truths buried across every regression.',
    tags: ['regression', 'female lead', 'drama', 'romance', 'nobility'],
    matched_tags: ['regression', 'female lead', 'drama'],
    content_rating: 'erotica',
    readable: true,
    format: 'series',
  },
  {
    id: 12,
    title: 'Goodbye, Eri',
    type: 'manga',
    year: 2022,
    status: 'Completed',
    rating: 8.7,
    cover:
      'https://images.unsplash.com/photo-1507608616759-54f48f0af0ee?auto=format&fit=crop&w=480&q=80',
    synopsis:
      'A boy records his dying mother on his smartphone to create a film, blurring the boundary between cinema, memory, and reality after meeting an enigmatic girl named Eri.',
    tags: ['meta', 'psychological', 'drama', 'cinema'],
    matched_tags: ['meta', 'psychological'],
    content_rating: 'safe',
    readable: true,
    format: 'oneshot',
  },
  {
    id: 13,
    title: 'Song of the Sky Pacers',
    type: 'manhua',
    year: 2018,
    status: 'Ongoing',
    rating: 8.4,
    cover:
      'https://images.unsplash.com/photo-1506744038136-46273834b3fb?auto=format&fit=crop&w=480&q=80',
    synopsis:
      'Separated at birth, twin siblings walk opposing paths of martial arts and imperial intrigue across a lushly painted ancient frontier.',
    tags: ['martial arts', 'female lead', 'historical', 'adventure'],
    matched_tags: ['female lead', 'historical'],
    content_rating: 'safe',
    readable: false,
    format: 'series',
  },
  {
    id: 14,
    title: 'Nocturne of the Iron Crown',
    type: 'manga',
    year: 2024,
    status: 'Completed',
    rating: 7.9,
    cover:
      'https://images.unsplash.com/photo-1508739773434-c26b3d09e071?auto=format&fit=crop&w=480&q=80',
    synopsis:
      'A tightly wound 18-chapter dark thriller following a royal archivist who discovers the king’s succession ritual demands a blood debt from every noble house.',
    tags: ['dark fantasy', 'revenge', 'mystery', 'political'],
    matched_tags: ['revenge', 'dark fantasy'],
    content_rating: 'erotica',
    readable: false,
    format: 'short_series',
  },
];

// In-memory mock intent store so /refilter behaves identically to the real backend
const mockIntentStore = new Map<
  string,
  {
    text: string;
    seed_titles: string[];
    intent: IntentSummary;
    rankedIds: number[];
    degraded: boolean;
    not_found_titles: string[];
    skipped_titles: string[];
  }
>();

function applyFiltersToCatalog(items: SeriesItem[], filters: Filters): SeriesItem[] {
  return items.filter((item) => {
    if (filters.type !== 'all' && item.type !== filters.type) return false;
    if (filters.readable_only && !item.readable) return false;
    if (filters.completed_only && (item.status ?? '').toLowerCase() !== 'completed') return false;
    if (filters.format !== 'any' && item.format !== filters.format) return false;
    if (item.content_rating === 'erotica' && !filters.include_mature) return false;
    if (item.content_rating === 'suggestive' && !filters.include_suggestive) return false;
    return true;
  });
}

function buildMockIntent(text: string, seedTitles: string[], filters: Filters): IntentSummary {
  const lower = text.toLowerCase();
  const must: string[] = [];
  const boosts: string[] = [];

  if (lower.includes('regress') || lower.includes('time') || lower.includes('reborn')) {
    must.push('regression');
  }
  if (lower.includes('revenge') || lower.includes('betray')) {
    must.push('revenge');
  }
  if (lower.includes('female') || lower.includes('heroine') || lower.includes('fmc')) {
    must.push('female lead');
  }
  if (lower.includes('tycoon') || lower.includes('ceo') || lower.includes('business')) {
    boosts.push('corporate strategy');
  }
  if (lower.includes('omniscient') || lower.includes('system') || lower.includes('tower')) {
    must.push('system');
    boosts.push('constellations');
  }
  if (lower.includes('dark') || lower.includes('thriller')) {
    boosts.push('psychological');
  }
  if (must.length === 0) must.push('strong plot', 'character-driven');
  if (boosts.length === 0) boosts.push('smart mc', 'high stakes', 'tight pacing');

  const keywords = lower
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 3)
    .slice(0, 6);

  return {
    must: Array.from(new Set(must)).slice(0, 4),
    boosts: Array.from(new Set(boosts)).slice(0, 4),
    keywords,
    similar_to: seedTitles,
    format: filters.format,
    readable_only: filters.readable_only,
  };
}

function waitWithAbort(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new DOMException('Aborted', 'AbortError'));
      },
      { once: true }
    );
  });
}

// ============================================================================
// 3. TYPED API CLIENT (maps to src/api.ts)
// ============================================================================

async function parseErrorResponse(res: Response): Promise<ApiClientError> {
  let code = `HTTP_${res.status}`;
  let message = 'Something went wrong while contacting the server.';
  try {
    const body = (await res.json()) as Partial<ApiErrorPayload>;
    if (body?.error?.code) code = body.error.code;
    if (body?.error?.message) message = body.error.message;
  } catch {
    // Response was not JSON
  }

  const rawRetryAfter = res.headers.get('Retry-After');
  let retryAfterSeconds: number | undefined;
  if (rawRetryAfter) {
    const parsed = Number.parseInt(rawRetryAfter.trim(), 10);
    if (Number.isFinite(parsed) && parsed > 0) {
      retryAfterSeconds = Math.min(parsed, 120);
    }
  }

  if (res.status === 429) {
    return new ApiClientError(
      message || 'You have sent too many searches in a short time. Please wait a moment and try again.',
      429,
      code,
      'rate_limit',
      retryAfterSeconds
    );
  }
  if (res.status === 503) {
    return new ApiClientError(
      message || 'Server is busy right now. Please wait a moment and try again.',
      503,
      code,
      'busy',
      retryAfterSeconds ?? 2
    );
  }
  return new ApiClientError(message, res.status, code, 'server', retryAfterSeconds);
}

async function requestJson<TRes>(path: string, init: RequestInit): Promise<TRes> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE_URL}${path}`, init);
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    throw new ApiClientError(
      'Could not reach the recommendation server. Check your connection and try again.',
      0,
      'NETWORK_ERROR',
      'network'
    );
  }

  if (!res.ok) {
    throw await parseErrorResponse(res);
  }
  return (await res.json()) as TRes;
}

function computeBackoffDelayMs(
  attempt: number,
  baseMs: number,
  maxMs: number,
  retryAfterSeconds?: number
): number {
  const expMs = Math.min(maxMs, baseMs * Math.pow(2, Math.max(0, attempt)));
  // Full jitter in [0, expMs], floored at server Retry-After when present
  const jittered = Math.round(Math.random() * expMs);
  const floorMs = retryAfterSeconds ? Math.min(maxMs, retryAfterSeconds * 1000) : 0;
  return Math.max(floorMs, jittered);
}

const TRANSIENT_GET_STATUSES = new Set([502, 503, 504]);

async function getJson<TRes>(
  path: string,
  signal?: AbortSignal,
  maxRetries = 2
): Promise<TRes> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= maxRetries; attempt++) {
    try {
      return await requestJson<TRes>(path, { method: 'GET', signal });
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        throw err;
      }
      lastErr = err;
      const isTransient =
        err instanceof ApiClientError &&
        (err.kind === 'network' || TRANSIENT_GET_STATUSES.has(err.status));
      if (!isTransient || attempt >= maxRetries) {
        throw err;
      }
      const delayMs = computeBackoffDelayMs(
        attempt,
        300,
        2500,
        err.retryAfterSeconds
      );
      await waitWithAbort(delayMs, signal);
    }
  }
  throw lastErr;
}

async function postJson<TReq, TRes>(
  path: string,
  payload: TReq,
  signal?: AbortSignal
): Promise<TRes> {
  return requestJson<TRes>(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal,
  });
}

export async function apiRecommend(
  req: RecommendRequest,
  signal?: AbortSignal
): Promise<RecommendResponse> {
  if (!IS_MOCK_MODE) {
    return postJson<RecommendRequest, RecommendResponse>('/recommend', req, signal);
  }

  // Mock mode simulates realistic 1.2s LLM + DB latency
  await waitWithAbort(1150, signal);

  const lower = req.text.toLowerCase();
  // Helpful mock triggers for testing edge states in development
  if (lower.includes('429') || lower.includes('rate limit')) {
    throw new ApiClientError(
      'Too many requests right now. Please wait a few seconds and retry.',
      429,
      'RATE_LIMITED',
      'rate_limit'
    );
  }
  if (lower.includes('network error') || lower.includes('offline')) {
    throw new ApiClientError(
      'Could not reach the recommendation server. Check your connection and try again.',
      0,
      'NETWORK_ERROR',
      'network'
    );
  }

  const seedTitles = req.seed_titles || [];
  const notFound = seedTitles.filter(
    (t) => t.toLowerCase().includes('unknown') || t.toLowerCase().includes('xyz')
  );
  const degraded = lower.includes('degraded');
  const intent = buildMockIntent(req.text, seedTitles, req.filters);

  // Rank mock catalog by simple keyword/tag overlap
  const tokens = lower.split(/[^a-z0-9]+/).filter((w) => w.length > 2);
  const scored = MOCK_CATALOG.map((item) => {
    const hay = `${item.title} ${item.synopsis} ${item.tags.join(' ')}`.toLowerCase();
    let score = item.rating || 7.5;
    for (const tok of tokens) {
      if (hay.includes(tok)) score += 2.5;
    }
    return { item, score };
  }).sort((a, b) => b.score - a.score);

  const rankedItems = lower.includes('empty') ? [] : scored.map((s) => s.item);
  const intentId = `mock_${Date.now().toString(36)}`;

  mockIntentStore.set(intentId, {
    text: req.text,
    seed_titles: seedTitles,
    intent,
    rankedIds: rankedItems.map((i) => i.id),
    degraded,
    not_found_titles: notFound,
    skipped_titles: [],
  });

  const filtered = applyFiltersToCatalog(rankedItems, req.filters).slice(0, 13);

  return {
    intent_id: intentId,
    intent,
    results: filtered,
    total: filtered.length,
    latency_ms: { llm: degraded ? 0 : 1090, db: 42 },
    degraded,
    not_found_titles: notFound,
    skipped_titles: [],
  };
}

export async function apiRefilter(
  req: RefilterRequest,
  signal?: AbortSignal
): Promise<RecommendResponse> {
  if (!IS_MOCK_MODE) {
    return postJson<RefilterRequest, RecommendResponse>('/refilter', req, signal);
  }

  // Fast DB-only refilter simulation (no AI call)
  await waitWithAbort(140, signal);

  const stored = mockIntentStore.get(req.intent_id);
  const baseCatalog = stored
    ? stored.rankedIds
        .map((id) => MOCK_CATALOG.find((c) => c.id === id))
        .filter((c): c is SeriesItem => Boolean(c))
    : MOCK_CATALOG;

  const filtered = applyFiltersToCatalog(baseCatalog, req.filters).slice(0, 13);

  return {
    intent_id: req.intent_id,
    intent: stored
      ? {
          ...stored.intent,
          format: req.filters.format,
          readable_only: req.filters.readable_only,
        }
      : {
          must: ['strong plot'],
          boosts: ['smart mc'],
          keywords: [],
          similar_to: [],
          format: req.filters.format,
          readable_only: req.filters.readable_only,
        },
    results: filtered,
    total: filtered.length,
    latency_ms: { llm: 0, db: 28 },
    degraded: stored?.degraded ?? false,
    not_found_titles: stored?.not_found_titles ?? [],
    skipped_titles: stored?.skipped_titles ?? [],
  };
}

export async function apiSendFeedback(
  req: FeedbackRequest,
  signal?: AbortSignal
): Promise<{ ok: boolean }> {
  if (!IS_MOCK_MODE) {
    return postJson<FeedbackRequest, { ok: boolean }>('/feedback', req, signal);
  }
  await waitWithAbort(160, signal);
  return { ok: true };
}

const MOCK_SNAPSHOTS_KEY = 'koma_mock_snapshots_v1';

function readMockSnapshots(): Record<string, ShareSnapshot> {
  try {
    const raw = window.localStorage.getItem(MOCK_SNAPSHOTS_KEY);
    return raw ? (JSON.parse(raw) as Record<string, ShareSnapshot>) : {};
  } catch {
    return {};
  }
}

export async function apiCreateSnapshot(
  req: ShareCreateRequest,
  signal?: AbortSignal
): Promise<ShareCreateResponse> {
  if (!IS_MOCK_MODE) {
    return postJson<ShareCreateRequest, ShareCreateResponse>('/share', req, signal);
  }
  await waitWithAbort(180, signal);
  const stored = mockIntentStore.get(req.intent_id);
  const baseCatalog = stored
    ? stored.rankedIds
        .map((id) => MOCK_CATALOG.find((c) => c.id === id))
        .filter((c): c is SeriesItem => Boolean(c))
    : MOCK_CATALOG;
  const results = applyFiltersToCatalog(baseCatalog, req.filters).slice(0, 13);
  const now = new Date();
  const expires = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  const id = `${req.intent_id}${Math.abs(results.length).toString(16)}`.padEnd(12, '0').slice(0, 12).toLowerCase();
  const snap: ShareSnapshot = {
    id,
    prompt: stored?.text ?? '',
    filters: req.filters,
    intent: stored?.intent ?? {
      must: ['strong plot'],
      boosts: ['smart mc'],
      keywords: [],
      similar_to: [],
      format: req.filters.format,
      readable_only: req.filters.readable_only,
    },
    results,
    total: results.length,
    degraded: stored?.degraded ?? false,
    not_found_titles: stored?.not_found_titles ?? [],
    skipped_titles: stored?.skipped_titles ?? [],
    can_explore: true,
    created_at: now.toISOString(),
    expires_at: expires.toISOString(),
  };
  try {
    const all = readMockSnapshots();
    all[id] = snap;
    window.localStorage.setItem(MOCK_SNAPSHOTS_KEY, JSON.stringify(all));
  } catch {
    // Ignore storage errors
  }
  return { id, created_at: snap.created_at, expires_at: snap.expires_at };
}

export async function apiGetSnapshot(
  snapshotId: string,
  signal?: AbortSignal
): Promise<ShareSnapshot> {
  if (!IS_MOCK_MODE) {
    return getJson<ShareSnapshot>(`/share/${encodeURIComponent(snapshotId)}`, signal);
  }
  await waitWithAbort(140, signal);
  const snap = readMockSnapshots()[snapshotId];
  if (!snap || new Date(snap.expires_at).getTime() <= Date.now()) {
    throw new ApiClientError('Snapshot not found or expired.', 404, 'SNAPSHOT_NOT_FOUND', 'server');
  }
  return snap;
}

export async function apiExploreSnapshot(
  snapshotId: string,
  req: ShareExploreRequest,
  signal?: AbortSignal
): Promise<ShareExploreResponse> {
  if (!IS_MOCK_MODE) {
    return postJson<ShareExploreRequest, ShareExploreResponse>(
      `/share/${encodeURIComponent(snapshotId)}/explore`,
      req,
      signal
    );
  }
  await waitWithAbort(140, signal);
  const snap = readMockSnapshots()[snapshotId];
  if (!snap || new Date(snap.expires_at).getTime() <= Date.now()) {
    throw new ApiClientError('Snapshot not found or expired.', 404, 'SNAPSHOT_NOT_FOUND', 'server');
  }
  const filtered = applyFiltersToCatalog(MOCK_CATALOG, req.filters).slice(0, 13);
  return {
    intent: {
      ...snap.intent,
      format: req.filters.format,
      readable_only: req.filters.readable_only,
    },
    results: filtered,
    total: filtered.length,
    latency_ms: { llm: 0, db: 24 },
    degraded: snap.degraded,
    not_found_titles: snap.not_found_titles,
    skipped_titles: snap.skipped_titles,
  };
}

let mockCommentsStore: CommunityComment[] = [...MOCK_COMMUNITY_COMMENTS];

export async function apiGetComments(
  limit = 50,
  signal?: AbortSignal
): Promise<CommentsListResponse> {
  if (!IS_MOCK_MODE) {
    return getJson<CommentsListResponse>(`/comments?limit=${encodeURIComponent(limit)}`, signal);
  }
  await waitWithAbort(180, signal);
  return {
    comments: mockCommentsStore.slice(0, limit),
    total: mockCommentsStore.length,
  };
}

export async function apiPostComment(
  req: CreateCommentRequest,
  signal?: AbortSignal
): Promise<CommunityComment> {
  if (!IS_MOCK_MODE) {
    return postJson<CreateCommentRequest, CommunityComment>('/comments', req, signal);
  }
  await waitWithAbort(220, signal);
  const created: CommunityComment = {
    id: `mock-${Date.now().toString(36)}`,
    author_name: req.author_name,
    flair: req.flair,
    body: req.body,
    gif_url: req.gif_url ?? null,
    reply_to_id: req.reply_to_id ?? null,
    reply_to_author: req.reply_to_author ?? null,
    reply_to_snippet: req.reply_to_snippet ?? null,
    created_at: new Date().toISOString(),
  };
  mockCommentsStore = [created, ...mockCommentsStore];
  return created;
}

let mockUpdatesStore: DevUpdate[] = [...MOCK_DEV_UPDATES];

export async function apiGetUpdates(
  limit = 30,
  signal?: AbortSignal
): Promise<UpdatesListResponse> {
  if (!IS_MOCK_MODE) {
    return getJson<UpdatesListResponse>(`/updates?limit=${encodeURIComponent(limit)}`, signal);
  }
  await waitWithAbort(140, signal);
  return {
    updates: mockUpdatesStore.slice(0, limit),
    total: mockUpdatesStore.length,
  };
}

export async function apiPostUpdate(
  req: CreateUpdateRequest,
  adminKey: string
): Promise<DevUpdate> {
  if (!IS_MOCK_MODE) {
    return requestJson<DevUpdate>('/updates', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Admin-Key': adminKey,
      },
      body: JSON.stringify(req),
    });
  }
  await waitWithAbort(180);
  const created: DevUpdate = {
    id: `mock-u-${Date.now().toString(36)}`,
    tag: req.tag,
    title: req.title,
    body: req.body,
    created_at: new Date().toISOString(),
  };
  mockUpdatesStore = [created, ...mockUpdatesStore];
  return created;
}

export async function apiDeleteUpdate(updateId: string, adminKey: string): Promise<{ ok: boolean }> {
  if (!IS_MOCK_MODE) {
    return requestJson<{ ok: boolean }>(`/updates/${encodeURIComponent(updateId)}`, {
      method: 'DELETE',
      headers: { 'X-Admin-Key': adminKey },
    });
  }
  await waitWithAbort(120);
  mockUpdatesStore = mockUpdatesStore.filter((u) => u.id !== updateId);
  return { ok: true };
}

export async function apiSearchGifs(
  query: string,
  limit = 12,
  signal?: AbortSignal
): Promise<GifSearchResponse> {
  if (!IS_MOCK_MODE) {
    return getJson<GifSearchResponse>(
      `/gifs/search?q=${encodeURIComponent(query)}&limit=${encodeURIComponent(limit)}`,
      signal
    );
  }
  await waitWithAbort(120, signal);
  return { enabled: false, provider: null, results: [] };
}

let mockRequestsStore: FeatureRequestItem[] = [...MOCK_FEATURE_REQUESTS];

export async function apiGetRequests(
  sort: RequestSort = 'top',
  voterId?: string,
  signal?: AbortSignal
): Promise<FeatureRequestsListResponse> {
  if (!IS_MOCK_MODE) {
    const qs = new URLSearchParams({ sort, limit: '50' });
    if (voterId) qs.set('voter_id', voterId);
    return getJson<FeatureRequestsListResponse>(`/requests?${qs.toString()}`, signal);
  }
  await waitWithAbort(150, signal);
  const items = [...mockRequestsStore].sort((a, b) =>
    sort === 'new'
      ? Date.parse(b.created_at) - Date.parse(a.created_at)
      : b.upvotes_count - a.upvotes_count || Date.parse(b.created_at) - Date.parse(a.created_at)
  );
  return { requests: items, total: items.length };
}

export async function apiPostRequest(
  req: CreateFeatureRequestPayload,
  signal?: AbortSignal
): Promise<FeatureRequestItem> {
  if (!IS_MOCK_MODE) {
    return postJson<CreateFeatureRequestPayload, FeatureRequestItem>('/requests', req, signal);
  }
  await waitWithAbort(200, signal);
  const created: FeatureRequestItem = {
    id: `mock-req-${Date.now().toString(36)}`,
    title: req.title,
    category: req.category,
    description: req.description,
    status: 'Open',
    upvotes_count: req.voter_id ? 1 : 0,
    author_name: req.author_name,
    flair: req.flair,
    context_prompt: req.context_prompt ?? null,
    context_intent_id: req.context_intent_id ?? null,
    created_at: new Date().toISOString(),
    voted: Boolean(req.voter_id),
  };
  mockRequestsStore = [created, ...mockRequestsStore];
  return created;
}

export async function apiToggleRequestVote(
  requestId: string,
  voterId: string
): Promise<ToggleVoteResponse> {
  if (!IS_MOCK_MODE) {
    return postJson<{ voter_id: string }, ToggleVoteResponse>(
      `/requests/${encodeURIComponent(requestId)}/vote`,
      { voter_id: voterId }
    );
  }
  await waitWithAbort(100);
  const idx = mockRequestsStore.findIndex((r) => r.id === requestId);
  if (idx < 0) {
    throw new ApiClientError('Request entry not found.', 404, 'REQUEST_NOT_FOUND', 'server');
  }
  const cur = mockRequestsStore[idx];
  const nextVoted = !cur.voted;
  const nextCount = Math.max(0, cur.upvotes_count + (nextVoted ? 1 : -1));
  mockRequestsStore[idx] = { ...cur, voted: nextVoted, upvotes_count: nextCount };
  return { id: requestId, upvotes_count: nextCount, voted: nextVoted };
}

export async function apiUpdateRequestStatus(
  requestId: string,
  status: RequestStatus,
  adminKey: string
): Promise<FeatureRequestItem> {
  if (!IS_MOCK_MODE) {
    return requestJson<FeatureRequestItem>(
      `/requests/${encodeURIComponent(requestId)}/status`,
      {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          'X-Admin-Key': adminKey,
        },
        body: JSON.stringify({ status }),
      }
    );
  }
  await waitWithAbort(120);
  const idx = mockRequestsStore.findIndex((r) => r.id === requestId);
  if (idx < 0) {
    throw new ApiClientError('Request entry not found.', 404, 'REQUEST_NOT_FOUND', 'server');
  }
  mockRequestsStore[idx] = { ...mockRequestsStore[idx], status };
  return mockRequestsStore[idx];
}

export async function apiDeleteRequest(
  requestId: string,
  adminKey: string
): Promise<{ ok: boolean }> {
  if (!IS_MOCK_MODE) {
    return requestJson<{ ok: boolean }>(`/requests/${encodeURIComponent(requestId)}`, {
      method: 'DELETE',
      headers: { 'X-Admin-Key': adminKey },
    });
  }
  await waitWithAbort(120);
  mockRequestsStore = mockRequestsStore.filter((r) => r.id !== requestId);
  return { ok: true };
}

// ============================================================================
// 4. ENDPOINT HOOKS — ONE HOOK PER ENDPOINT (maps to src/hooks/*.ts)
// ============================================================================

function useRecommend() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<ApiClientError | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const run = useCallback(async (req: RecommendRequest): Promise<RecommendResponse | null> => {
    // Cancel any in-flight recommendation request
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setLoading(true);
    setError(null);
    try {
      const data = await apiRecommend(req, controller.signal);
      if (!controller.signal.aborted) {
        setLoading(false);
      }
      return data;
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return null;
      }
      const apiErr =
        err instanceof ApiClientError
          ? err
          : new ApiClientError('Unexpected error while searching.', 0, 'UNKNOWN', 'server');
      setError(apiErr);
      setLoading(false);
      return null;
    }
  }, []);

  const clearError = useCallback(() => setError(null), []);

  useEffect(() => () => abortRef.current?.abort(), []);

  return { run, loading, error, clearError };
}

function useRefilter() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<ApiClientError | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const run = useCallback(
    async (
      req: RefilterRequest
    ): Promise<{ data: RecommendResponse | null; expired: boolean }> => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setLoading(true);
      setError(null);
      try {
        const data = await apiRefilter(req, controller.signal);
        if (!controller.signal.aborted) {
          setLoading(false);
        }
        return { data, expired: false };
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return { data: null, expired: false };
        }
        const apiErr =
          err instanceof ApiClientError
            ? err
            : new ApiClientError('Failed to update filters.', 0, 'UNKNOWN', 'server');
        if (apiErr.code === 'INTENT_NOT_FOUND' || apiErr.status === 404) {
          setLoading(false);
          return { data: null, expired: true };
        }
        setError(apiErr);
        setLoading(false);
        return { data: null, expired: false };
      }
    },
    []
  );

  const clearError = useCallback(() => setError(null), []);

  useEffect(() => () => abortRef.current?.abort(), []);

  return { run, loading, error, clearError };
}

function useFeedback() {
  // One vote per card per session: map of series_id -> 1 | -1
  const [votes, setVotes] = useState<Record<number, 1 | -1>>({});
  const [notesSaved, setNotesSaved] = useState<Record<number, string>>({});
  const [pendingIds, setPendingIds] = useState<Record<number, boolean>>({});

  const submitVote = useCallback(
    async (intentId: string, seriesId: number, vote: 1 | -1, note?: string) => {
      // Enforce one vote per card per session
      if (votes[seriesId] !== undefined || pendingIds[seriesId]) return;

      // Optimistic UI update
      setVotes((prev) => ({ ...prev, [seriesId]: vote }));
      setPendingIds((prev) => ({ ...prev, [seriesId]: true }));

      try {
        await apiSendFeedback({
          intent_id: intentId,
          series_id: seriesId,
          vote,
          ...(note?.trim() ? { note: note.trim() } : {}),
        });
        if (note?.trim()) {
          setNotesSaved((prev) => ({ ...prev, [seriesId]: note.trim() }));
        }
      } catch {
        // Revert optimistic vote if network fails
        setVotes((prev) => {
          const next = { ...prev };
          delete next[seriesId];
          return next;
        });
      } finally {
        setPendingIds((prev) => {
          const next = { ...prev };
          delete next[seriesId];
          return next;
        });
      }
    },
    [votes, pendingIds]
  );

  const submitNote = useCallback(
    async (intentId: string, seriesId: number, note: string) => {
      const cleaned = note.trim();
      const existingVote = votes[seriesId];
      if (!cleaned || existingVote === undefined || notesSaved[seriesId]) return;

      // Optimistically save the optional one-line note
      setNotesSaved((prev) => ({ ...prev, [seriesId]: cleaned }));
      try {
        await apiSendFeedback({
          intent_id: intentId,
          series_id: seriesId,
          vote: existingVote,
          note: cleaned,
        });
      } catch {
        setNotesSaved((prev) => {
          const next = { ...prev };
          delete next[seriesId];
          return next;
        });
      }
    },
    [votes, notesSaved]
  );

  return { votes, notesSaved, submitVote, submitNote };
}

function useCommunityComments() {
  const [comments, setComments] = useState<CommunityComment[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<ApiClientError | null>(null);

  const loadComments = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiGetComments(50, signal);
      if (!signal?.aborted) {
        setComments(data.comments);
        setLoading(false);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      const apiErr =
        err instanceof ApiClientError
          ? err
          : new ApiClientError('Could not load comments right now.', 0, 'UNKNOWN', 'server');
      setError(apiErr);
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadComments(controller.signal);
    return () => controller.abort();
  }, [loadComments]);

  const postComment = useCallback(
    async (req: CreateCommentRequest): Promise<boolean> => {
      setSubmitting(true);
      setError(null);
      try {
        const created = await apiPostComment(req);
        setComments((prev) => [created, ...prev]);
        setSubmitting(false);
        return true;
      } catch (err) {
        const apiErr =
          err instanceof ApiClientError
            ? err
            : new ApiClientError('Failed to post comment.', 0, 'UNKNOWN', 'server');
        setError(apiErr);
        setSubmitting(false);
        return false;
      }
    },
    []
  );

  return { comments, loading, submitting, error, reload: () => loadComments(), postComment };
}

function useDevUpdates() {
  const [updates, setUpdates] = useState<DevUpdate[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<ApiClientError | null>(null);

  const loadUpdates = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError(null);
    try {
      const data = await apiGetUpdates(30, signal);
      if (!signal?.aborted) {
        setUpdates(data.updates);
        setLoading(false);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      const apiErr =
        err instanceof ApiClientError
          ? err
          : new ApiClientError('Could not load updates right now.', 0, 'UNKNOWN', 'server');
      setError(apiErr);
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    loadUpdates(controller.signal);
    return () => controller.abort();
  }, [loadUpdates]);

  const postUpdate = useCallback(
    async (req: CreateUpdateRequest, adminKey: string): Promise<boolean> => {
      setSubmitting(true);
      setError(null);
      try {
        const created = await apiPostUpdate(req, adminKey);
        setUpdates((prev) => [created, ...prev]);
        setSubmitting(false);
        return true;
      } catch (err) {
        const apiErr =
          err instanceof ApiClientError
            ? err
            : new ApiClientError('Failed to publish update.', 0, 'UNKNOWN', 'server');
        setError(apiErr);
        setSubmitting(false);
        return false;
      }
    },
    []
  );

  const removeUpdate = useCallback(async (updateId: string, adminKey: string): Promise<boolean> => {
    setError(null);
    try {
      await apiDeleteUpdate(updateId, adminKey);
      setUpdates((prev) => prev.filter((u) => u.id !== updateId));
      return true;
    } catch (err) {
      const apiErr =
        err instanceof ApiClientError
          ? err
          : new ApiClientError('Failed to delete update.', 0, 'UNKNOWN', 'server');
      setError(apiErr);
      return false;
    }
  }, []);

  return {
    updates,
    loading,
    submitting,
    error,
    reload: () => loadUpdates(),
    postUpdate,
    removeUpdate,
  };
}

function useFeatureRequests() {
  const [voterId] = useState<string>(() => getOrCreateVoterId());
  const [votedIds, setVotedIds] = useState<Set<string>>(() => loadVotedRequestIds());
  const [sort, setSort] = useState<RequestSort>('top');
  const [requests, setRequests] = useState<FeatureRequestItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [votingIds, setVotingIds] = useState<Record<string, boolean>>({});
  const [error, setError] = useState<ApiClientError | null>(null);

  const loadRequests = useCallback(
    async (targetSort: RequestSort = sort, signal?: AbortSignal) => {
      setLoading(true);
      setError(null);
      try {
        const data = await apiGetRequests(targetSort, voterId, signal);
        if (!signal?.aborted) {
          setRequests(data.requests);
          // Sync local voted set with server-reported votes when available
          const serverVoted = data.requests.filter((r) => r.voted).map((r) => r.id);
          if (serverVoted.length > 0) {
            setVotedIds((prev) => {
              const next = new Set(prev);
              serverVoted.forEach((id) => next.add(id));
              saveVotedRequestIds(next);
              return next;
            });
          }
          setLoading(false);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        const apiErr =
          err instanceof ApiClientError
            ? err
            : new ApiClientError('Could not load feedback board right now.', 0, 'UNKNOWN', 'server');
        setError(apiErr);
        setLoading(false);
      }
    },
    [sort, voterId]
  );

  useEffect(() => {
    const controller = new AbortController();
    loadRequests(sort, controller.signal);
    return () => controller.abort();
  }, [sort, loadRequests]);

  const submitRequest = useCallback(
    async (
      payload: Omit<CreateFeatureRequestPayload, 'voter_id'>
    ): Promise<boolean> => {
      setSubmitting(true);
      setError(null);
      try {
        const created = await apiPostRequest({ ...payload, voter_id: voterId });
        setRequests((prev) => [created, ...prev]);
        setVotedIds((prev) => {
          const next = new Set(prev);
          next.add(created.id);
          saveVotedRequestIds(next);
          return next;
        });
        setSubmitting(false);
        return true;
      } catch (err) {
        const apiErr =
          err instanceof ApiClientError
            ? err
            : new ApiClientError('Failed to submit feedback.', 0, 'UNKNOWN', 'server');
        setError(apiErr);
        setSubmitting(false);
        return false;
      }
    },
    [voterId]
  );

  const toggleVote = useCallback(
    async (requestId: string) => {
      if (votingIds[requestId]) return;
      setVotingIds((prev) => ({ ...prev, [requestId]: true }));
      setError(null);

      try {
        const res = await apiToggleRequestVote(requestId, voterId);
        setRequests((prev) =>
          prev.map((item) =>
            item.id === requestId
              ? { ...item, upvotes_count: res.upvotes_count, voted: res.voted }
              : item
          )
        );
        setVotedIds((prev) => {
          const next = new Set(prev);
          if (res.voted) next.add(requestId);
          else next.delete(requestId);
          saveVotedRequestIds(next);
          return next;
        });
      } catch (err) {
        const apiErr =
          err instanceof ApiClientError
            ? err
            : new ApiClientError('Could not update vote.', 0, 'UNKNOWN', 'server');
        setError(apiErr);
      } finally {
        setVotingIds((prev) => {
          const next = { ...prev };
          delete next[requestId];
          return next;
        });
      }
    },
    [voterId, votingIds]
  );

  const updateStatus = useCallback(
    async (requestId: string, status: RequestStatus, adminKey: string): Promise<boolean> => {
      setError(null);
      try {
        const updated = await apiUpdateRequestStatus(requestId, status, adminKey);
        setRequests((prev) =>
          prev.map((item) =>
            item.id === requestId ? { ...item, status: updated.status } : item
          )
        );
        return true;
      } catch (err) {
        const apiErr =
          err instanceof ApiClientError
            ? err
            : new ApiClientError('Failed to update status.', 0, 'UNKNOWN', 'server');
        setError(apiErr);
        return false;
      }
    },
    []
  );

  const removeRequest = useCallback(async (requestId: string, adminKey: string): Promise<boolean> => {
    setError(null);
    try {
      await apiDeleteRequest(requestId, adminKey);
      setRequests((prev) => prev.filter((item) => item.id !== requestId));
      return true;
    } catch (err) {
      const apiErr =
        err instanceof ApiClientError
          ? err
          : new ApiClientError('Failed to delete request.', 0, 'UNKNOWN', 'server');
      setError(apiErr);
      return false;
    }
  }, []);

  return {
    requests,
    votedIds,
    sort,
    setSort,
    loading,
    submitting,
    votingIds,
    error,
    reload: () => loadRequests(sort),
    submitRequest,
    toggleVote,
    updateStatus,
    removeRequest,
  };
}

// ============================================================================
// 5. CRISP INLINE ICONS (zero external UI dependencies — src/components/Icons.tsx)
// ============================================================================

const IconSearch = ({ className = 'w-4 h-4' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <circle cx="11" cy="11" r="8" />
    <path d="m21 21-4.3-4.3" />
  </svg>
);

const IconPlus = ({ className = 'w-4 h-4' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="M5 12h14" />
    <path d="M12 5v14" />
  </svg>
);

const IconX = ({ className = 'w-3.5 h-3.5' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="M18 6 6 18" />
    <path d="m6 6 12 12" />
  </svg>
);

const IconChevron = ({ className = 'w-4 h-4' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="m6 9 6 6 6-6" />
  </svg>
);

const IconStar = ({ className = 'w-3.5 h-3.5' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
    <path d="M12 2l3.09 6.26L22 9.27l-5 4.87 1.18 6.88L12 17.77l-6.18 3.25L7 14.14 2 9.27l6.91-1.01L12 2z" />
  </svg>
);

const IconThumbUp = ({ className = 'w-3.5 h-3.5', filled = false }: { className?: string; filled?: boolean }) => (
  <svg viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="M7 10v12" />
    <path d="M15 5.88 14 10h5.83a2 2 0 0 1 1.92 2.56l-2.33 8A2 2 0 0 1 17.5 22H4a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2h2.76a2 2 0 0 0 1.79-1.11L12 2a3.13 3.13 0 0 1 3 3.88Z" />
  </svg>
);

const IconThumbDown = ({ className = 'w-3.5 h-3.5', filled = false }: { className?: string; filled?: boolean }) => (
  <svg viewBox="0 0 24 24" fill={filled ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="M17 14V2" />
    <path d="M9 18.12 10 14H4.17a2 2 0 0 1-1.92-2.56l2.33-8A2 2 0 0 1 6.5 2H20a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-2.76a2 2 0 0 0-1.79 1.11L12 22a3.13 3.13 0 0 1-3-3.88Z" />
  </svg>
);

const IconEye = ({ className = 'w-4 h-4' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);

const IconCheck = ({ className = 'w-3 h-3' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="M20 6 9 17l-5-5" />
  </svg>
);

const IconShare = ({ className = 'w-3.5 h-3.5' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <circle cx="18" cy="5" r="3" />
    <circle cx="6" cy="12" r="3" />
    <circle cx="18" cy="19" r="3" />
    <path d="m8.59 13.51 6.83 3.98" />
    <path d="m15.41 6.51-6.82 3.98" />
  </svg>
);

const IconAlert = ({ className = 'w-4 h-4' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="10" />
    <line x1="12" x2="12" y1="8" y2="12" />
    <line x1="12" x2="12.01" y1="16" y2="16" />
  </svg>
);

const IconSun = ({ className = 'w-4 h-4' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2v2" />
    <path d="M12 20v2" />
    <path d="m4.93 4.93 1.41 1.41" />
    <path d="m17.66 17.66 1.41 1.41" />
    <path d="M2 12h2" />
    <path d="M20 12h2" />
    <path d="m6.34 17.66-1.41 1.41" />
    <path d="m19.07 4.93-1.41 1.41" />
  </svg>
);

const IconMoon = ({ className = 'w-4 h-4' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
  </svg>
);

const IconSend = ({ className = 'w-3.5 h-3.5' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="m22 2-7 20-4-9-9-4Z" />
    <path d="M22 2 11 13" />
  </svg>
);

const IconArrowLeft = ({ className = 'w-4 h-4' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="m12 19-7-7 7-7" />
    <path d="M19 12H5" />
  </svg>
);

const IconArrowRight = ({ className = 'w-4 h-4' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="M5 12h14" />
    <path d="m12 5 7 7-7 7" />
  </svg>
);

const IconRefresh = ({ className = 'w-3.5 h-3.5' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
    <path d="M3 3v5h5" />
    <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
    <path d="M16 16h5v5" />
  </svg>
);

const IconMessage = ({ className = 'w-4 h-4' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
  </svg>
);

const IconChatBubbles = ({ className = 'w-4 h-4' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="M14 9a2 2 0 0 1-2 2H6l-4 4V4c0-1.1.9-2 2-2h8a2 2 0 0 1 2 2z" />
    <path d="M18 9h2a2 2 0 0 1 2 2v11l-4-4h-6a2 2 0 0 1-2-2v-1" />
  </svg>
);

const IconBell = ({ className = 'w-4 h-4' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
    <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
  </svg>
);

const IconReply = ({ className = 'w-3.5 h-3.5' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <polyline points="9 14 4 9 9 4" />
    <path d="M20 20v-7a4 4 0 0 0-4-4H4" />
  </svg>
);

const IconGif = ({ className = 'w-4 h-4' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <rect x="2" y="5" width="20" height="14" rx="3" />
    <path d="M9.5 10.5H7.5v3h2v-1.2H8.5" />
    <path d="M12 10.5v3" />
    <path d="M14.5 13.5v-3h2.2" />
    <path d="M14.5 12h1.6" />
  </svg>
);

const IconLock = ({ className = 'w-3.5 h-3.5' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
  </svg>
);

const IconTrash = ({ className = 'w-3.5 h-3.5' }: { className?: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
    <path d="M3 6h18" />
    <path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6" />
    <path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2" />
  </svg>
);

// ============================================================================
// 5B. COMPONENT: JUSTWATCH-STYLE ANGLED BLURRED POSTER HERO BACKDROP
// Replicates the exact JustWatch hero look: oversized tilted poster grid,
// soft optical Gaussian blur on the poster layer, and a 3-layer dark scrim.
// ============================================================================

const JustWatchHeroBackdrop: React.FC<{ isDark: boolean }> = React.memo(({ isDark }) => {
  // 6 columns x 3 posters each = 18 posters filling the tilted viewport
  const columns = [0, 1, 2, 3, 4, 5];

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-hidden select-none"
    >
      {/* Tilted & softly blurred poster mosaic (matches JustWatch ~-11deg lean) */}
      <div
        className="absolute -inset-x-24 -inset-y-20 flex justify-center gap-3.5 sm:gap-4"
        style={{
          transform: 'rotate(-11deg) scale(1.22)',
          transformOrigin: 'center center',
          filter: isDark
            ? 'blur(3.5px) brightness(0.62) saturate(1.18)'
            : 'blur(4px) brightness(0.92) saturate(1.05)',
          opacity: isDark ? 0.92 : 0.32,
        }}
      >
        {columns.map((colIdx) => {
          const offsetClass = colIdx % 2 === 0 ? '-translate-y-8' : 'translate-y-6';
          const items = [
            HERO_POSTER_WALL[(colIdx * 3) % HERO_POSTER_WALL.length],
            HERO_POSTER_WALL[(colIdx * 3 + 1) % HERO_POSTER_WALL.length],
            HERO_POSTER_WALL[(colIdx * 3 + 2) % HERO_POSTER_WALL.length],
          ];
          return (
            <div
              key={colIdx}
              className={`flex flex-col gap-3 sm:gap-3.5 w-32 sm:w-36 md:w-40 lg:w-44 shrink-0 ${offsetClass}`}
            >
              {items.map((src, idx) => (
                <div
                  key={`${colIdx}-${idx}`}
                  className="aspect-[3/4] w-full overflow-hidden rounded-2xl bg-[#12141B] shadow-[0_10px_30px_rgba(0,0,0,0.65)] ring-1 ring-white/10"
                >
                  <img
                    src={src}
                    alt=""
                    loading="eager"
                    decoding="async"
                    className="h-full w-full object-cover"
                  />
                </div>
              ))}
            </div>
          );
        })}
      </div>

      {/* Layer 1: Radial center spotlight scrim so headline & search box pop */}
      <div
        className="absolute inset-0"
        style={{
          background: isDark
            ? 'radial-gradient(ellipse 72% 64% at 50% 48%, rgba(10, 11, 15, 0.72) 0%, rgba(10, 11, 15, 0.48) 55%, rgba(10, 11, 15, 0.90) 100%)'
            : 'radial-gradient(ellipse 75% 65% at 50% 48%, rgba(248, 247, 244, 0.86) 0%, rgba(248, 247, 244, 0.68) 60%, rgba(248, 247, 244, 0.94) 100%)',
        }}
      />

      {/* Layer 2: Top navbar fade */}
      <div
        className="absolute inset-x-0 top-0 h-28"
        style={{
          background: isDark
            ? 'linear-gradient(to bottom, rgba(10, 11, 15, 0.92) 0%, rgba(10, 11, 15, 0) 100%)'
            : 'linear-gradient(to bottom, rgba(248, 247, 244, 0.92) 0%, rgba(248, 247, 244, 0) 100%)',
        }}
      />

      {/* Layer 3: Seamless bottom dissolve into page background */}
      <div
        className="absolute inset-x-0 bottom-0 h-32"
        style={{
          background: 'linear-gradient(to top, var(--bg) 0%, transparent 100%)',
        }}
      />
    </div>
  );
});

// ============================================================================
// 6. COMPONENT: SEARCH BOX (maps to src/components/SearchBox.tsx)
// ============================================================================

interface SearchBoxProps {
  text: string;
  onTextChange: (val: string) => void;
  seedTitles: string[];
  onSeedTitlesChange: (titles: string[]) => void;
  onSubmit: () => void;
  loading: boolean;
}

const SearchBox: React.FC<SearchBoxProps> = ({
  text,
  onTextChange,
  seedTitles,
  onSeedTitlesChange,
  onSubmit,
  loading,
}) => {
  const [placeholderIdx, setPlaceholderIdx] = useState(0);
  const [seedsOpen, setSeedsOpen] = useState(false);
  const [seedInput, setSeedInput] = useState('');

  // Rotate between the 2 example requests every 4.5s
  useEffect(() => {
    const id = setInterval(() => {
      setPlaceholderIdx((prev) => (prev + 1) % EXAMPLE_PLACEHOLDERS.length);
    }, 4500);
    return () => clearInterval(id);
  }, []);

  const handleTextareaKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      if (text.trim() || seedTitles.length > 0) {
        onSubmit();
      }
    }
  };

  const addSeedTitle = () => {
    const trimmed = seedInput.trim();
    if (!trimmed || seedTitles.length >= 3) return;
    if (seedTitles.some((t) => t.toLowerCase() === trimmed.toLowerCase())) {
      setSeedInput('');
      return;
    }
    onSeedTitlesChange([...seedTitles, trimmed]);
    setSeedInput('');
  };

  const handleSeedKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addSeedTitle();
    }
  };

  const removeSeedTitle = (title: string) => {
    onSeedTitlesChange(seedTitles.filter((t) => t !== title));
  };

  const handleFormSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (text.trim() || seedTitles.length > 0) {
      onSubmit();
    }
  };

  const canSubmit = (text.trim().length > 0 || seedTitles.length > 0) && !loading;

  return (
    <form onSubmit={handleFormSubmit} className="w-full" aria-label="Recommendation search">
      <div className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-[0_2px_16px_rgba(0,0,0,0.04)] dark:shadow-[0_4px_24px_rgba(0,0,0,0.35)] transition-colors focus-within:border-[var(--accent)] focus-within:ring-2 focus-within:ring-[var(--accent-ring)]">
        <label htmlFor="recommend-query" className="sr-only">
          Describe the manga or manhwa you want to read
        </label>
        <textarea
          id="recommend-query"
          rows={3}
          value={text}
          onChange={(e) => onTextChange(e.target.value)}
          onKeyDown={handleTextareaKeyDown}
          placeholder={`Try: "${EXAMPLE_PLACEHOLDERS[placeholderIdx]}"`}
          className="block w-full resize-none bg-transparent px-4 pt-4 pb-2 text-[15px] sm:text-base leading-relaxed text-[var(--ink)] placeholder:text-[var(--ink-subtle)] focus:outline-none"
        />

        {/* Bottom action bar inside textarea container */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border-subtle)] px-3 py-2.5">
          <button
            type="button"
            onClick={() => setSeedsOpen((prev) => !prev)}
            aria-expanded={seedsOpen}
            aria-controls="seed-titles-panel"
            className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-[var(--ink-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink)] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <IconPlus className={`w-3.5 h-3.5 transition-transform ${seedsOpen ? 'rotate-45' : ''}`} />
            <span>I liked...</span>
            {seedTitles.length > 0 && (
              <span className="ml-0.5 rounded-full bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[11px] font-semibold text-[var(--accent)]">
                {seedTitles.length}/3
              </span>
            )}
          </button>

          <div className="flex items-center gap-3">
            <span className="hidden sm:inline text-[11px] text-[var(--ink-subtle)]">
              Enter to search · Shift+Enter for newline
            </span>
            <button
              type="submit"
              disabled={!canSubmit}
              className="inline-flex items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white shadow-sm hover:opacity-95 active:scale-[0.99] disabled:opacity-45 disabled:cursor-not-allowed transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--surface)]"
            >
              <IconSearch className="w-4 h-4" />
              <span>{loading ? 'Searching…' : 'Search'}</span>
            </button>
          </div>
        </div>

        {/* Collapsible "I liked..." Seed Titles Panel */}
        {seedsOpen && (
          <div
            id="seed-titles-panel"
            className="border-t border-[var(--border-subtle)] bg-[var(--bg-subtle)] px-3.5 py-3 rounded-b-2xl"
          >
            <div className="flex flex-col sm:flex-row sm:items-center gap-2">
              <label htmlFor="seed-title-input" className="sr-only">
                Add up to 3 titles you liked
              </label>
              <input
                id="seed-title-input"
                type="text"
                value={seedInput}
                onChange={(e) => setSeedInput(e.target.value)}
                onKeyDown={handleSeedKeyDown}
                disabled={seedTitles.length >= 3}
                placeholder={
                  seedTitles.length >= 3
                    ? 'Maximum 3 titles added'
                    : 'Type a title you loved and press Enter (max 3)'
                }
                className="flex-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-sm text-[var(--ink)] placeholder:text-[var(--ink-subtle)] disabled:opacity-50 focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-ring)]"
              />
              <button
                type="button"
                onClick={addSeedTitle}
                disabled={!seedInput.trim() || seedTitles.length >= 3}
                className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-hover)] disabled:opacity-40 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                Add title
              </button>
            </div>

            {seedTitles.length > 0 && (
              <div className="mt-2.5 flex flex-wrap gap-1.5" aria-label="Liked titles">
                {seedTitles.map((title) => (
                  <span
                    key={title}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] pl-3 pr-1.5 py-1 text-xs font-medium text-[var(--ink)]"
                  >
                    <span>{title}</span>
                    <button
                      type="button"
                      onClick={() => removeSeedTitle(title)}
                      aria-label={`Remove ${title}`}
                      className="rounded-full p-0.5 text-[var(--ink-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                    >
                      <IconX className="w-3 h-3" />
                    </button>
                  </span>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </form>
  );
};

// ============================================================================
// 7. COMPONENT: STICKY FILTER BAR (maps to src/components/FilterBar.tsx)
// ============================================================================

interface FilterBarProps {
  filters: Filters;
  onChangeFilter: (patch: Partial<Filters>) => void;
  onToggleMature: (nextVal: boolean) => void;
  refiltering: boolean;
}

const TYPE_OPTIONS: { value: SeriesTypeFilter; label: string }[] = [
  { value: 'all', label: 'All' },
  { value: 'manhwa', label: 'Manhwa' },
  { value: 'manga', label: 'Manga' },
  { value: 'manhua', label: 'Manhua' },
];

const FilterBar: React.FC<FilterBarProps> = ({
  filters,
  onChangeFilter,
  onToggleMature,
  refiltering,
}) => {
  return (
    <div
      role="region"
      aria-label="Filter results"
      className="sticky top-0 z-30 -mx-4 px-4 sm:-mx-6 sm:px-6 py-3 border-y border-[var(--border)] bg-[var(--bg-glass)] backdrop-blur-md transition-colors"
    >
      <div className="mx-auto max-w-7xl flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3">
        {/* Segmented Control: All / Manhwa / Manga / Manhua */}
        <div
          role="radiogroup"
          aria-label="Series origin type"
          className="inline-flex w-full sm:w-auto rounded-xl border border-[var(--border)] bg-[var(--bg-subtle)] p-1"
        >
          {TYPE_OPTIONS.map((opt) => {
            const active = filters.type === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => onChangeFilter({ type: opt.value })}
                className={`flex-1 sm:flex-initial rounded-lg px-3 py-1.5 text-xs font-semibold transition-all focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                  active
                    ? 'bg-[var(--surface)] text-[var(--ink)] shadow-sm'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {/* Toggles + Format Dropdown */}
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          {/* Format Select */}
          <div className="relative">
            <label htmlFor="format-filter" className="sr-only">
              Series format
            </label>
            <select
              id="format-filter"
              value={filters.format}
              onChange={(e) =>
                onChangeFilter({ format: e.target.value as SeriesFormatFilter })
              }
              className="appearance-none rounded-lg border border-[var(--border)] bg-[var(--surface)] pl-3 pr-8 py-1.5 text-xs font-medium text-[var(--ink)] hover:border-[var(--ink-subtle)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-ring)]"
            >
              <option value="any">Any format</option>
              <option value="oneshot">One-shot</option>
              <option value="short_series">Short series</option>
              <option value="series">Full series</option>
            </select>
            <IconChevron className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[var(--ink-muted)]" />
          </div>

          {/* Toggle: Official English only */}
          <button
            type="button"
            role="switch"
            aria-checked={filters.readable_only}
            onClick={() => onChangeFilter({ readable_only: !filters.readable_only })}
            className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
              filters.readable_only
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            <span
              className={`h-3.5 w-6 rounded-full p-0.5 transition-colors flex items-center ${
                filters.readable_only ? 'bg-emerald-600 justify-end' : 'bg-[var(--border)] justify-start'
              }`}
            >
              <span className="h-2.5 w-2.5 rounded-full bg-white shadow-xs" />
            </span>
            <span>Official English only</span>
          </button>

          {/* Toggle: Completed only */}
          <button
            type="button"
            role="switch"
            aria-checked={Boolean(filters.completed_only)}
            onClick={() => onChangeFilter({ completed_only: !filters.completed_only })}
            className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
              filters.completed_only
                ? 'border-indigo-500/40 bg-indigo-500/10 text-indigo-700 dark:text-indigo-300'
                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            <span
              className={`h-3.5 w-6 rounded-full p-0.5 transition-colors flex items-center ${
                filters.completed_only ? 'bg-[var(--accent)] justify-end' : 'bg-[var(--border)] justify-start'
              }`}
            >
              <span className="h-2.5 w-2.5 rounded-full bg-white shadow-xs" />
            </span>
            <span>Completed only</span>
          </button>

          {/* Toggle: Include suggestive */}
          <button
            type="button"
            role="switch"
            aria-checked={filters.include_suggestive}
            onClick={() =>
              onChangeFilter({ include_suggestive: !filters.include_suggestive })
            }
            className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
              filters.include_suggestive
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            <span
              className={`h-3.5 w-6 rounded-full p-0.5 transition-colors flex items-center ${
                filters.include_suggestive
                  ? 'bg-amber-500 justify-end'
                  : 'bg-[var(--border)] justify-start'
              }`}
            >
              <span className="h-2.5 w-2.5 rounded-full bg-white shadow-xs" />
            </span>
            <span>Include suggestive</span>
          </button>

          {/* Toggle: 18+ content */}
          <button
            type="button"
            role="switch"
            aria-checked={filters.include_mature}
            onClick={() => onToggleMature(!filters.include_mature)}
            className={`inline-flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 ${
              filters.include_mature
                ? 'border-rose-500/45 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            <span
              className={`h-3.5 w-6 rounded-full p-0.5 transition-colors flex items-center ${
                filters.include_mature ? 'bg-rose-600 justify-end' : 'bg-[var(--border)] justify-start'
              }`}
            >
              <span className="h-2.5 w-2.5 rounded-full bg-white shadow-xs" />
            </span>
            <span>18+ content</span>
          </button>

          {refiltering && (
            <span className="text-[11px] font-mono text-[var(--accent)] animate-pulse">
              Updating…
            </span>
          )}
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 8. COMPONENT: 18+ AGE GATE MODAL (maps to src/components/AgeGateModal.tsx)
// ============================================================================

interface AgeGateModalProps {
  open: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

const AgeGateModal: React.FC<AgeGateModalProps> = ({ open, onConfirm, onCancel }) => {
  const confirmBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    confirmBtnRef.current?.focus();
    const onKeyDown = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onCancel]);

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="age-gate-title"
      aria-describedby="age-gate-desc"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
      onClick={onCancel}
    >
      <div
        className="w-full max-w-sm rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="inline-flex items-center rounded-md bg-rose-500/15 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400">
          Adult Content Opt-In
        </div>
        <h2 id="age-gate-title" className="mt-3 text-lg font-bold text-[var(--ink)]">
          Confirm you are 18 or older
        </h2>
        <p id="age-gate-desc" className="mt-2 text-sm leading-relaxed text-[var(--ink-muted)]">
          Enabling 18+ content includes mature and erotica-rated titles in search results. Mature
          covers always stay blurred until you tap to reveal them.
        </p>
        <div className="mt-6 flex items-center justify-end gap-2.5">
          <button
            type="button"
            onClick={onCancel}
            className="rounded-xl border border-[var(--border)] px-4 py-2 text-xs font-semibold text-[var(--ink-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink)] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            Cancel
          </button>
          <button
            ref={confirmBtnRef}
            type="button"
            onClick={onConfirm}
            className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-500 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--surface)]"
          >
            I am 18 or older
          </button>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// 9. COMPONENT: INTENT CHIPS (maps to src/components/IntentChips.tsx)
// ============================================================================

interface IntentChipsProps {
  intent: IntentSummary;
  latency: { llm: number; db: number };
  total: number;
  metaLabel?: string;
  onShare?: () => void;
  sharing?: boolean;
  shareStatus?: 'idle' | 'copied' | 'error';
  sharedUrl?: string | null;
  shareError?: string | null;
  onCopySharedUrl?: () => void;
  onOpenSharedUrl?: (id: string) => void;
  sharedId?: string | null;
}

const IntentChips: React.FC<IntentChipsProps> = ({
  intent,
  latency,
  total,
  metaLabel,
  onShare,
  sharing = false,
  shareStatus = 'idle',
  sharedUrl = null,
  shareError = null,
  onCopySharedUrl,
  onOpenSharedUrl,
  sharedId = null,
}) => {
  const excluded = intent.excluded ?? [];
  const hasChips =
    intent.must.length > 0 || intent.boosts.length > 0 || excluded.length > 0;
  if (!hasChips && !onShare && !metaLabel) return null;

  const timingLabel =
    metaLabel ??
    `${total} ${total === 1 ? 'title' : 'titles'}${
      latency.llm > 0
        ? ` · ${(latency.llm / 1000).toFixed(1)}s AI / ${latency.db}ms DB`
        : ` · ${latency.db}ms DB`
    }`;

  return (
    <div className="space-y-2 py-1">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5" aria-label="Understood request tags">
          {hasChips && (
            <span className="mr-1 text-[11px] font-semibold uppercase tracking-wider text-[var(--ink-subtle)]">
              Understood as
            </span>
          )}

          {/* intent.must -> filled chips (read-only) */}
          {intent.must.map((tag) => (
            <span
              key={`must-${tag}`}
              className="inline-flex items-center rounded-full bg-[var(--accent)] px-2.5 py-0.5 text-xs font-medium text-white"
            >
              {tag}
            </span>
          ))}

          {/* intent.boosts -> outlined chips (read-only) */}
          {intent.boosts.map((tag) => (
            <span
              key={`boost-${tag}`}
              className="inline-flex items-center rounded-full border border-[var(--border)] bg-[var(--surface)] px-2.5 py-0.5 text-xs font-medium text-[var(--ink-muted)]"
            >
              {tag}
            </span>
          ))}

          {/* intent.excluded -> rose-tinted exclusion chips (read-only) */}
          {excluded.map((tag) => (
            <span
              key={`excl-${tag}`}
              title={`Excluded: ${tag}`}
              aria-label={`Excluded: ${tag}`}
              className="inline-flex items-center rounded-full border border-rose-500/35 bg-rose-500/10 px-2.5 py-0.5 text-xs font-medium text-rose-700 dark:text-rose-300"
            >
              no {tag}
            </span>
          ))}
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <div className="font-mono text-[11px] text-[var(--ink-subtle)]">{timingLabel}</div>
          {onShare && (
            <button
              type="button"
              onClick={onShare}
              disabled={sharing}
              className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--surface)] px-3 py-1 text-[11px] font-semibold text-[var(--ink-muted)] hover:border-[var(--accent)] hover:text-[var(--ink)] disabled:opacity-50 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              {shareStatus === 'copied' ? (
                <>
                  <IconCheck className="w-3 h-3 text-emerald-500" />
                  <span className="text-emerald-600 dark:text-emerald-400">Link copied</span>
                </>
              ) : (
                <>
                  <IconShare className="w-3 h-3" />
                  <span>{sharing ? 'Saving…' : 'Share'}</span>
                </>
              )}
            </button>
          )}
        </div>
      </div>

      {sharedUrl && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-2 text-xs">
          <span className="font-medium text-[var(--ink-muted)]">Frozen snapshot (30 days):</span>
          <code className="min-w-0 flex-1 truncate rounded bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[11px] text-[var(--ink)]">
            {sharedUrl}
          </code>
          {onCopySharedUrl && (
            <button
              type="button"
              onClick={onCopySharedUrl}
              className="rounded-lg border border-[var(--border)] px-2.5 py-1 text-[11px] font-semibold text-[var(--ink-muted)] hover:border-[var(--accent)] hover:text-[var(--ink)] transition-colors"
            >
              Copy
            </button>
          )}
          {onOpenSharedUrl && sharedId && (
            <a
              href={`/s/${sharedId}`}
              onClick={(e) => {
                e.preventDefault();
                onOpenSharedUrl(sharedId);
              }}
              className="rounded-lg bg-[var(--accent)] px-2.5 py-1 text-[11px] font-semibold text-white hover:opacity-95 transition-opacity"
            >
              Open
            </a>
          )}
        </div>
      )}

      {shareError && (
        <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">
          {shareError}
        </p>
      )}
    </div>
  );
};

// ============================================================================
// 10. COMPONENT: NOTICE & ERROR BANNERS (maps to src/components/NoticeBanners.tsx)
// ============================================================================

interface NoticeBannersProps {
  error: ApiClientError | null;
  onRetry: () => void;
  degraded: boolean;
  notFoundTitles: string[];
  skippedTitles: string[];
}

const NoticeBanners: React.FC<NoticeBannersProps> = ({
  error,
  onRetry,
  degraded,
  notFoundTitles,
  skippedTitles,
}) => {
  const [cooldown, setCooldown] = useState(0);
  const attemptsRef = useRef(0);

  useEffect(() => {
    if (!error) {
      attemptsRef.current = 0;
      setCooldown(0);
      return;
    }

    const shouldBackoff =
      (error.retryAfterSeconds ?? 0) > 0 ||
      error.kind === 'busy' ||
      error.kind === 'rate_limit' ||
      error.kind === 'network';

    if (!shouldBackoff) {
      attemptsRef.current = 0;
      setCooldown(0);
      return;
    }

    attemptsRef.current += 1;
    const expSecs = Math.min(30, 2 * Math.pow(2, Math.min(attemptsRef.current - 1, 4)));
    // Equal jitter in [0.5 * expSecs, expSecs], respecting server Retry-After
    const jitteredSecs = Math.max(1, Math.round(expSecs * (0.5 + Math.random() * 0.5)));
    const secs = Math.min(120, Math.max(error.retryAfterSeconds ?? 0, jitteredSecs));

    setCooldown(secs);
    const id = window.setInterval(() => {
      setCooldown((prev) => {
        if (prev <= 1) {
          window.clearInterval(id);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [error]);

  return (
    <div className="space-y-2.5">
      {/* Error state (429 rate limit, 503 busy, network error, or server error) */}
      {error && (
        <div
          role="alert"
          className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-xl border border-rose-500/35 bg-rose-500/10 px-4 py-3 text-sm text-rose-800 dark:text-rose-200"
        >
          <div className="flex items-start gap-2.5">
            <IconAlert className="w-4 h-4 mt-0.5 shrink-0 text-rose-600 dark:text-rose-400" />
            <div>
              <p className="font-semibold">
                {error.kind === 'rate_limit'
                  ? 'Rate limit reached (429)'
                  : error.kind === 'busy'
                  ? 'Server is busy (503)'
                  : error.kind === 'network'
                  ? 'Connection error'
                  : 'Request failed'}
              </p>
              <p className="text-xs opacity-90 mt-0.5">{error.message}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={cooldown > 0}
            onClick={onRetry}
            className="self-start sm:self-center shrink-0 rounded-lg bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-500 disabled:opacity-55 disabled:cursor-not-allowed transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500"
          >
            {cooldown > 0 ? `Retry (${cooldown}s)` : 'Retry'}
          </button>
        </div>
      )}

      {/* Degraded keyword-only mode notice */}
      {degraded && (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-800 dark:text-amber-200"
        >
          <IconAlert className="w-3.5 h-3.5 shrink-0" />
          <span>Results are keyword-based right now while semantic matching recovers.</span>
        </div>
      )}

      {/* Not found seed titles */}
      {notFoundTitles.length > 0 && (
        <div
          role="status"
          className="rounded-xl border border-[var(--border)] bg-[var(--bg-subtle)] px-3.5 py-2 text-xs text-[var(--ink-muted)]"
        >
          Couldn&apos;t find:{' '}
          <span className="font-semibold text-[var(--ink)]">{notFoundTitles.join(', ')}</span>,
          continuing without {notFoundTitles.length === 1 ? 'it' : 'them'}.
        </div>
      )}

      {/* Skipped titles notice */}
      {skippedTitles.length > 0 && (
        <div
          role="status"
          className="rounded-xl border border-[var(--border)] bg-[var(--bg-subtle)] px-3.5 py-2 text-xs text-[var(--ink-muted)]"
        >
          Skipped:{' '}
          <span className="font-semibold text-[var(--ink)]">{skippedTitles.join(', ')}</span>.
        </div>
      )}
    </div>
  );
};

// ============================================================================
// 11. COMPONENT: SERIES CARD (maps to src/components/SeriesCard.tsx)
// ============================================================================

interface SeriesCardProps {
  series: SeriesItem;
  vote?: 1 | -1 | undefined;
  savedNote?: string | undefined;
  onVote?: (seriesId: number, vote: 1 | -1) => void;
  onSaveNote?: (seriesId: number, note: string) => void;
  readOnly?: boolean;
}

const SeriesCard: React.FC<SeriesCardProps> = React.memo(
  ({ series, vote, savedNote, onVote, onSaveNote, readOnly = false }) => {
    const [imgFailed, setImgFailed] = useState(false);
    const [synopsisExpanded, setSynopsisExpanded] = useState(false);
    const [revealed, setRevealed] = useState(false);
    const [noteDraft, setNoteDraft] = useState('');

    const isMatureOrSuggestive =
      series.content_rating === 'erotica' || series.content_rating === 'suggestive';
    const isBlurred = isMatureOrSuggestive && !revealed;

    const typeLabel =
      series.type === 'manhwa' ? 'Manhwa' : series.type === 'manga' ? 'Manga' : 'Manhua';

    const searchUrl = `https://www.google.com/search?q=${encodeURIComponent(
      `${series.title} read`
    )}`;

    const handleCardClick = (e: React.MouseEvent<HTMLElement>) => {
      if (isBlurred) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('button, a, input, form, textarea, select')) return;
      if (window.getSelection()?.toString()) return;
      window.open(searchUrl, '_blank', 'noopener,noreferrer');
    };

    const handleNoteSubmit = (e: FormEvent) => {
      e.preventDefault();
      if (!noteDraft.trim() || !onSaveNote) return;
      onSaveNote(series.id, noteDraft);
      setNoteDraft('');
    };

    return (
      <article
        onClick={handleCardClick}
        className={`group flex flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] transition-all hover:border-[var(--ink-subtle)]/50 hover:shadow-[0_8px_24px_rgba(0,0,0,0.06)] dark:hover:shadow-[0_8px_24px_rgba(0,0,0,0.35)] ${
          isBlurred ? '' : 'cursor-pointer'
        }`}
      >
        {/* Balanced 4:5 Cover Container */}
        <div className="relative aspect-[4/5] max-h-72 sm:max-h-none w-full overflow-hidden bg-[var(--bg-subtle)]">
          {!isBlurred ? (
            <a
              href={searchUrl}
              target="_blank"
              rel="noopener noreferrer"
              aria-label={`Search Google for ${series.title} read`}
              className="block h-full w-full focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)]"
            >
              {series.cover && !imgFailed ? (
                <img
                  src={series.cover}
                  alt={`Cover of ${series.title}`}
                  loading="lazy"
                  onError={() => setImgFailed(true)}
                  className="h-full w-full object-cover transition-all duration-300 group-hover:scale-[1.03]"
                />
              ) : (
                <div className="flex h-full w-full flex-col items-center justify-center p-4 text-center bg-gradient-to-br from-[var(--bg-subtle)] to-[var(--border-subtle)]">
                  <span className="font-mono text-[10px] uppercase tracking-widest text-[var(--ink-subtle)]">
                    {typeLabel}
                  </span>
                  <p className="mt-1.5 text-sm font-semibold text-[var(--ink-muted)] line-clamp-3">
                    {series.title}
                  </p>
                </div>
              )}
            </a>
          ) : series.cover && !imgFailed ? (
            <img
              src={series.cover}
              alt={`Cover of ${series.title}`}
              loading="lazy"
              onError={() => setImgFailed(true)}
              className="h-full w-full object-cover transition-all duration-300 blur-2xl scale-110 brightness-75"
            />
          ) : (
            <div className="flex h-full w-full flex-col items-center justify-center p-4 text-center bg-gradient-to-br from-[var(--bg-subtle)] to-[var(--border-subtle)]">
              <span className="font-mono text-[10px] uppercase tracking-widest text-[var(--ink-subtle)]">
                {typeLabel}
              </span>
              <p className="mt-1.5 text-sm font-semibold text-[var(--ink-muted)] line-clamp-3">
                {series.title}
              </p>
            </div>
          )}

          {/* Top-left badges: Type + Mature/Suggestive */}
          <div className="absolute top-2.5 left-2.5 flex flex-wrap items-center gap-1.5">
            <span className="rounded-md bg-black/70 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white backdrop-blur-xs">
              {typeLabel}
            </span>
            {isMatureOrSuggestive && (
              <span
                className={`rounded-md px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-white backdrop-blur-xs ${
                  series.content_rating === 'erotica'
                    ? 'bg-rose-600/90'
                    : 'bg-amber-600/90'
                }`}
              >
                {series.content_rating === 'erotica' ? '18+' : 'Suggestive'}
              </span>
            )}
          </div>

          {/* Top-right rating pill */}
          {series.rating !== null && (
            <div className="absolute top-2.5 right-2.5 inline-flex items-center gap-1 rounded-md bg-black/70 px-1.5 py-0.5 font-mono text-[11px] font-semibold text-amber-300 backdrop-blur-xs">
              <IconStar className="w-3 h-3" />
              <span>{series.rating.toFixed(1)}</span>
            </div>
          )}

          {/* Tap-to-reveal overlay for blurred mature/suggestive covers */}
          {isBlurred && (
            <button
              type="button"
              onClick={() => setRevealed(true)}
              aria-label={`Reveal ${series.content_rating} cover for ${series.title}`}
              className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black/35 p-4 text-white transition-colors hover:bg-black/45 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-white"
            >
              <span className="inline-flex items-center gap-1.5 rounded-full bg-black/75 px-3 py-1.5 text-xs font-semibold backdrop-blur-sm">
                <IconEye className="w-3.5 h-3.5" />
                Tap to reveal
              </span>
              <span className="text-[11px] text-white/80">
                {series.content_rating === 'erotica' ? '18+ Mature Cover' : 'Suggestive Cover'}
              </span>
            </button>
          )}
        </div>

        {/* Card Body */}
        <div className="flex flex-1 flex-col p-3.5">
          {/* Title & Metadata */}
          <h3 className="text-[15px] font-bold leading-snug text-[var(--ink)] line-clamp-2">
            <a
              href={searchUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-[var(--accent)] transition-colors focus:outline-none focus-visible:underline"
            >
              {series.title}
            </a>
          </h3>

          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[var(--ink-muted)]">
            {series.year && <span className="font-mono">{series.year}</span>}
            {series.status && (
              <>
                <span aria-hidden="true">·</span>
                <span>{series.status}</span>
              </>
            )}
          </div>

          {/* Official English Badge */}
          {series.readable && (
            <div className="mt-2">
              <span className="inline-flex items-center gap-1 rounded-md border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                <IconCheck className="w-3 h-3" />
                Official English
              </span>
            </div>
          )}

          {/* 2-Line Synopsis Clamp (Expands on Click) */}
          {series.synopsis && (
            <button
              type="button"
              onClick={() => setSynopsisExpanded((prev) => !prev)}
              aria-expanded={synopsisExpanded}
              className="mt-2.5 text-left text-xs leading-relaxed text-[var(--ink-muted)] hover:text-[var(--ink)] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded"
            >
              <span className={synopsisExpanded ? '' : 'line-clamp-2'}>
                {series.synopsis}
              </span>
            </button>
          )}

          {/* Matched Tags */}
          {series.matched_tags.length > 0 && (
            <div className="mt-2.5 flex flex-wrap gap-1">
              {series.matched_tags.slice(0, 4).map((tag) => (
                <span
                  key={tag}
                  className="rounded-md bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--ink-muted)]"
                >
                  {tag}
                </span>
              ))}
            </div>
          )}

          {/* Footer: Optimistic Thumbs Up / Down + Optional 1-Line Comment */}
          {!readOnly && onVote && (
            <div className="mt-auto pt-3.5">
              <div className="flex items-center justify-between border-t border-[var(--border-subtle)] pt-2.5">
                <span className="text-[11px] text-[var(--ink-subtle)]">
                  {vote === 1
                    ? 'Marked relevant'
                    : vote === -1
                    ? 'Marked not a fit'
                    : 'Good match?'}
                </span>
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={vote !== undefined}
                    onClick={() => onVote(series.id, 1)}
                    aria-label={`Thumbs up for ${series.title}`}
                    aria-pressed={vote === 1}
                    className={`rounded-lg p-1.5 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                      vote === 1
                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                        : vote === -1
                        ? 'text-[var(--ink-subtle)] opacity-35 cursor-not-allowed'
                        : 'text-[var(--ink-muted)] hover:bg-[var(--surface-hover)] hover:text-emerald-600 dark:hover:text-emerald-400'
                    }`}
                  >
                    <IconThumbUp filled={vote === 1} />
                  </button>
                  <button
                    type="button"
                    disabled={vote !== undefined}
                    onClick={() => onVote(series.id, -1)}
                    aria-label={`Thumbs down for ${series.title}`}
                    aria-pressed={vote === -1}
                    className={`rounded-lg p-1.5 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                      vote === -1
                        ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                        : vote === 1
                        ? 'text-[var(--ink-subtle)] opacity-35 cursor-not-allowed'
                        : 'text-[var(--ink-muted)] hover:bg-[var(--surface-hover)] hover:text-rose-600 dark:hover:text-rose-400'
                    }`}
                  >
                    <IconThumbDown filled={vote === -1} />
                  </button>
                </div>
              </div>

              {/* Optional one-line comment after voting (sends note to POST /feedback) */}
              {vote !== undefined && (
                <div className="mt-2">
                  {savedNote ? (
                    <p className="flex items-center gap-1.5 rounded-lg bg-[var(--bg-subtle)] px-2.5 py-1.5 text-[11px] text-[var(--ink-muted)]">
                      <IconCheck className="w-3 h-3 shrink-0 text-emerald-500" />
                      <span className="truncate">&ldquo;{savedNote}&rdquo;</span>
                    </p>
                  ) : (
                    <form onSubmit={handleNoteSubmit} className="flex items-center gap-1.5">
                      <label htmlFor={`note-${series.id}`} className="sr-only">
                        Optional one-line comment for {series.title}
                      </label>
                      <input
                        id={`note-${series.id}`}
                        type="text"
                        maxLength={140}
                        value={noteDraft}
                        onChange={(e) => setNoteDraft(e.target.value)}
                        placeholder="Optional 1-line comment…"
                        className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-2.5 py-1 text-[11px] text-[var(--ink)] placeholder:text-[var(--ink-subtle)] focus:border-[var(--accent)] focus:outline-none focus:ring-1 focus:ring-[var(--accent-ring)]"
                      />
                      <button
                        type="submit"
                        disabled={!noteDraft.trim()}
                        aria-label="Send comment"
                        className="inline-flex items-center justify-center rounded-lg bg-[var(--accent)] p-1.5 text-white hover:opacity-95 disabled:opacity-35 transition-opacity focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                      >
                        <IconSend className="w-3 h-3" />
                      </button>
                    </form>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </article>
    );
  }
);

// ============================================================================
// 12. COMPONENT: SKELETON GRID & EMPTY STATE (src/components/SkeletonGrid.tsx)
// ============================================================================

const SkeletonGrid: React.FC = () => (
  <div
    aria-hidden="true"
    className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-5"
  >
    {Array.from({ length: 13 }).map((_, i) => (
      <div
        key={i}
        className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] animate-pulse"
      >
        <div className="aspect-[4/5] max-h-72 sm:max-h-none w-full bg-[var(--bg-subtle)]" />
        <div className="p-3.5 space-y-2.5">
          <div className="h-4 w-4/5 rounded bg-[var(--bg-subtle)]" />
          <div className="h-3 w-1/3 rounded bg-[var(--bg-subtle)]" />
          <div className="h-3 w-full rounded bg-[var(--bg-subtle)]" />
          <div className="h-3 w-5/6 rounded bg-[var(--bg-subtle)]" />
          <div className="flex gap-1.5 pt-1">
            <div className="h-5 w-14 rounded bg-[var(--bg-subtle)]" />
            <div className="h-5 w-16 rounded bg-[var(--bg-subtle)]" />
          </div>
        </div>
      </div>
    ))}
  </div>
);

const EmptyState: React.FC<{ hasActiveFilters: boolean; onResetFilters: () => void }> = ({
  hasActiveFilters,
  onResetFilters,
}) => (
  <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-14 text-center">
    <p className="text-base font-semibold text-[var(--ink)]">No matching titles found</p>
    <p className="mt-1.5 text-sm text-[var(--ink-muted)] max-w-md mx-auto">
      {hasActiveFilters
        ? 'Your current filters may be too strict for this request. Try removing a filter or switching back to All types.'
        : 'Try describing a broader mood, trope, or adding a title you liked.'}
    </p>
    {hasActiveFilters && (
      <button
        type="button"
        onClick={onResetFilters}
        className="mt-5 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white hover:opacity-95 transition-opacity focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
      >
        Remove filters
      </button>
    )}
  </div>
);

// ============================================================================
// 12B. NAVIGATION HELPERS & SHARED TOP NAV
// ============================================================================

interface AppRoute {
  page: AppPage;
  snapshotId: string | null;
}

function resolveRouteFromLocation(): AppRoute {
  if (typeof window === 'undefined') return { page: 'home', snapshotId: null };
  const normalizedPath = window.location.pathname.replace(/\/+$/, '') || '/';
  const snapMatch = normalizedPath.match(/^\/s\/([a-f0-9]{12,32})$/i);
  if (snapMatch) {
    return { page: 'snapshot', snapshotId: snapMatch[1].toLowerCase() };
  }
  if (
    normalizedPath === '/requests' ||
    normalizedPath === '/feedback' ||
    window.location.hash === '#requests'
  ) {
    return { page: 'requests', snapshotId: null };
  }
  if (normalizedPath === '/community' || window.location.hash === '#community') {
    return { page: 'community', snapshotId: null };
  }
  if (normalizedPath === '/faqs' || window.location.hash === '#faqs') {
    return { page: 'faqs', snapshotId: null };
  }
  return { page: 'home', snapshotId: null };
}

interface NavAnchorProps {
  href: string;
  active?: boolean;
  onNavigate: () => void;
  className?: string;
  children: React.ReactNode;
}

const NavAnchor: React.FC<NavAnchorProps> = ({
  href,
  active,
  onNavigate,
  className = '',
  children,
}) => {
  const handleClick = (e: React.MouseEvent<HTMLAnchorElement>) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
      return;
    }
    e.preventDefault();
    onNavigate();
  };

  return (
    <a
      href={href}
      aria-current={active ? 'page' : undefined}
      onClick={handleClick}
      className={className}
    >
      {children}
    </a>
  );
};

interface TopNavProps {
  page: AppPage;
  onNavigate: (target: AppPage) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  loungeOpen: boolean;
  loungeTab: LoungeTab;
  hasUnreadUpdates: boolean;
  onToggleLounge: (tab: LoungeTab) => void;
}

const TopNav: React.FC<TopNavProps> = ({
  page,
  onNavigate,
  theme,
  onToggleTheme,
  loungeOpen,
  loungeTab,
  hasUnreadUpdates,
  onToggleLounge,
}) => {
  const navLinks: { id: AppPage; href: string; label: string }[] = [
    { id: 'home', href: '/', label: 'Discover' },
    { id: 'requests', href: '/requests', label: 'Requests' },
    { id: 'faqs', href: '/faqs', label: 'FAQs' },
  ];

  const chatActive = loungeOpen && loungeTab === 'general';
  const updatesActive = loungeOpen && loungeTab === 'updates';

  return (
    <nav
      aria-label="Primary"
      className="relative z-10 mx-auto flex w-full max-w-7xl items-center justify-between px-4 sm:px-6 pt-5 pb-6"
    >
      <NavAnchor
        href="/"
        onNavigate={() => onNavigate('home')}
        className="inline-flex items-center gap-2 focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded-lg"
      >
        <span className="text-xl sm:text-2xl font-extrabold tracking-tight text-[var(--ink)]">
          Koma<span className="text-[var(--accent)]">.</span>
        </span>
        <span className="hidden sm:inline text-xs font-medium text-[var(--ink-muted)]">
          Manga &amp; Manhwa Guide
        </span>
      </NavAnchor>

      <div className="flex items-center gap-2 sm:gap-2.5">
        <div className="flex items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface)]/75 p-1 backdrop-blur-md">
          {navLinks.map((item) => {
            const active = page === item.id;
            return (
              <NavAnchor
                key={item.id}
                href={item.href}
                active={active}
                onNavigate={() => onNavigate(item.id)}
                className={`rounded-lg px-2.5 sm:px-3 py-1 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                  active
                    ? 'bg-[var(--accent)] text-white shadow-xs'
                    : 'text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-hover)]/70'
                }`}
              >
                {item.label}
              </NavAnchor>
            );
          })}
        </div>

        {/* Two-section top icon group: General Chat + Dev Updates */}
        <div className="flex items-center gap-0.5 rounded-xl border border-[var(--border)] bg-[var(--surface)]/80 p-1 backdrop-blur-md">
          <button
            type="button"
            onClick={() => onToggleLounge('general')}
            aria-expanded={chatActive}
            aria-label="Open community chat"
            title="Community chat & GIFs"
            className={`inline-flex h-7 w-7 items-center justify-center rounded-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
              chatActive
                ? 'bg-[var(--accent)] text-white shadow-xs'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-hover)]'
            }`}
          >
            <IconChatBubbles className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={() => onToggleLounge('updates')}
            aria-expanded={updatesActive}
            aria-label="Open developer updates"
            title="What changed (Creator updates)"
            className={`relative inline-flex h-7 w-7 items-center justify-center rounded-lg transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
              updatesActive
                ? 'bg-[var(--accent)] text-white shadow-xs'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)] hover:bg-[var(--surface-hover)]'
            }`}
          >
            <IconBell className="w-3.5 h-3.5" />
            {hasUnreadUpdates && !updatesActive && (
              <span
                aria-hidden="true"
                className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full bg-rose-500 ring-2 ring-[var(--surface)]"
              />
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={onToggleTheme}
          aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
          className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--surface)]/80 backdrop-blur-md px-2.5 sm:px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:bg-[var(--surface-hover)] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
        >
          {theme === 'dark' ? (
            <>
              <IconSun className="w-3.5 h-3.5 text-amber-400" />
              <span className="hidden sm:inline">Light</span>
            </>
          ) : (
            <>
              <IconMoon className="w-3.5 h-3.5 text-indigo-500" />
              <span className="hidden sm:inline">Dark</span>
            </>
          )}
        </button>
      </div>
    </nav>
  );
};

// ============================================================================
// 12C. DEDICATED PAGE: FAQS (maps to src/pages/FaqPage.tsx)
// ============================================================================

interface LoungeNavProps {
  loungeOpen: boolean;
  loungeTab: LoungeTab;
  hasUnreadUpdates: boolean;
  onToggleLounge: (tab: LoungeTab) => void;
}

interface FaqPageProps extends LoungeNavProps {
  onNavigate: (target: AppPage) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
}

const FaqPage: React.FC<FaqPageProps> = ({
  onNavigate,
  theme,
  onToggleTheme,
  loungeOpen,
  loungeTab,
  hasUnreadUpdates,
  onToggleLounge,
}) => {
  const [activeCategory, setActiveCategory] = useState<FaqCategoryId>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [openIds, setOpenIds] = useState<Set<string>>(() => new Set([FAQ_ITEMS[0].id]));

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const visibleItems = FAQ_ITEMS.filter((item) => {
    if (activeCategory !== 'all' && item.category !== activeCategory) return false;
    if (!normalizedQuery) return true;
    return (
      item.question.toLowerCase().includes(normalizedQuery) ||
      item.answer.toLowerCase().includes(normalizedQuery)
    );
  });

  const groupedSections = FAQ_CATEGORIES.slice(1)
    .filter((cat) => activeCategory === 'all' || cat.id === activeCategory)
    .map((cat) => ({
      ...cat,
      items: visibleItems.filter((item) => item.category === cat.id),
    }))
    .filter((group) => group.items.length > 0);

  const allVisibleOpen =
    visibleItems.length > 0 && visibleItems.every((item) => openIds.has(item.id));

  const toggleItem = (id: string) => {
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const toggleAllVisible = () => {
    setOpenIds((prev) => {
      const next = new Set(prev);
      if (allVisibleOpen) {
        visibleItems.forEach((item) => next.delete(item.id));
      } else {
        visibleItems.forEach((item) => next.add(item.id));
      }
      return next;
    });
  };

  const resetFaqFilters = () => {
    setActiveCategory('all');
    setSearchQuery('');
  };

  return (
    <>
      <header className="relative overflow-hidden border-b border-[var(--border)] bg-[var(--bg-subtle)]/70 pb-10 sm:pb-12">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              theme === 'dark'
                ? 'radial-gradient(ellipse 65% 80% at 50% 0%, rgba(99, 102, 241, 0.16) 0%, rgba(10, 11, 15, 0) 75%)'
                : 'radial-gradient(ellipse 65% 80% at 50% 0%, rgba(79, 70, 229, 0.1) 0%, rgba(248, 247, 244, 0) 75%)',
          }}
        />

        <TopNav
          page="faqs"
          onNavigate={onNavigate}
          theme={theme}
          onToggleTheme={onToggleTheme}
          loungeOpen={loungeOpen}
          loungeTab={loungeTab}
          hasUnreadUpdates={hasUnreadUpdates}
          onToggleLounge={onToggleLounge}
        />

        <div className="relative z-10 mx-auto w-full max-w-4xl px-4 sm:px-6 pt-2 sm:pt-4">
          <NavAnchor
            href="/"
            onNavigate={() => onNavigate('home')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent)] hover:opacity-85 transition-opacity focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded"
          >
            <IconArrowLeft className="w-3.5 h-3.5" />
            <span>Back to recommender</span>
          </NavAnchor>

          <p className="mt-4 font-mono text-[11px] font-semibold uppercase tracking-widest text-[var(--accent)]">
            Help &amp; Documentation
          </p>
          <h1 className="mt-1.5 text-3xl sm:text-4xl font-extrabold tracking-tight text-[var(--ink)]">
            Frequently asked questions
          </h1>
          <p className="mt-2.5 text-sm sm:text-base text-[var(--ink-muted)] max-w-2xl">
            How Koma parses free-text prompts, re-filters the catalog without re-running AI,
            protects 18+ preferences, and opens reading links.
          </p>
        </div>
      </header>

      <main className="mx-auto w-full max-w-4xl flex-1 px-4 sm:px-6 py-8 sm:py-12">
        {/* FAQ Search & Category Filter Controls */}
        <div className="space-y-4 mb-8">
          <div className="relative">
            <label htmlFor="faq-search" className="sr-only">
              Search frequently asked questions
            </label>
            <IconSearch className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-[var(--ink-subtle)]" />
            <input
              id="faq-search"
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search questions (e.g. filters, 18+, seed titles, reading links)…"
              className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface)] pl-10 pr-10 py-2.5 text-sm text-[var(--ink)] placeholder:text-[var(--ink-subtle)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent-ring)]"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                aria-label="Clear FAQ search"
                className="absolute right-3 top-1/2 -translate-y-1/2 rounded-md p-1 text-[var(--ink-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
              >
                <IconX className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex flex-wrap gap-1.5" role="group" aria-label="FAQ topic categories">
              {FAQ_CATEGORIES.map((cat) => {
                const selected = activeCategory === cat.id;
                return (
                  <button
                    key={cat.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setActiveCategory(cat.id)}
                    className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                      selected
                        ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)] hover:border-[var(--ink-subtle)]'
                    }`}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>

            {visibleItems.length > 0 && (
              <div className="flex items-center gap-3 shrink-0 text-xs text-[var(--ink-subtle)]">
                <span className="font-mono">
                  {visibleItems.length} {visibleItems.length === 1 ? 'question' : 'questions'}
                </span>
                <button
                  type="button"
                  onClick={toggleAllVisible}
                  className="font-semibold text-[var(--accent)] hover:opacity-85 transition-opacity focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded"
                >
                  {allVisibleOpen ? 'Collapse all' : 'Expand all'}
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Grouped FAQ Sections */}
        {groupedSections.length > 0 ? (
          <div className="space-y-8">
            {groupedSections.map((group) => (
              <section key={group.id} aria-labelledby={`faq-cat-${group.id}`}>
                <div className="mb-3 flex items-center justify-between">
                  <h2
                    id={`faq-cat-${group.id}`}
                    className="text-base sm:text-lg font-bold tracking-tight text-[var(--ink)]"
                  >
                    {group.label}
                  </h2>
                  <span className="font-mono text-[11px] text-[var(--ink-subtle)]">
                    {group.items.length}
                  </span>
                </div>

                <div className="divide-y divide-[var(--border)] rounded-2xl border border-[var(--border)] bg-[var(--surface)] overflow-hidden">
                  {group.items.map((item) => {
                    const isOpen = openIds.has(item.id);
                    return (
                      <div key={item.id}>
                        <button
                          type="button"
                          aria-expanded={isOpen}
                          aria-controls={`faq-panel-${item.id}`}
                          onClick={() => toggleItem(item.id)}
                          className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left text-sm font-semibold text-[var(--ink)] hover:bg-[var(--surface-hover)]/60 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[var(--accent)]"
                        >
                          <span>{item.question}</span>
                          <IconChevron
                            className={`w-4 h-4 shrink-0 text-[var(--ink-muted)] transition-transform duration-200 ${
                              isOpen ? 'rotate-180' : ''
                            }`}
                          />
                        </button>
                        {isOpen && (
                          <div
                            id={`faq-panel-${item.id}`}
                            className="px-5 pb-4 text-sm leading-relaxed text-[var(--ink-muted)]"
                          >
                            {item.answer}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        ) : (
          <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-12 text-center">
            <p className="text-base font-semibold text-[var(--ink)]">
              No matching questions found
            </p>
            <p className="mt-1.5 text-sm text-[var(--ink-muted)]">
              Try a different keyword or reset the topic filter to browse all answers.
            </p>
            <button
              type="button"
              onClick={resetFaqFilters}
              className="mt-4 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white hover:opacity-95 transition-opacity focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              Show all questions
            </button>
          </div>
        )}

        {/* Bottom CTA Returning to Recommender */}
        <div className="mt-12 flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-6">
          <div>
            <h2 className="text-base font-bold text-[var(--ink)]">
              Ready to find your next read?
            </h2>
            <p className="mt-1 text-xs sm:text-sm text-[var(--ink-muted)]">
              Describe a trope, mood, or add up to 3 favorite titles to get 13 tailored matches.
            </p>
          </div>
          <NavAnchor
            href="/"
            onNavigate={() => onNavigate('home')}
            className="inline-flex items-center justify-center gap-2 self-start sm:self-center shrink-0 rounded-xl bg-[var(--accent)] px-4 py-2.5 text-xs sm:text-sm font-semibold text-white shadow-sm hover:opacity-95 transition-opacity focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            <span>Open Recommender</span>
            <IconArrowRight className="w-4 h-4" />
          </NavAnchor>
        </div>
      </main>
    </>
  );
};

// ============================================================================
// 12D. DEDICATED PAGE: COMMUNITY WALL (maps to src/pages/CommunityPage.tsx)
// ============================================================================

function formatCommentTime(iso: string): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return 'just now';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return 'just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay < 30) return `${diffDay}d ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function formatClockTime(iso: string): string {
  const ts = Date.parse(iso);
  if (Number.isNaN(ts)) return '';
  return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

const UPDATE_TAG_STYLES: Record<string, string> = {
  Added: 'border-emerald-500/35 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
  Improved: 'border-indigo-500/35 bg-indigo-500/15 text-indigo-700 dark:text-indigo-300',
  Fixed: 'border-amber-500/35 bg-amber-500/15 text-amber-700 dark:text-amber-300',
  Catalog: 'border-cyan-500/35 bg-cyan-500/15 text-cyan-700 dark:text-cyan-300',
  Note: 'border-slate-500/35 bg-slate-500/15 text-slate-700 dark:text-slate-300',
};

function isAllowedGifLink(raw: string): boolean {
  try {
    const u = new URL(raw.trim());
    const host = u.hostname.toLowerCase();
    const allowedHosts = new Set([
      'media.tenor.com',
      'c.tenor.com',
      'media1.tenor.com',
      'media.giphy.com',
      'media0.giphy.com',
      'media1.giphy.com',
      'media2.giphy.com',
      'media3.giphy.com',
      'media4.giphy.com',
      'i.giphy.com',
    ]);
    return (
      u.protocol === 'https:' &&
      allowedHosts.has(host) &&
      /\.(gif|webp)$/i.test(u.pathname)
    );
  } catch {
    return false;
  }
}

interface GifPickerTrayProps {
  selectedGif: string | null;
  onSelectGif: (url: string | null) => void;
  onClose: () => void;
}

const GifPickerTray: React.FC<GifPickerTrayProps> = ({
  selectedGif,
  onSelectGif,
  onClose,
}) => {
  const [searchTerm, setSearchTerm] = useState('');
  const [pasteUrl, setPasteUrl] = useState(selectedGif ?? '');
  const [gifResults, setGifResults] = useState<GifItem[]>([]);
  const [providerEnabled, setProviderEnabled] = useState<boolean | null>(null);
  const [searching, setSearching] = useState(false);
  const [gifError, setGifError] = useState<string | null>(null);

  const runGifSearch = useCallback(async (q: string) => {
    setSearching(true);
    setGifError(null);
    try {
      const res = await apiSearchGifs(q, 12);
      setProviderEnabled(res.enabled);
      setGifResults(res.results);
    } catch (err) {
      setGifError(err instanceof Error ? err.message : 'GIF search failed');
    } finally {
      setSearching(false);
    }
  }, []);

  useEffect(() => {
    runGifSearch('');
  }, [runGifSearch]);

  const trimmedPaste = pasteUrl.trim();
  const pasteValid = !trimmedPaste || isAllowedGifLink(trimmedPaste);

  return (
    <div className="rounded-xl border border-[var(--border)] bg-[var(--bg-subtle)] p-2.5 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-semibold text-[var(--ink-muted)]">
          Attach a GIF (Tenor / GIPHY)
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close GIF picker"
          className="rounded p-0.5 text-[var(--ink-subtle)] hover:text-[var(--ink)]"
        >
          <IconX className="w-3.5 h-3.5" />
        </button>
      </div>

      {providerEnabled && (
        <div className="space-y-2">
          <div className="flex gap-1.5">
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  runGifSearch(searchTerm);
                }
              }}
              placeholder="Search anime / reaction GIFs…"
              className="flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-xs text-[var(--ink)] placeholder:text-[var(--ink-subtle)] focus:border-[var(--accent)] focus:outline-none"
            />
            <button
              type="button"
              onClick={() => runGifSearch(searchTerm)}
              disabled={searching}
              className="rounded-lg bg-[var(--accent)] px-2.5 py-1 text-[11px] font-semibold text-white hover:opacity-95 disabled:opacity-50"
            >
              {searching ? '…' : 'Search'}
            </button>
          </div>
          {gifResults.length > 0 && (
            <div className="grid grid-cols-3 gap-1.5 max-h-36 overflow-y-auto pr-0.5">
              {gifResults.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    onSelectGif(item.url);
                    setPasteUrl(item.url);
                    onClose();
                  }}
                  title={item.title}
                  className="overflow-hidden rounded-lg border border-[var(--border)] hover:border-[var(--accent)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  <img
                    src={item.preview_url}
                    alt={item.title}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="h-16 w-full object-cover"
                  />
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {gifError && <p className="text-[11px] text-rose-500">{gifError}</p>}

      <div className="flex gap-1.5">
        <input
          type="url"
          value={pasteUrl}
          onChange={(e) => setPasteUrl(e.target.value)}
          placeholder="Paste https://media.tenor.com/... or media.giphy.com/...gif"
          className="flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-[11px] text-[var(--ink)] placeholder:text-[var(--ink-subtle)] focus:border-[var(--accent)] focus:outline-none"
        />
        <button
          type="button"
          disabled={!trimmedPaste || !pasteValid}
          onClick={() => {
            if (trimmedPaste && pasteValid) {
              onSelectGif(trimmedPaste);
              onClose();
            }
          }}
          className="rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[11px] font-semibold text-[var(--ink)] hover:border-[var(--accent)] disabled:opacity-40"
        >
          Use
        </button>
      </div>
      {trimmedPaste && !pasteValid && (
        <p className="text-[10px] text-rose-500">
          Use a direct https:// Tenor or GIPHY link ending in .gif or .webp.
        </p>
      )}
    </div>
  );
};

interface LoungePopoverProps {
  open: boolean;
  tab: LoungeTab;
  onSelectTab: (tab: LoungeTab) => void;
  onClose: () => void;
  hasUnreadUpdates: boolean;
  persona: CommunityPersona;
  onRerollPersona: () => void;
  commentsState: ReturnType<typeof useCommunityComments>;
  updatesState: ReturnType<typeof useDevUpdates>;
}

const LoungePopover: React.FC<LoungePopoverProps> = ({
  open,
  tab,
  onSelectTab,
  onClose,
  hasUnreadUpdates,
  persona,
  onRerollPersona,
  commentsState,
  updatesState,
}) => {
  const [draft, setDraft] = useState('');
  const [gifUrl, setGifUrl] = useState<string | null>(null);
  const [gifPickerOpen, setGifPickerOpen] = useState(false);
  const [replyTarget, setReplyTarget] = useState<CommunityComment | null>(null);

  const [adminOpen, setAdminOpen] = useState(false);
  const [adminKey, setAdminKey] = useState('');
  const [updTag, setUpdTag] = useState<UpdateTag>('Added');
  const [updTitle, setUpdTitle] = useState('');
  const [updBody, setUpdBody] = useState('');

  const feedBottomRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (open && tab === 'general') {
      feedBottomRef.current?.scrollIntoView({ behavior: 'auto' });
    }
  }, [open, tab, commentsState.comments.length]);

  if (!open) return null;

  const chronologicalComments = [...commentsState.comments].reverse();
  const canSendComment = (draft.trim().length >= 2 || Boolean(gifUrl)) && !commentsState.submitting;

  const handleSendChat = async (e: FormEvent) => {
    e.preventDefault();
    if (!canSendComment) return;
    const snippetSource = replyTarget
      ? replyTarget.body || (replyTarget.gif_url ? '[GIF]' : '')
      : '';
    const ok = await commentsState.postComment({
      author_name: persona.author_name,
      flair: persona.flair,
      body: draft.trim(),
      gif_url: gifUrl,
      reply_to_id: replyTarget?.id ?? null,
      reply_to_author: replyTarget?.author_name ?? null,
      reply_to_snippet: snippetSource ? snippetSource.slice(0, 72) : null,
    });
    if (ok) {
      setDraft('');
      setGifUrl(null);
      setReplyTarget(null);
      setGifPickerOpen(false);
    }
  };

  const handlePublishUpdate = async (e: FormEvent) => {
    e.preventDefault();
    if (!adminKey.trim() || updTitle.trim().length < 2 || updBody.trim().length < 4) return;
    const ok = await updatesState.postUpdate(
      { tag: updTag, title: updTitle.trim(), body: updBody.trim() },
      adminKey.trim()
    );
    if (ok) {
      setUpdTitle('');
      setUpdBody('');
    }
  };

  return (
    <aside
      aria-label="Community chat and creator updates"
      className="fixed top-[4.4rem] right-3 sm:right-6 z-50 flex w-[calc(100vw-1.5rem)] sm:w-[410px] max-h-[80vh] flex-col overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--surface)] shadow-2xl"
    >
      {/* Top two-tab header */}
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--bg-subtle)]/70 px-3 py-2.5">
        <div className="flex items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-0.5">
          <button
            type="button"
            onClick={() => onSelectTab('general')}
            className={`rounded-lg px-3 py-1 text-xs font-semibold transition-colors ${
              tab === 'general'
                ? 'bg-[var(--ink)] text-[var(--bg)] shadow-xs'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            General
          </button>
          <button
            type="button"
            onClick={() => onSelectTab('updates')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1 text-xs font-semibold transition-colors ${
              tab === 'updates'
                ? 'bg-[var(--ink)] text-[var(--bg)] shadow-xs'
                : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
            }`}
          >
            <span>Updates</span>
            {hasUnreadUpdates && tab !== 'updates' && (
              <span className="h-1.5 w-1.5 rounded-full bg-rose-500" />
            )}
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close panel"
          className="rounded-lg p-1.5 text-[var(--ink-muted)] hover:bg-[var(--surface-hover)] hover:text-[var(--ink)] transition-colors"
        >
          <IconX className="w-4 h-4" />
        </button>
      </div>

      {tab === 'general' ? (
        <>
          {/* Live chat messages */}
          <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3 min-h-[240px]">
            {commentsState.loading ? (
              <div className="space-y-2.5">
                {[0, 1, 2].map((i) => (
                  <div
                    key={i}
                    className="h-14 animate-pulse rounded-xl bg-[var(--bg-subtle)]"
                  />
                ))}
              </div>
            ) : chronologicalComments.length > 0 ? (
              chronologicalComments.map((c) => (
                <div key={c.id} className="group space-y-1">
                  {c.reply_to_author && (
                    <div className="flex items-center gap-1 pl-1 text-[11px] text-[var(--ink-subtle)]">
                      <IconReply className="w-3 h-3 shrink-0" />
                      <span className="font-semibold text-[var(--ink-muted)]">
                        {c.reply_to_author}
                      </span>
                      {c.reply_to_snippet && (
                        <span className="truncate max-w-[240px]">{c.reply_to_snippet}</span>
                      )}
                    </div>
                  )}

                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1 text-[13px] leading-snug">
                      <span className="mr-1.5 font-mono text-[10px] text-[var(--ink-subtle)]">
                        {formatClockTime(c.created_at)}
                      </span>
                      <span className="mr-1.5 font-semibold text-[var(--ink)]">
                        {c.author_name}
                      </span>
                      <span
                        className={`mr-1.5 inline-flex items-center rounded-full border px-1.5 py-0 text-[10px] font-semibold align-middle ${getFlairBadgeClass(
                          c.flair
                        )}`}
                      >
                        {c.flair}
                      </span>
                      {c.body && (
                        <span className="whitespace-pre-line break-words text-[var(--ink-muted)]">
                          {c.body}
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => setReplyTarget(c)}
                      title={`Reply to ${c.author_name}`}
                      aria-label={`Reply to ${c.author_name}`}
                      className="shrink-0 rounded p-1 text-[var(--ink-subtle)] opacity-70 sm:opacity-0 sm:group-hover:opacity-100 hover:bg-[var(--bg-subtle)] hover:text-[var(--accent)] transition-all"
                    >
                      <IconReply className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {c.gif_url && (
                    <div className="pl-1 pt-0.5">
                      <img
                        src={c.gif_url}
                        alt="Chat reaction GIF"
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="max-h-44 w-auto rounded-xl border border-[var(--border)] bg-[var(--bg-subtle)] object-contain"
                      />
                    </div>
                  )}
                </div>
              ))
            ) : (
              <div className="py-10 text-center text-xs text-[var(--ink-muted)]">
                No messages yet — say hi as {persona.flair}!
              </div>
            )}
            <div ref={feedBottomRef} />
          </div>

          {/* Composer footer */}
          <form
            onSubmit={handleSendChat}
            className="border-t border-[var(--border)] bg-[var(--bg-subtle)]/50 p-3 space-y-2"
          >
            {/* Active anonymous persona + reroll */}
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 min-w-0">
                <span className="truncate font-mono text-[11px] font-semibold text-[var(--ink)]">
                  {persona.author_name}
                </span>
                <span
                  className={`shrink-0 rounded-full border px-2 py-0 text-[10px] font-semibold ${getFlairBadgeClass(
                    persona.flair
                  )}`}
                >
                  {persona.flair}
                </span>
              </div>
              <button
                type="button"
                onClick={onRerollPersona}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-0.5 text-[10px] font-semibold text-[var(--ink-muted)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors"
              >
                <IconRefresh className="w-3 h-3" />
                <span>Reroll</span>
              </button>
            </div>

            {replyTarget && (
              <div className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-[11px] text-[var(--ink-muted)]">
                <span className="truncate">
                  Replying to <strong className="text-[var(--ink)]">{replyTarget.author_name}</strong>
                </span>
                <button
                  type="button"
                  onClick={() => setReplyTarget(null)}
                  aria-label="Cancel reply"
                  className="text-[var(--ink-subtle)] hover:text-[var(--ink)]"
                >
                  <IconX className="w-3 h-3" />
                </button>
              </div>
            )}

            {gifUrl && (
              <div className="relative inline-block">
                <img
                  src={gifUrl}
                  alt="Selected GIF preview"
                  referrerPolicy="no-referrer"
                  className="h-20 w-auto rounded-lg border border-[var(--border)] object-contain"
                />
                <button
                  type="button"
                  onClick={() => setGifUrl(null)}
                  aria-label="Remove attached GIF"
                  className="absolute -top-1.5 -right-1.5 rounded-full bg-[var(--ink)] p-0.5 text-[var(--bg)] shadow"
                >
                  <IconX className="w-3 h-3" />
                </button>
              </div>
            )}

            {gifPickerOpen && (
              <GifPickerTray
                selectedGif={gifUrl}
                onSelectGif={setGifUrl}
                onClose={() => setGifPickerOpen(false)}
              />
            )}

            {commentsState.error && (
              <p className="text-[11px] text-rose-500">{commentsState.error.message}</p>
            )}

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setGifPickerOpen((v) => !v)}
                aria-label="Attach GIF"
                title="Add GIF"
                className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                  gifPickerOpen || gifUrl
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'border-[var(--border)] bg-[var(--bg)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                }`}
              >
                <IconGif className="w-4 h-4" />
              </button>

              <input
                type="text"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                maxLength={400}
                placeholder={`Chat as ${persona.author_name}…`}
                aria-label="Send a message"
                className="min-w-0 flex-1 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--ink)] placeholder:text-[var(--ink-subtle)] focus:border-[var(--accent)] focus:outline-none"
              />

              <button
                type="submit"
                disabled={!canSendComment}
                aria-label="Send comment"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[var(--accent)] text-white hover:opacity-95 disabled:opacity-40 disabled:cursor-not-allowed transition-opacity"
              >
                <IconSend className="w-3.5 h-3.5" />
              </button>
            </div>
          </form>
        </>
      ) : (
        <>
          {/* Creator Updates / Changelog Tab */}
          <div className="flex-1 overflow-y-auto px-3.5 py-3 space-y-3 min-h-[240px]">
            <p className="text-[11px] text-[var(--ink-subtle)]">
              Notes from the creator on changes shipped from your feedback.
            </p>

            {updatesState.loading ? (
              <div className="space-y-2.5">
                {[0, 1].map((i) => (
                  <div
                    key={i}
                    className="h-20 animate-pulse rounded-xl bg-[var(--bg-subtle)]"
                  />
                ))}
              </div>
            ) : updatesState.updates.length > 0 ? (
              updatesState.updates.map((upd) => (
                <article
                  key={upd.id}
                  className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                        UPDATE_TAG_STYLES[upd.tag] ?? UPDATE_TAG_STYLES.Note
                      }`}
                    >
                      {upd.tag}
                    </span>
                    <div className="flex items-center gap-2">
                      <time
                        dateTime={upd.created_at}
                        className="text-[10px] text-[var(--ink-subtle)]"
                      >
                        {formatCommentTime(upd.created_at)}
                      </time>
                      {adminOpen && adminKey.trim() && (
                        <button
                          type="button"
                          onClick={() => updatesState.removeUpdate(upd.id, adminKey.trim())}
                          aria-label="Delete update"
                          className="text-[var(--ink-subtle)] hover:text-rose-500"
                        >
                          <IconTrash className="w-3 h-3" />
                        </button>
                      )}
                    </div>
                  </div>
                  <h3 className="text-xs font-bold text-[var(--ink)]">{upd.title}</h3>
                  <p className="whitespace-pre-line text-xs leading-relaxed text-[var(--ink-muted)]">
                    {upd.body}
                  </p>
                </article>
              ))
            ) : (
              <div className="rounded-xl border border-dashed border-[var(--border)] px-4 py-8 text-center text-xs text-[var(--ink-muted)]">
                No update notes yet — drop suggestions in General!
              </div>
            )}
          </div>

          {/* Discreet Creator Admin Footer */}
          <div className="border-t border-[var(--border)] bg-[var(--bg-subtle)]/50 px-3 py-2.5">
            <div className="flex items-center justify-between">
              <button
                type="button"
                onClick={() => setAdminOpen((v) => !v)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--ink-subtle)] hover:text-[var(--ink)] transition-colors"
              >
                <IconLock className="w-3 h-3" />
                <span>{adminOpen ? 'Hide creator composer' : 'Creator post'}</span>
              </button>
              <button
                type="button"
                onClick={updatesState.reload}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[var(--ink-subtle)] hover:text-[var(--accent)]"
              >
                <IconRefresh className="w-3 h-3" />
                <span>Refresh</span>
              </button>
            </div>

            {adminOpen && (
              <form onSubmit={handlePublishUpdate} className="mt-2.5 space-y-2">
                <div className="flex gap-1.5">
                  <select
                    value={updTag}
                    onChange={(e) => setUpdTag(e.target.value as UpdateTag)}
                    aria-label="Update tag"
                    className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-xs text-[var(--ink)]"
                  >
                    <option value="Added">Added</option>
                    <option value="Improved">Improved</option>
                    <option value="Fixed">Fixed</option>
                    <option value="Catalog">Catalog</option>
                    <option value="Note">Note</option>
                  </select>
                  <input
                    type="password"
                    value={adminKey}
                    onChange={(e) => setAdminKey(e.target.value)}
                    placeholder="Creator ADMIN_KEY"
                    aria-label="Creator admin key"
                    className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1 text-xs text-[var(--ink)] placeholder:text-[var(--ink-subtle)] focus:border-[var(--accent)] focus:outline-none"
                  />
                </div>
                <input
                  type="text"
                  value={updTitle}
                  onChange={(e) => setUpdTitle(e.target.value)}
                  maxLength={90}
                  placeholder="Short headline (e.g. Fixed manhwa tag weights)"
                  className="w-full rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--ink)] placeholder:text-[var(--ink-subtle)] focus:border-[var(--accent)] focus:outline-none"
                />
                <textarea
                  value={updBody}
                  onChange={(e) => setUpdBody(e.target.value)}
                  rows={2}
                  maxLength={600}
                  placeholder="What changed based on feedback…"
                  className="w-full resize-none rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 py-1.5 text-xs text-[var(--ink)] placeholder:text-[var(--ink-subtle)] focus:border-[var(--accent)] focus:outline-none"
                />
                {updatesState.error && (
                  <p className="text-[11px] text-rose-500">{updatesState.error.message}</p>
                )}
                <button
                  type="submit"
                  disabled={
                    !adminKey.trim() ||
                    updTitle.trim().length < 2 ||
                    updBody.trim().length < 4 ||
                    updatesState.submitting
                  }
                  className="w-full rounded-lg bg-[var(--accent)] py-1.5 text-xs font-semibold text-white hover:opacity-95 disabled:opacity-40"
                >
                  {updatesState.submitting ? 'Publishing…' : 'Publish update'}
                </button>
              </form>
            )}
          </div>
        </>
      )}
    </aside>
  );
};

interface CommunityPageProps extends LoungeNavProps {
  onNavigate: (target: AppPage) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  persona: CommunityPersona;
  onRerollPersona: () => void;
  commentsState: ReturnType<typeof useCommunityComments>;
}

const CommunityPage: React.FC<CommunityPageProps> = ({
  onNavigate,
  theme,
  onToggleTheme,
  loungeOpen,
  loungeTab,
  hasUnreadUpdates,
  onToggleLounge,
  persona,
  onRerollPersona,
  commentsState,
}) => {
  const [draft, setDraft] = useState('');
  const [gifUrl, setGifUrl] = useState<string | null>(null);
  const [gifPickerOpen, setGifPickerOpen] = useState(false);
  const [justPosted, setJustPosted] = useState(false);
  const { comments, loading, submitting, error, reload, postComment } = commentsState;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const body = draft.trim();
    if ((body.length < 2 && !gifUrl) || submitting) return;
    const ok = await postComment({
      author_name: persona.author_name,
      flair: persona.flair,
      body,
      gif_url: gifUrl,
    });
    if (ok) {
      setDraft('');
      setGifUrl(null);
      setGifPickerOpen(false);
      setJustPosted(true);
      window.setTimeout(() => setJustPosted(false), 2600);
    }
  };

  const canPost = (draft.trim().length >= 2 || Boolean(gifUrl)) && !submitting;

  return (
    <>
      <header className="relative overflow-hidden border-b border-[var(--border)] bg-[var(--bg-subtle)]/50">
        <JustWatchHeroBackdrop isDark={theme === 'dark'} />
        <TopNav
          page="community"
          onNavigate={onNavigate}
          theme={theme}
          onToggleTheme={onToggleTheme}
          loungeOpen={loungeOpen}
          loungeTab={loungeTab}
          hasUnreadUpdates={hasUnreadUpdates}
          onToggleLounge={onToggleLounge}
        />

        <div className="relative z-10 mx-auto max-w-4xl px-4 sm:px-6 pt-2 pb-10 sm:pb-12">
          <NavAnchor
            href="/"
            onNavigate={() => onNavigate('home')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-muted)] hover:text-[var(--accent)] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded"
          >
            <IconArrowLeft className="w-3.5 h-3.5" />
            <span>Back to Recommender</span>
          </NavAnchor>

          <h1 className="mt-4 text-3xl sm:text-4xl font-extrabold tracking-tight text-[var(--ink)]">
            Community Wall
          </h1>
          <p className="mt-2.5 text-sm sm:text-base text-[var(--ink-muted)] max-w-2xl">
            Share hidden gems, trope requests, or feedback on Koma. No accounts or logins—everyone gets an anonymous reader alias and flair.
          </p>
        </div>
      </header>

      <main className="flex-1 mx-auto w-full max-w-4xl px-4 sm:px-6 py-8 sm:py-10 space-y-8">
        {/* Persona & Comment Composer */}
        <section
          aria-label="Write a community comment"
          className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--border)]">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-[var(--ink-subtle)]">
                Posting as
              </span>
              <span className="font-mono text-xs sm:text-sm font-semibold text-[var(--ink)]">
                {persona.author_name}
              </span>
              <span
                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${getFlairBadgeClass(
                  persona.flair
                )}`}
              >
                {persona.flair}
              </span>
            </div>

            <button
              type="button"
              onClick={onRerollPersona}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
            >
              <IconRefresh className="w-3.5 h-3.5" />
              <span>Reroll flair</span>
            </button>
          </div>

          <form onSubmit={handleSubmit} className="mt-4 space-y-3">
            <textarea
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              rows={3}
              maxLength={400}
              placeholder="Drop a favorite hidden gem, a search prompt that worked well, or a suggestion for Koma…"
              aria-label="Community comment"
              className="w-full resize-y rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-sm text-[var(--ink)] placeholder:text-[var(--ink-subtle)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/25"
            />

            {gifUrl && (
              <div className="relative inline-block">
                <img
                  src={gifUrl}
                  alt="Selected GIF preview"
                  referrerPolicy="no-referrer"
                  className="h-24 w-auto rounded-xl border border-[var(--border)] object-contain"
                />
                <button
                  type="button"
                  onClick={() => setGifUrl(null)}
                  aria-label="Remove attached GIF"
                  className="absolute -top-2 -right-2 rounded-full bg-[var(--ink)] p-1 text-[var(--bg)] shadow"
                >
                  <IconX className="w-3 h-3" />
                </button>
              </div>
            )}

            {gifPickerOpen && (
              <GifPickerTray
                selectedGif={gifUrl}
                onSelectGif={setGifUrl}
                onClose={() => setGifPickerOpen(false)}
              />
            )}

            {error && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-700 dark:text-rose-200"
              >
                <IconAlert className="w-4 h-4 shrink-0" />
                <span>{error.message}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setGifPickerOpen((v) => !v)}
                  className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-xs font-semibold transition-colors ${
                    gifPickerOpen || gifUrl
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--border)] bg-[var(--bg)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <IconGif className="w-4 h-4" />
                  <span>GIF</span>
                </button>
                <p className="text-[11px] text-[var(--ink-subtle)]">
                  Zero login · {draft.length}/400
                </p>
              </div>

              <div className="flex items-center gap-3">
                {justPosted && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                    <IconCheck className="w-3.5 h-3.5" />
                    Posted!
                  </span>
                )}
                <button
                  type="submit"
                  disabled={!canPost}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-95 disabled:opacity-45 disabled:cursor-not-allowed transition-opacity focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                >
                  <IconSend className="w-3.5 h-3.5" />
                  <span>{submitting ? 'Posting…' : 'Post comment'}</span>
                </button>
              </div>
            </div>
          </form>
        </section>

        {/* Public Comment Feed */}
        <section aria-label="Recent community comments" className="space-y-4">
          <div className="flex items-center justify-between gap-3">
            <h2 className="inline-flex items-center gap-2 text-sm font-bold uppercase tracking-wider text-[var(--ink-subtle)]">
              <IconMessage className="w-4 h-4 text-[var(--accent)]" />
              <span>Recent comments ({comments.length})</span>
            </h2>
            <button
              type="button"
              onClick={reload}
              disabled={loading}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-muted)] hover:text-[var(--accent)] disabled:opacity-50 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded"
            >
              <IconRefresh className="w-3.5 h-3.5" />
              <span>Refresh</span>
            </button>
          </div>

          {loading ? (
            <div className="space-y-3">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="h-24 animate-pulse rounded-2xl border border-[var(--border)] bg-[var(--surface)]"
                />
              ))}
            </div>
          ) : comments.length > 0 ? (
            <div className="space-y-3">
              {comments.map((comment) => (
                <article
                  key={comment.id}
                  className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-5 py-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-xs sm:text-sm font-semibold text-[var(--ink)]">
                        {comment.author_name}
                      </span>
                      <span
                        className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${getFlairBadgeClass(
                          comment.flair
                        )}`}
                      >
                        {comment.flair}
                      </span>
                    </div>
                    <time
                      dateTime={comment.created_at}
                      className="text-[11px] text-[var(--ink-subtle)]"
                    >
                      {formatCommentTime(comment.created_at)}
                    </time>
                  </div>
                  {comment.reply_to_author && (
                    <div className="mb-1.5 flex items-center gap-1 text-xs text-[var(--ink-subtle)]">
                      <IconReply className="w-3.5 h-3.5 shrink-0" />
                      <span>Replying to</span>
                      <span className="font-semibold text-[var(--ink-muted)]">
                        {comment.reply_to_author}
                      </span>
                      {comment.reply_to_snippet && (
                        <span className="truncate max-w-sm">{comment.reply_to_snippet}</span>
                      )}
                    </div>
                  )}
                  {comment.body && (
                    <p className="mt-2.5 whitespace-pre-line text-sm leading-relaxed text-[var(--ink-muted)]">
                      {comment.body}
                    </p>
                  )}
                  {comment.gif_url && (
                    <div className="mt-3">
                      <img
                        src={comment.gif_url}
                        alt="Community GIF"
                        loading="lazy"
                        referrerPolicy="no-referrer"
                        className="max-h-60 w-auto rounded-xl border border-[var(--border)] object-contain"
                      />
                    </div>
                  )}
                </article>
              ))}
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-12 text-center">
              <p className="text-base font-semibold text-[var(--ink)]">
                No comments yet
              </p>
              <p className="mt-1.5 text-sm text-[var(--ink-muted)]">
                Be the first {persona.flair} to leave a note or recommendation!
              </p>
            </div>
          )}
        </section>
      </main>
    </>
  );
};

// ============================================================================
// 12E. DEDICATED PAGE: FEEDBACK & FEATURE REQUESTS BOARD (/requests)
// ============================================================================

const REQUEST_STATUS_STYLES: Record<string, string> = {
  Open: 'border-slate-500/35 bg-slate-500/10 text-slate-700 dark:text-slate-300',
  Planned: 'border-indigo-500/35 bg-indigo-500/15 text-indigo-700 dark:text-indigo-300',
  'In Progress': 'border-amber-500/35 bg-amber-500/15 text-amber-700 dark:text-amber-300',
  Shipped: 'border-emerald-500/35 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300',
};

const REQUEST_CATEGORY_STYLES: Record<string, string> = {
  Feature: 'border-violet-500/35 bg-violet-500/12 text-violet-700 dark:text-violet-300',
  Bug: 'border-rose-500/35 bg-rose-500/12 text-rose-700 dark:text-rose-300',
  'Rec Quality': 'border-cyan-500/35 bg-cyan-500/12 text-cyan-700 dark:text-cyan-300',
};

interface RequestsPageProps extends LoungeNavProps {
  onNavigate: (target: AppPage) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  persona: CommunityPersona;
  onRerollPersona: () => void;
  requestsState: ReturnType<typeof useFeatureRequests>;
  lastQueryText: string;
  lastIntentId: string | null;
}

const RequestsPage: React.FC<RequestsPageProps> = ({
  onNavigate,
  theme,
  onToggleTheme,
  loungeOpen,
  loungeTab,
  hasUnreadUpdates,
  onToggleLounge,
  persona,
  onRerollPersona,
  requestsState,
  lastQueryText,
  lastIntentId,
}) => {
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<RequestCategory>('Feature');
  const [description, setDescription] = useState('');
  const [attachContext, setAttachContext] = useState(true);
  const [justSubmitted, setJustSubmitted] = useState(false);

  const [categoryFilter, setCategoryFilter] = useState<'All' | RequestCategory>('All');
  const [statusFilter, setStatusFilter] = useState<'All' | RequestStatus>('All');

  const [adminOpen, setAdminOpen] = useState(false);
  const [adminKey, setAdminKey] = useState('');

  const {
    requests,
    votedIds,
    sort,
    setSort,
    loading,
    submitting,
    votingIds,
    error,
    reload,
    submitRequest,
    toggleVote,
    updateStatus,
    removeRequest,
  } = requestsState;

  const hasContext = Boolean(lastQueryText.trim() || lastIntentId);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (title.trim().length < 3 || submitting) return;
    const includeCtx = hasContext && attachContext && category !== 'Feature';
    const ok = await submitRequest({
      title: title.trim(),
      category,
      description: description.trim(),
      author_name: persona.author_name,
      flair: persona.flair,
      context_prompt: includeCtx && lastQueryText.trim() ? lastQueryText.trim().slice(0, 200) : null,
      context_intent_id: includeCtx ? lastIntentId : null,
    });
    if (ok) {
      setTitle('');
      setDescription('');
      setJustSubmitted(true);
      window.setTimeout(() => setJustSubmitted(false), 2600);
    }
  };

  const visibleRequests = requests.filter((item) => {
    if (categoryFilter !== 'All' && item.category !== categoryFilter) return false;
    if (statusFilter !== 'All' && item.status !== statusFilter) return false;
    return true;
  });

  return (
    <>
      <header className="relative overflow-hidden border-b border-[var(--border)] bg-[var(--bg-subtle)]/70 pb-10 sm:pb-12">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              theme === 'dark'
                ? 'radial-gradient(ellipse 65% 80% at 50% 0%, rgba(99, 102, 241, 0.16) 0%, rgba(10, 11, 15, 0) 75%)'
                : 'radial-gradient(ellipse 65% 80% at 50% 0%, rgba(79, 70, 229, 0.1) 0%, rgba(248, 247, 244, 0) 75%)',
          }}
        />
        <TopNav
          page="requests"
          onNavigate={onNavigate}
          theme={theme}
          onToggleTheme={onToggleTheme}
          loungeOpen={loungeOpen}
          loungeTab={loungeTab}
          hasUnreadUpdates={hasUnreadUpdates}
          onToggleLounge={onToggleLounge}
        />

        <div className="relative z-10 mx-auto w-full max-w-4xl px-4 sm:px-6 pt-2 sm:pt-4">
          <NavAnchor
            href="/"
            onNavigate={() => onNavigate('home')}
            className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent)] hover:opacity-85 transition-opacity focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded"
          >
            <IconArrowLeft className="w-3.5 h-3.5" />
            <span>Back to recommender</span>
          </NavAnchor>

          <p className="mt-4 font-mono text-[11px] font-semibold uppercase tracking-widest text-[var(--accent)]">
            Roadmap &amp; Feedback
          </p>
          <h1 className="mt-1.5 text-3xl sm:text-4xl font-extrabold tracking-tight text-[var(--ink)]">
            Feature Requests &amp; Bug Reports
          </h1>
          <p className="mt-2.5 text-sm sm:text-base text-[var(--ink-muted)] max-w-2xl">
            Upvote ideas you want next or report blind spots in recommendations. Top-voted items move to Planned and Shipped.
          </p>
        </div>
      </header>

      <main className="mx-auto w-full max-w-4xl flex-1 px-4 sm:px-6 py-8 sm:py-10 space-y-8">
        {/* Submission Card */}
        <section
          aria-label="Submit feedback or feature request"
          className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6 shadow-sm"
        >
          <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[var(--border)]">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-medium text-[var(--ink-subtle)]">Submitting as</span>
              <span className="font-mono text-xs sm:text-sm font-semibold text-[var(--ink)]">
                {persona.author_name}
              </span>
              <span
                className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${getFlairBadgeClass(
                  persona.flair
                )}`}
              >
                {persona.flair}
              </span>
            </div>
            <button
              type="button"
              onClick={onRerollPersona}
              className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--bg-subtle)] px-3 py-1.5 text-xs font-semibold text-[var(--ink)] hover:border-[var(--accent)] hover:text-[var(--accent)] transition-colors"
            >
              <IconRefresh className="w-3.5 h-3.5" />
              <span>Reroll flair</span>
            </button>
          </div>

          <form onSubmit={handleSubmit} className="mt-4 space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-[1fr_160px] gap-2.5">
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                maxLength={90}
                placeholder="Short title (e.g. Add a 'no harem' quick toggle)"
                aria-label="Request title"
                className="w-full rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-sm text-[var(--ink)] placeholder:text-[var(--ink-subtle)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/25"
              />
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as RequestCategory)}
                aria-label="Request category"
                className="rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-xs sm:text-sm font-semibold text-[var(--ink)] focus:border-[var(--accent)] focus:outline-none"
              >
                <option value="Feature">Feature</option>
                <option value="Bug">Bug</option>
                <option value="Rec Quality">Rec Quality</option>
              </select>
            </div>

            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={2}
              maxLength={500}
              placeholder="Optional details (no links please — describe what happened or what you'd like to see)…"
              aria-label="Request details"
              className="w-full resize-y rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3.5 py-2.5 text-sm text-[var(--ink)] placeholder:text-[var(--ink-subtle)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/25"
            />

            {hasContext && category !== 'Feature' && (
              <label className="flex items-start gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg-subtle)]/60 px-3 py-2 text-xs text-[var(--ink-muted)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={attachContext}
                  onChange={(e) => setAttachContext(e.target.checked)}
                  className="mt-0.5 rounded border-[var(--border)] text-[var(--accent)] focus:ring-[var(--accent)]"
                />
                <span>
                  Attach my last search prompt so this issue is reproducible
                  {lastQueryText.trim() ? (
                    <span className="ml-1 font-mono text-[11px] text-[var(--ink)]">
                      (&ldquo;{lastQueryText.trim().slice(0, 60)}
                      {lastQueryText.trim().length > 60 ? '…' : ''}&rdquo;)
                    </span>
                  ) : null}
                </span>
              </label>
            )}

            {error && (
              <div
                role="alert"
                className="flex items-center gap-2 rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-2 text-xs text-rose-700 dark:text-rose-200"
              >
                <IconAlert className="w-4 h-4 shrink-0" />
                <span>{error.message}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-[11px] text-[var(--ink-subtle)]">
                Zero login required · {description.length}/500
              </p>

              <div className="flex items-center gap-3">
                {justSubmitted && (
                  <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                    <IconCheck className="w-3.5 h-3.5" />
                    Submitted!
                  </span>
                )}
                <button
                  type="submit"
                  disabled={title.trim().length < 3 || submitting}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white shadow-sm hover:opacity-95 disabled:opacity-45 disabled:cursor-not-allowed transition-opacity"
                >
                  <IconSend className="w-3.5 h-3.5" />
                  <span>{submitting ? 'Submitting…' : 'Submit request'}</span>
                </button>
              </div>
            </div>
          </form>
        </section>

        {/* Filter & Sort Controls */}
        <section aria-label="Filter and sort requests" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {(['All', 'Feature', 'Bug', 'Rec Quality'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold transition-colors ${
                    categoryFilter === cat
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2">
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'All' | RequestStatus)}
                aria-label="Filter by status"
                className="rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1.5 text-xs font-semibold text-[var(--ink)]"
              >
                <option value="All">All statuses</option>
                <option value="Open">Open</option>
                <option value="Planned">Planned</option>
                <option value="In Progress">In Progress</option>
                <option value="Shipped">Shipped</option>
              </select>

              <div className="flex items-center gap-0.5 rounded-xl border border-[var(--border)] bg-[var(--surface)] p-0.5">
                {(['top', 'new'] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setSort(mode)}
                    className={`rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors ${
                      sort === mode
                        ? 'bg-[var(--accent)] text-white'
                        : 'text-[var(--ink-muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {mode === 'top' ? 'Top' : 'New'}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={reload}
                disabled={loading}
                aria-label="Refresh requests"
                className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface)] text-[var(--ink-muted)] hover:text-[var(--accent)] disabled:opacity-50"
              >
                <IconRefresh className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Ranked Requests List */}
          {loading ? (
            <div className="space-y-3">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="h-24 animate-pulse rounded-2xl border border-[var(--border)] bg-[var(--surface)]"
                />
              ))}
            </div>
          ) : visibleRequests.length > 0 ? (
            <div className="space-y-3">
              {visibleRequests.map((item) => {
                const hasVoted = Boolean(item.voted || votedIds.has(item.id));
                const isVoting = Boolean(votingIds[item.id]);
                return (
                  <article
                    key={item.id}
                    className="flex items-start gap-4 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-4 sm:p-5"
                  >
                    {/* Left Upvote Button (Product Hunt / Reddit style) */}
                    <button
                      type="button"
                      onClick={() => toggleVote(item.id)}
                      disabled={isVoting}
                      aria-pressed={hasVoted}
                      aria-label={`Upvote ${item.title}`}
                      className={`flex min-w-[54px] flex-col items-center justify-center rounded-xl border px-2.5 py-2 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                        hasVoted
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'border-[var(--border)] bg-[var(--bg-subtle)]/70 text-[var(--ink-muted)] hover:border-[var(--accent)] hover:text-[var(--ink)]'
                      }`}
                    >
                      <span className="text-xs leading-none">▲</span>
                      <span className="mt-1 font-mono text-xs font-bold tabular-nums">
                        {item.upvotes_count}
                      </span>
                    </button>

                    {/* Content */}
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                              REQUEST_CATEGORY_STYLES[item.category] ??
                              REQUEST_CATEGORY_STYLES.Feature
                            }`}
                          >
                            {item.category}
                          </span>
                          <span
                            className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                              REQUEST_STATUS_STYLES[item.status] ??
                              REQUEST_STATUS_STYLES.Open
                            }`}
                          >
                            {item.status}
                          </span>
                        </div>

                        <div className="flex items-center gap-2">
                          <time
                            dateTime={item.created_at}
                            className="text-[11px] text-[var(--ink-subtle)]"
                          >
                            {formatCommentTime(item.created_at)}
                          </time>
                          {adminOpen && adminKey.trim() && (
                            <>
                              <select
                                value={item.status}
                                onChange={(e) =>
                                  updateStatus(
                                    item.id,
                                    e.target.value as RequestStatus,
                                    adminKey.trim()
                                  )
                                }
                                aria-label={`Change status for ${item.title}`}
                                className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--ink)]"
                              >
                                <option value="Open">Open</option>
                                <option value="Planned">Planned</option>
                                <option value="In Progress">In Progress</option>
                                <option value="Shipped">Shipped</option>
                              </select>
                              <button
                                type="button"
                                onClick={() => removeRequest(item.id, adminKey.trim())}
                                aria-label={`Delete ${item.title}`}
                                className="rounded p-1 text-[var(--ink-subtle)] hover:text-rose-500"
                              >
                                <IconTrash className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>

                      <h2 className="text-sm sm:text-base font-bold text-[var(--ink)]">
                        {item.title}
                      </h2>

                      {item.description && (
                        <p className="whitespace-pre-line text-xs sm:text-sm leading-relaxed text-[var(--ink-muted)]">
                          {item.description}
                        </p>
                      )}

                      {item.context_prompt && (
                        <p className="inline-block rounded-lg border border-[var(--border)] bg-[var(--bg-subtle)] px-2.5 py-1 font-mono text-[11px] text-[var(--ink-muted)]">
                          Query: &ldquo;{item.context_prompt}&rdquo;
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-0.5 text-[11px] text-[var(--ink-subtle)]">
                        <span className="font-mono font-semibold text-[var(--ink-muted)]">
                          {item.author_name}
                        </span>
                        <span
                          className={`inline-flex items-center rounded-full border px-2 py-0 text-[10px] font-semibold ${getFlairBadgeClass(
                            item.flair
                          )}`}
                        >
                          {item.flair}
                        </span>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--surface)] px-6 py-12 text-center">
              <p className="text-base font-semibold text-[var(--ink)]">No requests match this filter</p>
              <p className="mt-1.5 text-sm text-[var(--ink-muted)]">
                Submit a feature idea or switch filters to browse all feedback.
              </p>
            </div>
          )}

          {/* Discreet Creator Admin Toggle */}
          <div className="pt-2 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={() => setAdminOpen((v) => !v)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ink-subtle)] hover:text-[var(--ink)] transition-colors"
            >
              <IconLock className="w-3.5 h-3.5" />
              <span>{adminOpen ? 'Hide creator controls' : 'Creator status controls'}</span>
            </button>

            {adminOpen && (
              <input
                type="password"
                value={adminKey}
                onChange={(e) => setAdminKey(e.target.value)}
                placeholder="Enter creator ADMIN_KEY to update statuses"
                aria-label="Creator admin key"
                className="w-full sm:w-72 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-3 py-1.5 text-xs text-[var(--ink)] placeholder:text-[var(--ink-subtle)] focus:border-[var(--accent)] focus:outline-none"
              />
            )}
          </div>
        </section>
      </main>
    </>
  );
};

// ============================================================================
// 12G. COMPONENT: SHARED SNAPSHOT PAGE (/s/<id>)
// ============================================================================

interface SnapshotPageProps {
  snapshotId: string;
  onNavigate: (target: AppPage) => void;
  onTryPrompt: (prompt: string) => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  loungeOpen: boolean;
  loungeTab: LoungeTab;
  hasUnreadUpdates: boolean;
  onToggleLounge: (tab: LoungeTab) => void;
}

const formatSnapshotDate = (iso: string): string => {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
};

const filtersEqual = (a: Filters, b: Filters): boolean =>
  a.type === b.type &&
  a.format === b.format &&
  a.readable_only === b.readable_only &&
  Boolean(a.completed_only) === Boolean(b.completed_only) &&
  a.include_suggestive === b.include_suggestive &&
  a.include_mature === b.include_mature;

const SnapshotPage: React.FC<SnapshotPageProps> = ({
  snapshotId,
  onNavigate,
  onTryPrompt,
  theme,
  onToggleTheme,
  loungeOpen,
  loungeTab,
  hasUnreadUpdates,
  onToggleLounge,
}) => {
  const [snapshot, setSnapshot] = useState<ShareSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  const [activeFilters, setActiveFilters] = useState<Filters>(DEFAULT_FILTERS);
  const [liveResult, setLiveResult] = useState<ShareExploreResponse | null>(null);
  const [exploring, setExploring] = useState(false);
  const [exploreError, setExploreError] = useState<ApiClientError | null>(null);
  const [ageModalOpen, setAgeModalOpen] = useState(false);
  const exploreAbortRef = useRef<AbortController | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    exploreAbortRef.current?.abort();
    setLoading(true);
    setError(null);
    setSnapshot(null);
    setLiveResult(null);
    setExploreError(null);
    setExploring(false);

    apiGetSnapshot(snapshotId, controller.signal)
      .then((data) => {
        setSnapshot(data);
        setActiveFilters(data.filters);
        setLoading(false);
      })
      .catch((err) => {
        if (controller.signal.aborted) return;
        const msg =
          err instanceof ApiClientError && err.status === 404
            ? 'This snapshot could not be found or has expired.'
            : err instanceof ApiClientError
            ? err.message
            : 'Could not load this shared snapshot.';
        setError(msg);
        setLoading(false);
      });

    return () => {
      controller.abort();
      exploreAbortRef.current?.abort();
    };
  }, [snapshotId]);

  const applySnapshotFilter = useCallback(
    (patch: Partial<Filters>) => {
      if (!snapshot || !snapshot.can_explore) return;
      const nextFilters: Filters = { ...activeFilters, ...patch };
      setActiveFilters(nextFilters);
      exploreAbortRef.current?.abort();
      setExploreError(null);

      if (filtersEqual(nextFilters, snapshot.filters)) {
        setLiveResult(null);
        setExploring(false);
        return;
      }

      const controller = new AbortController();
      exploreAbortRef.current = controller;
      setExploring(true);

      apiExploreSnapshot(snapshot.id, { filters: nextFilters }, controller.signal)
        .then((res) => {
          if (controller.signal.aborted) return;
          setLiveResult(res);
          setExploring(false);
        })
        .catch((err) => {
          if (controller.signal.aborted) return;
          setExploring(false);
          setExploreError(
            err instanceof ApiClientError
              ? err
              : new ApiClientError('Failed to update filters.', 0, 'UNKNOWN', 'server')
          );
        });
    },
    [snapshot, activeFilters]
  );

  const handleResetToShared = useCallback(() => {
    if (!snapshot) return;
    exploreAbortRef.current?.abort();
    setActiveFilters(snapshot.filters);
    setLiveResult(null);
    setExploreError(null);
    setExploring(false);
  }, [snapshot]);

  const handleToggleMature = useCallback(
    (nextVal: boolean) => {
      if (!nextVal) {
        applySnapshotFilter({ include_mature: false });
        return;
      }
      let confirmed = false;
      try {
        confirmed = window.localStorage.getItem(AGE_STORAGE_KEY) === 'true';
      } catch {
        confirmed = false;
      }
      if (confirmed) {
        applySnapshotFilter({ include_mature: true });
      } else {
        setAgeModalOpen(true);
      }
    },
    [applySnapshotFilter]
  );

  const handleConfirmAge = useCallback(() => {
    try {
      window.localStorage.setItem(AGE_STORAGE_KEY, 'true');
    } catch {
      // Ignore storage errors
    }
    setAgeModalOpen(false);
    applySnapshotFilter({ include_mature: true });
  }, [applySnapshotFilter]);

  const handleCopyLink = useCallback(async () => {
    const url = `${window.location.origin}/s/${snapshotId}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }, [snapshotId]);

  const isViewingShared = !snapshot || filtersEqual(activeFilters, snapshot.filters);
  const displayIntent = liveResult?.intent ?? snapshot?.intent;
  const displayResults = liveResult?.results ?? snapshot?.results ?? [];
  const displayTotal = liveResult?.total ?? snapshot?.total ?? 0;
  const displayDegraded = liveResult?.degraded ?? snapshot?.degraded ?? false;
  const displayNotFound = liveResult?.not_found_titles ?? snapshot?.not_found_titles ?? [];
  const displaySkipped = liveResult?.skipped_titles ?? snapshot?.skipped_titles ?? [];

  const filterBadges: string[] = [];
  if (snapshot) {
    if (snapshot.filters.type !== 'all') {
      filterBadges.push(
        snapshot.filters.type.charAt(0).toUpperCase() + snapshot.filters.type.slice(1)
      );
    }
    if (snapshot.filters.format !== 'any') {
      filterBadges.push(snapshot.filters.format.replace('_', ' '));
    }
    if (snapshot.filters.readable_only) filterBadges.push('Official English');
    if (snapshot.filters.completed_only) filterBadges.push('Completed only');
    if (snapshot.filters.include_suggestive) filterBadges.push('Suggestive');
    if (snapshot.filters.include_mature) filterBadges.push('18+');
  }

  return (
    <>
      <TopNav
        page="snapshot"
        onNavigate={onNavigate}
        theme={theme}
        onToggleTheme={onToggleTheme}
        loungeOpen={loungeOpen}
        loungeTab={loungeTab}
        hasUnreadUpdates={hasUnreadUpdates}
        onToggleLounge={onToggleLounge}
      />

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 pb-12 pt-4 space-y-5">
        {loading ? (
          <div className="space-y-5">
            <div className="h-24 rounded-2xl border border-[var(--border)] bg-[var(--surface)] animate-pulse" />
            <SkeletonGrid />
          </div>
        ) : error || !snapshot || !displayIntent ? (
          <section className="mx-auto max-w-lg rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-6 py-10 text-center space-y-4">
            <h1 className="text-xl font-bold text-[var(--ink)]">Snapshot unavailable</h1>
            <p className="text-sm text-[var(--ink-muted)]">
              {error ?? 'This snapshot could not be found or has expired.'}
            </p>
            <button
              type="button"
              onClick={() => onNavigate('home')}
              className="inline-flex items-center justify-center rounded-xl bg-[var(--accent)] px-4 py-2 text-xs font-semibold text-white hover:opacity-95 transition-opacity"
            >
              Start a new search
            </button>
          </section>
        ) : (
          <>
            <section className="rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                <div className="space-y-2 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--accent)]">
                      <IconShare className="w-3 h-3" />
                      {isViewingShared ? 'Shared snapshot' : 'Live filter view'}
                    </span>
                    <span className="text-[11px] text-[var(--ink-subtle)]">
                      Saved {formatSnapshotDate(snapshot.created_at)}
                      {snapshot.expires_at
                        ? ` · expires ${formatSnapshotDate(snapshot.expires_at)}`
                        : ''}
                    </span>
                  </div>

                  {snapshot.prompt ? (
                    <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--ink)] break-words">
                      &ldquo;{snapshot.prompt}&rdquo;
                    </h1>
                  ) : (
                    <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--ink)]">
                      Curated recommendations
                    </h1>
                  )}

                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    {filterBadges.map((badge) => (
                      <span
                        key={badge}
                        className="rounded-md border border-[var(--border)] bg-[var(--bg-subtle)] px-2 py-0.5 text-[11px] font-medium text-[var(--ink-muted)]"
                      >
                        {badge}
                      </span>
                    ))}
                    {!isViewingShared && (
                      <button
                        type="button"
                        onClick={handleResetToShared}
                        className="rounded-md border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-semibold text-[var(--accent)] hover:opacity-90 transition-opacity"
                      >
                        Reset to shared view
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleCopyLink}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--bg-subtle)] px-3.5 py-2 text-xs font-semibold text-[var(--ink)] hover:border-[var(--accent)] transition-colors"
                  >
                    {copied ? (
                      <>
                        <IconCheck className="w-3.5 h-3.5 text-emerald-500" />
                        Copied
                      </>
                    ) : (
                      <>
                        <IconShare className="w-3.5 h-3.5" />
                        Copy link
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => onTryPrompt(snapshot.prompt)}
                    className="inline-flex items-center justify-center rounded-xl bg-[var(--accent)] px-3.5 py-2 text-xs font-semibold text-white hover:opacity-95 transition-opacity"
                  >
                    Try your own search
                  </button>
                </div>
              </div>
            </section>

            {snapshot.can_explore && (
              <FilterBar
                filters={activeFilters}
                onChangeFilter={applySnapshotFilter}
                onToggleMature={handleToggleMature}
                refiltering={exploring}
              />
            )}

            <NoticeBanners
              error={exploreError}
              onRetry={() => applySnapshotFilter({})}
              degraded={displayDegraded}
              notFoundTitles={displayNotFound}
              skippedTitles={displaySkipped}
            />

            <IntentChips
              intent={displayIntent}
              latency={{ llm: 0, db: liveResult?.latency_ms.db ?? 0 }}
              total={displayTotal}
              metaLabel={
                isViewingShared
                  ? `${displayTotal} ${displayTotal === 1 ? 'title' : 'titles'} · frozen snapshot`
                  : `${displayTotal} ${displayTotal === 1 ? 'title' : 'titles'} · live DB filter (${
                      liveResult?.latency_ms.db ?? 0
                    }ms)`
              }
            />

            {displayResults.length > 0 ? (
              <section
                aria-label="Shared recommended titles"
                className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-5 transition-opacity duration-200 ${
                  exploring ? 'opacity-60' : 'opacity-100'
                }`}
              >
                {displayResults.map((series) => (
                  <SeriesCard key={series.id} series={series} readOnly />
                ))}
              </section>
            ) : (
              <EmptyState
                hasActiveFilters={!isViewingShared}
                onResetFilters={handleResetToShared}
              />
            )}
          </>
        )}
      </main>

      <AgeGateModal
        open={ageModalOpen}
        onConfirm={handleConfirmAge}
        onCancel={() => setAgeModalOpen(false)}
      />
    </>
  );
};

// ============================================================================
// 13. COMPONENT: FOOTER (maps to src/components/Footer.tsx)
// ============================================================================

interface FooterProps {
  page: AppPage;
  onNavigate: (target: AppPage) => void;
}

const Footer: React.FC<FooterProps> = ({ page, onNavigate }) => (
  <footer className="mt-auto border-t border-[var(--border)] bg-[var(--bg)] py-8">
    <div className="mx-auto max-w-7xl px-4 sm:px-6 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-[var(--ink-muted)]">
      <div className="space-y-1">
        <p>
          <strong className="font-semibold text-[var(--ink)]">How it works:</strong> Your request is
          parsed into structured tropes and matched against our catalog—filter changes re-query the
          database instantly without re-running AI.
        </p>
        <p className="text-[11px] text-[var(--ink-subtle)]">
          Metadata from{' '}
          <a
            href="https://mangabaka.org"
            target="_blank"
            rel="noopener noreferrer"
            className="font-semibold text-[var(--ink-muted)] underline decoration-[var(--border-strong)] hover:text-[var(--accent)]"
          >
            MangaBaka
          </a>{' '}
          (non-commercial,{' '}
          <a
            href="https://creativecommons.org/licenses/by-nc-sa/4.0/"
            target="_blank"
            rel="noopener noreferrer"
            className="underline decoration-[var(--border-strong)] hover:text-[var(--accent)]"
          >
            CC BY-NC-SA 4.0
          </a>
          ). No chapters or scans hosted.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-3 shrink-0">
        {page !== 'home' && (
          <>
            <NavAnchor
              href="/"
              onNavigate={() => onNavigate('home')}
              className="font-semibold text-[var(--ink)] hover:text-[var(--accent)] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded"
            >
              Recommender
            </NavAnchor>
            <span aria-hidden="true">·</span>
          </>
        )}
        {page !== 'requests' && (
          <>
            <NavAnchor
              href="/requests"
              onNavigate={() => onNavigate('requests')}
              className="font-semibold text-[var(--ink)] hover:text-[var(--accent)] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded"
            >
              Requests
            </NavAnchor>
            <span aria-hidden="true">·</span>
          </>
        )}
        {page !== 'community' && (
          <>
            <NavAnchor
              href="/community"
              onNavigate={() => onNavigate('community')}
              className="font-semibold text-[var(--ink)] hover:text-[var(--accent)] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded"
            >
              Community
            </NavAnchor>
            <span aria-hidden="true">·</span>
          </>
        )}
        {page !== 'faqs' && (
          <>
            <NavAnchor
              href="/faqs"
              onNavigate={() => onNavigate('faqs')}
              className="font-semibold text-[var(--ink)] hover:text-[var(--accent)] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded"
            >
              FAQs
            </NavAnchor>
            <span aria-hidden="true">·</span>
          </>
        )}
        <a
          href="https://github.com/Chai4156/Koma_recommender"
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-[var(--ink)] hover:text-[var(--accent)] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] rounded"
        >
          GitHub
        </a>
        <span aria-hidden="true">·</span>
        <span>Adult (18+) content is strictly opt-in.</span>
        {IS_MOCK_MODE && (
          <span className="rounded-md border border-[var(--border)] bg-[var(--bg-subtle)] px-2 py-0.5 font-mono text-[10px] text-[var(--ink-subtle)]">
            MOCK MODE
          </span>
        )}
      </div>
    </div>
  </footer>
);

// ============================================================================
// 14. MAIN APP ORCHESTRATOR (maps to src/App.tsx)
// ============================================================================

export default function App() {
  // Client-side route state ('/', '/faqs', '/community', '/requests', '/s/<id>')
  const [route, setRoute] = useState<AppRoute>(() => resolveRouteFromLocation());
  const page = route.page;
  const snapshotId = route.snapshotId;

  useEffect(() => {
    const syncRoute = () => setRoute(resolveRouteFromLocation());
    window.addEventListener('popstate', syncRoute);
    window.addEventListener('hashchange', syncRoute);
    return () => {
      window.removeEventListener('popstate', syncRoute);
      window.removeEventListener('hashchange', syncRoute);
    };
  }, []);

  useEffect(() => {
    const SITE_ORIGIN = 'https://komarec.netlify.app';
    const metaByPage: Record<
      AppPage,
      { title: string; description: string; robots: string; path: string }
    > = {
      home: {
        title: 'Koma — Manga, Manhwa & Manhua Recommender (180k+ Titles, No Login)',
        description:
          'Describe a trope, mood, or plot twist and find real manga, manhwa, and manhua from 180,000+ titles. Grounded search with exclusions, instant filters, and no login.',
        robots: 'index, follow',
        path: '/',
      },
      faqs: {
        title: 'FAQs — Koma Manga, Manhwa & Manhua Recommender',
        description:
          'Answers on how Koma searches 180,000+ manga, manhwa, and manhua titles, handles exclusions, privacy, data sources, and rate limits.',
        robots: 'index, follow',
        path: '/faqs',
      },
      requests: {
        title: 'Feature Requests & Feedback — Koma',
        description:
          'Upvote feature ideas, report bugs, and suggest recommendation improvements for Koma.',
        robots: 'noindex, follow',
        path: '/requests',
      },
      community: {
        title: 'Community — Koma Manga & Manhwa Guide',
        description: 'Chat with fellow manga, manhwa, and manhua readers on Koma.',
        robots: 'noindex, follow',
        path: '/community',
      },
      snapshot: {
        title: 'Shared recommendations — Koma',
        description: 'A shared snapshot of manga, manhwa, and manhua recommendations from Koma.',
        robots: 'noindex, nofollow',
        path: snapshotId ? `/s/${snapshotId}` : '/s/',
      },
    };

    const meta = metaByPage[page];
    const canonicalUrl = `${SITE_ORIGIN}${meta.path}`;
    document.title = meta.title;

    const upsertMeta = (attr: 'name' | 'property', key: string, content: string) => {
      let el = document.head.querySelector(`meta[${attr}="${key}"]`);
      if (!el) {
        el = document.createElement('meta');
        el.setAttribute(attr, key);
        document.head.appendChild(el);
      }
      el.setAttribute('content', content);
    };

    upsertMeta('name', 'description', meta.description);
    upsertMeta('name', 'robots', meta.robots);
    upsertMeta('property', 'og:title', meta.title);
    upsertMeta('property', 'og:description', meta.description);
    upsertMeta('property', 'og:url', canonicalUrl);
    upsertMeta('name', 'twitter:title', meta.title);
    upsertMeta('name', 'twitter:description', meta.description);

    let canonicalEl = document.head.querySelector('link[rel="canonical"]');
    if (!canonicalEl) {
      canonicalEl = document.createElement('link');
      canonicalEl.setAttribute('rel', 'canonical');
      document.head.appendChild(canonicalEl);
    }
    canonicalEl.setAttribute('href', canonicalUrl);
  }, [page, snapshotId]);

  const navigateTo = useCallback((target: AppPage) => {
    const nextPath =
      target === 'requests'
        ? '/requests'
        : target === 'community'
        ? '/community'
        : target === 'faqs'
        ? '/faqs'
        : '/';
    try {
      if (window.location.pathname !== nextPath || window.location.hash !== '') {
        window.history.pushState({ page: target }, '', nextPath);
      }
    } catch {
      // Ignore history access restrictions
    }
    setRoute({ page: target, snapshotId: null });
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  const navigateToSnapshot = useCallback((id: string) => {
    const nextPath = `/s/${id}`;
    try {
      if (window.location.pathname !== nextPath || window.location.hash !== '') {
        window.history.pushState({ page: 'snapshot', snapshotId: id }, '', nextPath);
      }
    } catch {
      // Ignore history access restrictions
    }
    setRoute({ page: 'snapshot', snapshotId: id });
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  // Theme state: defaults to dark (for the JustWatch hero look) or saved preference
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      const saved = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {
      // Ignore storage access issues
    }
    return 'dark';
  });

  const toggleTheme = useCallback(() => {
    setTheme((prev) => {
      const next = prev === 'dark' ? 'light' : 'dark';
      try {
        window.localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {
        // Ignore storage access issues
      }
      return next;
    });
  }, []);

  // Search & filter state
  const [queryText, setQueryText] = useState('');
  const [seedTitles, setSeedTitles] = useState<string[]>([]);
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);

  // Current recommendation payload
  const [response, setResponse] = useState<RecommendResponse | null>(null);
  const [lastAction, setLastAction] = useState<'recommend' | 'refilter' | null>(null);

  // Shareable frozen snapshot state
  const [sharing, setSharing] = useState(false);
  const [shareStatus, setShareStatus] = useState<'idle' | 'copied' | 'error'>('idle');
  const [sharedId, setSharedId] = useState<string | null>(null);
  const [sharedUrl, setSharedUrl] = useState<string | null>(null);
  const [shareError, setShareError] = useState<string | null>(null);

  const resetShareState = useCallback(() => {
    setSharedId(null);
    setSharedUrl(null);
    setShareStatus('idle');
    setShareError(null);
  }, []);

  // 18+ confirmation modal state
  const [ageModalOpen, setAgeModalOpen] = useState(false);

  // Endpoint hooks (one hook per endpoint)
  const recommendHook = useRecommend();
  const refilterHook = useRefilter();
  const { votes, notesSaved, submitVote, submitNote } = useFeedback();

  // Shared top-right Lounge (General Chat + Creator Updates) state
  const [loungeOpen, setLoungeOpen] = useState(false);
  const [loungeTab, setLoungeTab] = useState<LoungeTab>('general');
  const [persona, setPersona] = useState<CommunityPersona>(() =>
    loadOrCreateCommunityPersona()
  );
  const commentsState = useCommunityComments();
  const updatesState = useDevUpdates();
  const requestsState = useFeatureRequests();
  const [seenUpdateId, setSeenUpdateId] = useState<string | null>(() => {
    try {
      return window.localStorage.getItem(SEEN_UPDATE_KEY);
    } catch {
      return null;
    }
  });

  const latestUpdateId = updatesState.updates[0]?.id ?? null;
  const hasUnreadUpdates = Boolean(latestUpdateId && latestUpdateId !== seenUpdateId);

  const markUpdatesSeen = useCallback((id: string | null) => {
    if (!id) return;
    setSeenUpdateId(id);
    try {
      window.localStorage.setItem(SEEN_UPDATE_KEY, id);
    } catch {
      // Ignore storage errors
    }
  }, []);

  const handleToggleLounge = useCallback(
    (targetTab: LoungeTab) => {
      if (loungeOpen && loungeTab === targetTab) {
        setLoungeOpen(false);
        return;
      }
      setLoungeTab(targetTab);
      setLoungeOpen(true);
      if (targetTab === 'updates') {
        markUpdatesSeen(latestUpdateId);
      }
    },
    [loungeOpen, loungeTab, latestUpdateId, markUpdatesSeen]
  );

  const handleSelectLoungeTab = useCallback(
    (targetTab: LoungeTab) => {
      setLoungeTab(targetTab);
      if (targetTab === 'updates') {
        markUpdatesSeen(latestUpdateId);
      }
    },
    [latestUpdateId, markUpdatesSeen]
  );

  const handleRerollPersona = useCallback(() => {
    const next = generateRandomPersona(persona.flair);
    setPersona(next);
    saveCommunityPersona(next);
  }, [persona.flair]);

  // Execute POST /recommend
  const runRecommend = useCallback(
    async (overrideFilters?: Filters) => {
      const activeFilters = overrideFilters ?? filters;
      if (!queryText.trim() && seedTitles.length === 0) return;
      setLastAction('recommend');
      resetShareState();
      refilterHook.clearError();
      const data = await recommendHook.run({
        text: queryText.trim(),
        filters: activeFilters,
        ...(seedTitles.length > 0 ? { seed_titles: seedTitles } : {}),
      });
      if (data) {
        setResponse(data);
      }
    },
    [queryText, seedTitles, filters, recommendHook, refilterHook, resetShareState]
  );

  // Execute POST /refilter (auto-recovers via POST /recommend if container restarted)
  const applyFilterChange = useCallback(
    async (patch: Partial<Filters>) => {
      const nextFilters: Filters = { ...filters, ...patch };
      setFilters(nextFilters);

      if (!response?.intent_id) return;

      setLastAction('refilter');
      resetShareState();
      recommendHook.clearError();
      const { data, expired } = await refilterHook.run({
        intent_id: response.intent_id,
        filters: nextFilters,
      });
      if (data) {
        setResponse(data);
      } else if (expired && (queryText.trim() || seedTitles.length > 0)) {
        await runRecommend(nextFilters);
      }
    },
    [
      filters,
      response?.intent_id,
      refilterHook,
      recommendHook,
      queryText,
      seedTitles.length,
      runRecommend,
      resetShareState,
    ]
  );

  // Create a server-frozen shareable snapshot (/s/<id>)
  const handleShare = useCallback(async () => {
    if (!response?.intent_id || sharing) return;
    setSharing(true);
    setShareError(null);
    setShareStatus('idle');
    try {
      let created: ShareCreateResponse;
      try {
        created = await apiCreateSnapshot({
          intent_id: response.intent_id,
          filters,
        });
      } catch (err) {
        const expired =
          err instanceof ApiClientError &&
          (err.status === 404 || err.code === 'INTENT_NOT_FOUND');
        if (!expired || (!queryText.trim() && seedTitles.length === 0)) {
          throw err;
        }
        const refreshed = await recommendHook.run({
          text: queryText.trim(),
          filters,
          ...(seedTitles.length > 0 ? { seed_titles: seedTitles } : {}),
        });
        if (!refreshed?.intent_id) {
          throw err;
        }
        setResponse(refreshed);
        created = await apiCreateSnapshot({
          intent_id: refreshed.intent_id,
          filters,
        });
      }

      const url = `${window.location.origin}/s/${created.id}`;
      setSharedId(created.id);
      setSharedUrl(url);
      try {
        await navigator.clipboard.writeText(url);
        setShareStatus('copied');
        window.setTimeout(() => setShareStatus('idle'), 2500);
      } catch {
        setShareStatus('idle');
      }
    } catch (err) {
      setShareStatus('error');
      setShareError(
        err instanceof ApiClientError
          ? err.message
          : 'Could not create a share link right now. Please try again.'
      );
    } finally {
      setSharing(false);
    }
  }, [response?.intent_id, sharing, filters, queryText, seedTitles, recommendHook]);

  const handleCopySharedUrl = useCallback(async () => {
    if (!sharedUrl) return;
    try {
      await navigator.clipboard.writeText(sharedUrl);
      setShareStatus('copied');
      window.setTimeout(() => setShareStatus('idle'), 2500);
    } catch {
      // Keep URL visible so user can copy manually
    }
  }, [sharedUrl]);

  // Handle 18+ toggle with localStorage age confirmation gate
  const handleToggleMature = useCallback(
    (nextVal: boolean) => {
      if (!nextVal) {
        // Turning off removes mature results via /refilter
        applyFilterChange({ include_mature: false });
        return;
      }

      let confirmed = false;
      try {
        confirmed = window.localStorage.getItem(AGE_STORAGE_KEY) === 'true';
      } catch {
        confirmed = false;
      }

      if (confirmed) {
        applyFilterChange({ include_mature: true });
      } else {
        setAgeModalOpen(true);
      }
    },
    [applyFilterChange]
  );

  const handleConfirmAge = useCallback(() => {
    try {
      window.localStorage.setItem(AGE_STORAGE_KEY, 'true');
    } catch {
      // Ignore storage quota / private mode errors
    }
    setAgeModalOpen(false);
    applyFilterChange({ include_mature: true });
  }, [applyFilterChange]);

  const handleResetFilters = useCallback(() => {
    applyFilterChange(DEFAULT_FILTERS);
  }, [applyFilterChange]);

  const handleRetry = useCallback(() => {
    if (lastAction === 'refilter' && response?.intent_id) {
      refilterHook.run({ intent_id: response.intent_id, filters }).then(({ data, expired }) => {
        if (data) {
          setResponse(data);
        } else if (expired) {
          runRecommend();
        }
      });
    } else {
      runRecommend();
    }
  }, [lastAction, response?.intent_id, filters, refilterHook, runRecommend]);

  const activeError = recommendHook.error || refilterHook.error;
  const hasActiveFilters =
    filters.type !== 'all' ||
    filters.format !== 'any' ||
    filters.readable_only ||
    Boolean(filters.completed_only) ||
    filters.include_suggestive ||
    filters.include_mature;

  // Accessible status line message
  const statusMessage = recommendHook.loading
    ? 'Understanding your request…'
    : refilterHook.loading
    ? 'Updating results with new filters…'
    : response
    ? `Showing ${response.results.length} recommendations.`
    : '';

  return (
    <div
      data-theme={theme}
      className={`${theme === 'dark' ? 'dark' : ''} min-h-screen flex flex-col bg-[var(--bg)] text-[var(--ink)] antialiased selection:bg-[var(--accent-soft)] selection:text-[var(--accent)]`}
    >
      {/* Explicit Light & Dark Theme Tokens + Modern Typography */}
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@500;600&family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap');

        [data-theme="light"] {
          --bg: #F8F7F4;
          --bg-subtle: #F0EFEA;
          --bg-glass: rgba(248, 247, 244, 0.88);
          --surface: #FFFFFF;
          --surface-hover: #F3F2EE;
          --border: #E4E2DA;
          --border-subtle: #EEEDE7;
          --ink: #14151A;
          --ink-muted: #575B66;
          --ink-subtle: #828794;
          --accent: #4F46E5;
          --accent-soft: rgba(79, 70, 229, 0.1);
          --accent-ring: rgba(79, 70, 229, 0.22);
          font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
        }

        [data-theme="dark"] {
          --bg: #0A0B0F;
          --bg-subtle: #12141B;
          --bg-glass: rgba(10, 11, 15, 0.86);
          --surface: #11131A;
          --surface-hover: #191C26;
          --border: #232734;
          --border-subtle: #1B1E29;
          --ink: #F4F5F8;
          --ink-muted: #9A9FB0;
          --ink-subtle: #666C7E;
          --accent: #6366F1;
          --accent-soft: rgba(99, 102, 241, 0.16);
          --accent-ring: rgba(99, 102, 241, 0.32);
          font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif;
        }

        .font-mono {
          font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace;
        }
      `}</style>

      {page === 'snapshot' && snapshotId ? (
        <SnapshotPage
          snapshotId={snapshotId}
          onNavigate={navigateTo}
          onTryPrompt={(prompt) => {
            if (prompt) setQueryText(prompt);
            navigateTo('home');
          }}
          theme={theme}
          onToggleTheme={toggleTheme}
          loungeOpen={loungeOpen}
          loungeTab={loungeTab}
          hasUnreadUpdates={hasUnreadUpdates}
          onToggleLounge={handleToggleLounge}
        />
      ) : page === 'requests' ? (
        <RequestsPage
          onNavigate={navigateTo}
          theme={theme}
          onToggleTheme={toggleTheme}
          loungeOpen={loungeOpen}
          loungeTab={loungeTab}
          hasUnreadUpdates={hasUnreadUpdates}
          onToggleLounge={handleToggleLounge}
          persona={persona}
          onRerollPersona={handleRerollPersona}
          requestsState={requestsState}
          lastQueryText={queryText}
          lastIntentId={response?.intent_id ?? null}
        />
      ) : page === 'community' ? (
        <CommunityPage
          onNavigate={navigateTo}
          theme={theme}
          onToggleTheme={toggleTheme}
          loungeOpen={loungeOpen}
          loungeTab={loungeTab}
          hasUnreadUpdates={hasUnreadUpdates}
          onToggleLounge={handleToggleLounge}
          persona={persona}
          onRerollPersona={handleRerollPersona}
          commentsState={commentsState}
        />
      ) : page === 'faqs' ? (
        <FaqPage
          onNavigate={navigateTo}
          theme={theme}
          onToggleTheme={toggleTheme}
          loungeOpen={loungeOpen}
          loungeTab={loungeTab}
          hasUnreadUpdates={hasUnreadUpdates}
          onToggleLounge={handleToggleLounge}
        />
      ) : (
        <>
          {/* Hero Header with Angled Blurred Poster Backdrop */}
          <header className="relative overflow-hidden pb-10 sm:pb-14">
            <JustWatchHeroBackdrop isDark={theme === 'dark'} />

            {/* Top Navigation Bar */}
            <TopNav
              page={page}
              onNavigate={navigateTo}
              theme={theme}
              onToggleTheme={toggleTheme}
              loungeOpen={loungeOpen}
              loungeTab={loungeTab}
              hasUnreadUpdates={hasUnreadUpdates}
              onToggleLounge={handleToggleLounge}
            />

            {/* Centered Hero Headline + Search Box */}
            <div className="relative z-10 mx-auto w-full max-w-7xl px-4 sm:px-6 pt-4 sm:pt-8">
              <div className="mx-auto max-w-3xl text-center mb-6 sm:mb-8">
                <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-[var(--ink)] leading-[1.12] drop-shadow-sm">
                  Your guide to manga, manhwa &amp; manhua
                </h1>
                <p className="mt-3 text-sm sm:text-base text-[var(--ink-muted)] max-w-xl mx-auto">
                  Describe a trope, mood, or plot twist and get 13 curated titles—then filter instantly.
                </p>
              </div>

              <div className="mx-auto max-w-3xl">
                <SearchBox
                  text={queryText}
                  onTextChange={setQueryText}
                  seedTitles={seedTitles}
                  onSeedTitlesChange={setSeedTitles}
                  onSubmit={() => runRecommend()}
                  loading={recommendHook.loading}
                />
              </div>
            </div>
          </header>

          {/* Main Content */}
          <main className="mx-auto w-full max-w-7xl flex-1 px-4 sm:px-6 pb-8">
            <FilterBar
              filters={filters}
              onChangeFilter={applyFilterChange}
              onToggleMature={handleToggleMature}
              refiltering={refilterHook.loading}
            />

            <div className="mt-5 space-y-5">
              {/* Accessible Live Status Line */}
              <div aria-live="polite" className="min-h-[20px]">
                {statusMessage && (
                  <p className="text-xs font-medium text-[var(--ink-muted)]">
                    {statusMessage}
                  </p>
                )}
              </div>

              {/* Errors, Degraded Mode, Not-Found & Skipped Notices */}
              <NoticeBanners
                error={activeError}
                onRetry={handleRetry}
                degraded={response?.degraded ?? false}
                notFoundTitles={response?.not_found_titles ?? []}
                skippedTitles={response?.skipped_titles ?? []}
              />

              {/* Loading Skeletons / Results Grid / Empty State / Idle Prompts */}
              {recommendHook.loading ? (
                <SkeletonGrid />
              ) : response ? (
                <>
                  <IntentChips
                    intent={response.intent}
                    latency={response.latency_ms}
                    total={response.total}
                    onShare={handleShare}
                    sharing={sharing}
                    shareStatus={shareStatus}
                    sharedUrl={sharedUrl}
                    sharedId={sharedId}
                    shareError={shareError}
                    onCopySharedUrl={handleCopySharedUrl}
                    onOpenSharedUrl={navigateToSnapshot}
                  />

                  {response.results.length > 0 ? (
                    <section
                      aria-label="Recommended titles"
                      className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-5 transition-opacity duration-200 ${
                        refilterHook.loading ? 'opacity-60' : 'opacity-100'
                      }`}
                    >
                      {response.results.map((series) => (
                        <SeriesCard
                          key={series.id}
                          series={series}
                          vote={votes[series.id]}
                          savedNote={notesSaved[series.id]}
                          onVote={(seriesId, vote) =>
                            submitVote(response.intent_id, seriesId, vote)
                          }
                          onSaveNote={(seriesId, note) =>
                            submitNote(response.intent_id, seriesId, note)
                          }
                        />
                      ))}
                    </section>
                  ) : (
                    <EmptyState
                      hasActiveFilters={hasActiveFilters}
                      onResetFilters={handleResetFilters}
                    />
                  )}
                </>
              ) : (
                /* Clean Initial Idle Prompt Suggestions */
                <section
                  aria-label="Example prompts"
                  className="mx-auto max-w-3xl pt-6 text-center"
                >
                  <p className="text-xs font-semibold uppercase tracking-wider text-[var(--ink-subtle)]">
                    Try a request
                  </p>
                  <div className="mt-3 flex flex-wrap items-center justify-center gap-2">
                    {EXAMPLE_PLACEHOLDERS.map((example) => (
                      <button
                        key={example}
                        type="button"
                        onClick={() => {
                          setQueryText(example);
                        }}
                        className="rounded-full border border-[var(--border)] bg-[var(--surface)] px-3.5 py-1.5 text-xs text-[var(--ink-muted)] hover:border-[var(--accent)] hover:text-[var(--ink)] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                      >
                        &ldquo;{example}&rdquo;
                      </button>
                    ))}
                  </div>
                </section>
              )}
            </div>
          </main>
        </>
      )}

      {/* Footer */}
      <Footer page={page} onNavigate={navigateTo} />

      {/* Top-Right Two-Tab Community Chat & Creator Updates Drawer */}
      <LoungePopover
        open={loungeOpen}
        tab={loungeTab}
        onSelectTab={handleSelectLoungeTab}
        onClose={() => setLoungeOpen(false)}
        hasUnreadUpdates={hasUnreadUpdates}
        persona={persona}
        onRerollPersona={handleRerollPersona}
        commentsState={commentsState}
        updatesState={updatesState}
      />

      {/* 18+ Confirmation Modal */}
      <AgeGateModal
        open={ageModalOpen}
        onConfirm={handleConfirmAge}
        onCancel={() => setAgeModalOpen(false)}
      />
    </div>
  );
}