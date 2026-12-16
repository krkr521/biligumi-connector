  const SUBJECT_TYPES = {
    1: "想看",
    2: "看过",
    3: "在看",
    4: "搁置",
    5: "抛弃",
  };

  const EPISODE_TYPES = {
    0: "未看",
    1: "想看",
    2: "看过",
    3: "抛弃",
  };

  const EPISODE_PATTERNS = [
    /第\s*([0-9]+(?:\.[0-9]+)?)(?:\s*[-~～至到]\s*[0-9]+(?:\.[0-9]+)?)?\s*[话話集]/i,
    /第\s*([零〇一二两兩三四五六七八九十百]{1,4})(?:\s*[-~～至到]\s*(?:第\s*)?[零〇一二两兩三四五六七八九十百]{1,4})?\s*[话話集]/i,
    /(?<![A-Za-z0-9])S\d+\s*E\s*([0-9]+(?:\.[0-9]+)?)/i,
    /(?<![A-Za-z])(?:EPISODE|EP\.?)\s*([0-9]+(?:\.[0-9]+)?)/i,
    /#\s*([0-9]+(?:\.[0-9]+)?)\b/i,
    /[（(]\s*0*([0-9]{1,3}(?:\.[0-9]+)?)\s*[）)]/,
    /[\[【]\s*([0-9]+(?:\.[0-9]+)?)\s*[\]】]/,
    /『[^』]*』\s*([0-9]+(?:\.[0-9]+)?)/,
    /(?:^|[\s#\[])([0-9]+(?:\.[0-9]+)?)(?:\s*[-~～至到]\s*[0-9]+(?:\.[0-9]+)?)?\s*(?:话|話|集|]|$)/i,
    /(?:^|[\s#])0*([0-9]{1,3})(?:\s*[\[【][^\]】]+[\]】])?\s*$/i,
    /(?:^|[\s#\[])([0-9]+(?:\.[0-9]+)?)\s*(?:话|集|]|$)/i,
  ];
  const EPISODE_NUMBER_SOURCE = "(?:\\d+(?:\\.\\d+)?|[零〇一二两兩三四五六七八九十百]{1,4})";
  const EPISODE_MARKER_SOURCE = `第\\s*${EPISODE_NUMBER_SOURCE}(?:(?:(?:\\s*[话話集])?\\s*[-~～〜－–—―至到]\\s*|\\s+)(?:第\\s*)?${EPISODE_NUMBER_SOURCE})?\\s*[话話集]`;
  const EPISODE_RANGE_MARKER_SOURCE = `(?:第\\s*)?${EPISODE_NUMBER_SOURCE}\\s*(?:[话話集]\\s*)?[-~～〜－–—―至到]\\s*(?:第\\s*)?${EPISODE_NUMBER_SOURCE}\\s*[话話集]`;
  const LABELED_EPISODE_RANGE_SOURCE = `(?<![A-Za-z])(?:(?:S(?:EASON)?\\s*\\d+\\s*)?(?:EPISODE|E(?:P)?\\.?)|#)\\s*${EPISODE_NUMBER_SOURCE}\\s*[-~～〜－–—―至到]\\s*(?:EPISODE|E(?:P)?\\.?|#)?\\s*${EPISODE_NUMBER_SOURCE}(?=$|[^\\d一二两兩三四五六七八九十百])`;

  const COMMON_RESOLUTIONS = new Set([144, 240, 360, 480, 540, 720, 1080, 1440, 2160, 4320]);
  const TITLE_PROPERTY_TAGS = [
    "4K", "1080P", "720P", "480P", "HDR", "SDR", "BD", "BDRIP", "WEB", "WEBRIP",
    "简中", "繁中", "简体", "繁体", "中字", "中日", "中文字幕", "中文", "字幕", "字幕组", "汉化组", "漢化組", "压制",
    "超清", "高清", "标清", "新番", "完结", "全集",
  ];
  const NON_MAIN_EPISODE_PATTERN = /(?:^|[^A-Za-z])(?:(?:正式|主|第\s*\d+\s*(?:[弹彈]|话|話|集)|先导|先導|定档|定檔|特报|特報|预告|預告)\s*)?(?:PV|CM|Blu\s*-?\s*ray\s*(?:[&＆/+]\s*DVD)?|DVD|(?:NC\s*[-_ ]?\s*)?OP|(?:NC\s*[-_ ]?\s*)?ED|OVA|OAD|SP|MAD|MMD|LIVE|MV|PV\d+|OP\d+|ED\d+|番宣|预告|預告|预告片|預告片|正式预告|正式預告|主预告|主預告|先导预告|先導預告|先导|先導|特报|特報|特典|制作花絮|製作花絮|幕后花絮|幕後花絮|花絮|幕后|幕後|总集篇|總集篇|制作特辑|製作特輯|访谈|訪談|采访|採訪|告知|情报|情報|回顾|回顧|映像|主题曲|主題曲|片头曲|片頭曲|片尾曲|片头|片尾|无字幕OP|无字幕ED)(?:$|[\s\d【】\[\]\(（\)）「」『』《》._&＆+＋-])/i;
  const NON_MAIN_KEYWORD_PATTERN = /(?:^|[^A-Za-z])(?:(?:PV|Blu\s*-?\s*ray\s*(?:[&＆/+]\s*DVD)?|DVD|(?:NC\s*[-_ ]?\s*)?OP|(?:NC\s*[-_ ]?\s*)?ED)\s*\d*(?:\.\d+)?|(?:第\s*\d+\s*(?:话|話|集)\s*)?(?:番宣|预告|預告|预告片|預告片|特报|特報|制作花絮|製作花絮|幕后花絮|幕後花絮|花絮|幕后|幕後|总集篇|總集篇|制作特辑|製作特輯|访谈|訪談|采访|採訪|告知|情报|情報|插入曲|插入歌|主题曲|主題曲|片头曲|片頭曲|片尾曲|片头|片尾)|无字幕OP|无字幕ED)/i;
  const AUTO_PREVIEW_TITLE_PATTERN = /(?:^|[\s【】\[\]\(（\)）「」『』《》._&＆+＋-])(?:(?:正式|主|先导|先導|定档|定檔|特报|特報|超|第\s*\d+\s*(?:[弹彈]|话|話|集))\s*)?(?:PV\d*|PV|番宣|预告|預告|预告片|預告片|正式预告|正式預告|主预告|主預告|先导预告|先導預告|先导|先導|特报|特報|告知|情报|情報)(?:$|[\s\d【】\[\]\(（\)）「」『』《》._&＆+＋-])/i;
  const WHITELIST_NEWS_NON_MAIN_PATTERN = /(?:TV\s*)?(?:动画化|動畫化|アニメ化|anime化)\s*(?:决定|決定|确定|確定|企划|企劃|制作决定|制作決定|发表|發表|公布)|(?:剧场|劇場)?上映\s*(?:决定|決定|确定|確定)/i;

  const pendingRequests = new Map();
  const bgmApiRetryRequests = new Map();
  const subjectBundleRequests = new Map();
  const nonMainPreviewRequests = new Map();
  const panelInputDraftContexts = new WeakMap();
  const panelEventNodes = new WeakSet();
  const panelMarkupCache = new WeakMap();
  const bangumiStatus = { issue: "", unavailable: false, history: "" };
  let bangumiStatusCheckId = 0;
  const subjectInfoLinkRequests = new Map();
  const subjectInfoLinkCache = new Map();
  const animeMovieClassificationRequests = new Map();
  const COLLECTION_COMMENT_MAX_LENGTH = 380;
  const REQUEST_DEDUP_TTL = 500;
  const REQUEST_MAX_RETRIES = 3;
  const REQUEST_RETRY_BASE_MS = 500;
  const BGM_API_REQUEST_TIMEOUT_MS = 4000;
  const BGM_API_AUTO_FALLBACK_PROBE_TIMEOUT_MS = 2000;
  const AUTO_WATCH_LARGE_FORWARD_JUMP_SECONDS = 5 * 60;
  const AUTO_WATCH_TIMEUPDATE_MIN_INTERVAL_MS = 1000;
  const AUTO_WATCH_FAILURE_COOLDOWN_BASE_MS = 5000;
  const AUTO_WATCH_MAX_FAILURE_ROUNDS = 3;
  const AUTO_WATCH_FAILURE_RECORD_MAX_KEYS = 24;
  const AUTO_WATCH_RATE_LIMIT_DEFAULT_SECONDS = 60;
  const AUTO_WATCH_RATE_LIMIT_MAX_SECONDS = 300;
  const LONG_VIDEO_DETECTION_KEY_MEMO_MS = 2500;
  const LONG_VIDEO_MIN_DURATION_SECONDS = 2 * 60 * 60;
  const ANIME_MOVIE_MIN_EPISODE_DURATION_SECONDS = 60 * 60;
  const ANIME_MOVIE_CLASSIFICATION_CACHE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
  const ANIME_MOVIE_CLASSIFICATION_CACHE_MAX_ENTRIES = 200;
  const DEFAULT_LONG_VIDEO_EPISODE_OFFSET_SECONDS = 2 * 60 * 60;
  const DEFAULT_EPISODE_DURATION_SECONDS = 24 * 60;
  const LONG_VIDEO_DISPLAY_OVERFLOW_TOLERANCE_SECONDS = 45 * 60;
  const LONG_VIDEO_AUTO_MARK_OVERFLOW_TOLERANCE_SECONDS = 5 * 60;
  const LONG_VIDEO_BIND_WAIT_TIMEOUT_MS = 8 * 1000;
  const LONG_VIDEO_BIND_WAIT_POLL_MS = 400;
  const MIN_COLLECTION_PARSED_PARTS = 4;
  const MAX_COLLECTION_SEGMENTS = 8;
  const COLLECTION_PART_ROWS_CACHE_MS = 1500;
  const COLLECTION_SEGMENT_PROGRESS_MAX_AGE_MS = 180 * 24 * 60 * 60 * 1000;
  const COLLECTION_SEGMENT_PROGRESS_MAX_ENTRIES = 200;
  const DEFAULT_AUTO_WATCH_THRESHOLD = 50;
  const DEFAULT_OPED_SKIP_SECONDS = 85;
  // @platform default-hotkey.js
  const DEFAULT_CHARACTER_STRIP_ENABLED = true;
  const DEFAULT_SUBJECT_INFO_PANEL_ENABLED = false;
  // Bangumi chii_oauth_access_tokens.access_token is varchar(40).
  const BANGUMI_ACCESS_TOKEN_LENGTH = 40;
  const OPED_SKIP_BUTTON_CLASS = "biligumi-oped-skip-btn";
  const DANMAKU_FAVORITE_BUTTON_CLASS = "biligumi-danmaku-fav-btn";
  const DANMAKU_HOVER_BAR_CLASS = "biligumi-danmaku-hover-bar";
  const DANMAKU_OFFICIAL_ACTION_CLASS = "biligumi-danmaku-official-action";
  const DANMAKU_FAVORITES_OVERLAY_ID = "biligumi-danmaku-favorites";
  const DANMAKU_TOAST_CLASS = "biligumi-danmaku-toast";
  const DANMAKU_REPEAT_COOLDOWN_MS = 1800;
  let currentDanmakuHoverText = "";
  let currentDanmakuHoverAnchor = null;
  let danmakuHoverHideTimer = 0;
  let danmakuRepeatBusy = false;
  let danmakuRepeatUnlockTimer = 0;
  let lastDanmakuRepeatActionAt = 0;

  const panelLoadProgress = { total: 0, done: 0, label: "", loadId: 0 };

  const state = {
    pageKey: "",
    routeSelectionKey: "",
    rawTitle: "",
    pageTitle: "",
    officialBangumiPlayingSection: null,
    username: "",
    accountId: null,
    accountVersion: 0,
    token: readValue(STORAGE.token, ""),
    bindings: readJsonValue(STORAGE.bindings, {}),
    bindingSubjects: readJsonValue(STORAGE.bindingSubjects, {}),
    collectionMappings: normalizeCollectionMappings(readJsonValue(STORAGE.collectionMappings, {})),
    collectionSegmentProgress: normalizeCollectionSegmentProgress(readJsonValue(STORAGE.collectionSegmentProgress, {})),
    whitelist: readListValue(STORAGE.whitelist, []),
    whitelistLabels: readJsonValue(STORAGE.whitelistLabels, {}),
    subjectId: null,
    subject: null,
    subjectSearchOpen: false,
    subjectBundleContext: null,
    collectionWriteCount: 0,
    collectionWriteVersion: 0,
    routeRefreshPending: false,
    routeSubjectReuse: null,
    subjectInfoLinks: {},
    subjectInfoWebRows: [],
    characters: [],
    characterError: "",
    subjectImageRelayBase: "",
    previewSubject: null,
    previewCharacters: [],
    previewCharacterError: "",
    previewImageRelayBase: "",
    previewCharacterKey: "",
    previewCharacterBusy: false,
    previewCharacterFailedKey: "",
    collection: null,
    episodes: [],
    episodeCollections: [],
    currentEpisodeNo: null,
    standaloneEpisodeInference: null,
    currentEpisodeNumberSource: "",
    bindingGuardMessage: "",
    busy: false,
    scoreDetailMode: normalizeScoreDetailMode(readValue(STORAGE.scoreDetailMode, "simple")),
    panelCollapsed: readValue(STORAGE.panelCollapsed, "0") === "1",
    settingsOpen: false,
    apiRelayAutoFallbackEnabled: readValue(STORAGE.apiRelayAutoFallback, "0") === "1",
    apiRelayAutoFallbackConfirmationPending: false,
    collectionEditorOpen: false,
    collectionEditorContext: null,
    collectionRefreshContext: null,
    collectionEditContext: null,
    collectionWriteScopes: new Map(),
    collectionDeleteConfirmContext: null,
    pendingCollection: null,
    message: "",
    error: "",
    searchResults: [],
    nonMainPreviewEnabled: true,
    autoWatchThresholds: readJsonValue(STORAGE.autoWatchThresholds, {}),
    opedSkips: readJsonValue(STORAGE.opedSkips, {}),
    opedSkipSeconds: normalizeOpedSkipSeconds(readValue(STORAGE.opedSkipSeconds, DEFAULT_OPED_SKIP_SECONDS)),
    opedSkipHotkey: normalizeHotkey(readValue(STORAGE.opedSkipHotkey, DEFAULT_OPED_SKIP_HOTKEY)),
    subjectInfoPanelEnabled: readValue(STORAGE.subjectInfoPanel, "0") === "1",
    characterStripEnabled: readValue(STORAGE.characterStrip, "1") !== "0",
    danmakuFavorites: normalizeDanmakuFavorites(readJsonValue(STORAGE.danmakuFavorites, [])),
    longVideoEpisodeGuessEnabled: readValue(STORAGE.longVideoEpisodeGuess, "0") === "1",
    longVideoEpisodeOffsets: readJsonValue(STORAGE.longVideoEpisodeOffsets, {}),
    longVideoEpisodeVideoOffsets: readJsonValue(STORAGE.longVideoEpisodeVideoOffsets, {}),
    longVideoEpisodeModes: readJsonValue(STORAGE.longVideoEpisodeModes, {}),
    animeMovieClassifications: normalizeAnimeMovieClassifications(readJsonValue(STORAGE.animeMovieClassifications, {})),
    disabledAutoProgressVideos: readJsonValue(STORAGE.disabledAutoProgressVideos, {}),
    longVideoEpisodeGuess: null,
    longVideoEpisodeRenderKey: "",
    longVideoDetectionCache: null,
    longVideoDetectionKeyMemo: null,
    longVideoBindingPrompt: null,
    inlineConfirm: null,
    apiRelayPrompt: null,
    apiRelayRetryNotice: null,
    longVideoIdentifyDismissedKey: "",
    nonMainResults: [],
    nonMainKeyword: "",
    nonMainBusy: false,
    nonMainError: "",
    nonMainSearched: false,
    nonMainSearchSeq: 0,
    standaloneSearchExpanded: false,
    syncHistory: readJsonValue(STORAGE.syncHistory, {}),
    autoEpisodeSyncing: false,
    autoEpisodeSyncLastKey: "",
    autoWatchBoundary: null,
    autoWatchLastVideoKey: "",
    autoWatchLastVideoTime: 0,
    autoWatchLastObservedAt: 0,
    autoWatchSawHiddenSinceLastObservation: false,
    autoWatchSeekStartTime: null,
    autoWatchBlockedKey: "",
    autoWatchAuthBlocked: false,
    autoWatchRateLimitRetryAt: 0,
    autoWatchFailures: {},
  };
