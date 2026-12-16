// ==UserScript==
// @name         Biligumi Connector
// @namespace    https://github.com/krkr521/biligumi-connector
// @version      0.7.35
// @description  Embed a Bangumi collection/rating/progress panel into Bilibili watch pages.
// @author       krkr521
// @match        https://www.bilibili.com/bangumi/play/*
// @match        https://www.bilibili.com/video/*
// @match        https://bgm.tv/subject/*
// @connect      api.bgm.tv
// @connect      api.bgmapi.com
// @connect      bgm.tv
// @connect      bgmstat.us
// @connect      raw.githubusercontent.com
// @connect      api.gitcode.com
// @connect      raw.gitcode.com
// @grant        GM_xmlhttpRequest
// @grant        GM_addStyle
// @grant        GM_getValue
// @grant        GM_addValueChangeListener
// @grant        GM_setValue
// @grant        GM_deleteValue
// @grant        GM_openInTab
// @grant        GM_closeTab
// @run-at       document-idle
// @updateURL    https://raw.githubusercontent.com/krkr521/biligumi-connector/master/userscript/biligumi-connector.user.js
// @downloadURL  https://raw.githubusercontent.com/krkr521/biligumi-connector/master/userscript/biligumi-connector.user.js
// ==/UserScript==

(function () {
  "use strict";

  const API_BASE = "https://api.bgm.tv";
  const BGM_API_RELAYS = Object.freeze({
    "api.bgmapi.com": "https://api.bgmapi.com",
  });
  const BGM_WEB_BASE = "https://bgm.tv";
  const BGM_STATUS_URL = "https://bgmstat.us/";
  const DELETE_BRIDGE_PARAM = "biligumi_delete_bridge";
  const DELETE_BRIDGE_TTL_MS = 5 * 60 * 1000;
  const DELETE_BRIDGE_POLL_MS = 400;
  const DELETE_BRIDGE_GRACE_MS = 60 * 1000;
  const DELETE_VERIFY_POLL_MS = 500;
  const DELETE_VERIFY_ATTEMPTS = 6;
  const PANEL_ID = "biligumi-connector-panel";
  const SUBJECT_INFO_ID = "biligumi-connector-subject-info";
  const CHARACTER_STRIP_ID = "biligumi-connector-characters";
  const SETTINGS_ID = "biligumi-connector-settings";
  const API_RELAY_ID = "biligumi-connector-api-relay";
  const EPISODE_TOOLTIP_ID = "biligumi-episode-tooltip";
  const OFFICIAL_BANGUMI_EPISODE_LIST_SELECTOR = "#eplist_module, [class*='eplist_ep_list_wrapper'], [class*='PaginatedEpList_root'], [class*='SectionPanel_panel'], [class*='SectionSelector_SectionSelector']";
  let episodeTooltipViewportBound = false;
  const episodeTooltipPointer = { x: 0, y: 0 };
  const SCRIPT_VERSION = "0.7.35";
  const SCRIPT_UPDATE_TIMEOUT_MS = 4000;
  const SCRIPT_UPDATE_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
  const SCRIPT_UPDATE_TAB_ACTIVATION_MS = 10 * 1000;
  const SCRIPT_UPDATE_RETURN_TTL_MS = 30 * 60 * 1000;
  const SCRIPT_UPDATE_SOURCES = [
    {
      id: "github",
      label: "GitHub",
      url: "https://raw.githubusercontent.com/krkr521/biligumi-connector/master/userscript/biligumi-connector.user.js",
      checkUrl: "https://raw.githubusercontent.com/krkr521/biligumi-connector/master/userscript/biligumi-connector.user.js",
    },
    {
      id: "gitcode",
      label: "GitCode",
      branchUrl: "https://api.gitcode.com/api/v5/repos/krkr521/biligumi-connector/branches/master",
      rawUrlPrefix: "https://raw.gitcode.com/krkr521/biligumi-connector/raw/",
      rawUrlSuffix: "/userscript/biligumi-connector.user.js",
    },
  ];
  const STORAGE = {
    token: "biligumi.token",
    apiRelayAutoFallback: "biligumi.apiRelayAutoFallback",
    bindings: "biligumi.bindings",
    bindingSubjects: "biligumi.bindingSubjects",
    collectionMappings: "biligumi.collectionMappings",
    collectionSegmentProgress: "biligumi.collectionSegmentProgress",
    whitelist: "biligumi.whitelist",
    whitelistLabels: "biligumi.whitelistLabels",
    panelCollapsed: "biligumi.panelCollapsed",
    scoreDetailMode: "biligumi.scoreDetailMode",
    syncHistory: "biligumi.syncHistory",
    nonMainPreview: "biligumi.nonMainPreview",
    autoWatchThresholds: "biligumi.autoWatchThresholds",
    opedSkips: "biligumi.opedSkips",
    opedSkipSeconds: "biligumi.opedSkipSeconds",
    opedSkipHotkey: "biligumi.opedSkipHotkey",
    subjectInfoPanel: "biligumi.subjectInfoPanel",
    characterStrip: "biligumi.characterStrip",
    danmakuFavorites: "biligumi.danmakuFavorites",
    longVideoEpisodeGuess: "biligumi.longVideoEpisodeGuess",
    longVideoEpisodeOffsets: "biligumi.longVideoEpisodeOffsets",
    longVideoEpisodeVideoOffsets: "biligumi.longVideoEpisodeVideoOffsets",
    longVideoEpisodeModes: "biligumi.longVideoEpisodeModes",
    animeMovieClassifications: "biligumi.animeMovieClassifications.v2",
    disabledAutoProgressVideos: "biligumi.disabledAutoProgressVideos",
    scriptUpdateCache: "biligumi.scriptUpdateCache",
    scriptUpdateDismissedVersion: "biligumi.scriptUpdateDismissedVersion",
    deleteBridge: "biligumi.deleteBridge",
  };

  const BINDINGS_LOCK_NAME = "biligumi-connector-bindings-v1";
  let bindingsUpdateQueue = Promise.resolve();

  if (location.hostname === "bgm.tv") {
    runBangumiDeleteBridgePage().catch(() => {
      failBangumiDeleteBridgeFromPage("bridge-failed");
    });
    return;
  }

  function getPageInitialState() {
    return window.__INITIAL_STATE__ || {};
  }

  function refreshPageInitialState() {
    return Promise.resolve(getPageInitialState());
  }

  function invalidatePageInitialState() {}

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
  const DEFAULT_OPED_SKIP_HOTKEY = "Ctrl+Alt+ArrowRight";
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

  GM_addStyle(`
    #${PANEL_ID},
    #${SUBJECT_INFO_ID},
    #${CHARACTER_STRIP_ID} {
      --bgm-pink: #d9758c;
      --bgm-blue: #2f8cff;
      --bgm-ink: #1f2329;
      --bgm-muted: #7f8792;
      --bgm-border: #e6e9ef;
      --bgm-bg: #fff;
      --bgm-soft: #f7f8fa;
      box-sizing: border-box;
      position: relative;
      z-index: 20;
      pointer-events: auto;
      margin: 0;
      padding: 14px;
      width: 100%;
      border: 1px solid var(--bgm-border);
      border-radius: 8px;
      background: var(--bgm-bg);
      color: var(--bgm-ink);
      font: 14px/1.45 -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
    }
    #${API_RELAY_ID} {
      --bgm-pink: #d9758c;
      --bgm-ink: #1f2329;
      --bgm-muted: #7f8792;
      --bgm-border: #e6e9ef;
      position: relative;
      z-index: 1;
      box-sizing: border-box;
      margin: 10px 0 0;
      font: 14px/1.45 Arial, "Microsoft YaHei", sans-serif;
    }
    #${API_RELAY_ID} * { box-sizing: border-box; }
    #${API_RELAY_ID} .biligumi-api-relay-card {
      width: 100%;
      padding: 12px;
      border: 1px solid #efc4cc;
      border-radius: 8px;
      background: #fff7f9;
      color: var(--bgm-ink);
    }
    #${API_RELAY_ID} .biligumi-api-relay-title {
      color: #bd2441;
      font-size: 15px;
      font-weight: 700;
    }
    #${API_RELAY_ID} .biligumi-api-relay-text {
      margin-top: 8px;
      color: #344252;
      font-size: 13px;
      line-height: 1.6;
    }
    #${API_RELAY_ID} .biligumi-api-relay-warning {
      margin-top: 10px;
      padding: 9px 10px;
      border: 1px solid #f3c4cd;
      border-left: 3px solid #d03030;
      border-radius: 8px;
      background: #fff0f2;
      color: #bd2441;
      font-size: 12px;
      font-weight: 700;
      line-height: 1.55;
    }
    #${API_RELAY_ID} .biligumi-api-relay-help {
      margin-top: 8px;
      color: var(--bgm-muted);
      font-size: 12px;
      line-height: 1.5;
    }
    #${API_RELAY_ID} .biligumi-api-relay-actions {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: 7px;
      margin-top: 12px;
    }
    #${SETTINGS_ID} #${API_RELAY_ID} .biligumi-button,
    #${PANEL_ID} #${API_RELAY_ID} .biligumi-button {
      min-height: 30px;
      padding: 4px 10px;
      border: 1px solid var(--bgm-border);
      border-radius: 6px;
      background: #fff;
      color: var(--bgm-ink);
      font: inherit;
      white-space: nowrap;
      cursor: pointer;
      transition: background .16s, border-color .16s, color .16s;
    }
    #${SETTINGS_ID} #${API_RELAY_ID} .biligumi-button:hover,
    #${PANEL_ID} #${API_RELAY_ID} .biligumi-button:hover {
      border-color: var(--bgm-pink);
      background: #fff7f9;
      color: var(--bgm-pink);
    }
    #${SETTINGS_ID} #${API_RELAY_ID} .biligumi-button.primary,
    #${PANEL_ID} #${API_RELAY_ID} .biligumi-button.primary {
      border-color: var(--bgm-pink);
      background: var(--bgm-pink);
      color: #fff;
      font-weight: 600;
    }
    #${SETTINGS_ID} #${API_RELAY_ID} .biligumi-button.primary:hover,
    #${PANEL_ID} #${API_RELAY_ID} .biligumi-button.primary:hover {
      border-color: #c25f75;
      background: #c25f75;
      color: #fff;
    }
    #${SETTINGS_ID} #${API_RELAY_ID} .biligumi-button.danger,
    #${PANEL_ID} #${API_RELAY_ID} .biligumi-button.danger {
      border-color: #d96363;
      background: #d96363;
      color: #fff;
      font-weight: 600;
    }
    #${SETTINGS_ID} #${API_RELAY_ID} .biligumi-button.danger:hover,
    #${PANEL_ID} #${API_RELAY_ID} .biligumi-button.danger:hover {
      border-color: #c94e4e;
      background: #c94e4e;
      color: #fff;
    }
    #${SETTINGS_ID} #${API_RELAY_ID} .biligumi-button:disabled,
    #${PANEL_ID} #${API_RELAY_ID} .biligumi-button:disabled {
      cursor: not-allowed;
      opacity: .55;
    }

    #${PANEL_ID} {
      box-shadow: 0 4px 18px rgba(23, 27, 38, 0.08);
    }
    #${PANEL_ID} * { box-sizing: border-box; }
    #${SUBJECT_INFO_ID} * { box-sizing: border-box; }
    #${CHARACTER_STRIP_ID} * { box-sizing: border-box; }
    #${PANEL_ID} button,
    #${PANEL_ID} input,
    #${PANEL_ID} select {
      font: inherit;
    }
    #${SUBJECT_INFO_ID} {
      margin: 14px 0 18px;
      padding: 0;
      border: 0;
      background: transparent;
      color: var(--bgm-ink);
    }
    #${SUBJECT_INFO_ID}.biligumi-subject-overview {
      display: grid;
      grid-template-columns: minmax(148px, 190px) minmax(0, 1fr);
      gap: 18px;
      align-items: start;
      padding: 14px 0 18px;
      border-top: 1px solid #edf0f5;
      border-bottom: 1px solid #edf0f5;
    }
    .left-container.biligumi-subject-side-layout {
      display: grid !important;
      grid-template-columns: minmax(150px, 188px) minmax(0, 1fr);
      column-gap: 16px;
      align-items: start;
      grid-auto-flow: row;
    }
    .left-container.biligumi-subject-side-layout > .video-info-container,
    .left-container.biligumi-subject-side-layout > .video-info,
    .left-container.biligumi-subject-side-layout > #viewbox_report {
      grid-column: 2;
      grid-row: 1;
      min-width: 0;
      width: 100% !important;
    }
    .left-container.biligumi-subject-side-layout > #${SUBJECT_INFO_ID} {
      grid-column: 1;
      grid-row: 1 / span 999;
      min-width: 0;
      margin: 0 0 18px;
    }
    .left-container.biligumi-subject-side-layout > #playerWrap {
      grid-column: 2;
      grid-row: 2;
      min-width: 0;
      width: 100% !important;
    }
    .left-container.biligumi-subject-side-layout > #playerWrap > #bilibili-player {
      width: 100% !important;
    }
    .left-container.biligumi-subject-side-layout > .video-toolbar-container,
    .left-container.biligumi-subject-side-layout > #arc_toolbar_report {
      grid-column: 2;
      grid-row: 3;
      min-width: 0;
      width: 100% !important;
    }
    .left-container.biligumi-subject-side-layout > #${CHARACTER_STRIP_ID},
    .left-container.biligumi-subject-side-layout > .video-tag-container,
    .left-container.biligumi-subject-side-layout > .tag-panel,
    .left-container.biligumi-subject-side-layout > .left-container-under-player,
    .left-container.biligumi-subject-side-layout > .video-desc-container,
    .left-container.biligumi-subject-side-layout > .video-note-container,
    .left-container.biligumi-subject-side-layout > .comment-m,
    .left-container.biligumi-subject-side-layout > #comment,
    .left-container.biligumi-subject-side-layout > .reply-warp,
    .left-container.biligumi-subject-side-layout > .reply-wrap,
    .left-container.biligumi-subject-side-layout > [class*='video-tag'],
    .left-container.biligumi-subject-side-layout > [class*='VideoTag'],
    .left-container.biligumi-subject-side-layout > [class*='reply'],
    .left-container.biligumi-subject-side-layout > [class*='comment'],
    .left-container.biligumi-subject-side-layout > [class*='Comment'] {
      grid-column: 2;
      min-width: 0;
      width: 100% !important;
    }
    #${SUBJECT_INFO_ID}.biligumi-subject-sidebar {
      display: block;
      padding: 0;
      border-top: 0;
      border-bottom: 0;
    }
    #${SUBJECT_INFO_ID}.biligumi-subject-sidebar .biligumi-subject-cover-wrap {
      width: 100%;
    }
    #${SUBJECT_INFO_ID}.biligumi-subject-sidebar .biligumi-subject-info-main {
      margin-top: 12px;
    }
    #${SUBJECT_INFO_ID}.biligumi-subject-sidebar .biligumi-subject-info-title {
      font-size: 18px;
    }
    #${SUBJECT_INFO_ID}.biligumi-subject-sidebar .biligumi-subject-info-box {
      max-height: none;
      overflow: visible;
    }
    #${SUBJECT_INFO_ID}.biligumi-subject-sidebar .biligumi-subject-info-row {
      display: block;
      padding: 6px 0;
    }
    #${SUBJECT_INFO_ID}.biligumi-subject-sidebar .biligumi-subject-info-key {
      margin-bottom: 2px;
    }
    #${SUBJECT_INFO_ID}.biligumi-subject-official-compact {
      display: block;
      margin: 14px 0 18px;
      padding: 14px 0 12px;
      border-top: 1px solid #edf0f5;
      border-bottom: 1px solid #edf0f5;
    }
    #${SUBJECT_INFO_ID}.biligumi-subject-official-compact .biligumi-subject-info-box {
      max-height: none;
      overflow: visible;
    }
    #${SUBJECT_INFO_ID} .biligumi-subject-cover-wrap {
      min-width: 0;
    }
    #${SUBJECT_INFO_ID} .biligumi-subject-cover {
      display: block;
      width: 100%;
      aspect-ratio: 3 / 4.25;
      object-fit: cover;
      object-position: top center;
      border: 1px solid #d9dde4;
      background: #f7f8fa;
      box-shadow: 0 3px 10px rgba(23, 27, 38, 0.14);
    }
    #${SUBJECT_INFO_ID} .biligumi-subject-cover-placeholder {
      display: grid;
      place-items: center;
      color: #9aa4b2;
      font-size: 42px;
    }
    #${SUBJECT_INFO_ID} .biligumi-subject-name {
      margin-top: 8px;
      color: #18191c;
      font-size: 14px;
      line-height: 1.35;
      font-weight: 600;
      overflow-wrap: anywhere;
    }
    #${SUBJECT_INFO_ID} .biligumi-subject-info-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      margin-bottom: 8px;
    }
    #${SUBJECT_INFO_ID} .biligumi-subject-info-title {
      font-size: 20px;
      font-weight: 500;
      color: #18191c;
    }
    #${SUBJECT_INFO_ID} .biligumi-subject-info-more {
      color: #2f8cff;
      font-size: 13px;
      text-decoration: none;
      white-space: nowrap;
    }
    #${SUBJECT_INFO_ID} .biligumi-subject-info-box {
      max-height: 520px;
      overflow: auto;
      font-size: 14px;
      line-height: 1.42;
    }
    #${SUBJECT_INFO_ID} .biligumi-subject-info-row {
      display: grid;
      grid-template-columns: minmax(72px, max-content) minmax(0, 1fr);
      gap: 8px;
      padding: 7px 0;
      border-bottom: 1px solid #edf0f5;
    }
    #${SUBJECT_INFO_ID} .biligumi-subject-info-row:last-child {
      border-bottom: 0;
    }
    #${SUBJECT_INFO_ID} .biligumi-subject-info-key {
      color: #7b8794;
      white-space: nowrap;
    }
    #${SUBJECT_INFO_ID} .biligumi-subject-info-value {
      min-width: 0;
      color: #1f2329;
      overflow-wrap: anywhere;
    }
    #${SUBJECT_INFO_ID} .biligumi-subject-info-value a {
      color: #2080c0;
      text-decoration: none;
    }
    #${SUBJECT_INFO_ID} .biligumi-subject-info-value a:hover {
      color: #2f8cff;
    }
    #${SUBJECT_INFO_ID} .biligumi-subject-info-sep {
      color: #a0a8b2;
    }
    @media (max-width: 780px) {
      #${SUBJECT_INFO_ID}.biligumi-subject-overview {
        grid-template-columns: 116px minmax(0, 1fr);
        gap: 12px;
      }
      #${SUBJECT_INFO_ID} .biligumi-subject-info-title {
        font-size: 18px;
      }
      #${SUBJECT_INFO_ID} .biligumi-subject-info-row {
        grid-template-columns: 1fr;
        gap: 2px;
      }
    }
    #${CHARACTER_STRIP_ID} {
      width: 100%;
      margin: 14px 0 18px;
      padding: 0;
      border: 0;
      background: transparent;
      color: var(--bgm-ink);
    }
    #${CHARACTER_STRIP_ID} .biligumi-character-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      margin-bottom: 8px;
    }
    #${CHARACTER_STRIP_ID} .biligumi-character-title {
      font-size: 18px;
      font-weight: 500;
      color: #18191c;
    }
    #${CHARACTER_STRIP_ID} .biligumi-character-more {
      color: #2f8cff;
      font-size: 13px;
      text-decoration: none;
    }
    #${CHARACTER_STRIP_ID} .biligumi-character-list {
      display: flex;
      gap: 12px;
      overflow-x: auto;
      overflow-y: hidden;
      padding: 2px 2px 8px;
      scrollbar-width: thin;
    }
    #${CHARACTER_STRIP_ID} .biligumi-character-card {
      flex: 0 0 92px;
      min-width: 0;
      color: inherit;
    }
    #${CHARACTER_STRIP_ID} .biligumi-character-card a {
      color: inherit;
      text-decoration: none;
    }
    #${CHARACTER_STRIP_ID} .biligumi-character-card a:hover {
      color: #2f8cff;
    }
    #${CHARACTER_STRIP_ID} .biligumi-character-cover {
      width: 92px;
      height: 124px;
      border-radius: 8px;
      border: 1px solid #edf0f5;
      background: #f7f8fa;
      box-shadow: 0 4px 12px rgba(23, 27, 38, 0.08);
      object-fit: cover;
      object-position: top center;
      display: block;
      image-rendering: auto;
    }
    #${CHARACTER_STRIP_ID} .biligumi-character-placeholder {
      display: flex;
      align-items: center;
      justify-content: center;
      color: #9aa4b2;
      font-size: 28px;
    }
    #${CHARACTER_STRIP_ID} .biligumi-character-name {
      margin-top: 6px;
      color: #2080c0;
      font-size: 13px;
      line-height: 1.25;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    #${CHARACTER_STRIP_ID} .biligumi-character-relation {
      margin-top: 4px;
      color: #8a96a3;
      font-size: 12px;
      line-height: 1.2;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    #${CHARACTER_STRIP_ID} .biligumi-character-cv {
      margin-top: 4px;
      color: #6b7280;
      font-size: 12px;
      line-height: 1.25;
      overflow-wrap: anywhere;
      white-space: normal;
    }
    #${CHARACTER_STRIP_ID} .biligumi-character-empty {
      padding: 14px 16px;
      border-radius: 8px;
      background: #f7f8fa;
      color: #7b8794;
      font-size: 13px;
    }
    .biligumi-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      margin-bottom: 10px;
    }
    .biligumi-title {
      min-width: 0;
      font-weight: 650;
      font-size: 16px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .biligumi-actions {
      display: flex;
      align-items: center;
      gap: 6px;
      flex: 0 0 auto;
    }
    .biligumi-icon-btn,
    .biligumi-button {
      border: 1px solid var(--bgm-border);
      border-radius: 6px;
      background: #fff;
      color: var(--bgm-ink);
      cursor: pointer;
      transition: background .16s, border-color .16s, color .16s;
    }
    .biligumi-icon-btn {
      width: 30px;
      height: 30px;
      line-height: 28px;
      padding: 0;
      text-align: center;
    }
    .biligumi-button {
      min-height: 30px;
      padding: 4px 10px;
    }
    .biligumi-button.primary {
      border-color: var(--bgm-pink);
      background: var(--bgm-pink);
      color: #fff;
    }
    .biligumi-button:disabled,
    .biligumi-icon-btn:disabled {
      cursor: not-allowed;
      opacity: .55;
    }
    .biligumi-icon-btn:hover,
    .biligumi-button:hover {
      border-color: var(--bgm-blue);
      color: var(--bgm-blue);
    }
    .biligumi-button.primary:hover {
      border-color: #c25f75;
      background: #c25f75;
      color: #fff;
    }
    .biligumi-row {
      margin-top: 10px;
    }
    .biligumi-label {
      margin-bottom: 5px;
      color: var(--bgm-muted);
      font-size: 12px;
    }
    .biligumi-field {
      display: flex;
      gap: 8px;
    }
    .biligumi-field input,
    .biligumi-field select,
    .biligumi-progress-input {
      min-width: 0;
      width: 100%;
      height: 32px;
      padding: 4px 8px;
      border: 1px solid var(--bgm-border);
      border-radius: 6px;
      background: #fff;
      color: var(--bgm-ink);
    }
    .biligumi-status-grid {
      display: grid;
      grid-template-columns: minmax(88px, 1fr) minmax(78px, .8fr);
      gap: 8px;
    }
    .biligumi-stars {
      display: flex;
      align-items: center;
      flex-wrap: wrap;
      gap: 2px;
    }
    .biligumi-star {
      border: 0;
      padding: 0 1px;
      background: transparent;
      color: #d4d8df;
      cursor: pointer;
      font-size: 18px;
      line-height: 1.1;
    }
    .biligumi-star.active {
      color: #f06a2a;
    }
    .biligumi-meta {
      display: flex;
      flex-wrap: wrap;
      gap: 8px 12px;
      color: var(--bgm-muted);
      font-size: 12px;
    }
    .biligumi-meta strong {
      color: var(--bgm-ink);
    }
    .biligumi-progress-bar {
      position: relative;
      height: 10px;
      overflow: hidden;
      border-radius: 999px;
      background: #edf0f5;
    }
    .biligumi-progress-bar span {
      display: block;
      height: 100%;
      width: 0%;
      border-radius: inherit;
      background: linear-gradient(90deg, #38a2ff, #72d16f);
    }
    .biligumi-episode-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(32px, 1fr));
      gap: 5px;
      max-height: 124px;
      overflow: auto;
      padding-right: 2px;
    }
    .biligumi-episode {
      height: 26px;
      border: 1px solid #c8ddff;
      border-radius: 6px;
      background: #edf5ff;
      color: #1167d8;
      cursor: pointer;
      font-size: 12px;
      transition: background .14s ease, border-color .14s ease, color .14s ease;
    }
    .biligumi-episode:hover {
      border-color: #77adff;
      background: #dfeeff;
    }
    .biligumi-episode.unaired {
      border-color: #d9d9d9;
      background: #f0f0f0;
      color: #9a9a9a;
    }
    .biligumi-episode.unaired:hover {
      border-color: #c8c8c8;
      background: #e4e4e4;
    }
    .biligumi-episode.onair {
      border-color: #7bc89a;
      background: #e8f7ee;
      color: #1f8a4c;
    }
    .biligumi-episode.onair:hover {
      border-color: #5bb884;
      background: #d5f0e0;
    }
    .biligumi-episode.done {
      border-color: #4d8df7;
      background: #4d8df7;
      color: #fff;
    }
    .biligumi-episode.done:hover {
      border-color: #3a7de8;
      background: #3a7de8;
    }
    .biligumi-episode.current {
      outline: 2px solid var(--bgm-pink);
      outline-offset: 1px;
    }
    .biligumi-episode-tip {
      position: fixed;
      display: none;
      width: 220px;
      background: #fff;
      border: 1px solid #eadfe3;
      border-radius: 8px;
      box-shadow: 0 8px 24px rgba(0, 0, 0, .18);
      overflow: hidden;
      pointer-events: none;
      z-index: 2147483646;
      font-size: 12px;
      color: #444;
    }
    .biligumi-episode-tip-head {
      padding: 6px 10px;
      background: #d9758c;
      color: #fff;
      font-weight: 600;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .biligumi-episode-tip-body {
      display: flex;
      flex-direction: column;
      gap: 4px;
      padding: 8px 10px;
    }
    .biligumi-episode-tip-row {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .biligumi-episode-tip-foot {
      padding: 6px 10px;
      border-top: 1px solid #f0e6ea;
      color: #999;
    }
    .biligumi-long-video-hint {
      display: flex;
      flex-direction: column;
      gap: 8px;
      margin-bottom: 8px;
      padding: 10px 10px 9px;
      border: 1px dashed #e8a3b2;
      border-radius: 8px;
      background: #fff7f9;
      color: #925368;
      font-size: 13px;
      line-height: 1.45;
    }
    .biligumi-long-video-hint-text {
      min-width: 0;
    }
    .biligumi-long-video-hint-actions {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 6px;
    }
    .biligumi-long-video-hint-meta {
      color: #a06b7a;
      font-size: 12px;
    }
    .biligumi-long-video-hint .biligumi-button {
      min-height: 28px;
      padding: 3px 10px;
      margin-left: 0;
      font-size: 12px;
      font-weight: 600;
      vertical-align: middle;
    }
    .biligumi-long-video-bind-prompt {
      border: 1px solid #e8a3b2;
      border-radius: 8px;
      background: #fff7f9;
    }
    .biligumi-long-video-bind-prompt-text {
      color: var(--bgm-ink);
      font-size: 13px;
      line-height: 1.5;
    }
    .biligumi-long-video-bind-prompt-help {
      margin-top: 5px;
      color: var(--bgm-muted);
      font-size: 12px;
      line-height: 1.4;
    }
    .biligumi-long-video-bind-prompt-actions {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: 7px;
      margin-top: 9px;
    }
    .biligumi-long-video-wait-indicator {
      display: inline-block;
      width: 0.7em;
      height: 0.7em;
      margin-right: 6px;
      border: 2px solid #e8a3b2;
      border-top-color: #c45a78;
      border-radius: 50%;
      vertical-align: -0.05em;
      animation: biligumi-long-video-spin 0.8s linear infinite;
    }
    @keyframes biligumi-long-video-spin {
      to { transform: rotate(360deg); }
    }
    .biligumi-search-results {
      display: grid;
      gap: 6px;
    }
    .biligumi-search-results-head,
    .biligumi-search-results-actions {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .biligumi-search-results-head {
      justify-content: space-between;
      color: var(--bgm-muted);
      font-size: 12px;
    }
    .biligumi-search-results-actions {
      justify-content: flex-end;
    }
    .biligumi-search-results-actions .biligumi-button {
      min-height: 26px;
      padding: 2px 8px;
      font-size: 12px;
    }
    .biligumi-result {
      display: grid;
      grid-template-columns: 44px minmax(0, 1fr) max-content;
      gap: 8px;
      align-items: center;
      padding: 6px;
      border: 1px solid var(--bgm-border);
      border-radius: 7px;
      background: var(--bgm-soft);
      min-width: 0;
    }
    .biligumi-result:hover {
      border-color: #f0c2cc;
    }
    .biligumi-result img {
      width: 44px;
      height: 58px;
      object-fit: cover;
      border-radius: 4px;
      background: #e8ebf0;
    }
    .biligumi-result-name {
      min-width: 0;
      font-weight: 600;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .biligumi-result-body {
      min-width: 0;
      overflow: hidden;
    }
    .biligumi-result .biligumi-button {
      justify-self: end;
      white-space: nowrap;
    }
    .biligumi-result-sub {
      margin-top: 2px;
      color: var(--bgm-muted);
      font-size: 12px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .biligumi-lite-note {
      margin: 0 0 8px;
      color: var(--bgm-muted);
      font-size: 12px;
      line-height: 1.35;
    }
    .biligumi-lite-results {
      display: grid;
      gap: 5px;
    }
    .biligumi-lite-result {
      display: grid;
      grid-template-columns: 38px minmax(0, 1fr) max-content;
      gap: 8px;
      align-items: center;
      padding: 6px 7px;
      border: 1px solid var(--bgm-border);
      border-radius: 6px;
      background: var(--bgm-soft);
      min-width: 0;
    }
    .biligumi-lite-result:hover {
      border-color: #f0c2cc;
    }
    .biligumi-lite-cover {
      width: 38px;
      height: 50px;
      border-radius: 5px;
      background: #e8ebf0;
      object-fit: cover;
      overflow: hidden;
    }
    .biligumi-lite-cover-placeholder {
      display: grid;
      place-items: center;
      color: #9aa7b5;
      font-size: 16px;
      font-weight: 700;
    }
    .biligumi-lite-name {
      min-width: 0;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: #5a6d82;
      font-weight: 600;
      font-size: 13px;
    }
    .biligumi-lite-sub {
      margin-top: 1px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
      color: var(--bgm-muted);
      font-size: 11px;
    }
    .biligumi-lite-open {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      min-height: 26px;
      padding: 3px 9px;
      border: 1px solid var(--bgm-pink);
      border-radius: 6px;
      background: var(--bgm-pink);
      color: #fff;
      text-decoration: none;
      white-space: nowrap;
      font-size: 12px;
    }
    .biligumi-lite-open:hover {
      border-color: #c25f75;
      background: #c25f75;
      color: #fff;
    }
    .biligumi-lite-actions {
      display: flex;
      align-items: center;
      gap: 5px;
      justify-self: end;
      white-space: nowrap;
    }
    .biligumi-lite-bind {
      min-height: 26px;
      padding: 3px 9px;
      border: 1px solid var(--bgm-border);
      border-radius: 6px;
      background: #fff;
      color: #5a6d82;
      cursor: pointer;
      font-size: 12px;
      line-height: 1.45;
    }
    .biligumi-lite-bind:hover {
      border-color: var(--bgm-blue);
      color: var(--bgm-blue);
    }
    .biligumi-notice {
      margin-top: 10px;
      padding: 8px 9px;
      border: 1px solid #f0dfae;
      border-radius: 8px;
      background: #fff8e7;
      color: #8a6200;
      font-size: 12px;
    }
    .biligumi-notice.error {
      border-color: #f3c4cd;
      background: #fff0f2;
      color: #bd2441;
    }
    .biligumi-update-banner {
      margin: 10px 0 0;
      padding: 10px;
      border: 1px solid #efc4cc;
      border-radius: 8px;
      background: #fff7f9;
      color: #6f3b4a;
    }
    .biligumi-update-banner-title {
      color: #c25f75;
      font-size: 13px;
      font-weight: 700;
    }
    .biligumi-update-banner-copy {
      margin-top: 3px;
      color: #7b5964;
      font-size: 12px;
      line-height: 1.45;
    }
    .biligumi-update-banner-actions {
      display: flex;
      flex-wrap: wrap;
      gap: 7px;
      margin-top: 8px;
    }
    #${PANEL_ID} .biligumi-update-banner .biligumi-update-banner-actions .biligumi-button {
      min-height: 28px;
      padding: 3px 9px;
      border-radius: 6px;
      font-size: 12px;
    }
    .biligumi-update-banner-actions .biligumi-button.dismiss {
      border-color: transparent;
      background: transparent;
      color: #7b8794;
    }
    .biligumi-update-banner-actions .biligumi-button.dismiss:hover {
      border-color: #dfe3e8;
      background: #fff;
      color: var(--bgm-blue);
    }
    .biligumi-foot {
      display: flex;
      flex-wrap: wrap;
      align-items: baseline;
      justify-content: space-between;
      gap: 3px 10px;
      margin-top: 10px;
      color: var(--bgm-muted);
      font-size: 12px;
    }
    .biligumi-foot a {
      color: var(--bgm-blue);
      text-decoration: none;
    }
    .biligumi-foot-links {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: 3px 10px;
      margin-left: auto;
    }
    #${PANEL_ID}.biligumi-panel {
      /* Bilibili's mini player is inside a grid stacking context at z-index 3. */
      z-index: 1;
      --bgm-card-blue: #fff;
      --bgm-card-blue-top: #f0f0f0;
      --bgm-card-border: #dfe3e8;
      --bgm-line: rgba(210, 216, 224, .78);
      --bgm-link: #1489d4;
      --bgm-hot: #e96b2d;
      --bgm-pink-btn: #d9758c;
      padding: 0;
      overflow: hidden;
      border: 1px solid var(--bgm-card-border);
      border-radius: 14px;
      background: #fff;
      color: #5f6f80;
      box-shadow: 0 10px 24px rgba(52, 64, 84, .14);
      font-family: Arial, "Microsoft YaHei", sans-serif;
    }
    #${PANEL_ID}.biligumi-panel-under-bili-overlay {
      z-index: 0;
    }
    #${PANEL_ID} .biligumi-head {
      margin: 0;
      padding: 12px 14px 11px;
      background: linear-gradient(#f7f7f7, var(--bgm-card-blue-top));
      border-bottom: 1px solid #e2e5e8;
      cursor: pointer;
    }
    #${PANEL_ID} .biligumi-title {
      font-size: 15px;
      font-weight: 650;
      color: #4f6072;
    }
    #${PANEL_ID} .biligumi-actions {
      cursor: default;
    }
    #${PANEL_ID} .biligumi-icon-btn {
      min-width: 24px;
      width: auto;
      height: 24px;
      line-height: 22px;
      padding: 0 6px;
      border-color: rgba(131, 161, 194, .55);
      border-radius: 6px;
      background: rgba(255, 255, 255, .48);
      color: #4a789d;
      font-size: 13px;
      transition: background .16s ease, border-color .16s ease, color .16s ease;
    }
    #${PANEL_ID} .biligumi-icon-btn:hover {
      border-color: #86add7;
      background: #edf5ff;
      color: #2274b8;
    }
    #${PANEL_ID} .biligumi-card-body {
      padding: 10px 14px 14px;
      background: #fff;
    }
    #${PANEL_ID} .biligumi-card-body.biligumi-score-simple {
      padding-bottom: 8px;
    }
    #${PANEL_ID} .biligumi-row {
      margin-top: 0;
      padding: 9px 0;
      border-top: 1px solid var(--bgm-line);
    }
    #${PANEL_ID} .biligumi-row:first-child {
      border-top: 0;
      padding-top: 0;
    }
    #${PANEL_ID} .biligumi-row.biligumi-inline-confirm {
      margin-top: 10px;
      padding: 10px 12px;
      border: 1px solid #e8a3b2;
      border-radius: 8px;
      background: #fff7f9;
    }
    #${PANEL_ID} .biligumi-row.biligumi-inline-confirm:first-child {
      margin-top: 0;
      padding-top: 10px;
      border-top: 1px solid #e8a3b2;
    }
    #${PANEL_ID} .biligumi-inline-confirm-text {
      color: var(--bgm-ink);
      font-size: 13px;
      line-height: 1.5;
      white-space: pre-line;
    }
    #${PANEL_ID} .biligumi-collection-binding-editor {
      display: grid;
      gap: 10px;
      min-width: 0;
      margin-top: 12px;
    }
    #${PANEL_ID} .biligumi-collection-binding-editor label {
      display: grid;
      gap: 7px;
      color: #61545c;
      font-size: 12px;
      font-weight: 600;
    }
    #${PANEL_ID} .biligumi-collection-start-control {
      position: relative;
      display: block;
      min-width: 0;
    }
    #${PANEL_ID} .biligumi-collection-start-control::after {
      content: "";
      position: absolute;
      top: 14px;
      right: 14px;
      width: 7px;
      height: 7px;
      border-right: 1.5px solid #b86b81;
      border-bottom: 1.5px solid #b86b81;
      transform: rotate(45deg);
      pointer-events: none;
    }
    #${PANEL_ID} .biligumi-collection-binding-editor select {
      display: block;
      appearance: none;
      width: 100%;
      max-width: 100%;
      min-width: 0;
      height: 38px;
      padding: 0 36px 0 12px;
      border: 1px solid #e4cdd5;
      border-radius: 8px;
      background: #fff;
      color: var(--bgm-ink);
      font-size: 13px;
      font-weight: 500;
      line-height: normal;
      text-overflow: ellipsis;
      cursor: pointer;
      transition: border-color .16s ease, box-shadow .16s ease;
    }
    #${PANEL_ID} .biligumi-collection-binding-editor select:hover {
      border-color: #cd92a3;
    }
    #${PANEL_ID} .biligumi-collection-binding-editor select:focus-visible {
      outline: 2px solid var(--bgm-pink);
      outline-offset: 2px;
      border-color: var(--bgm-pink);
      box-shadow: 0 0 0 4px rgba(217, 117, 140, .1);
    }
    #${PANEL_ID} .biligumi-collection-binding-editor .biligumi-collection-binding-preview {
      padding-top: 9px;
      border-top: 1px solid rgba(217, 117, 140, .18);
      color: #69717d;
      font-size: 12px;
      line-height: 1.7;
      overflow-wrap: anywhere;
    }
    #${PANEL_ID} .biligumi-collection-mapping-hint {
      margin: 10px 14px 0;
      padding: 10px 12px;
      border-color: #e6e9ef;
      background: #fafbfc;
      color: #5f6f80;
      line-height: 1.6;
    }
    #${PANEL_ID} .biligumi-collection-mapping-heading {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 6px 12px;
      margin-bottom: 6px;
      color: #526171;
      font-weight: 600;
    }
    #${PANEL_ID} .biligumi-collection-mapping-hint .biligumi-collection-mapping-edit {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 5px;
      flex: 0 0 auto;
      min-height: 28px;
      padding: 3px 9px;
      border: 1px solid #ead6dd;
      border-radius: 6px;
      background: #fff;
      color: #a9506a;
      font-size: 12px;
      font-weight: 500;
      line-height: 20px;
      white-space: nowrap;
    }
    #${PANEL_ID} .biligumi-collection-mapping-hint .biligumi-collection-mapping-edit:hover {
      border-color: #d99caf;
      background: #fff2f6;
      color: #a04460;
    }
    #${PANEL_ID} .biligumi-collection-mapping-edit:focus-visible {
      outline: 2px solid var(--bgm-pink);
      outline-offset: 2px;
    }
    #${PANEL_ID} .biligumi-collection-mapping-edit svg {
      width: 13px;
      height: 13px;
      flex: 0 0 auto;
      pointer-events: none;
    }
    #${PANEL_ID} .biligumi-collection-mapping-detail {
      overflow-wrap: anywhere;
    }
    #${PANEL_ID} .biligumi-collection-mapping-help {
      margin-top: 3px;
      color: #7b8794;
      font-size: 11px;
    }
    #${PANEL_ID} .biligumi-inline-confirm-actions button:disabled {
      opacity: .45;
      cursor: not-allowed;
    }
    #${PANEL_ID} .biligumi-inline-confirm-actions {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: 7px;
      margin-top: 9px;
    }
    #${PANEL_ID} .biligumi-inline-confirm .biligumi-inline-confirm-actions .biligumi-button {
      min-height: 28px;
      padding: 3px 10px;
      border: 1px solid var(--bgm-border);
      border-radius: 6px;
      background: #fff;
      color: var(--bgm-ink);
      font-size: 12px;
      white-space: nowrap;
    }
    #${PANEL_ID} .biligumi-inline-confirm .biligumi-inline-confirm-actions .biligumi-button:hover {
      border-color: var(--bgm-pink);
      background: #fff7f9;
      color: var(--bgm-pink);
    }
    #${PANEL_ID} .biligumi-inline-confirm .biligumi-inline-confirm-actions .biligumi-button.primary {
      border-color: var(--bgm-pink);
      background: var(--bgm-pink);
      color: #fff;
      font-weight: 600;
    }
    #${PANEL_ID} .biligumi-inline-confirm .biligumi-inline-confirm-actions .biligumi-button.primary:hover {
      border-color: #c25f75;
      background: #c25f75;
      color: #fff;
    }
    #${PANEL_ID} .biligumi-inline-confirm .biligumi-inline-confirm-actions .biligumi-button.danger {
      border-color: #d96363;
      background: #d96363;
      color: #fff;
      font-weight: 600;
    }
    #${PANEL_ID} .biligumi-inline-confirm .biligumi-inline-confirm-actions .biligumi-button.danger:hover {
      border-color: #c94e4e;
      background: #c94e4e;
      color: #fff;
    }
    #${PANEL_ID} .biligumi-row.biligumi-score-row.simple {
      padding-bottom: 2px;
    }
    #${PANEL_ID} .biligumi-label {
      margin-bottom: 5px;
      color: #6d7886;
      font-size: 14px;
    }
    #${PANEL_ID} .biligumi-current {
      color: var(--bgm-link);
      font-size: 14px;
      line-height: 1.45;
    }
    #${PANEL_ID} .biligumi-current button {
      border: 0;
      padding: 0;
      background: transparent;
      color: var(--bgm-link);
      cursor: pointer;
      font-size: 13px;
    }
    #${PANEL_ID} .biligumi-current button:hover {
      color: #0f6aad;
      text-decoration: underline;
    }
    #${PANEL_ID} .biligumi-current-meta {
      color: #7b8794;
      font-size: 13px;
    }
    #${PANEL_ID} .biligumi-collection-delete-confirm {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      flex-wrap: wrap;
      margin-top: 9px;
      padding: 9px 10px;
      border: 1px solid #efc4cc;
      border-radius: 8px;
      background: #fff7f9;
    }
    #${PANEL_ID} .biligumi-collection-delete-copy {
      min-width: 0;
      flex: 1 1 190px;
    }
    #${PANEL_ID} .biligumi-collection-delete-title {
      color: #bd2441;
      font-size: 13px;
      font-weight: 700;
    }
    #${PANEL_ID} .biligumi-collection-delete-detail {
      margin-top: 2px;
      color: #7b5962;
      font-size: 12px;
      line-height: 1.4;
    }
    #${PANEL_ID} .biligumi-collection-delete-actions {
      display: flex;
      gap: 6px;
      margin-left: auto;
    }
    #${PANEL_ID} .biligumi-collection-delete-actions .biligumi-button {
      min-height: 28px;
      padding: 3px 9px;
      font-size: 12px;
      white-space: nowrap;
    }
    #${PANEL_ID} .biligumi-collection-delete-actions .danger {
      border-color: #d96363;
      background: #d96363;
      color: #fff;
    }
    #${PANEL_ID} .biligumi-collection-delete-actions .danger:hover {
      border-color: #c94e4e;
      background: #c94e4e;
      color: #fff;
    }
    #${PANEL_ID} .biligumi-collection-box {
      display: grid;
      grid-template-columns: repeat(5, minmax(0, 1fr));
      overflow: hidden;
      border: 1px solid #d9dde4;
      border-radius: 999px;
      background: #fff;
      box-shadow: 0 2px 8px rgba(52, 64, 84, .08);
    }
    #${PANEL_ID} .biligumi-collection-box button {
      min-width: 0;
      height: 34px;
      border: 0;
      border-left: 1px solid #e2e5e8;
      background: transparent;
      color: #596a7a;
      cursor: pointer;
      font-size: 14px;
      transition: background .16s ease, color .16s ease;
    }
    #${PANEL_ID} .biligumi-collection-box button:first-child {
      border-left: 0;
    }
    #${PANEL_ID} .biligumi-collection-box button:hover {
      background: #edf5ff;
      color: var(--bgm-link);
    }
    #${PANEL_ID} .biligumi-card-line {
      border-top: 1px solid var(--bgm-line);
      margin: 8px 0;
    }
    #${PANEL_ID} .biligumi-rate-line {
      display: flex;
      align-items: center;
      gap: 5px;
      min-width: 0;
    }
    #${PANEL_ID} .biligumi-rate-text {
      color: #db4561;
      font-weight: 700;
    }
    #${PANEL_ID} .biligumi-stars {
      gap: 0;
      flex-wrap: nowrap;
    }
    #${PANEL_ID} .biligumi-star {
      font-size: 20px;
      color: #b7c7d6;
      text-shadow: 0 1px rgba(255,255,255,.65);
      transition: color .12s ease, transform .12s ease;
    }
    #${PANEL_ID} .biligumi-star.active,
    #${PANEL_ID} .biligumi-star.preview {
      color: var(--bgm-hot);
    }
    #${PANEL_ID} .biligumi-star:hover,
    #${PANEL_ID} .biligumi-star:focus-visible {
      transform: translateY(-1px);
    }
    #${PANEL_ID} .biligumi-rate-clear,
    #${SETTINGS_ID} .biligumi-rate-clear {
      width: 16px;
      height: 16px;
      border: 0;
      border-radius: 999px;
      padding: 0;
      display: inline-grid;
      place-items: center;
      background: linear-gradient(#bfc3c8, #9298a0);
      color: #fff;
      cursor: pointer;
      font-size: 14px;
      font-weight: 700;
      line-height: 1;
      box-shadow: inset 0 1px rgba(255,255,255,.55);
    }
    #${PANEL_ID} .biligumi-rate-clear:hover,
    #${SETTINGS_ID} .biligumi-rate-clear:hover {
      background: linear-gradient(#aeb4bb, #7d858f);
    }
    #${PANEL_ID} .biligumi-progress-wrap {
      display: grid;
      grid-template-columns: 1fr auto;
      gap: 10px;
      align-items: center;
    }
    #${PANEL_ID} .biligumi-progress-bar {
      height: 28px;
      border: 1px solid #c3cedd;
      border-radius: 5px;
      background: rgba(255,255,255,.58);
    }
    #${PANEL_ID} .biligumi-progress-bar span {
      background: linear-gradient(135deg, #08a9fa 0%, #0cb5ff 42%, #25d5fb 42%, #179deb 100%);
    }
    #${PANEL_ID} .biligumi-progress-edit {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      align-items: center;
      margin-top: 8px;
    }
    #${PANEL_ID} .biligumi-progress-value {
      display: flex;
      align-items: center;
      gap: 0;
      min-width: 0;
    }
    #${PANEL_ID} .biligumi-progress-input {
      width: 48px;
      max-width: 48px;
      height: 30px;
      padding: 0 2px;
      border-color: #b6c4d4;
      background: rgba(255,255,255,.75);
      color: #344252;
      font-size: 13px;
      line-height: 30px;
      text-align: center;
      box-sizing: border-box;
    }
    #${PANEL_ID} .biligumi-progress-slash {
      flex: 0 0 auto;
      margin: 0 3px 0 2px;
      color: #344252;
      font-size: 13px;
      line-height: 30px;
      font-weight: 400;
    }
    #${PANEL_ID} .biligumi-progress-total {
      display: inline-flex;
      align-items: center;
      justify-content: flex-start;
      min-width: 1.6em;
      height: 30px;
      padding: 0;
      color: #344252;
      font-size: 13px;
      line-height: 30px;
      font-weight: 400;
      text-align: left;
      white-space: nowrap;
      box-sizing: border-box;
    }
    #${PANEL_ID} .biligumi-progress-edit .biligumi-button.primary {
      width: 48px;
      min-width: 48px;
      max-width: 48px;
      min-height: 30px;
      height: 30px;
      padding: 0;
      border-radius: 6px;
      font-size: 12px;
      font-weight: 600;
      box-sizing: border-box;
    }
    #${PANEL_ID} .biligumi-episode-head {
      display: flex;
      justify-content: space-between;
      gap: 10px;
      align-items: center;
      margin-bottom: 2px;
    }
    #${PANEL_ID} .biligumi-episode-head > .biligumi-label {
      margin-bottom: 0;
      font-size: 15px;
      font-weight: 400;
      color: #4b5563;
    }
    #${PANEL_ID} .biligumi-progress-summary {
      margin-left: auto;
      color: #7b8794;
      font-size: 12px;
      white-space: nowrap;
      text-align: right;
    }
    #${PANEL_ID} .biligumi-auto-progress-mode {
      position: relative;
      display: grid;
      grid-template-columns: 1fr 1fr;
      width: 112px;
      height: 28px;
      flex: 0 0 auto;
      padding: 2px;
      border: 1px solid #dfe6ef;
      border-radius: 999px;
      background: #f7f8fa;
      box-shadow: inset 0 1px 2px rgba(48, 62, 77, .08);
    }
    #${PANEL_ID} .biligumi-auto-progress-mode::before {
      content: "";
      position: absolute;
      top: 2px;
      bottom: 2px;
      left: 2px;
      width: calc(50% - 2px);
      border-radius: 999px;
      background: #fff;
      box-shadow: 0 1px 4px rgba(48, 62, 77, .18);
      transition: transform .18s ease;
    }
    #${PANEL_ID} .biligumi-auto-progress-mode.paused::before {
      transform: translateX(100%);
    }
    #${PANEL_ID} .biligumi-auto-progress-mode-btn {
      position: relative;
      z-index: 1;
      border: 0;
      padding: 0;
      background: transparent;
      color: #7f8792;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
    }
    #${PANEL_ID} .biligumi-auto-progress-mode-btn.active {
      color: #d9758c;
    }
    #${PANEL_ID} .biligumi-auto-progress-mode[data-disabled="1"] {
      opacity: .55;
      pointer-events: none;
    }
    #${PANEL_ID} .biligumi-button.primary {
      min-height: 32px;
      border: 0;
      border-radius: 999px;
      background: var(--bgm-pink-btn);
      color: #fff;
      font-weight: 700;
    }
    #${PANEL_ID} .biligumi-score-box {
      display: grid;
      grid-template-columns: 48px 1fr;
      gap: 8px;
      align-items: start;
    }
    #${PANEL_ID} .biligumi-score-content {
      min-width: 0;
    }
    #${PANEL_ID} .biligumi-score-head {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto;
      gap: 8px;
      align-items: start;
    }
    #${PANEL_ID} .biligumi-score-summary {
      min-width: 0;
    }
    #${PANEL_ID} .biligumi-score-icon {
      width: 45px;
      height: 38px;
      border-radius: 5px;
      background: linear-gradient(135deg, #e8a3b5, #d9758c);
      color: #fff;
      font-weight: 700;
      display: grid;
      place-items: center;
      box-shadow: inset 0 0 0 2px rgba(255,255,255,.48);
    }
    #${PANEL_ID} .biligumi-score-main {
      color: #7f8792;
      font-size: 13px;
    }
    #${PANEL_ID} .biligumi-score-value {
      color: #d9758c;
      font-size: 20px;
      font-weight: 800;
    }
    #${PANEL_ID} .biligumi-score-extra {
      margin-top: 2px;
      color: #7f8792;
      font-size: 12px;
    }
    #${PANEL_ID} .biligumi-score-mode {
      position: relative;
      display: grid;
      grid-template-columns: 1fr 1fr;
      width: 104px;
      height: 26px;
      padding: 2px;
      border: 1px solid #dfe6ef;
      border-radius: 999px;
      background: #f7f8fa;
      box-shadow: inset 0 1px 2px rgba(48, 62, 77, .08);
    }
    #${PANEL_ID} .biligumi-score-mode::before {
      content: "";
      position: absolute;
      top: 2px;
      bottom: 2px;
      left: 2px;
      width: calc(50% - 2px);
      border-radius: 999px;
      background: #fff;
      box-shadow: 0 1px 4px rgba(48, 62, 77, .18);
      transition: transform .18s ease;
    }
    #${PANEL_ID} .biligumi-score-mode.complex::before {
      transform: translateX(100%);
    }
    #${PANEL_ID} .biligumi-score-mode-btn {
      position: relative;
      z-index: 1;
      border: 0;
      padding: 0;
      background: transparent;
      color: #7f8792;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
    }
    #${PANEL_ID} .biligumi-score-mode-btn.active {
      color: #d9758c;
    }
    #${PANEL_ID} .biligumi-histogram {
      display: grid;
      grid-template-columns: repeat(10, 1fr);
      align-items: end;
      gap: 5px;
      height: 112px;
      margin: 8px 8px 0;
    }
    #${PANEL_ID} .biligumi-hist-col {
      display: grid;
      align-items: end;
      gap: 3px;
      min-width: 0;
      color: #344252;
      text-align: center;
      font-size: 11px;
    }
    #${PANEL_ID} .biligumi-hist-bar {
      width: 100%;
      min-height: 2px;
      background: #397fb8;
      border-radius: 2px 2px 0 0;
    }
    #${PANEL_ID} .biligumi-hist-votes {
      margin-top: -2px;
      text-align: right;
      color: #7b8794;
      font-size: 14px;
    }
    #${PANEL_ID} .biligumi-hist-footer {
      display: flex;
      justify-content: space-between;
      gap: 8px;
      margin-top: 4px;
      color: #344252;
      font-size: 13px;
    }
    #${PANEL_ID} .biligumi-search-pane {
      padding: 10px 14px 14px;
      background: #fff;
    }
    #${PANEL_ID} .biligumi-search-field {
      display: grid;
      grid-template-columns: 1fr auto;
      gap: 6px 8px;
      align-items: center;
    }
    #${PANEL_ID} .biligumi-search-field input {
      grid-column: 1 / -1;
      height: 34px;
      padding: 4px 10px;
      border: 1px solid #b6c4d4;
      border-radius: 8px;
      background: rgba(255,255,255,.86);
      box-shadow: inset 0 1px 2px rgba(65, 87, 108, .08);
      appearance: none;
      -webkit-appearance: none;
      outline: none;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    #${PANEL_ID} .biligumi-search-field input:focus {
      border-color: #8aa9cc;
      box-shadow: 0 0 0 2px rgba(107, 153, 204, .18), inset 0 1px 2px rgba(65, 87, 108, .08);
    }
    #${PANEL_ID} .biligumi-search-button {
      min-height: 34px;
      height: 34px;
      min-width: 68px;
      padding: 0 16px;
      border: 1px solid #d27f99;
      border-radius: 8px;
      background: linear-gradient(#ee9ab1, #df7895);
      color: #fff;
      font-weight: 700;
      letter-spacing: 0;
      white-space: nowrap;
      transition: background .16s ease, border-color .16s ease, color .16s ease;
    }
    #${PANEL_ID} .biligumi-search-button:hover {
      border-color: #c86986;
      background: linear-gradient(#e890a9, #d96f8d);
      color: #fff;
    }
    #${PANEL_ID} .biligumi-search-actions {
      display: flex;
      justify-content: flex-end;
      align-items: center;
      gap: 6px;
    }
    #${PANEL_ID} .biligumi-search-web-button {
      border-color: #bfd0e4;
      background: #fff;
      color: #4a789d;
      font-weight: 600;
    }
    #${PANEL_ID} .biligumi-search-web-button:hover {
      border-color: #86add7;
      background: #edf5ff;
      color: #2274b8;
    }
    #${PANEL_ID} .biligumi-search-help {
      min-width: 0;
      color: #7b8794;
      font-size: 12px;
      line-height: 1.35;
    }
    #${PANEL_ID} .biligumi-field input,
    #${PANEL_ID} .biligumi-field select {
      border-color: #b6c4d4;
      background: rgba(255,255,255,.78);
    }
    #${PANEL_ID} .biligumi-foot {
      padding: 8px 14px 11px;
      border-top: 1px solid var(--bgm-line);
      background: #fff;
      color: #7b8794;
    }
    #${PANEL_ID} .biligumi-progress-slot {
      height: 4px;
      background: transparent;
      overflow: hidden;
    }
    #${PANEL_ID} .biligumi-load-bar {
      height: 100%;
      width: 0;
      background: linear-gradient(90deg, #f4a7b9, #e9829a);
      opacity: 0;
      transition: width .35s ease, opacity .25s ease;
    }
    #${PANEL_ID} .biligumi-progress-slot.active .biligumi-load-bar {
      opacity: 1;
    }
    #${PANEL_ID} .biligumi-progress-slot.indeterminate .biligumi-load-bar {
      width: 38% !important;
      transition: opacity .25s ease;
      animation: biligumi-progress-indeterminate 1.15s ease-in-out infinite;
    }
    @keyframes biligumi-progress-indeterminate {
      0% { transform: translateX(-110%); }
      100% { transform: translateX(280%); }
    }
    #${PANEL_ID} .biligumi-loading-skeleton {
      display: grid;
      gap: 10px;
      padding: 12px 14px 6px;
    }
    #${PANEL_ID} .biligumi-skel-block {
      border-radius: 6px;
      background: linear-gradient(90deg, #edf0f3 25%, #e0e6ec 50%, #edf0f3 75%);
      background-size: 200% 100%;
      animation: biligumi-skel-shimmer 1.4s linear infinite;
    }
    @keyframes biligumi-skel-shimmer {
      0% { background-position: 180% 0; }
      100% { background-position: -20% 0; }
    }
    #${PANEL_ID} .biligumi-skel-line { height: 14px; }
    #${PANEL_ID} .biligumi-skel-line.w-60 { width: 62%; }
    #${PANEL_ID} .biligumi-skel-line.w-40 { width: 44%; }
    #${PANEL_ID} .biligumi-skel-buttons { height: 30px; width: 86%; }
    #${PANEL_ID} .biligumi-skel-stars { height: 26px; width: 78%; }
    #${PANEL_ID} .biligumi-skel-grid {
      display: grid;
      grid-template-columns: repeat(6, 1fr);
      gap: 6px;
    }
    #${PANEL_ID} .biligumi-skel-ep { height: 26px; }
    #${PANEL_ID} .biligumi-skel-score { height: 200px; margin-top: 4px; }
    #${PANEL_ID} .biligumi-loading-skeleton:not(.with-token) .biligumi-skel-buttons,
    #${PANEL_ID} .biligumi-loading-skeleton:not(.with-token) .biligumi-skel-stars,
    #${PANEL_ID} .biligumi-loading-skeleton:not(.with-token) .biligumi-skel-grid {
      display: none;
    }
    #${PANEL_ID} .biligumi-skel-note {
      padding: 2px 0 8px;
      color: #9aa7b4;
      font-size: 12px;
    }
    #${PANEL_ID}.biligumi-panel-collapsed {
      background: #fff;
    }
    #${PANEL_ID}.biligumi-panel-collapsed .biligumi-head {
      border-bottom: 0;
    }
    #${PANEL_ID}.biligumi-free-search-panel .biligumi-head {
      border-bottom: 1px solid #e2e5e8;
    }
    #${PANEL_ID}.biligumi-free-search-panel.biligumi-panel-collapsed .biligumi-head {
      border-bottom: 0;
    }
    #${SETTINGS_ID} {
      box-sizing: border-box;
      position: fixed;
      inset: 0;
      z-index: 2147483647;
      display: grid;
      place-items: center;
      padding: 18px;
      background: rgba(15, 23, 42, .28);
      font: 14px/1.45 Arial, "Microsoft YaHei", sans-serif;
    }
    #${SETTINGS_ID} * {
      box-sizing: border-box;
    }
    #${SETTINGS_ID} .biligumi-settings-dialog {
      width: min(760px, calc(100vw - 36px));
      max-height: calc(100vh - 36px);
      border: 1px solid #dfe3e8;
      border-radius: 10px;
      overflow: auto;
      background: #fff;
      box-shadow: 0 12px 28px rgba(52, 64, 84, .2);
    }
    #${SETTINGS_ID} .biligumi-settings-title {
      padding: 10px 12px;
      border-bottom: 1px solid #e2e5e8;
      background: linear-gradient(#f7f7f7, #f0f0f0);
      color: #596a7a;
      font-size: 14px;
    }
    #${SETTINGS_ID} [data-role="collection-recovery"]:not(:empty) {
      margin: 8px 12px;
      color: #bd2441;
    }
    #${SETTINGS_ID} .biligumi-collection-dialog .biligumi-settings-title {
      color: #e9829a;
      font-size: 18px;
      font-weight: 700;
    }
    /* Intentionally wider than collection editor (base dialog is 760px). Only main settings uses this class. */
    #${SETTINGS_ID} .biligumi-settings-main {
      width: min(840px, calc(100vw - 36px));
    }
    #${SETTINGS_ID} .biligumi-settings-body {
      column-count: 2;
      column-gap: 14px;
      padding: 14px;
    }
    #${SETTINGS_ID} .biligumi-settings-section {
      margin: 0 0 14px;
      border: 1px solid #e2e5e8;
      border-radius: 8px;
      background: #fff;
      box-shadow: 0 1px 2px rgba(52, 64, 84, .06);
      -webkit-column-break-inside: avoid;
      break-inside: avoid;
    }
    #${SETTINGS_ID} .biligumi-settings-section-title {
      margin: 0;
      padding: 7px 12px;
      border-bottom: 1px solid #eceff2;
      border-radius: 7px 7px 0 0;
      background: linear-gradient(#f8f8f8, #f1f1f1);
      color: #d9758c;
      font-size: 13px;
      font-weight: 700;
      letter-spacing: .02em;
    }
    #${SETTINGS_ID} .biligumi-settings-section .biligumi-settings-field {
      padding: 10px 12px 12px;
    }
    #${SETTINGS_ID} .biligumi-settings-section .biligumi-settings-field + .biligumi-settings-field {
      border-top: 1px dashed #e8ebef;
    }
    #${SETTINGS_ID} .biligumi-settings-body .biligumi-settings-field > label[for] {
      color: #4f6072;
      font-weight: 600;
    }
    #${SETTINGS_ID} .biligumi-settings-body .biligumi-settings-check input {
      accent-color: #d9758c;
    }
    #${SETTINGS_ID} .biligumi-settings-body .biligumi-settings-help {
      margin-top: 5px;
      padding-left: 8px;
      border-left: 2px solid #f3d3db;
      line-height: 1.45;
    }
    #${SETTINGS_ID} .biligumi-settings-body .biligumi-settings-help.warning {
      border-left-color: #e59a9a;
      color: #d03030;
      font-weight: 600;
    }
    #${SETTINGS_ID} .biligumi-settings-confirm-overlay {
      position: absolute;
      inset: 0;
      z-index: 1;
      display: grid;
      place-items: center;
      padding: 18px;
      background: rgba(15, 23, 42, .38);
    }
    #${SETTINGS_ID} .biligumi-settings-confirm-card {
      width: min(420px, calc(100vw - 60px));
      padding: 14px 16px;
      border: 1px solid #efc4cc;
      border-radius: 10px;
      background: #fff;
      box-shadow: 0 12px 28px rgba(52, 64, 84, .24);
    }
    #${SETTINGS_ID} .biligumi-settings-confirm-text {
      color: #344252;
      font-size: 13px;
      line-height: 1.6;
      white-space: pre-line;
    }
    #${SETTINGS_ID} .biligumi-settings-confirm-actions {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: 7px;
      margin-top: 9px;
    }
    #${SETTINGS_ID} .biligumi-settings-confirm-actions .biligumi-button {
      min-height: 28px;
      padding: 3px 10px;
      font-size: 12px;
      white-space: nowrap;
    }
    #${SETTINGS_ID} .biligumi-settings-confirm-actions .biligumi-button:hover {
      border-color: #d9758c;
      background: #fff7f9;
      color: #d9758c;
    }
    #${SETTINGS_ID} .biligumi-settings-confirm-actions .biligumi-button.primary {
      border-color: #d9758c;
      background: #d9758c;
      color: #fff;
      font-weight: 600;
    }
    #${SETTINGS_ID} .biligumi-settings-confirm-actions .biligumi-button.primary:hover {
      border-color: #c25f75;
      background: #c25f75;
      color: #fff;
    }
    #${SETTINGS_ID} .biligumi-settings-confirm-actions .biligumi-button.danger {
      border-color: #d96363;
      background: #d96363;
      color: #fff;
      font-weight: 600;
    }
    #${SETTINGS_ID} .biligumi-settings-confirm-actions .biligumi-button.danger:hover {
      border-color: #c94e4e;
      background: #c94e4e;
      color: #fff;
    }
    #${SETTINGS_ID} .biligumi-settings-field {
      min-width: 0;
    }
    #${SETTINGS_ID} .biligumi-settings-field label {
      display: block;
      margin-bottom: 6px;
      color: #6d7886;
      font-size: 13px;
    }
    #${SETTINGS_ID} .biligumi-comment-label {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    #${SETTINGS_ID} .biligumi-comment-count {
      color: #8a96a3;
      font-size: 12px;
      white-space: nowrap;
    }
    #${SETTINGS_ID} .biligumi-comment-count.warning {
      color: #d16b00;
    }
    #${SETTINGS_ID} .biligumi-settings-field input,
    #${SETTINGS_ID} .biligumi-settings-field textarea {
      width: 100%;
      border: 1px solid #cdd6e0;
      border-radius: 8px;
      background: #fff;
      color: #1f2329;
      outline: none;
      font: inherit;
    }
    #${SETTINGS_ID} .biligumi-settings-field input {
      height: 34px;
      padding: 4px 9px;
    }
    #${SETTINGS_ID} .biligumi-settings-field input:not([type="checkbox"]):not([type="range"]):focus,
    #${SETTINGS_ID} .biligumi-settings-field textarea:focus {
      border-color: #e6a0b3;
      box-shadow: 0 0 0 2px rgba(234, 143, 163, .16);
    }
    /* Keep this a text field so Chrome does not treat the page as a login form. */
    #${SETTINGS_ID} .biligumi-secret-input {
      -webkit-text-security: disc;
    }
    #${SETTINGS_ID} .biligumi-settings-field textarea {
      min-height: 112px;
      resize: vertical;
      padding: 8px 9px;
      line-height: 1.35;
    }
    #${SETTINGS_ID} .biligumi-settings-field textarea.biligumi-whitelist-store {
      display: none;
    }
    #${SETTINGS_ID} .biligumi-whitelist-list {
      display: grid;
      gap: 5px;
      max-height: 142px;
      overflow: auto;
      padding-right: 2px;
    }
    #${SETTINGS_ID} .biligumi-whitelist-row {
      display: grid;
      grid-template-columns: minmax(0, 1fr) max-content max-content;
      gap: 6px;
      align-items: center;
      min-height: 33px;
      padding: 4px 5px 4px 8px;
      border: 1px solid #dfe3e8;
      border-radius: 7px;
      background: #f7f8fa;
    }
    #${SETTINGS_ID} .biligumi-whitelist-main {
      min-width: 0;
      overflow: hidden;
    }
    #${SETTINGS_ID} .biligumi-whitelist-name {
      overflow: hidden;
      color: #4f6072;
      font-weight: 600;
      line-height: 1.25;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    #${SETTINGS_ID} .biligumi-whitelist-token {
      overflow: hidden;
      color: #8a96a3;
      font-size: 11px;
      line-height: 1.2;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    #${SETTINGS_ID} .biligumi-whitelist-empty {
      padding: 8px 9px;
      border: 1px solid #dfe3e8;
      border-radius: 7px;
      background: #f7f8fa;
      color: #8a96a3;
      font-size: 12px;
    }
    #${SETTINGS_ID} .biligumi-whitelist-open,
    #${SETTINGS_ID} .biligumi-whitelist-delete {
      min-height: 25px;
      padding: 2px 8px;
      border: 1px solid #dfe3e8;
      border-radius: 6px;
      background: #fff;
      color: #5a6d82;
      cursor: pointer;
      font: inherit;
      font-size: 12px;
      line-height: 1.45;
      white-space: nowrap;
    }
    #${SETTINGS_ID} .biligumi-whitelist-open {
      border-color: #d9758c;
      background: #d9758c;
      color: #fff;
    }
    #${SETTINGS_ID} .biligumi-whitelist-open:hover {
      border-color: #c25f75;
      background: #c25f75;
      color: #fff;
    }
    #${SETTINGS_ID} .biligumi-whitelist-delete:hover {
      border-color: #d96363;
      color: #d03030;
    }
    #${SETTINGS_ID} .biligumi-whitelist-open:disabled {
      border-color: #dfe3e8;
      background: #fff;
      color: #a3adba;
      cursor: not-allowed;
    }
    #${SETTINGS_ID} .biligumi-settings-help {
      margin-top: 6px;
      color: #7b8794;
      font-size: 12px;
      line-height: 1.35;
      overflow-wrap: anywhere;
    }
    #${SETTINGS_ID} .biligumi-settings-help.compact {
      max-height: 52px;
      overflow: auto;
    }
    #${SETTINGS_ID} .biligumi-settings-help.warning {
      color: #d03030;
      font-weight: 600;
    }
    #${SETTINGS_ID} .biligumi-button.biligumi-token-clear-button {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: fit-content;
      min-height: 32px;
      margin-top: 8px;
      padding: 5px 12px;
      border-color: #f0c2cc;
      border-radius: 6px;
      background: linear-gradient(180deg, #fffafb 0%, #fff3f6 100%);
      box-shadow: 0 1px 2px rgba(190, 75, 101, .08);
      color: #bd5269;
      font-size: 12px;
      font-weight: 650;
      line-height: 1.2;
      white-space: nowrap;
      transition: transform .16s ease, box-shadow .16s ease, border-color .16s ease, background .16s ease, color .16s ease;
    }
    #${SETTINGS_ID} .biligumi-button.biligumi-token-clear-button:not(:disabled):hover {
      border-color: #d9758c;
      background: #ffedf2;
      box-shadow: 0 4px 10px rgba(190, 75, 101, .14);
      color: #a93d57;
      transform: translateY(-1px);
    }
    #${SETTINGS_ID} .biligumi-button.biligumi-token-clear-button:not(:disabled):active {
      box-shadow: 0 1px 3px rgba(190, 75, 101, .12);
      transform: translateY(0);
    }
    #${SETTINGS_ID} .biligumi-button.biligumi-token-clear-button:focus-visible {
      outline: 2px solid rgba(234, 143, 163, .35);
      outline-offset: 2px;
    }
    #${SETTINGS_ID} .biligumi-button.biligumi-token-clear-button:disabled {
      border-color: #e2e6eb;
      background: #f7f8fa;
      box-shadow: none;
      color: #a6afb9;
    }
    #${SETTINGS_ID} .biligumi-settings-check {
      display: flex;
      align-items: flex-start;
      gap: 8px;
      color: #4f6072;
      font-size: 13px;
      line-height: 1.35;
    }
    #${SETTINGS_ID} .biligumi-settings-check input {
      width: auto;
      height: auto;
      margin: 2px 0 0;
      flex: 0 0 auto;
    }
    #${SETTINGS_ID} .biligumi-threshold-line {
      display: grid;
      grid-template-columns: 1fr auto;
      align-items: center;
      gap: 12px;
    }
    #${SETTINGS_ID} .biligumi-threshold-line input[type="range"] {
      height: auto;
      padding: 0;
      accent-color: #ea8fa3;
    }
    #${SETTINGS_ID} .biligumi-threshold-value {
      min-width: 42px;
      color: #4f6072;
      font-size: 13px;
      font-weight: 700;
      text-align: right;
    }
    #${SETTINGS_ID} .biligumi-oped-seconds-line {
      grid-template-columns: minmax(88px, 132px) auto;
      justify-content: start;
      gap: 8px;
      margin-top: 8px;
    }
    #${SETTINGS_ID} .biligumi-long-video-offset-line {
      grid-template-columns: minmax(120px, 170px) auto;
      justify-content: start;
      gap: 8px;
      margin-top: 8px;
    }
    #${SETTINGS_ID} .biligumi-oped-seconds-line input {
      width: 100%;
      height: 32px;
      padding: 4px 8px;
      border: 1px solid #d8dee8;
      border-radius: 8px;
      background: #fff;
      color: #1f2329;
    }
    #${SETTINGS_ID} .biligumi-oped-seconds-line .biligumi-threshold-value {
      min-width: auto;
      text-align: left;
    }
    #${SETTINGS_ID} .biligumi-oped-hotkey-line {
      display: grid;
      grid-template-columns: minmax(0, 1fr) auto auto;
      gap: 8px;
      margin-top: 8px;
    }
    #${SETTINGS_ID} .biligumi-oped-hotkey-line input {
      height: 32px;
      padding: 4px 8px;
      border: 1px solid #d8dee8;
      border-radius: 8px;
      background: #fff;
      color: #1f2329;
    }
    #${SETTINGS_ID} .biligumi-oped-hotkey-line .biligumi-button {
      min-height: 32px;
      padding: 4px 10px;
      white-space: nowrap;
    }
    #${SETTINGS_ID} .biligumi-settings-actions {
      display: flex;
      justify-content: flex-end;
      gap: 8px;
      padding: 0 12px 12px;
    }
    #${SETTINGS_ID} .biligumi-update-actions {
      align-items: flex-end;
      justify-content: space-between;
      gap: 14px;
      padding-top: 12px;
      border-top: 1px solid #eceff2;
      background: linear-gradient(#fbfbfb, #f7f7f7);
    }
    #${SETTINGS_ID} .biligumi-update-meta {
      min-width: 0;
      color: #4f6072;
    }
    #${SETTINGS_ID} .biligumi-update-version {
      font-size: 13px;
      font-weight: 700;
    }
    #${SETTINGS_ID} .biligumi-update-status {
      margin-top: 3px;
      color: #7b8794;
      font-size: 12px;
      line-height: 1.45;
    }
    #${SETTINGS_ID} .biligumi-update-status.available {
      color: #c25f75;
      font-weight: 600;
    }
    #${SETTINGS_ID} .biligumi-update-status.warning {
      color: #d03030;
    }
    #${SETTINGS_ID} .biligumi-update-buttons {
      display: flex;
      flex: 0 0 auto;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: 8px;
    }
    #${SETTINGS_ID} .biligumi-update-status button {
      margin-left: 5px;
      padding: 0;
      border: 0;
      background: transparent;
      color: #2f8cff;
      cursor: pointer;
      font: inherit;
      font-weight: 600;
      text-decoration: underline;
      text-underline-offset: 2px;
    }
    #${SETTINGS_ID} .biligumi-button:focus-visible,
    #${SETTINGS_ID} .biligumi-update-status button:focus-visible {
      outline: 2px solid rgba(47, 140, 255, .42);
      outline-offset: 2px;
    }
    #${SETTINGS_ID} .biligumi-collection-dialog .biligumi-settings-actions {
      justify-content: flex-start;
      align-items: center;
      gap: 10px;
      padding: 12px 16px 14px;
      border-top: 1px solid #eceff2;
      background: linear-gradient(#fbfbfb, #f5f5f5);
    }
    #${SETTINGS_ID} .biligumi-collection-dialog .biligumi-settings-actions .biligumi-edit-private {
      order: 2;
    }
    #${SETTINGS_ID} .biligumi-collection-dialog .biligumi-settings-actions .biligumi-button.primary {
      order: 1;
    }
    #${SETTINGS_ID} .biligumi-collection-dialog .biligumi-settings-actions .biligumi-button:not(.primary) {
      order: 3;
      margin-left: auto;
    }
    #${SETTINGS_ID} .biligumi-edit-types {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      margin-bottom: 12px;
      color: #5f6f80;
    }
    #${SETTINGS_ID} .biligumi-edit-types label {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      margin: 0;
      font-size: 14px;
      cursor: pointer;
    }
    #${SETTINGS_ID} .biligumi-edit-types input,
    #${SETTINGS_ID} .biligumi-edit-private input {
      accent-color: #d9758c;
    }
    #${SETTINGS_ID} .biligumi-edit-stars {
      display: flex;
      gap: 0;
      margin-bottom: 10px;
    }
    #${SETTINGS_ID} .biligumi-edit-stars button {
      border: 0;
      padding: 0 1px;
      background: transparent;
      color: #b7c7d6;
      cursor: pointer;
      font-size: 22px;
      line-height: 1.1;
      transition: color .12s ease, transform .12s ease;
    }
    #${SETTINGS_ID} .biligumi-edit-stars .biligumi-rate-clear {
      flex: 0 0 auto;
      width: 16px;
      height: 16px;
      margin: 4px 4px 0 0;
      padding: 0;
      font-size: 14px;
      color: #fff;
      background: linear-gradient(#bfc3c8, #9298a0);
      border-radius: 999px;
      box-shadow: inset 0 1px rgba(255,255,255,.55);
    }
    #${SETTINGS_ID} .biligumi-edit-stars button.active {
      color: #e96b2d;
    }
    #${SETTINGS_ID} .biligumi-edit-stars button.preview {
      color: #e96b2d;
      transform: translateY(-1px);
    }
    #${SETTINGS_ID} .biligumi-edit-rate-label {
      color: #db4561;
      font-weight: 700;
    }
    #${SETTINGS_ID} .biligumi-edit-rate-heading {
      margin-bottom: 4px;
      color: #1f2329;
    }
    #${SETTINGS_ID} .biligumi-tag-pills {
      display: flex;
      flex-wrap: wrap;
      gap: 6px;
      margin-top: 8px;
    }
    #${SETTINGS_ID} .biligumi-tag-pill {
      border: 0;
      border-radius: 999px;
      padding: 3px 9px;
      background: #edf0f3;
      color: #5f6f80;
      cursor: pointer;
      font-size: 12px;
      transition: background .14s ease, color .14s ease;
    }
    #${SETTINGS_ID} .biligumi-tag-pill:hover,
    #${SETTINGS_ID} .biligumi-tag-pill.selected {
      background: #dfeeff;
      color: #1489d4;
    }
    #${SETTINGS_ID} .biligumi-edit-row {
      padding: 14px 16px;
    }
    #${SETTINGS_ID} .biligumi-edit-row + .biligumi-edit-row {
      border-top: 1px solid #e2e5e8;
    }
    #${SETTINGS_ID} .biligumi-edit-private {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      color: #344252;
      font-size: 13px;
    }
    #${SETTINGS_ID} .biligumi-button {
      min-height: 30px;
      padding: 4px 10px;
      border: 1px solid #dfe3e8;
      border-radius: 6px;
      background: #fff;
      color: #1f2329;
      cursor: pointer;
      font: inherit;
    }
    #${SETTINGS_ID} .biligumi-button.primary {
      border-color: #d9758c;
      background: #d9758c;
      color: #fff;
      font-weight: 700;
    }
    #${SETTINGS_ID} .biligumi-collection-dialog .biligumi-button.primary {
      min-height: 42px;
      padding: 0 26px;
      border-radius: 999px;
      background: #ea8fa3;
      font-size: 18px;
      transition: background .16s ease, border-color .16s ease, box-shadow .16s ease;
    }
    #${SETTINGS_ID} .biligumi-collection-dialog .biligumi-button.primary:hover {
      border-color: #df7a93;
      background: #df7a93;
      box-shadow: 0 4px 12px rgba(190, 75, 101, .22);
    }
    @media (max-width: 620px) {
      #${SETTINGS_ID} .biligumi-settings-body {
        column-count: 1;
      }
      #${SETTINGS_ID} .biligumi-oped-hotkey-line {
        grid-template-columns: 1fr;
      }
      #${SETTINGS_ID} .biligumi-update-actions {
        align-items: stretch;
        flex-direction: column;
      }
      #${SETTINGS_ID} .biligumi-update-buttons {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
      }
      #${SETTINGS_ID} .biligumi-update-buttons .biligumi-button {
        width: 100%;
        padding-inline: 6px;
      }
      #${PANEL_ID} .biligumi-update-banner-actions {
        display: grid;
        grid-template-columns: 1fr 1.45fr;
      }
      #${PANEL_ID} .biligumi-update-banner-actions .biligumi-button {
        width: 100%;
      }
      #${PANEL_ID} .biligumi-update-banner-actions .biligumi-button.dismiss {
        grid-column: 1 / -1;
      }
    }
    #${PANEL_ID} .biligumi-collapsed-note {
      padding: 0 12px 10px;
      color: #7b8794;
      font-size: 12px;
    }
    #${PANEL_ID}.biligumi-free-search-panel .biligumi-collapsed-note {
      padding-top: 8px;
      border-top: 1px solid rgba(210, 216, 224, .62);
      background: #fff;
    }
    .${OPED_SKIP_BUTTON_CLASS} {
      position: relative;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      box-sizing: border-box;
      min-width: 0;
      height: 1.55em;
      min-height: 0;
      margin: 0 0 0 .5em;
      padding: 0 .4em;
      border: 0;
      border-radius: 4px;
      background: transparent;
      color: #fff;
      font: inherit;
      line-height: 1;
      white-space: nowrap;
      cursor: pointer;
      opacity: .88;
      user-select: none;
      transition: background .16s, opacity .16s, color .16s;
      vertical-align: middle;
    }
    .${OPED_SKIP_BUTTON_CLASS}:hover,
    .${OPED_SKIP_BUTTON_CLASS}:focus-within {
      background: rgba(255, 255, 255, .16);
      opacity: 1;
    }
    .${OPED_SKIP_BUTTON_CLASS} .biligumi-oped-skip-btn-label:focus-visible {
      border-radius: 2px;
      outline: 2px solid #00a1d6;
      outline-offset: 2px;
    }
    .${OPED_SKIP_BUTTON_CLASS}[aria-disabled="true"] {
      cursor: not-allowed;
      opacity: .45;
    }
    .${DANMAKU_FAVORITE_BUTTON_CLASS} {
      flex: 0 0 auto;
      box-sizing: border-box;
      min-width: 44px;
      height: 28px;
      margin: 0 6px 0 4px;
      padding: 0 9px;
      border: 1px solid transparent;
      border-radius: 4px;
      background: transparent;
      color: #61666d;
      font-size: 12px;
      line-height: 26px;
      text-align: center;
      white-space: nowrap;
      cursor: pointer;
      user-select: none;
      transition: background .16s, border-color .16s, color .16s;
    }
    .${DANMAKU_FAVORITE_BUTTON_CLASS}:hover,
    .${DANMAKU_FAVORITE_BUTTON_CLASS}:focus-visible {
      border-color: transparent;
      background: #e3e5e7;
      color: #18191c;
      outline: none;
    }
    .bpx-player-container.bpx-state-fullscreen .${DANMAKU_FAVORITE_BUTTON_CLASS},
    .bpx-player-container.bpx-state-webscreen .${DANMAKU_FAVORITE_BUTTON_CLASS},
    .bpx-player-container:fullscreen .${DANMAKU_FAVORITE_BUTTON_CLASS} {
      border-color: transparent;
      background: transparent;
      color: rgba(255, 255, 255, .92);
      backdrop-filter: none;
    }
    .bpx-player-container.bpx-state-fullscreen .${DANMAKU_FAVORITE_BUTTON_CLASS}:hover,
    .bpx-player-container.bpx-state-fullscreen .${DANMAKU_FAVORITE_BUTTON_CLASS}:focus-visible,
    .bpx-player-container.bpx-state-webscreen .${DANMAKU_FAVORITE_BUTTON_CLASS}:hover,
    .bpx-player-container.bpx-state-webscreen .${DANMAKU_FAVORITE_BUTTON_CLASS}:focus-visible,
    .bpx-player-container:fullscreen .${DANMAKU_FAVORITE_BUTTON_CLASS}:hover,
    .bpx-player-container:fullscreen .${DANMAKU_FAVORITE_BUTTON_CLASS}:focus-visible {
      border-color: transparent;
      background: rgba(255, 255, 255, .16);
      color: #fff;
    }
    .${DANMAKU_HOVER_BAR_CLASS} {
      position: fixed;
      z-index: 2147483646;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      padding: 5px;
      border: 1px solid rgba(15, 23, 42, .1);
      border-radius: 6px;
      background: rgba(255, 255, 255, .96);
      box-shadow: 0 8px 24px rgba(15, 23, 42, .18);
      color: #18191c;
      font-size: 12px;
      line-height: 1;
      pointer-events: auto;
    }
    .${DANMAKU_HOVER_BAR_CLASS}[hidden] {
      display: none;
    }
    .${DANMAKU_HOVER_BAR_CLASS} button {
      height: 24px;
      min-width: 34px;
      border: 0;
      border-radius: 4px;
      padding: 0 8px;
      background: transparent;
      color: #61666d;
      cursor: pointer;
      font: inherit;
    }
    .${DANMAKU_HOVER_BAR_CLASS} button:hover,
    .${DANMAKU_HOVER_BAR_CLASS} button:focus-visible {
      background: #eaf7ff;
      color: #008ac5;
      outline: none;
    }
    .${DANMAKU_OFFICIAL_ACTION_CLASS} {
      display: inline-flex !important;
      align-items: center;
      justify-content: center;
      box-sizing: border-box;
      height: 24px;
      min-width: 30px;
      margin-left: 4px;
      padding: 0 8px;
      border: 0;
      border-radius: 4px;
      background: transparent;
      color: inherit;
      cursor: pointer;
      font: inherit;
      font-size: 12px;
      line-height: 1;
      white-space: nowrap;
    }
    .${DANMAKU_OFFICIAL_ACTION_CLASS}:hover,
    .${DANMAKU_OFFICIAL_ACTION_CLASS}:focus-visible {
      background: rgba(0, 174, 236, .12);
      color: #00aeec;
      outline: none;
    }
    .bpx-player-dm-tip:has(.${DANMAKU_OFFICIAL_ACTION_CLASS}) {
      width: 252px !important;
    }
    .bpx-player-dm-tip:has(.${DANMAKU_OFFICIAL_ACTION_CLASS}) .bpx-player-dm-tip-svgm,
    .bpx-player-dm-tip:has(.${DANMAKU_OFFICIAL_ACTION_CLASS}) .bpx-player-dm-tip-svgl {
      display: none !important;
    }
    .bpx-player-dm-tip:has(.${DANMAKU_OFFICIAL_ACTION_CLASS})::before {
      content: "";
      position: absolute;
      left: 0;
      top: 7px;
      z-index: 1;
      width: 252px;
      height: 41px;
      box-sizing: border-box;
      border: 1px solid rgba(255, 255, 255, .9);
      border-radius: 20.5px;
      background: rgba(21, 21, 21, .78);
      pointer-events: none;
    }
    .bpx-player-dm-tip:has(.${DANMAKU_OFFICIAL_ACTION_CLASS})::after {
      content: "";
      position: absolute;
      left: 108px;
      top: 2px;
      z-index: 2;
      width: 10px;
      height: 10px;
      box-sizing: border-box;
      border-left: 1px solid rgba(255, 255, 255, .9);
      border-top: 1px solid rgba(255, 255, 255, .9);
      background: rgba(21, 21, 21, .78);
      transform: rotate(45deg);
      pointer-events: none;
    }
    .bpx-player-dm-tip .${DANMAKU_OFFICIAL_ACTION_CLASS} {
      position: absolute !important;
      top: 10px;
      z-index: 3;
      width: 32px;
      height: 32px;
      margin: 0;
      padding: 0;
      background: transparent;
      color: #fff;
      font-weight: 600;
      pointer-events: auto;
      border-radius: 4px;
    }
    .bpx-player-dm-tip .${DANMAKU_OFFICIAL_ACTION_CLASS}:hover,
    .bpx-player-dm-tip .${DANMAKU_OFFICIAL_ACTION_CLASS}:focus-visible {
      background: rgba(47, 50, 56, .898);
      color: #fff;
    }
    .bpx-player-dm-tip .${DANMAKU_OFFICIAL_ACTION_CLASS}[data-action="danmaku-repeat"] {
      left: 166px;
      font-size: 14px;
      font-weight: 700;
    }
    .bpx-player-dm-tip .${DANMAKU_OFFICIAL_ACTION_CLASS}[data-action="danmaku-favorite"] {
      left: 212px;
      font-size: 18px;
    }
    #${DANMAKU_FAVORITES_OVERLAY_ID} {
      position: fixed;
      inset: 0;
      z-index: 2147483645;
      display: grid;
      place-items: center;
      padding: 18px;
      background: rgba(15, 23, 42, .35);
      box-sizing: border-box;
    }
    #${DANMAKU_FAVORITES_OVERLAY_ID} .biligumi-danmaku-favorites-dialog {
      width: min(520px, 100%);
      max-height: min(620px, calc(100vh - 36px));
      display: grid;
      grid-template-rows: auto auto 1fr;
      overflow: hidden;
      border-radius: 8px;
      background: #fff;
      box-shadow: 0 18px 48px rgba(15, 23, 42, .25);
      color: #18191c;
      font-size: 13px;
    }
    #${DANMAKU_FAVORITES_OVERLAY_ID} .biligumi-danmaku-favorites-head,
    #${DANMAKU_FAVORITES_OVERLAY_ID} .biligumi-danmaku-favorites-tools {
      display: flex;
      align-items: center;
      gap: 8px;
      padding: 12px;
      border-bottom: 1px solid #edf0f5;
    }
    #${DANMAKU_FAVORITES_OVERLAY_ID} .biligumi-danmaku-favorites-title {
      flex: 1;
      min-width: 0;
      font-weight: 700;
      font-size: 14px;
    }
    #${DANMAKU_FAVORITES_OVERLAY_ID} .biligumi-danmaku-favorites-tools input {
      flex: 1;
      min-width: 0;
      height: 30px;
      border: 1px solid #d8dee8;
      border-radius: 5px;
      padding: 0 9px;
      font-size: 13px;
      outline: none;
    }
    #${DANMAKU_FAVORITES_OVERLAY_ID} .biligumi-danmaku-favorites-list {
      overflow: auto;
      padding: 8px 12px 12px;
    }
    #${DANMAKU_FAVORITES_OVERLAY_ID} .biligumi-danmaku-favorites-empty {
      padding: 28px 8px;
      color: #7b8794;
      text-align: center;
    }
    #${DANMAKU_FAVORITES_OVERLAY_ID} .biligumi-danmaku-favorite-row {
      display: grid;
      grid-template-columns: 1fr auto;
      gap: 10px;
      align-items: center;
      padding: 9px 0;
      border-bottom: 1px solid #f0f2f5;
    }
    #${DANMAKU_FAVORITES_OVERLAY_ID} .biligumi-danmaku-favorite-text {
      min-width: 0;
      overflow: hidden;
      color: #18191c;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    #${DANMAKU_FAVORITES_OVERLAY_ID} .biligumi-danmaku-favorite-actions {
      display: inline-flex;
      gap: 5px;
    }
    #${DANMAKU_FAVORITES_OVERLAY_ID} button {
      height: 28px;
      border: 1px solid #d8dee8;
      border-radius: 5px;
      padding: 0 9px;
      background: #fff;
      color: #61666d;
      cursor: pointer;
      font-size: 12px;
    }
    #${DANMAKU_FAVORITES_OVERLAY_ID} button:hover,
    #${DANMAKU_FAVORITES_OVERLAY_ID} button:focus-visible {
      border-color: #00aeec;
      color: #008ac5;
      outline: none;
    }
    .${DANMAKU_TOAST_CLASS} {
      position: fixed;
      left: 50%;
      bottom: 86px;
      z-index: 2147483647;
      transform: translateX(-50%);
      max-width: min(420px, calc(100vw - 32px));
      padding: 8px 12px;
      border-radius: 6px;
      background: rgba(24, 25, 28, .9);
      color: #fff;
      font-size: 13px;
      line-height: 1.4;
      box-shadow: 0 8px 22px rgba(15, 23, 42, .22);
      pointer-events: none;
    }
    @media (prefers-reduced-motion: reduce) {
      #${PANEL_ID} *,
      #${SETTINGS_ID} *,
      #${CHARACTER_STRIP_ID} *,
      #${SUBJECT_INFO_ID} *,
      #${DANMAKU_FAVORITES_OVERLAY_ID} *,
      .biligumi-episode,
      .biligumi-icon-btn,
      .biligumi-button,
      .${DANMAKU_FAVORITE_BUTTON_CLASS},
      .${DANMAKU_HOVER_BAR_CLASS},
      .${DANMAKU_HOVER_BAR_CLASS} button,
      .${DANMAKU_OFFICIAL_ACTION_CLASS},
      .${DANMAKU_TOAST_CLASS} {
        transition: none !important;
        animation: none !important;
      }
    }
  `);

  let routeRefreshSeq = 0;
  let scriptUpdateCheckSeq = 0;
  let subjectSearchSeq = 0;
  let subjectBindRequestSeq = 0;
  let scriptUpdateCheckPromise = null;
  let scriptUpdateOpening = false;
  let scriptUpdateReturn = null;
  let scriptUpdateState = readCachedScriptUpdateState();
  let longVideoBindWaitSeq = 0;
  let longVideoBindWaitTimer = 0;
  let episodeContextRefreshSeq = 0;
  let episodeContextRefreshTimer = 0;
  let episodeContextObserver = null;
  let episodeContextObserverStopTimer = 0;
  let subjectInfoSyncTimer = 0;
  let characterStripSyncTimer = 0;
  let injectRetryTimer = 0;
  let autoWatchTimeupdateLastRunAt = 0;
  let longVideoAutoAcceptInFlight = false;

  init();

  function init() {
    refreshBangumiStatus();
    bindAccessTokenChanges();
    normalizeStoredWhitelist();
    refreshPageContext();
    state.subjectId = getCurrentBinding();
    injectWhenReady();
    if (isScriptUpdateCheckActive()) checkScriptUpdate().catch(() => {});
    observeRouteChanges();
    hookHistoryNavigation();
    bindAutoWatchProgressEvents();
    bindScriptUpdateReturnReload();
    bindOpedSkipButtonEvents();
    bindDanmakuEnhancementEvents();
  }

  function observeRouteChanges() {
    let lastHref = location.href;
    let lastPageKey = getPageKey();
    const observer = new MutationObserver((mutations) => {
      const hrefChanged = lastHref !== location.href;
      // Class mutations fire constantly across the whole player UI, so bail out
      // cheaply unless the batch actually touches the official episode list.
      if (!hrefChanged && (!isOfficialBangumiPage() || !mutations.some(mutationTouchesOfficialBangumiEpisodeList))) return;
      const currentPageKey = getPageKey();
      if (!hrefChanged && lastPageKey === currentPageKey) return;
      const previousRawTitle = state.rawTitle;
      const previousPageKey = state.pageKey || lastPageKey;
      lastHref = location.href;
      lastPageKey = currentPageKey;
      scheduleRouteRefresh(previousRawTitle, previousPageKey);
    });
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ["class"],
    });
  }

  function mutationTouchesOfficialBangumiEpisodeList(mutation) {
    const target = mutation && mutation.target;
    const targetElement = target && (target.nodeType === 1 ? target : target.parentElement);
    const selector = OFFICIAL_BANGUMI_EPISODE_LIST_SELECTOR;
    if (targetElement && targetElement.closest && targetElement.closest(selector)) return true;
    return Array.from(mutation && mutation.addedNodes || []).some((node) => (
      node && node.nodeType === 1 && (
        (node.matches && node.matches(selector))
        || (node.closest && node.closest(selector))
        || (node.querySelector && node.querySelector(selector))
      )
    ));
  }

  function hookHistoryNavigation() {
    ["pushState", "replaceState"].forEach((method) => {
      const original = history[method];
      if (typeof original !== "function") return;
      history[method] = function (...args) {
        const previousHref = location.href;
        const previousRawTitle = state.rawTitle;
        const previousPageKey = state.pageKey;
        const result = original.apply(this, args);
        if (previousHref !== location.href) scheduleRouteRefresh(previousRawTitle, previousPageKey);
        return result;
      };
    });
    window.addEventListener("popstate", () => scheduleRouteRefresh(state.rawTitle, state.pageKey));
  }

  function scheduleRouteRefresh(previousRawTitle, previousPageKey = state.pageKey) {
    // Search links may be rewritten only to add/remove tracking parameters.
    // Refresh the page-state snapshot without waiting for an unchanged H1.
    const samePlaybackSelection = Boolean(state.routeSelectionKey)
      && getCurrentRouteSelectionKey() === state.routeSelectionKey
      && getPageKey() === state.pageKey
      && normalizeBindingToken(getPageTitle()) === normalizeBindingToken(state.rawTitle)
      && !isVideoCollectionSelectionAheadOfRoute();
    if (!state.routeRefreshPending) {
      const bundle = state.subjectBundleContext;
      // Capture before setting busy, and retain the decision across duplicate
      // history/observer notifications. A partially saved bundle is not reusable.
      state.routeSubjectReuse = bundle && state.subject
        && Number(state.subject.id) === Number(state.subjectId)
        && bundle.subjectId === Number(state.subjectId)
        && bundle.token === String(state.token || "")
        && bundle.collectionRefreshContext === state.collectionRefreshContext
        && !state.busy && !state.autoEpisodeSyncing && !state.collectionWriteCount
        && !state.pendingCollection && !state.error && !state.inlineConfirm
        && !state.longVideoBindingPrompt && !state.apiRelayPrompt
        && !state.searchResults.length && !subjectBundleRequests.size
        ? bundle : null;
    }
    state.routeRefreshPending = true;
    if (state.officialBangumiPlayingSection && state.officialBangumiPlayingSection.href !== location.href) state.officialBangumiPlayingSection = null;
    const seq = ++routeRefreshSeq;
    invalidatePageInitialState();
    const pageInitialStateReady = refreshPageInitialState();
    state.settingsOpen = false;
    state.collectionEditorOpen = false;
    state.collectionEditorContext = null;
    state.collectionDeleteConfirmContext = null;
    state.apiRelayRetryNotice = null;
    removeModal();
    if (typeof removeBgmApiRelayPrompt === "function") removeBgmApiRelayPrompt();
    settleInlineConfirm(false);
    state.busy = true;
    state.message = "正在等待 B站页面更新...";
    state.error = "";
    state.searchResults = [];
    if (state.routeSubjectReuse) {
      const panel = document.getElementById(PANEL_ID);
      if (panel) panel.inert = true;
      hideEpisodeTooltip();
    } else {
      render();
    }
    if (samePlaybackSelection) {
      const refresh = () => {
        if (seq !== routeRefreshSeq) return;
        // A new sidebar selection can begin while the page-state read is pending.
        // Re-enter the normal settle checks if playback is no longer unchanged.
        if (getCurrentRouteSelectionKey() !== state.routeSelectionKey
          || getPageKey() !== state.pageKey
          || normalizeBindingToken(getPageTitle()) !== normalizeBindingToken(state.rawTitle)
          || isVideoCollectionSelectionAheadOfRoute()) {
          scheduleRouteRefresh(previousRawTitle, previousPageKey);
          return;
        }
        refreshAfterRouteChange(seq, previousRawTitle, previousPageKey, true);
      };
      Promise.resolve(pageInitialStateReady).then(refresh, refresh);
      return;
    }
    [350, 900, 1800, 3000].forEach((delay, index, list) => {
      window.setTimeout(() => {
        const refresh = () => refreshAfterRouteChange(seq, previousRawTitle, previousPageKey, index === list.length - 1);
        Promise.resolve(pageInitialStateReady).then(refresh, refresh);
      }, delay);
    });
  }

  function refreshAfterRouteChange(seq, previousRawTitle, previousPageKey, force) {
    if (seq !== routeRefreshSeq) return;
    const currentRawTitle = getPageTitle();
    const titleChanged = normalizeBindingToken(currentRawTitle) !== normalizeBindingToken(previousRawTitle);
    // An unknown previous key (first load) must not force a refresh on its own.
    const pageKeyChanged = Boolean(previousPageKey) && getPageKey() !== previousPageKey;
    // The binding key deliberately ignores ?p=, but a same-BV part switch is
    // still a new playback selection even when the archive's H1 stays fixed.
    const routeSelectionKey = getCurrentRouteSelectionKey();
    const routeSelectionChanged = routeSelectionKey !== state.routeSelectionKey;
    const previousArchiveKey = state.routeSelectionKey.replace(/:p\d+$/i, "");
    const currentArchiveKey = routeSelectionKey.replace(/:p\d+$/i, "");
    const bothVideoRoutes = /:p\d+$/i.test(state.routeSelectionKey) && /:p\d+$/i.test(routeSelectionKey);
    const videoChanged = bothVideoRoutes && previousArchiveKey !== currentArchiveKey;
    const sameVideoPartChanged = bothVideoRoutes && previousArchiveKey === currentArchiveKey && routeSelectionChanged;
    // Bilibili can update the BV route before replacing the old H1. Do not
    // resolve the new binding against the previous archive's title.
    if (!force && previousRawTitle && !titleChanged && (videoChanged || (!pageKeyChanged && !sameVideoPartChanged))) return;
    routeRefreshSeq += 1;

    if (routeSelectionChanged) refreshBangumiStatus();
    refreshPageContext();
    state.subjectId = getCurrentBinding();
    const bundle = state.routeSubjectReuse;
    const reuseSubject = Boolean(bundle && bundle === state.subjectBundleContext
      && bundle.subjectId === Number(state.subjectId)
      && bundle.token === String(state.token || "")
      && bundle.collectionRefreshContext === state.collectionRefreshContext
      && !state.collectionWriteCount && shouldRenderFullPanel());
    state.routeRefreshPending = false;
    state.routeSubjectReuse = null;
    if (!reuseSubject) {
      state.subject = null;
      state.subjectSearchOpen = false;
      state.subjectImageRelayBase = "";
      state.subjectBundleContext = null;
      state.subjectInfoLinks = {};
      state.subjectInfoWebRows = [];
      state.characters = [];
      state.characterError = "";
      state.collection = null;
      state.episodes = [];
      state.episodeCollections = [];
    }
    state.previewSubject = null;
    state.previewImageRelayBase = "";
    state.previewCharacters = [];
    state.previewCharacterError = "";
    state.previewCharacterKey = "";
    state.previewCharacterBusy = false;
    state.settingsOpen = false;
    state.collectionEditorOpen = false;
    state.collectionEditorContext = null;
    state.collectionDeleteConfirmContext = null;
    state.apiRelayRetryNotice = null;
    removeModal();
    if (typeof removeBgmApiRelayPrompt === "function") removeBgmApiRelayPrompt();
    state.busy = false;
    state.message = state.bindingGuardMessage || "";
    state.standaloneSearchExpanded = false;
    state.autoEpisodeSyncing = false;
    state.autoEpisodeSyncLastKey = "";
    state.autoWatchFailures = {};
    resetAutoWatchObservationState();
    state.longVideoEpisodeGuess = null;
    state.longVideoEpisodeRenderKey = "";
    state.longVideoDetectionCache = null;
    state.longVideoDetectionKeyMemo = null;
    clearLongVideoBindingPrompt();
    settleInlineConfirm(false);
    state.longVideoIdentifyDismissedKey = "";
    refreshCurrentEpisodeRecognitionState();
    panelLoadProgress.loadId += 1;
    finishPanelLoad();
    refreshOpedSkipButton();
    refreshDanmakuFavoriteButtons();
    if (reuseSubject && document.getElementById(PANEL_ID)) {
      render(true);
      repositionPanel();
      schedulePanelReposition();
      scheduleEpisodeContextRefresh();
    } else {
      injectWhenReady(true);
    }
  }

  function refreshPageContext() {
    const rawTitle = getPageTitle();
    state.pageKey = getPageKey();
    state.routeSelectionKey = getCurrentRouteSelectionKey();
    state.rawTitle = rawTitle;
    state.pageTitle = resolveCurrentPageTitle(rawTitle);
    state.currentEpisodeNo = isCurrentVideoAutoProgressDisabled()
      ? null
      : detectCurrentEpisodeNo(rawTitle);
    // Match the unbound search keyword without consulting the previous subject,
    // which is still present until the new route's binding has been resolved.
    const previewKeyword = shouldUseRawTitleForPreview(rawTitle) ? cleanTitle(rawTitle)
      : getCurrentSeasonSearchKeyword() || getCurrentPageSearchKeyword() || cleanTitle(getBilibiliCollectionTitle());
    if (previewKeyword !== state.nonMainKeyword) {
      state.nonMainKeyword = "";
      state.nonMainResults = [];
      state.nonMainError = "";
      state.nonMainBusy = false;
      state.nonMainSearched = false;
      state.nonMainSearchSeq += 1;
    }
  }

  function getCurrentBinding() {
    if (state.message === state.bindingGuardMessage) state.message = "";
    state.bindingGuardMessage = "";
    const latestBindings = readJsonValue(STORAGE.bindings, {});
    if (latestBindings && typeof latestBindings === "object" && !Array.isArray(latestBindings)) {
      state.bindings = latestBindings;
    }
    const latestBindingSubjects = readJsonValue(STORAGE.bindingSubjects, {});
    if (latestBindingSubjects && typeof latestBindingSubjects === "object" && !Array.isArray(latestBindingSubjects)) {
      state.bindingSubjects = latestBindingSubjects;
    }
    state.collectionMappings = normalizeCollectionMappings(readJsonValue(STORAGE.collectionMappings, {}));
    const collectionContext = getCurrentCollectionPartContext();
    if (collectionContext) {
      const collectionRule = getCollectionMappingRule(collectionContext);
      if (collectionRule) return Number(collectionRule.subjectId) || null;
      const isolatedSubjectId = getCollectionPartDirectBindingSubjectId(collectionContext);
      if (isolatedSubjectId) return isolatedSubjectId;
      const directSubjectId = getCurrentDirectBindingSubjectId();
      const declaredTotalEpisodes = getStoredSubjectDeclaredTotalEpisodeCount(directSubjectId);
      if (
        directSubjectId
        && declaredTotalEpisodes != null
        && isOrdinaryEpisodeCollectionForTotal(collectionContext, declaredTotalEpisodes)
      ) return directSubjectId;
      return null;
    }
    const collectionLayout = getCurrentCollectionLayoutContext();
    for (const key of getDirectBindingKeysForCurrentPage()) {
      const directSubjectId = state.bindings[key];
      if (!directSubjectId || !canReuseOfficialDirectBinding(directSubjectId, key)) continue;
      if (!/^bili:BV[\w]+:range:s\d+:\d+-\d+$/i.test(key)) migrateCurrentBindingKeys(directSubjectId);
      return directSubjectId;
    }
    if (collectionLayout) return null;
    if (getCurrentLongVideoPartBindingKey()) return null;
    // Official Bangumi pages have live ss/md/section identities. If none of
    // those exact keys is bound, do not reuse a title binding from another
    // season and then migrate it onto the current season.
    if (isOfficialBangumiPage() && getOfficialBangumiBaseBindingKeys().length) return null;
    const titleKey = getTitleBindingKey();
    const sameOwnerSubjectId = titleKey && state.bindings[titleKey];
    if (sameOwnerSubjectId && canReuseTitleBinding(sameOwnerSubjectId)) {
      migrateCurrentBindingKeys(sameOwnerSubjectId);
      return sameOwnerSubjectId;
    }
    const crossOwnerSubjectId = getCrossOwnerTitleBinding();
    if (crossOwnerSubjectId && canReuseTitleBinding(crossOwnerSubjectId)) {
      migrateCurrentBindingKeys(crossOwnerSubjectId);
      return crossOwnerSubjectId;
    }
    const nonMainSubjectId = getNonMainTitleBinding();
    if (nonMainSubjectId && canReuseTitleBinding(nonMainSubjectId)) {
      migrateCurrentBindingKeys(nonMainSubjectId);
      return nonMainSubjectId;
    }
    const titleInfo = getTitleBindingInfo();
    if (!state.bindingGuardMessage && titleInfo.lowConfidence && getTitleBindingSubjectIdsByToken(titleInfo.token).length) {
      state.bindingGuardMessage = "检测到低置信度标题，已有标题绑定但无法唯一、可靠地确认同一部番；请搜索并确认正确条目。";
      state.message = state.bindingGuardMessage;
    }
    return null;
  }

  function canReuseOfficialDirectBinding(subjectId, bindingKey = "") {
    if (!isOfficialBangumiPage()) return true;
    // A distinct section is an independently bound work. Its parent media's
    // season number must not invalidate the exact binding for that section.
    if (bindingKey.includes("|section:") && getOfficialBangumiSectionBindingKeys().includes(bindingKey)) return true;
    const evidence = state.bindingSubjects && state.bindingSubjects[String(subjectId)];
    const names = evidence && Array.isArray(evidence.names) ? evidence.names : [];
    if (!names.length) return true;
    const titleInfo = getTitleBindingInfo();
    if (hasTitleSubdivisionConflict(titleInfo.subdivisionTitles || titleInfo.sourceTitle, names)) {
      state.bindingGuardMessage = "检测到官方番剧已切换季度或篇章，旧绑定缺少一致的 Part / cour / 分部证据；请重新选择 Bangumi 条目。";
      state.message = state.bindingGuardMessage;
      return false;
    }
    if (doesCurrentTitleMatchSubjectEvidence(evidence, titleInfo)) return true;
    const currentSeason = titleInfo.seasonNo || getTitleSeasonNumber(titleInfo.sourceTitle);
    const evidenceSeasons = names.map(getTitleSeasonNumber).filter((value) => value > 0);
    const hasCurrentSeason = evidenceSeasons.includes(currentSeason);
    // Bidirectional season guard:
    // - S2+ pages reject evidence that does not claim the current season (incl. unseasoned S1 names).
    // - When both sides have known seasons, any mismatch is rejected (S1 page vs S2 evidence).
    const knownSeasonsDisagree = evidenceSeasons.length > 0 && currentSeason > 0 && !hasCurrentSeason;
    const laterSeasonWithoutMatchingEvidence = currentSeason > 1 && !hasCurrentSeason;
    if (knownSeasonsDisagree || laterSeasonWithoutMatchingEvidence) {
      state.bindingGuardMessage = "检测到官方番剧已切换季度，旧绑定与当前季度不一致；请为当前季度重新选择 Bangumi 条目。";
      state.message = state.bindingGuardMessage;
      return false;
    }
    return true;
  }

  function migrateCurrentBindingKeys(subjectId) {
    const keys = getBindingKeysForCurrentPage();
    updateStoredBindings((bindings) => {
      let changed = false;
      for (const key of keys) {
        if (!bindings[key]) {
          bindings[key] = subjectId;
          changed = true;
        }
      }
      return changed;
    }).catch((error) => console.warn("[Biligumi Connector] Failed to migrate binding keys:", error));
  }

  function injectWhenReady(forceRefresh) {
    if (!isSupportedWatchPage()) {
      cancelInjectRetry();
      return;
    }
    const existing = document.getElementById(PANEL_ID);
    if (existing && !forceRefresh) {
      repositionPanel();
      return;
    }
    if (existing) existing.remove();

    const host = findRightColumn();
    if (!host) {
      scheduleInjectRetry(forceRefresh);
      return;
    }
    cancelInjectRetry();

    const panel = document.createElement("section");
    panel.id = PANEL_ID;
    panel.className = "biligumi-panel";
    placePanel(host, panel);
    render();
    schedulePanelReposition();
    bindViewportLayoutEvents();
    scheduleEpisodeContextRefresh();

    if (shouldRenderFullPanel() && state.subjectId) {
      loadSubjectBundle().catch(showError);
    }
  }

  function scheduleInjectRetry(forceRefresh) {
    if (injectRetryTimer) return;
    injectRetryTimer = window.setTimeout(() => {
      injectRetryTimer = 0;
      if (!isSupportedWatchPage()) return;
      injectWhenReady(forceRefresh);
    }, 800);
  }

  function cancelInjectRetry() {
    if (!injectRetryTimer) return;
    window.clearTimeout(injectRetryTimer);
    injectRetryTimer = 0;
  }

  function findRightColumn() {
    const selectors = [
      ".right-container",
      ".bpx-player-sending-area + div",
      ".video-container-v1 .right-container",
      "#app .right",
      ".player-auxiliary-area",
      ".media-right",
      ".plp-r",
      ".plp-r-wrap",
    ];
    for (const selector of selectors) {
      const el = document.querySelector(selector);
      if (el && el.offsetWidth > 240) return el;
    }

    const candidates = Array.from(document.querySelectorAll("aside, [class*='right'], [class*='Right']"));
    return candidates.find((el) => el.offsetWidth > 260 && el.offsetHeight > 120) || null;
  }

  function findPanelInsertReference(host) {
    const children = getVisibleChildren(host);
    const keywordReference = children.find((child) => {
      const text = (child.textContent || "").replace(/\s+/g, "");
      return ["弹幕列表", "接下来播放", "相关推荐", "相关视频", "视频推荐"].some((keyword) => text.includes(keyword));
    });
    if (keywordReference) return keywordReference;

    const deepKeywordReference = findDirectChildByText(host, ["弹幕列表", "接下来播放", "相关推荐", "相关视频", "视频推荐"]);
    if (deepKeywordReference) return deepKeywordReference;

    const directUpInfo = children.find((child) => {
      const text = (child.textContent || "").replace(/\s+/g, "");
      return text.includes("发消息") || text.includes("今天你想看些什么");
    });
    if (directUpInfo && directUpInfo.nextElementSibling && directUpInfo.nextElementSibling.id !== PANEL_ID) {
      return directUpInfo.nextElementSibling;
    }

    const deepUpInfo = findDirectChildByText(host, ["发消息", "今天你想看些什么"]);
    if (deepUpInfo && deepUpInfo.nextElementSibling && deepUpInfo.nextElementSibling.id !== PANEL_ID) {
      return deepUpInfo.nextElementSibling;
    }

    const selectorReference = [
      "[class*='danmaku']",
      "[class*='Danmaku']",
      "[class*='recommend']",
      "[class*='Recommend']",
      "[class*='rec-list']",
      "[class*='video-card']",
    ]
      .map((selector) => host.querySelector(selector))
      .map((node) => getDirectChild(host, node))
      .find((node) => node && node.id !== PANEL_ID && isVisible(node));
    if (selectorReference) return selectorReference;

    return children.length > 2 ? children[2] : null;
  }

  function placePanel(host, panel) {
    document.body.appendChild(panel);
    layoutPanelWithoutOwningBiliDom();
  }

  function schedulePanelReposition() {
    [250, 1000, 2500, 5000].forEach((delay) => {
      window.setTimeout(repositionPanel, delay);
    });
  }

  function bindViewportLayoutEvents() {
    if (window.__biligumiViewportEventsBound) return;
    window.__biligumiViewportEventsBound = true;
    window.addEventListener("scroll", () => window.requestAnimationFrame(repositionPanel), { passive: true });
    window.addEventListener("resize", () => window.requestAnimationFrame(repositionPanel), { passive: true });
    if (window.MutationObserver && document.body) {
      const observer = new MutationObserver((mutations) => {
        if (mutations.some(isBiliMusicOverlayMutation)) {
          window.requestAnimationFrame(repositionPanel);
        }
      });
      observer.observe(document.body, { childList: true, subtree: true });
      window.__biligumiMusicOverlayObserver = observer;
    }
  }

  function repositionPanel() {
    const panel = document.getElementById(PANEL_ID);
    if (!panel) return;
    if (panel.parentElement !== document.body) document.body.appendChild(panel);
    layoutPanelWithoutOwningBiliDom();
  }

  function layoutPanelWithoutOwningBiliDom() {
    const panel = document.getElementById(PANEL_ID);
    const rightColumn = findRightColumn();
    const inner = rightColumn && rightColumn.querySelector(".right-container-inner");
    const upPanel = inner && inner.querySelector(".up-panel-container, .up-info-container");
    const officialAnchor = rightColumn && findOfficialBangumiLayoutAnchor(rightColumn);
    const layoutAnchor = upPanel && isVisible(upPanel)
      ? upPanel
      : (officialAnchor || (
        rightColumn && !isOfficialBangumiPage()
          ? findPanelInsertReference(rightColumn)
          : null
      ));
    if (panel) {
      panel.classList.toggle("biligumi-panel-under-bili-overlay", Boolean(rightColumn && hasOverlappingBiliMusicOverlay(rightColumn)));
    }
    if (!panel || !rightColumn || !layoutAnchor || !isVisible(layoutAnchor)) {
      if (panel) {
        const fixedRect = rightColumn && typeof rightColumn.getBoundingClientRect === "function"
          ? rightColumn.getBoundingClientRect()
          : null;
        panel.style.position = "fixed";
        panel.style.margin = "0";
        panel.style.top = "96px";
        if (
          fixedRect
          && Number.isFinite(fixedRect.left)
          && Number.isFinite(fixedRect.width)
          && fixedRect.width > 240
        ) {
          panel.style.left = `${Math.round(fixedRect.left)}px`;
          panel.style.right = "auto";
          panel.style.width = `${Math.round(fixedRect.width)}px`;
        } else {
          panel.style.left = "auto";
          panel.style.right = "16px";
          panel.style.width = "min(350px, calc(100vw - 32px))";
        }
      }
      clearReservedLayoutSpace();
      return;
    }

    panel.style.position = "absolute";
    panel.style.margin = "0";

    const scrollX = window.scrollX || window.pageXOffset || 0;
    const scrollY = window.scrollY || window.pageYOffset || 0;
    const rightRect = rightColumn.getBoundingClientRect();
    const anchorRect = layoutAnchor.getBoundingClientRect();
    panel.style.left = `${Math.round(rightRect.left + scrollX)}px`;
    panel.style.top = `${Math.round(anchorRect.bottom + scrollY + 12)}px`;
    panel.style.width = `${Math.round(rightRect.width)}px`;
    panel.style.right = "auto";

    const measuredReserve = Math.ceil(panel.getBoundingClientRect().height + 24);
    reserveLayoutSpace(layoutAnchor, stabilizePanelReserve(panel, measuredReserve));
  }

  function hasOverlappingBiliMusicOverlay(rightColumn) {
    const rightRect = rightColumn.getBoundingClientRect();
    return Array.from(document.querySelectorAll("#bgm-entry, #musicApp, [class*='musicPcDetailPlayer']"))
      .some((node) => isVisible(node) && isBiliMusicOverlayNode(node) && horizontallyOverlaps(node, rightRect, 0.5));
  }

  function isBiliMusicOverlayMutation(mutation) {
    const nodes = [mutation.target, ...mutation.addedNodes, ...mutation.removedNodes];
    return nodes.some((node) => isBiliMusicOverlayNode(node));
  }

  function isBiliMusicOverlayNode(node) {
    if (!node || node.nodeType !== 1) return false;
    const element = node;
    const className = String(element.className || "");
    if (element.id === "bgm-entry" || element.id === "musicApp" || className.includes("musicPcDetailPlayer")) return true;
    return Boolean(element.querySelector && element.querySelector("#bgm-entry, #musicApp, [class*='musicPcDetailPlayer']"));
  }

  function horizontallyOverlaps(node, referenceRect, minRatio) {
    const rect = node.getBoundingClientRect();
    const overlap = Math.min(rect.right, referenceRect.right) - Math.max(rect.left, referenceRect.left);
    const baseWidth = Math.min(rect.width, referenceRect.width);
    return baseWidth > 0 && overlap / baseWidth >= minRatio;
  }

  function findOfficialBangumiLayoutAnchor(rightColumn) {
    if (!isOfficialBangumiPage()) return null;
    const selectorModules = Array.from(rightColumn.querySelectorAll(OFFICIAL_BANGUMI_EPISODE_LIST_SELECTOR))
      .map((node) => getDirectChild(rightColumn, node) || node)
      .filter(isVisible);
    const semanticModule = getVisibleChildren(rightColumn).find((node) => {
      const text = (node.textContent || "").replace(/\s+/g, "");
      return /^(?:正片|选集|剧集)(?:[（(]|$)/.test(text);
    });
    const modules = Array.from(new Set([
      ...selectorModules,
      ...(semanticModule ? [semanticModule] : []),
    ]));
    const mainList = modules.find((node) => {
      const text = (node.textContent || "").replace(/\s+/g, "");
      return text.includes("正片") || text.includes("选集") || text.includes("剧集");
    });
    return mainList || modules[0] || null;
  }

  function reserveLayoutSpace(target, reserve) {
    const previous = window.__biligumiReservedLayoutTarget;
    if (previous && previous !== target) {
      previous.style.marginBottom = "";
      previous.__biligumiReserved = null;
    }
    if (target.__biligumiReserved !== reserve) {
      target.style.marginBottom = `${reserve}px`;
      target.__biligumiReserved = reserve;
    }
    window.__biligumiReservedLayoutTarget = target;
  }

  function clearReservedLayoutSpace() {
    window.__biligumiStableReserve = 0;
    const previous = window.__biligumiReservedLayoutTarget;
    if (!previous) return;
    previous.style.marginBottom = "";
    previous.__biligumiReserved = null;
    window.__biligumiReservedLayoutTarget = null;
  }

  function findDirectChildByText(host, keywords) {
    const normalizedKeywords = keywords.map((keyword) => keyword.replace(/\s+/g, ""));
    const nodes = Array.from(host.querySelectorAll("*")).slice(0, 400);
    for (const node of nodes) {
      if (node.id === PANEL_ID || node.closest(`#${PANEL_ID}`)) continue;
      const text = (node.textContent || "").replace(/\s+/g, "");
      if (!text || !normalizedKeywords.some((keyword) => text.includes(keyword))) continue;
      const child = getDirectChild(host, node);
      if (child && child.id !== PANEL_ID && isVisible(child)) return child;
    }
    return null;
  }

  function getVisibleChildren(host) {
    return Array.from(host.children).filter((child) => {
      const tagName = child.tagName && child.tagName.toLowerCase();
      return child.id !== PANEL_ID && tagName !== "script" && tagName !== "style" && isVisible(child);
    });
  }

  function getDirectChild(host, node) {
    let current = node;
    while (current && current.parentElement && current.parentElement !== host) {
      current = current.parentElement;
    }
    return current && current.parentElement === host ? current : null;
  }

  function isVisible(node) {
    return Boolean(node && (node.offsetWidth || node.offsetHeight || node.getClientRects().length));
  }

  function render(preserveContent = false) {
    hideEpisodeTooltip();
    const panel = document.getElementById(PANEL_ID);
    if (!panel) return;
    panel.inert = Boolean(state.routeRefreshPending);
    const inputDrafts = capturePanelInputDrafts(panel);
    updateCurrentWhitelistLabel();
    syncSettingsDialog();

    if (!shouldRenderFullPanel()) {
      removeSubjectInfoPanel();
      removeCharacterStrip();
      const nonMainKeyword = getNonMainPreviewKeyword();
      const collapseStandalonePanel = !nonMainKeyword && !state.standaloneSearchExpanded && !state.longVideoBindingPrompt && !(state.inlineConfirm && state.inlineConfirm.context === "panel");
      panel.className = `biligumi-panel biligumi-free-search-panel${collapseStandalonePanel ? " biligumi-panel-collapsed" : ""}${state.nonMainBusy ? " biligumi-panel-loading" : ""}`;
      updatePanelHtml(panel, renderStandaloneSearchPanel(nonMainKeyword), preserveContent);
      bindPanelEvents();
      restorePanelInputDrafts(panel, inputDrafts);
      layoutPanelWithoutOwningBiliDom();
      if (nonMainKeyword) ensureNonMainPreviewSearch(nonMainKeyword);
      refreshOpedSkipButton();
      return;
    }

    panel.className = `biligumi-panel${state.panelCollapsed ? " biligumi-panel-collapsed" : ""}${isPanelLoadActive() ? " biligumi-panel-loading" : ""}`;
    const progress = getProgressInfo();
    const safeSubjectId = Number(state.subjectId) || 0;
    const bangumiUrl = safeSubjectId ? `${BGM_WEB_BASE}/subject/${safeSubjectId}` : `${BGM_WEB_BASE}/`;
    const subjectName = state.subject ? displaySubjectName(state.subject) : "Bangumi";

    const headerHtml = `
      <div class="biligumi-head" data-action="toggle-panel" title="${state.panelCollapsed ? "展开 Bangumi 面板" : "折叠 Bangumi 面板"}">
        <div class="biligumi-title" title="${escapeHtml(subjectName)}">${escapeHtml(subjectName)}</div>
        <div class="biligumi-actions" data-action="noop">
          ${state.subjectId ? `<button class="biligumi-icon-btn" data-action="unbind" title="解绑当前 B站页面">解绑</button>` : `<button class="biligumi-icon-btn" disabled title="当前页面未绑定">未绑</button>`}
          <button class="biligumi-icon-btn" data-action="refresh" title="刷新">↻</button>
          <button class="biligumi-icon-btn" data-action="settings" title="设置 Access Token / 白名单">⚙</button>
        </div>
      </div>
    `;

    if (state.panelCollapsed) {
      updatePanelHtml(panel, `${headerHtml}${renderInlineConfirm()}`, preserveContent);
      bindPanelEvents();
      restorePanelInputDrafts(panel, inputDrafts);
      layoutPanelWithoutOwningBiliDom();
      syncSubjectInfoPanel();
      syncCharacterStrip();
      refreshOpedSkipButton();
      return;
    }

    updatePanelHtml(panel, `
      ${headerHtml}
      ${renderPanelProgressSlot()}
      ${renderSearchOrSubject()}
      ${renderCollectionMappingHint()}
      ${state.message ? `<div class="biligumi-notice">${escapeHtml(state.message)}</div>` : ""}
      ${state.error ? `<div class="biligumi-notice error">${escapeHtml(state.error)}</div>` : ""}
      <div class="biligumi-foot">
        <span>${state.busy ? "处理中..." : progress.summary} · v${SCRIPT_VERSION}</span>
        ${renderFooterLinks(state.subjectId ? bangumiUrl : "", "打开 Bangumi")}
      </div>
    `, preserveContent);

    bindPanelEvents();
    restorePanelInputDrafts(panel, inputDrafts);
    layoutPanelWithoutOwningBiliDom();
    syncSubjectInfoPanel();
    syncCharacterStrip();
    refreshOpedSkipButton();
    const inlineAutoKeyword = getInlineAutoPreviewKeyword();
    if (inlineAutoKeyword) ensureNonMainPreviewSearch(inlineAutoKeyword);
  }

  function renderFooterLinks(bangumiUrl, bangumiLabel) {
    return `<span class="biligumi-foot-links">
      <a class="biligumi-status-link" href="${BGM_STATUS_URL}" target="_blank" rel="noreferrer" title="${escapeHtml(getBangumiStatusTitle())}">${escapeHtml(bangumiStatus.issue || "查看 status")}</a>
      ${bangumiUrl ? `<a href="${escapeHtml(bangumiUrl)}" target="_blank" rel="noreferrer">${escapeHtml(bangumiLabel)}</a>` : ""}
    </span>`;
  }

  function getBangumiStatusTitle() {
    const hint = bangumiStatus.unavailable ? "暂时无法读取实时状态，点击查看状态页" : "查看 Bangumi 实时状态";
    return [hint, bangumiStatus.history].filter(Boolean).join("\n");
  }

  function summarizeBangumiStatus(components) {
    if (!Array.isArray(components)) return null;
    const services = [
      ["api", ["api.bgm.tv"]],
      ["网页", ["bgm.tv", "bangumi.tv"]],
      ["next", ["next.bgm.tv/p1"]],
    ];
    const groups = { down: [], degraded: [], ok: [] };
    for (const [name, domains] of services) {
      const readings = components.filter(item => domains.includes(item?.domain)).map(item => item.status);
      const worst = ["down", "degraded", "ok"].find(status => readings.includes(status));
      if (worst) groups[worst].push(name);
    }
    const { down, degraded, ok } = groups;
    if (!down.length && !degraded.length && !ok.length) return null;
    const issues = [];
    if (down.length) issues.push(`${down.join("、")} 中断`);
    if (degraded.length) issues.push(`${degraded.join("、")} 降级`);
    return issues.join("，");
  }

  function getBangumiStatusHistory(xml) {
    // The feed uses 23:59:59Z to sort entries by their Beijing reporting date.
    const atom = "http://www.w3.org/2005/Atom";
    const feed = new DOMParser().parseFromString(xml, "application/xml");
    const entry = feed.getElementsByTagNameNS(atom, "entry")[0];
    if (!entry) return "";
    const title = entry.getElementsByTagNameNS(atom, "title")[0]?.textContent.trim();
    const day = entry.getElementsByTagNameNS(atom, "updated")[0]?.textContent.match(/^\d{4}-\d{2}-\d{2}/)?.[0];
    return title && day ? `最近一条订阅记录（北京时间 ${day}） ${title}` : "";
  }

  function requestBangumiStatusText(endpoint, accept) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: "GET",
        url: `${BGM_STATUS_URL}api/${endpoint}`,
        headers: { Accept: accept },
        anonymous: true,
        responseType: "text",
        timeout: 5000,
        onload(response) {
          if (response.status >= 200 && response.status < 300) resolve(response.responseText);
          else reject(new Error(`状态站 HTTP ${response.status}`));
        },
        onerror: reject,
        ontimeout: reject,
        onabort: reject,
      });
    });
  }

  function refreshBangumiStatus() {
    const checkId = ++bangumiStatusCheckId;
    function update(patch) {
      if (checkId !== bangumiStatusCheckId) return;
      Object.assign(bangumiStatus, patch);
      const link = document.getElementById(PANEL_ID)?.querySelector(".biligumi-status-link");
      if (link) {
        const label = bangumiStatus.issue || "查看 status";
        if (link.textContent !== label) {
          link.textContent = label;
          layoutPanelWithoutOwningBiliDom();
        }
        link.title = getBangumiStatusTitle();
      }
    }

    const current = requestBangumiStatusText("status", "application/json")
      .then(text => summarizeBangumiStatus(JSON.parse(text)?.components))
      .catch(() => null)
      .then(issue => update({ issue: issue || "", unavailable: issue === null }));
    const history = requestBangumiStatusText("feed.atom", "application/atom+xml")
      .then(getBangumiStatusHistory)
      .catch(() => "")
      .then(history => update({ history }));
    return Promise.all([current, history]);
  }

  function updatePanelHtml(panel, html, preserveContent = false) {
    if (preserveContent && panelMarkupCache.get(panel) === html) return;
    if (preserveContent && panelMarkupCache.has(panel)) {
      const template = document.createElement("template");
      template.innerHTML = html;
      reconcilePanelChildren(panel, template.content);
    } else {
      panel.innerHTML = html;
    }
    panelMarkupCache.set(panel, html);
  }

  function reconcilePanelChildren(parent, nextParent) {
    const key = (node) => node.nodeType === 1
      ? [node.nodeName, node.id, node.getAttribute("data-role"), node.getAttribute("data-action"),
        node.getAttribute("data-episode-id"), (node.getAttribute("class") || "").split(/\s+/)[0]].join("|")
      : String(node.nodeType);
    let current = parent.firstChild;
    for (const next of Array.from(nextParent.childNodes)) {
      const nextKey = key(next);
      if (!current || key(current) !== nextKey) {
        let match = current && current.nextSibling;
        while (match && key(match) !== nextKey) match = match.nextSibling;
        const node = match || next.cloneNode(true);
        parent.insertBefore(node, current);
        current = node;
      }
      if (!current.isEqualNode(next)) {
        if (current.nodeType === 1) {
          for (const attribute of Array.from(current.attributes)) {
            if (!next.hasAttribute(attribute.name)) current.removeAttribute(attribute.name);
          }
          for (const attribute of Array.from(next.attributes)) {
            if (current.getAttribute(attribute.name) !== attribute.value) current.setAttribute(attribute.name, attribute.value);
          }
          reconcilePanelChildren(current, next);
        } else {
          current.nodeValue = next.nodeValue;
        }
      }
      current = current.nextSibling;
    }
    while (current) {
      const next = current.nextSibling;
      current.remove();
      current = next;
    }
  }

  function capturePanelInputDrafts(panel) {
    const drafts = [];
    if (!panel || typeof panel.querySelector !== "function") return drafts;
    ["search-keyword", "progress"].forEach((role) => {
      const input = panel.querySelector(`[data-role='${role}']`);
      if (!input) return;
      const context = panelInputDraftContexts.get(input);
      if (!isPanelInputDraftContextCurrent(context)) return;
      const edited = input.value !== input.defaultValue;
      const focused = document.activeElement === input;
      if (!edited && !focused) return;
      drafts.push({
        role,
        value: input.value,
        edited,
        focused,
        context,
        selectionStart: typeof input.selectionStart === "number" ? input.selectionStart : null,
        selectionEnd: typeof input.selectionEnd === "number" ? input.selectionEnd : null,
      });
    });
    return drafts;
  }

  function restorePanelInputDrafts(panel, drafts) {
    if (!panel || !Array.isArray(drafts) || !drafts.length) return;
    drafts.forEach((draft) => {
      if (!isPanelInputDraftContextCurrent(draft.context)) return;
      const input = panel.querySelector(`[data-role='${draft.role}']`);
      if (!input) return;
      if (draft.edited && input.value !== draft.value) input.value = draft.value;
      if (!draft.focused) return;
      input.focus({ preventScroll: true });
      if (draft.selectionStart != null && typeof input.setSelectionRange === "function") {
        try {
          input.setSelectionRange(draft.selectionStart, draft.selectionEnd != null ? draft.selectionEnd : draft.selectionStart);
        } catch (_error) {
          // Some input types (e.g. number) do not support selection ranges.
        }
      }
    });
  }

  function bindPanelInputDrafts(panel) {
    ["search-keyword", "progress"].forEach((role) => {
      const input = panel.querySelector(`[data-role='${role}']`);
      if (!input) return;
      const previousContext = panelInputDraftContexts.get(input);
      if (previousContext && !isPanelInputDraftContextCurrent(previousContext)) input.value = input.defaultValue;
      panelInputDraftContexts.set(input, {
        pageKey: state.pageKey,
        routeSeq: routeRefreshSeq,
        href: location.href,
        subjectId: state.subjectId,
        token: state.token,
      });
    });
  }

  function isPanelInputDraftContextCurrent(context) {
    return Boolean(context
      && context.pageKey === state.pageKey
      && context.routeSeq === routeRefreshSeq
      && context.href === location.href
      && context.subjectId === state.subjectId
      && context.token === state.token);
  }

  function syncSubjectInfoPanel() {
    if (!state.subjectInfoPanelEnabled || !shouldRenderFullPanel() || !state.subjectId || !state.subject) {
      removeSubjectInfoPanel();
      return;
    }

    const host = findSubjectInfoInsertHost();
    if (!host) {
      scheduleSubjectInfoSyncRetry();
      return;
    }
    cancelSubjectInfoSyncRetry();

    let box = document.getElementById(SUBJECT_INFO_ID);
    if (!box) {
      box = document.createElement("section");
      box.id = SUBJECT_INFO_ID;
    }
    box.className = host.officialCompact
      ? "biligumi-subject-overview biligumi-subject-official-compact"
      : host.sideLayout
        ? "biligumi-subject-overview biligumi-subject-sidebar"
        : "biligumi-subject-overview";

    if (host.mode === "after" && box.previousElementSibling !== host.node) {
      host.node.insertAdjacentElement("afterend", box);
    } else if (host.mode === "before" && box.nextElementSibling !== host.node) {
      host.node.parentElement.insertBefore(box, host.node);
    }
    syncSubjectSideLayout(host);

    updatePanelHtml(box, renderSubjectInfoPanel(), true);
  }

  function removeSubjectInfoPanel() {
    cancelSubjectInfoSyncRetry();
    const box = document.getElementById(SUBJECT_INFO_ID);
    if (box) box.remove();
    clearSubjectSideLayout();
  }

  function scheduleSubjectInfoSyncRetry() {
    if (subjectInfoSyncTimer || !isSupportedWatchPage()) return;
    subjectInfoSyncTimer = window.setTimeout(() => {
      subjectInfoSyncTimer = 0;
      syncSubjectInfoPanel();
    }, 900);
  }

  function cancelSubjectInfoSyncRetry() {
    if (!subjectInfoSyncTimer) return;
    window.clearTimeout(subjectInfoSyncTimer);
    subjectInfoSyncTimer = 0;
  }

  function syncCharacterStrip() {
    if (!state.characterStripEnabled || !shouldRenderFullPanel()) {
      removeCharacterStrip();
      return;
    }
    if (!getCharacterStripSubjectId() || !getCharacterStripSubject()) {
      if (isOfficialBangumiPage() && !state.subjectId) {
        ensureOfficialCharacterStripPreview();
        return;
      }
      removeCharacterStrip();
      return;
    }

    const host = findCharacterStripInsertHost();
    if (!host) {
      scheduleCharacterStripSyncRetry();
      return;
    }
    cancelCharacterStripSyncRetry();

    let strip = document.getElementById(CHARACTER_STRIP_ID);
    if (!strip) {
      strip = document.createElement("section");
      strip.id = CHARACTER_STRIP_ID;
    }

    const subjectInfo = document.getElementById(SUBJECT_INFO_ID);
    const shouldFollowSubjectInfo = subjectInfo
      && subjectInfo.parentElement
      && !subjectInfo.classList.contains("biligumi-subject-sidebar");
    if (shouldFollowSubjectInfo && strip.previousElementSibling !== subjectInfo) {
      subjectInfo.insertAdjacentElement("afterend", strip);
    } else if (host.mode === "after" && strip.previousElementSibling !== host.node && !shouldFollowSubjectInfo) {
      host.node.insertAdjacentElement("afterend", strip);
    } else if (host.mode === "before" && strip.nextElementSibling !== host.node) {
      host.node.parentElement.insertBefore(strip, host.node);
    }

    updatePanelHtml(strip, renderCharacterStrip(), true);
  }

  function ensureOfficialCharacterStripPreview() {
    if (!state.characterStripEnabled || state.subjectId || !isOfficialBangumiPage()) return;
    const keyword = getOfficialBangumiCharacterKeyword();
    if (!keyword) return;
    const key = normalizeBindingToken(keyword);
    if (state.previewCharacterBusy && state.previewCharacterKey === key) return;
    if (state.previewSubject && state.previewCharacterKey === key) return;
    if (state.previewCharacterFailedKey === key) return;

    state.previewCharacterBusy = true;
    state.previewCharacterKey = key;
    const relayScope = createBgmApiRelayScope();
    bgmRequest("/v0/search/subjects?limit=1", {
      method: "POST",
      body: { keyword, sort: "match", filter: { type: [2] } },
      dedup: true,
      relayScope,
    })
      .then(async (response) => {
        const subject = response && Array.isArray(response.data) ? response.data[0] : null;
        if (!subject || !subject.id || state.subjectId || state.previewCharacterKey !== key) {
          if (!subject || !subject.id) state.previewCharacterFailedKey = key;
          return;
        }
        const charactersResult = await loadSubjectCharacters(subject.id, relayScope);
        if (state.subjectId || state.previewCharacterKey !== key) return;
        state.previewSubject = subject;
        state.previewImageRelayBase = relayScope.imageRelayBase || "";
        state.previewCharacters = charactersResult.characters;
        state.previewCharacterError = charactersResult.error;
        if (!charactersResult.characters.length && charactersResult.error) state.previewCharacterFailedKey = key;
      })
      .catch((error) => {
        if (state.previewCharacterKey !== key) return;
        state.previewSubject = null;
        state.previewImageRelayBase = "";
        state.previewCharacters = [];
        state.previewCharacterError = error && error.message ? error.message : "角色信息读取失败";
        state.previewCharacterFailedKey = key;
      })
      .finally(() => {
        if (state.previewCharacterKey === key) state.previewCharacterBusy = false;
        syncCharacterStrip();
      });
  }

  function getOfficialBangumiCharacterKeyword() {
    const mediaInfo = findOfficialBangumiMediaInfoNode();
    const titleEl = mediaInfo && (
      mediaInfo.querySelector("h1, h2, [class*='title'], [class*='Title'], [class*='mediaTitle']")
    );
    const fromNode = titleEl && (titleEl.getAttribute("title") || titleEl.textContent || "").trim();
    return cleanTitle(fromNode || getSeriesTitle() || state.pageTitle || getPageTitle());
  }

  function removeCharacterStrip() {
    cancelCharacterStripSyncRetry();
    const strip = document.getElementById(CHARACTER_STRIP_ID);
    if (strip) strip.remove();
  }

  function scheduleCharacterStripSyncRetry() {
    if (characterStripSyncTimer || !isSupportedWatchPage()) return;
    characterStripSyncTimer = window.setTimeout(() => {
      characterStripSyncTimer = 0;
      syncCharacterStrip();
    }, 900);
  }

  function cancelCharacterStripSyncRetry() {
    if (!characterStripSyncTimer) return;
    window.clearTimeout(characterStripSyncTimer);
    characterStripSyncTimer = 0;
  }

  function renderSubjectInfoPanel() {
    const rows = getSubjectInfoRows();
    const isOfficialCompact = isOfficialBangumiPage();
    const subjectName = state.subject ? displaySubjectName(state.subject) : "Bangumi";
    const safeSubjectId = Number(state.subjectId) || 0;
    const bangumiUrl = `${BGM_WEB_BASE}/subject/${safeSubjectId}`;
    const image = getBestSubjectCover(state.subject, state.subjectImageRelayBase);
    const body = rows.length
      ? rows.map(renderSubjectInfoRow).join("")
      : `<div class="biligumi-subject-info-row"><div class="biligumi-subject-info-value">暂时没有条目信息。</div></div>`;
    if (isOfficialCompact) {
      return `
        <div class="biligumi-subject-info-main">
          <div class="biligumi-subject-info-head">
            <div class="biligumi-subject-info-title">条目信息</div>
            <a class="biligumi-subject-info-more" href="${bangumiUrl}" target="_blank" rel="noreferrer" title="${escapeHtml(subjectName)}">更多</a>
          </div>
          <div class="biligumi-subject-info-box">
            ${body}
          </div>
        </div>
      `;
    }
    return `
      <div class="biligumi-subject-cover-wrap">
        <a href="${bangumiUrl}" target="_blank" rel="noreferrer" title="${escapeHtml(subjectName)}">
          ${image
            ? `<img class="biligumi-subject-cover" src="${escapeHtml(image)}" alt="${escapeHtml(subjectName)}" loading="lazy">`
            : `<div class="biligumi-subject-cover biligumi-subject-cover-placeholder">?</div>`}
        </a>
        <div class="biligumi-subject-name">${escapeHtml(subjectName)}</div>
      </div>
      <div class="biligumi-subject-info-main">
        <div class="biligumi-subject-info-head">
          <div class="biligumi-subject-info-title">条目信息</div>
          <a class="biligumi-subject-info-more" href="${bangumiUrl}" target="_blank" rel="noreferrer" title="${escapeHtml(subjectName)}">更多</a>
        </div>
        <div class="biligumi-subject-info-box">
          ${body}
        </div>
      </div>
    `;
  }

  function getBestSubjectCover(subject, relayBase = "") {
    const images = subject && subject.images ? subject.images : {};
    const image = images.large || images.common || images.medium || images.grid || images.small || "";
    return getBgmImageUrl(image, relayBase);
  }

  function getSubjectInfoRows() {
    const infobox = state.subject && Array.isArray(state.subject.infobox) ? state.subject.infobox : [];
    const rows = infobox
      .filter((item) => item && item.key && item.value != null)
      .map((item) => ({ key: String(item.key), value: item.value }));
    const mergedRows = mergeSubjectInfoRows(rows, state.subjectInfoWebRows || []);
    if (!isOfficialBangumiPage()) return mergedRows;
    const startIndex = mergedRows.findIndex((item) => isDirectorInfoKey(item.key));
    return startIndex >= 0 ? mergedRows.slice(startIndex) : mergedRows;
  }

  function mergeSubjectInfoRows(apiRows, webRows) {
    const rows = Array.isArray(apiRows) ? [...apiRows] : [];
    const seenKeys = new Set(rows.map((item) => normalizeSubjectInfoKey(item && item.key)));
    (Array.isArray(webRows) ? webRows : []).forEach((item) => {
      const key = normalizeSubjectInfoKey(item && item.key);
      if (!key || seenKeys.has(key) || item.value == null) return;
      rows.push({ key: String(item.key), value: item.value });
      seenKeys.add(key);
    });
    return rows;
  }

  function normalizeSubjectInfoKey(key) {
    return String(key || "")
      .replace(/[：:]\s*$/, "")
      .replace(/\s+/g, "")
      .trim();
  }

  function isDirectorInfoKey(key) {
    return /^(?:导演|導演|監督|总导演|總導演|総監督)$/.test(String(key || "").trim());
  }

  function renderSubjectInfoRow(item) {
    return `
      <div class="biligumi-subject-info-row">
        <div class="biligumi-subject-info-key">${escapeHtml(item.key)}:</div>
        <div class="biligumi-subject-info-value">${renderSubjectInfoValue(item.value)}</div>
      </div>
    `;
  }

  function renderSubjectInfoValue(value) {
    if (Array.isArray(value)) {
      return value.map(renderSubjectInfoAtom).filter(Boolean).join('<span class="biligumi-subject-info-sep">、</span>');
    }
    return renderSubjectInfoAtom(value);
  }

  function renderSubjectInfoAtom(value) {
    if (value == null) return "";
    if (typeof value === "object") {
      const text = String(value.v || value.value || value.name || value.title || value.k || "").trim();
      if (!text) return "";
      const href = getSubjectInfoHref(value.href || value.url || value.k || text);
      return href ? `<a href="${escapeHtml(href)}" target="_blank" rel="noreferrer">${escapeHtml(text)}</a>` : renderLinkedSubjectInfoText(text);
    }
    const text = String(value || "").trim();
    if (!text) return "";
    const href = getSubjectInfoHref(text);
    return href ? `<a href="${escapeHtml(href)}" target="_blank" rel="noreferrer">${escapeHtml(text)}</a>` : renderLinkedSubjectInfoText(text);
  }

  function renderLinkedSubjectInfoText(text) {
    const value = String(text || "");
    const exactHref = getSubjectInfoLinkByText(value);
    if (exactHref) {
      return `<a href="${escapeHtml(exactHref)}" target="_blank" rel="noreferrer">${escapeHtml(value)}</a>`;
    }
    const entries = getSubjectInfoLinkEntries();
    if (!entries.length) return escapeHtml(value);
    const matches = [];
    entries.forEach((entry) => {
      if (entry.text.length < 2) return;
      let start = 0;
      while (start < value.length) {
        const index = value.indexOf(entry.text, start);
        if (index < 0) break;
        matches.push({ index, end: index + entry.text.length, ...entry });
        start = index + entry.text.length;
      }
    });
    matches.sort((a, b) => a.index - b.index || b.text.length - a.text.length);
    const picked = [];
    let cursor = 0;
    matches.forEach((match) => {
      if (match.index < cursor) return;
      picked.push(match);
      cursor = match.end;
    });
    if (!picked.length) return escapeHtml(value);
    let html = "";
    let offset = 0;
    picked.forEach((match) => {
      html += escapeHtml(value.slice(offset, match.index));
      html += `<a href="${escapeHtml(match.href)}" target="_blank" rel="noreferrer">${escapeHtml(value.slice(match.index, match.end))}</a>`;
      offset = match.end;
    });
    html += escapeHtml(value.slice(offset));
    return html;
  }

  function getSubjectInfoLinkByText(text) {
    const links = state.subjectInfoLinks || {};
    return links[normalizeSubjectInfoLinkText(text)] || "";
  }

  function getSubjectInfoLinkEntries() {
    const links = state.subjectInfoLinks || {};
    return Object.entries(links)
      .map(([text, href]) => ({ text, href }))
      .filter((entry) => entry.text && entry.href)
      .sort((a, b) => b.text.length - a.text.length);
  }

  function normalizeSubjectInfoLinkText(text) {
    return String(text || "").replace(/\s+/g, " ").trim();
  }

  function getSubjectInfoHref(value) {
    const text = String(value || "").trim();
    if (/^https?:\/\//i.test(text)) return text;
    if (/^\/?(?:subject|person|character|ep|index|wiki)\//i.test(text)) {
      return `${BGM_WEB_BASE}/${text.replace(/^\/+/, "")}`;
    }
    return "";
  }

  function findSubjectInfoInsertHost() {
    const officialHost = findOfficialSubjectInfoInsertHost();
    if (officialHost) return officialHost;
    const sideHost = findPlayerSideSubjectHost();
    if (sideHost) return sideHost;
    clearSubjectSideLayout();
    return findLeftContentInsertHost();
  }

  function findOfficialSubjectInfoInsertHost() {
    if (!isOfficialBangumiPage()) return null;
    clearSubjectSideLayout();
    const mediaInfo = findOfficialBangumiMediaInfoNode();
    if (mediaInfo && mediaInfo.parentElement && isVisible(mediaInfo)) {
      return {
        node: mediaInfo,
        mode: "after",
        officialCompact: true,
      };
    }
    return null;
  }

  function findPlayerSideSubjectHost() {
    if (isOfficialBangumiPage()) return null;
    const player = document.querySelector("#playerWrap");
    const leftContainer = player && player.parentElement && player.parentElement.closest(".left-container");
    if (!isVisible(player) || !isVisible(leftContainer)) return null;
    const rect = leftContainer.getBoundingClientRect();
    if (rect.width < 620) return null;
    return { node: player, mode: "before", sideLayout: true, layoutContainer: leftContainer };
  }

  function syncSubjectSideLayout(host) {
    clearSubjectSideLayout(host && host.layoutContainer);
    if (host && host.sideLayout && host.layoutContainer) {
      host.layoutContainer.classList.add("biligumi-subject-side-layout");
    }
  }

  function clearSubjectSideLayout(except) {
    document.querySelectorAll(".biligumi-subject-side-layout").forEach((node) => {
      if (node !== except) node.classList.remove("biligumi-subject-side-layout");
    });
  }

  function findLeftContentInsertHost() {
    if (isOfficialBangumiPage()) {
      const officialSelectors = [
        ".media-info",
        ".media-info-wrp",
        ".media-info-wrap",
        ".media-info-container",
        ".media-desc",
        ".media-title",
        ".media-name",
        ".left-container-under-player",
        ".video-info-container",
        ".video-info",
        ".player-left-components",
        "[class*='under-player']",
        "[class*='video-info']",
        ".bangumi-info",
        ".bangumi-title",
        "[class*='media-info']",
        "[class*='bangumi-info']",
        "[class*='season-info']",
      ];
      for (const selector of officialSelectors) {
        const node = document.querySelector(selector);
        if (isVisible(node)) return { node, mode: "after" };
      }
    }

    const contentSelectors = [
      ".video-toolbar-container",
      ".left-container-under-player",
      ".video-info-container",
      ".video-info",
      "#viewbox_report",
      "#arc_toolbar_report",
      "[class*='under-player']",
      "[class*='video-info']",
      "[class*='toolbar']",
    ];
    for (const selector of contentSelectors) {
      const node = document.querySelector(selector);
      if (isVisible(node)) return { node, mode: "after" };
    }

    const tagSelectors = [
      ".video-tag-container",
      ".tag-panel",
      "[class*='video-tag']",
      "[class*='VideoTag']",
    ];
    for (const selector of tagSelectors) {
      const node = document.querySelector(selector);
      if (isVisible(node)) return { node, mode: "after" };
    }

    const commentSelectors = [
      "#comment",
      ".reply-warp",
      ".reply-wrap",
      ".comment-container",
      ".bili-comment-container",
      ".bb-comment",
      "[class*='comment']",
      "[class*='Comment']",
    ];
    for (const selector of commentSelectors) {
      const node = document.querySelector(selector);
      if (node && node.parentElement && isVisible(node)) return { node, mode: "before" };
    }

    return null;
  }

  function findCharacterStripInsertHost() {
    if (!isOfficialBangumiPage()) return findLeftContentInsertHost();

    const mediaInfo = findOfficialBangumiMediaInfoNode();
    if (mediaInfo && mediaInfo.parentElement && isVisible(mediaInfo)) {
      return { node: mediaInfo, mode: "after" };
    }

    const commentSelectors = [
      "#comment",
      ".reply-warp",
      ".reply-wrap",
      ".comment-container",
      ".bili-comment-container",
      "[class*='comment']",
      "[class*='Comment']",
    ];
    for (const selector of commentSelectors) {
      const node = document.querySelector(selector);
      if (node && node.parentElement && isVisible(node)) return { node, mode: "before" };
    }

    const player = findOfficialBangumiPlayerNode();
    if (player && player.parentElement && isVisible(player)) {
      return { node: player, mode: "after" };
    }

    return findLeftContentInsertHost();
  }

  function findOfficialBangumiMediaInfoNode() {
    const scopedSelectors = [
      ".player-left-components [class*='mediaInfoWrap']",
      ".player-left-components [class*='mediainfo']",
      ".player-left-components .media-info",
      ".player-left-components .media-info-wrp",
      ".player-left-components .media-info-wrap",
      ".player-left-components .media-info-container",
      ".player-left-components .media-desc",
    ];
    for (const selector of scopedSelectors) {
      const nodes = Array.from(document.querySelectorAll(selector)).filter(isVisible);
      if (nodes.length) return nodes[nodes.length - 1];
    }

    const fallbackSelectors = [
      "[class*='mediaInfoWrap']",
      "[class*='mediainfo']",
      ".media-info",
      ".media-info-wrp",
      ".media-info-wrap",
      ".media-info-container",
    ];
    for (const selector of fallbackSelectors) {
      const nodes = Array.from(document.querySelectorAll(selector)).filter(isVisible);
      if (nodes.length) return nodes[nodes.length - 1];
    }
    return null;
  }

  function findOfficialBangumiPlayerNode() {
    const candidates = [
      "#playerWrap",
      "#bilibili-player",
      ".bpx-player-container",
      "[class*='player-wrap']",
      "[class*='PlayerWrap']",
    ];
    for (const selector of candidates) {
      const node = document.querySelector(selector);
      if (!isVisible(node)) continue;
      const wrapper = node.closest("#playerWrap, [class*='player-wrap'], [class*='PlayerWrap']");
      return wrapper && wrapper.parentElement ? wrapper : node;
    }
    return null;
  }

  function renderCharacterStrip() {
    const subject = getCharacterStripSubject();
    const subjectId = getCharacterStripSubjectId();
    const subjectName = subject ? displaySubjectName(subject) : "Bangumi";
    const safeSubjectId = Number(subjectId) || 0;
    const bangumiCharactersUrl = `${BGM_WEB_BASE}/subject/${safeSubjectId}/characters`;
    const characters = getDisplayCharacters();
    const body = characters.length
      ? `<div class="biligumi-character-list">${characters.map(renderCharacterCard).join("")}</div>`
      : `<div class="biligumi-character-empty">${escapeHtml(getCharacterStripError() || "暂时没有角色/CV 信息。")}</div>`;
    return `
      <div class="biligumi-character-head">
        <div class="biligumi-character-title">角色 / CV</div>
        <a class="biligumi-character-more" href="${bangumiCharactersUrl}" target="_blank" rel="noreferrer" title="${escapeHtml(subjectName)}">更多</a>
      </div>
      ${body}
    `;
  }

  function getDisplayCharacters() {
    const source = state.subjectId ? state.characters : state.previewCharacters;
    const characters = Array.isArray(source) ? source : [];
    return characters
      .filter((character) => character && character.name)
      .slice(0, 12);
  }

  function getCharacterStripSubjectId() {
    return state.subjectId || (state.previewSubject && state.previewSubject.id) || null;
  }

  function getCharacterStripSubject() {
    return state.subject || state.previewSubject || null;
  }

  function getCharacterStripError() {
    return state.subjectId ? state.characterError : state.previewCharacterError;
  }

  function getDisplayCharacterActors(character) {
    const actors = character && Array.isArray(character.actors) ? character.actors : [];
    return actors
      .filter((actor) => actor && actor.name)
      .slice()
      .sort((left, right) => {
        const leftOrder = Number.isFinite(left._biligumiOrder) ? left._biligumiOrder : Number.MAX_SAFE_INTEGER;
        const rightOrder = Number.isFinite(right._biligumiOrder) ? right._biligumiOrder : Number.MAX_SAFE_INTEGER;
        return leftOrder - rightOrder;
      });
  }

  function getDisplayCharacterActorGroups(character) {
    const actors = getDisplayCharacterActors(character);
    const fallbackLabel = "CV";
    const groups = [];
    const groupsByLabel = new Map();
    actors.forEach((actor) => {
      const label = String(actor._biligumiRelation || "").trim() || fallbackLabel;
      let group = groupsByLabel.get(label);
      if (!group) {
        group = { label, actors: [] };
        groupsByLabel.set(label, group);
        groups.push(group);
      }
      group.actors.push(actor);
    });
    return groups;
  }

  function renderCharacterCard(character) {
    const actorGroups = getDisplayCharacterActorGroups(character);
    const image = getBestCharacterImage(character);
    const characterId = Number(character.id) || 0;
    const characterUrl = characterId ? `${BGM_WEB_BASE}/character/${characterId}` : "";
    const actorGroupsHtml = actorGroups.length
      ? actorGroups.map((group) => {
          const actorNames = group.actors.map((actor) => String(actor.name));
          const actorHtml = group.actors
            .map((actor) => {
              const actorName = String(actor.name);
              const actorId = Number(actor.id) || 0;
              const actorUrl = actorId ? `${BGM_WEB_BASE}/person/${actorId}` : "";
              return actorUrl
                ? `<a href="${actorUrl}" target="_blank" rel="noreferrer">${escapeHtml(actorName)}</a>`
                : escapeHtml(actorName);
            })
            .join(" / ");
          return `<div class="biligumi-character-cv" title="${escapeHtml(actorNames.join(" / "))}">${escapeHtml(group.label)} ${actorHtml}</div>`;
        }).join("")
      : `<div class="biligumi-character-cv">CV 未录入</div>`;
    return `
      <div class="biligumi-character-card" title="${escapeHtml(character.name)}">
        ${characterUrl ? `<a href="${characterUrl}" target="_blank" rel="noreferrer">` : "<div>"}
          ${image
            ? `<img class="biligumi-character-cover" src="${escapeHtml(image)}" alt="${escapeHtml(character.name)}" loading="lazy">`
            : `<div class="biligumi-character-cover biligumi-character-placeholder">?</div>`}
        ${characterUrl ? "</a>" : "</div>"}
        ${characterUrl
          ? `<a class="biligumi-character-name" href="${characterUrl}" target="_blank" rel="noreferrer">${escapeHtml(character.name)}</a>`
          : `<div class="biligumi-character-name">${escapeHtml(character.name)}</div>`}
        <div class="biligumi-character-relation">${escapeHtml(character.relation || "角色")}</div>
        ${actorGroupsHtml}
      </div>
    `;
  }

  function getBestCharacterImage(character) {
    const images = character && character.images ? character.images : {};
    const source = images.large || images.medium || images.grid || images.small || "";
    const image = getBgmCharacterCoverUrl(source) || images.large || normalizeBgmImageUrl(images.medium) || images.grid || normalizeBgmImageUrl(images.small) || "";
    return getBgmImageUrl(image, state.subjectId ? state.subjectImageRelayBase : state.previewImageRelayBase);
  }

  function getBgmCharacterCoverUrl(url) {
    const value = normalizeBgmImageUrl(url);
    return value
      .replace(/\/pic\/crt\/[lgs]\//, "/pic/crt/m/")
      .replace(/\/pic\/crt\/m\//, "/pic/crt/m/");
  }

  function getBgmImageUrl(url, relayBase = "") {
    const value = String(url || "");
    if (!value || !Object.values(BGM_API_RELAYS).includes(relayBase)) return value;
    try {
      const image = new URL(value);
      if (!/^https?:$/.test(image.protocol) || image.hostname !== "lain.bgm.tv" || image.port || image.username || image.password) return value;
      const path = image.pathname.replace(/^\/r\/(?:100|200|400)\//, "/");
      if (!/^\/pic\/(?:crt|cover)\//.test(path)) return value;
      // The relay serves /pic/... bytes; its /v0/.../image endpoint redirects.
      return `${relayBase}${path}${image.search}`;
    } catch (_error) {
      return value;
    }
  }

  function normalizeBgmImageUrl(url) {
    return String(url || "").replace(/\/r\/(?:100|200|400)\//, "/");
  }

  function shouldRenderFullPanel() {
    return isWhitelistedPage() || isOfficialBangumiPage() || (isNonMainPreviewPage() && Boolean(state.subjectId));
  }

  function shouldAutoShowOfficialBangumiPanel() {
    return isOfficialBangumiPage();
  }

  function renderPanelNoticeSlot() {
    return `${renderBgmApiRetryNotice()}${renderBgmApiRelayPrompt()}${renderBgmApiRelayRetryNotice()}${renderScriptUpdateBanner()}`;
  }

  function renderBgmApiRetryNotice() {
    const retry = Array.from(bgmApiRetryRequests.values()).find((item) => item.consumers
      ? item.consumers.some(isBgmApiRelayConsumerCurrent)
      : isBgmApiRetryContextCurrent(item.context));
    return retry ? `<div class="biligumi-notice error" role="status">${escapeHtml(retry.message)}</div>` : "";
  }

  function isBgmApiRetryContextCurrent(context, mode = "all") {
    if (context.pageKey !== state.pageKey || context.routeSeq !== routeRefreshSeq
      || context.routeKey !== getCurrentRouteSelectionKey() || context.subjectId !== Number(state.subjectId || 0)
      || context.token !== String(state.token || "")) return false;
    if ((mode === "search" || mode === "all") && context.searchSeq !== subjectSearchSeq) return false;
    if ((mode === "preview" || mode === "all") && context.nonMainSearchSeq !== state.nonMainSearchSeq) return false;
    return true;
  }

  function captureBgmApiRetryContext() {
    return {
      pageKey: state.pageKey,
      routeSeq: routeRefreshSeq,
      routeKey: getCurrentRouteSelectionKey(),
      subjectId: Number(state.subjectId || 0),
      token: String(state.token || ""),
      searchSeq: subjectSearchSeq,
      nonMainSearchSeq: state.nonMainSearchSeq,
    };
  }

  function renderSearchOrSubject() {
    if (!state.subjectId || !state.subject || state.subjectSearchOpen) {
      if (state.subjectId && !state.subjectSearchOpen && !state.error) {
        return `${renderPanelNoticeSlot()}${renderSubjectLoadingSkeleton()}`;
      }
      return `
        <div class="biligumi-search-pane">
          ${renderPanelNoticeSlot()}
          <div class="biligumi-row">
            ${renderSearchForm({
              label: "绑定 Bangumi 条目",
              help: "也可以直接粘贴 Bangumi 链接，例如 bgm.tv/subject/576351。",
              showWebButton: true,
            })}
          </div>
          ${renderInlineAutoPreview()}
          ${renderLongVideoBindingPrompt()}
          ${renderInlineConfirm()}
          ${renderSearchResults()}
          ${state.subjectId ? `<div class="biligumi-row"><button class="biligumi-button" data-action="unbind">解绑当前页面</button></div>` : ""}
        </div>
      `;
    }

    const scoreMode = normalizeScoreDetailMode(state.scoreDetailMode);
    return `
      <div class="biligumi-card-body ${scoreMode === "simple" ? "biligumi-score-simple" : ""}">
        ${renderPanelNoticeSlot()}
        ${renderInlineConfirm()}
        ${renderCollectionSection()}
        <div class="biligumi-row biligumi-score-row ${scoreMode}">
          ${renderScoreBox()}
        </div>
      </div>
    `;
  }

  function renderCollectionMappingHint() {
    const context = getCurrentCollectionPartContext();
    if (context) {
      const rule = getCollectionMappingRule(context);
      if (rule) {
        const targetNo = getCollectionMappedEpisodeNo(context, rule);
        const targetLabel = Number.isFinite(targetNo) && targetNo > 0
          ? formatCollectionTargetEpisodeLabel(targetNo, rule)
          : "特殊分P（不自动标记）";
        return `<div class="biligumi-notice biligumi-collection-mapping-hint">
          <div class="biligumi-collection-mapping-heading"><span>合集映射</span>
            <button type="button" class="biligumi-button biligumi-collection-mapping-edit" data-action="edit-collection-mapping"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="m10.5 2.5 3 3M3 10l8-8a1.4 1.4 0 0 1 3 3l-8 8-4 1 1-4Z"/></svg><span>调整映射</span></button>
          </div>
          <div class="biligumi-collection-mapping-detail">${escapeHtml(formatCollectionSourceRange(rule))} → ${escapeHtml(formatCollectionTargetRange(rule))}</div>
          <div class="biligumi-collection-mapping-detail">当前：来源第${escapeHtml(context.episodeNo)}集 → ${escapeHtml(targetLabel)}</div>
          <div class="biligumi-collection-mapping-help">解绑仅移除这段映射</div>
        </div>`;
      }
      if (getCollectionMappingRules(context.bvid).length) {
        return `<div class="biligumi-notice">检测到合集；当前分P「${escapeHtml(context.title)}」尚未映射。请为这一段绑定正确的 Bangumi 条目。</div>`;
      }
      const directSubjectId = state.subjectId || getCurrentDirectBindingSubjectId();
      const declaredTotalEpisodes = getStoredSubjectDeclaredTotalEpisodeCount(directSubjectId);
      if (
        !directSubjectId
        || declaredTotalEpisodes == null
        || !isCollectionRangeMappingEligible(context, declaredTotalEpisodes)
      ) return "";
      return `<div class="biligumi-notice">检测到多条目合集（${context.parsedPartCount} 个可识别分P）。当前未建立范围映射，已停止继承整 BV 绑定；请选择正确的 Bangumi 条目。</div>`;
    }
    const layout = getCurrentCollectionLayoutContext();
    if (!layout) {
      const inferred = state.standaloneEpisodeInference?.result && getStandaloneEpisodeInferenceResult();
      return inferred ? `<div class="biligumi-notice biligumi-collection-mapping-hint">
        <div class="biligumi-collection-mapping-heading">集数换算</div>
        <div class="biligumi-collection-mapping-detail">本季第${escapeHtml(inferred.sourceEpisodeNo)}集 → Bangumi 第${escapeHtml(formatEpisodeSort(inferred.episodeNo))}集</div>
        <div class="biligumi-collection-mapping-help">已核对同季前篇共${escapeHtml(inferred.previousCount)}集</div>
      </div>` : "";
    }
    if (layout.currentKind === "long-range") {
      const range = layout.currentLongVideo && layout.currentLongVideo.rangeLabel || layout.part.title;
      const bindingSource = state.subjectId ? getCurrentLongVideoBindingSource(state.subjectId) : null;
      if (bindingSource && bindingSource.type === "group") {
        return `<div class="biligumi-notice">当前分P已继承第${bindingSource.group.seasonNo}季 ${bindingSource.group.groupStart}-${bindingSource.group.groupEnd}集连续范围组的 Bangumi 绑定；长视频起点和自动识别决定仍按本分P单独保存。</div>`;
      }
      if (bindingSource && bindingSource.type === "part") {
        return `<div class="biligumi-notice">当前长视频分P「${escapeHtml(layout.part.title)}」使用独立 Bangumi 绑定，不会继承整 BV；分集范围为 ${escapeHtml(range)}。</div>`;
      }
      return `<div class="biligumi-notice">检测到混合合集；当前分P「${escapeHtml(layout.part.title)}」表示 ${escapeHtml(range)} 的长视频段。已停止继承整 BV 绑定，请为这一段绑定正确条目后再进行分集推测。</div>`;
    }
    return `<div class="biligumi-notice">检测到混合合集，但当前分P「${escapeHtml(layout.part.title)}」无法识别为正片，已停止继承整 BV 绑定和自动进度。</div>`;
  }

  function isScriptUpdateNoticeVisible() {
    if (scriptUpdateState.status !== "available" || !scriptUpdateState.remoteVersion) return false;
    return String(readValue(STORAGE.scriptUpdateDismissedVersion, "")) !== String(scriptUpdateState.remoteVersion);
  }

  function renderScriptUpdateBanner() {
    if (!isScriptUpdateNoticeVisible()) return "";
    const sourceSuffix = scriptUpdateState.source && scriptUpdateState.source.id === "gitcode" ? " · GitCode 备用源" : "";
    return `
      <div class="biligumi-update-banner" role="status" aria-label="Biligumi Connector 有可用更新">
        <div class="biligumi-update-banner-title">发现新版本 v${escapeHtml(scriptUpdateState.remoteVersion)}</div>
        <div class="biligumi-update-banner-copy">当前 v${SCRIPT_VERSION}${sourceSuffix}。打开用户脚本后，由 Tampermonkey 确认更新；返回此页时会自动刷新。</div>
        <div class="biligumi-update-banner-actions">
          <button type="button" class="biligumi-button primary" data-action="open-script-update">立即更新</button>
          ${scriptUpdateState.source && scriptUpdateState.source.id === "gitcode" ? "" : `<button type="button" class="biligumi-button" data-action="open-script-update-gitcode">使用 GitCode 更新</button>`}
          <button type="button" class="biligumi-button dismiss" data-action="dismiss-script-update">本次更新不再提醒</button>
        </div>
      </div>
    `;
  }

  function dismissScriptUpdateNotice() {
    if (!scriptUpdateState.remoteVersion) return;
    writeValue(STORAGE.scriptUpdateDismissedVersion, scriptUpdateState.remoteVersion);
    render();
  }

  function renderStandaloneSearchPanel(nonMainKeyword = "") {
    const title = nonMainKeyword || "Bangumi";
    const searchForm = state.standaloneSearchExpanded
      ? `
        <div class="biligumi-row">
          ${renderSearchForm({
            label: "Bangumi 搜索",
            help: "点击搜索会直接打开 Bangumi 站内搜索。",
            placeholder: "请输入想在 Bangumi 搜索的内容",
            value: "",
            searchAction: "open-bangumi-search",
          })}
        </div>
      `
      : "";
    const body = state.standaloneSearchExpanded || nonMainKeyword || state.longVideoBindingPrompt || (state.inlineConfirm && state.inlineConfirm.context === "panel")
      ? `
        <div class="biligumi-search-pane">
          ${renderPanelNoticeSlot()}
          ${searchForm}
          ${nonMainKeyword ? renderInlineAutoPreview(nonMainKeyword) : ""}
          ${renderLongVideoBindingPrompt()}
          ${renderInlineConfirm()}
        </div>
        <div class="biligumi-foot">
          <span>${state.busy ? "处理中..." : "可直接搜索 Bangumi"} · v${SCRIPT_VERSION}</span>
          ${renderFooterLinks(`${BGM_WEB_BASE}/`, "Bangumi")}
        </div>
      `
      : "";
    return `
      <div class="biligumi-head" data-action="toggle-standalone-search" title="${state.standaloneSearchExpanded ? "折叠 Bangumi 搜索" : "展开 Bangumi 搜索"}">
        <div class="biligumi-title" title="${escapeHtml(title)}">${escapeHtml(title)}</div>
        <div class="biligumi-actions" data-action="noop">
          <button class="biligumi-icon-btn" data-action="add-whitelist" title="加入白名单">＋</button>
          <button class="biligumi-icon-btn" data-action="settings" title="设置 Access Token / 白名单">⚙</button>
        </div>
      </div>
      ${renderPanelProgressSlot()}
      <div class="biligumi-collapsed-note">${escapeHtml(getWhitelistHint())}</div>
      ${body}
    `;
  }

  function renderSearchForm(options = {}) {
    const label = options.label || "绑定 Bangumi 条目";
    const value = options.value != null ? options.value : suggestSearchKeyword();
    const help = options.help || "也可以直接粘贴 Bangumi 链接，例如 bgm.tv/subject/576351。";
    const placeholder = options.placeholder || "输入番名或 Bangumi subject ID";
    const searchAction = options.searchAction || "search";
    const webButton = options.showWebButton
      ? '<button class="biligumi-search-button biligumi-search-web-button" data-action="open-bangumi-search">Bangumi</button>'
      : "";
    return `
      <div class="biligumi-label">${escapeHtml(label)}</div>
      <div class="biligumi-search-field">
        <input data-role="search-keyword" value="${escapeHtml(value)}" placeholder="${escapeHtml(placeholder)}">
        <div class="biligumi-search-help">${escapeHtml(help)}</div>
        <div class="biligumi-search-actions">
          ${webButton}
          <button class="biligumi-search-button" data-action="${escapeHtml(searchAction)}">搜索</button>
        </div>
      </div>
    `;
  }

  function renderCollectionSection() {
    if (!state.token) {
      return `
        <div class="biligumi-row">
          <div class="biligumi-current">未设置 Access Token，无法读取收藏盒。</div>
          <div class="biligumi-current-meta">设置 token 后可查看和同步收藏、评分、章节进度。</div>
        </div>
      `;
    }
    if (!hasCollection()) {
      return `
        <div class="biligumi-row">
          <div class="biligumi-label">收藏盒</div>
          <div class="biligumi-collection-box">
            ${Object.entries(SUBJECT_TYPES).map(([value, label]) => `
              <button data-action="set-collection-type" data-type="${value}" title="收藏为${escapeHtml(label)}">${escapeHtml(label)}</button>
            `).join("")}
          </div>
        </div>
      `;
    }
    const isDeleteConfirming = state.collectionDeleteConfirmContext && isCollectionOperationContextCurrent(state.collectionDeleteConfirmContext);
    return `
      <div class="biligumi-row">
        <div class="biligumi-current">
          ${escapeHtml(getCollectionSentence())}
          ${isDeleteConfirming ? "" : `
            <button data-action="edit-collection" title="修改 Bangumi 记录">修改</button>
            <button data-action="delete-collection" title="删除 Bangumi 收藏记录">删除</button>
          `}
        </div>
        <div class="biligumi-current-meta">${escapeHtml(getCollectionUpdatedText())}</div>
        ${isDeleteConfirming ? `
          <div class="biligumi-collection-delete-confirm" role="group" aria-label="确认删除收藏记录">
            <div class="biligumi-collection-delete-copy">
              <div class="biligumi-collection-delete-title">确认删除这条 Bangumi 收藏记录？</div>
              <div class="biligumi-collection-delete-detail">评分、标签、吐槽和章节进度会一起移除。</div>
            </div>
            <div class="biligumi-collection-delete-actions">
              <button class="biligumi-button" data-action="cancel-delete-collection">取消</button>
              <button class="biligumi-button danger" data-action="confirm-delete-collection" ${state.busy ? "disabled" : ""}>确认删除</button>
            </div>
          </div>
        ` : ""}
      </div>
      <div class="biligumi-row">
        <div class="biligumi-label">我的评价 <span class="biligumi-rate-text" data-role="rate-preview">${escapeHtml(formatRatePreview(getRate()))}</span></div>
        <div class="biligumi-rate-line">
          <div class="biligumi-stars" data-role="rate-stars">
            <button class="biligumi-rate-clear" data-action="rate-clear" title="清除评分">−</button>
            ${Array.from({ length: 10 }, (_, i) => {
              const value = i + 1;
              return `<button class="biligumi-star ${value <= getRate() ? "active" : ""}" data-action="rate-star" data-rate="${value}" title="${value} 分">★</button>`;
            }).join("")}
          </div>
        </div>
      </div>
      ${renderEpisodeGrid()}
    `;
  }

  function renderInlineAutoPreview(keywordOverride = "") {
    const keyword = String(keywordOverride || "").trim() || getInlineAutoPreviewKeyword();
    if (!keyword) {
      return `
        <div class="biligumi-row">
          <div class="biligumi-lite-note">未能从视频标题或合集标题识别作品名，因此没有执行自动推荐；请手动输入番名搜索。</div>
        </div>
      `;
    }
    const isNonMain = Boolean(keywordOverride) || isNonMainPreviewPage();
    const pageKeyword = cleanTitle(getOfficialBangumiContextTitle() || getSeriesTitle() || state.rawTitle || getPageTitle());
    const collectionKeyword = keywordOverride ? "" : cleanTitle(getBilibiliCollectionTitle());
    const isCollectionFallback = collectionKeyword
      && normalizeBindingToken(collectionKeyword) === normalizeBindingToken(keyword)
      && normalizeBindingToken(collectionKeyword) !== normalizeBindingToken(pageKeyword);
    const rows = state.nonMainResults
      .slice(0, 2)
      .map((subject) => renderNonMainCandidate(subject, { canBind: true, canOpen: isNonMain }))
      .join("");
    const note = isNonMain
      ? `检测到 PV / 预告，下面是按「${escapeHtml(keyword)}」匹配的跳转候选。`
      : isCollectionFallback
        ? `当前视频标题未包含作品名，已改用合集标题「${escapeHtml(collectionKeyword)}」自动匹配。`
        : `下面是按「${escapeHtml(keyword)}」自动匹配的候选。`;
    return `
      <div class="biligumi-row">
        <div class="biligumi-lite-note">${note}</div>
        ${renderNonMainPreviewStatus(rows, keyword)}
      </div>
    `;
  }

  function renderNonMainPreviewStatus(rows, keyword = state.nonMainKeyword || "") {
    return state.nonMainBusy
      ? '<div class="biligumi-lite-note">正在轻量匹配 Bangumi...</div>'
      : state.nonMainError
        ? `<div class="biligumi-lite-note">${escapeHtml(state.nonMainError)} <button class="biligumi-lite-bind" data-action="refresh-non-main">重试</button></div>`
        : rows
          ? `<div class="biligumi-lite-results">${rows}</div>`
          : `<div class="biligumi-lite-note">按「${escapeHtml(keyword)}」没有找到自动候选，请修改上方搜索词后手动搜索。</div>`;
  }

  function renderNonMainCandidate(subject, options = {}) {
    const canBind = typeof options === "boolean" ? options : Boolean(options.canBind);
    const canOpen = typeof options === "boolean" ? true : options.canOpen !== false;
    const subjectId = Number(subject && subject.id) || 0;
    if (!subjectId) return "";
    const name = displaySubjectName(subject);
    const date = subject.date || "未知日期";
    const eps = subject.eps ? `${subject.eps} 话` : "话数未知";
    const image = getBestSubjectCover(subject);
    const cover = image
      ? `<img class="biligumi-lite-cover" src="${escapeHtml(image)}" alt="${escapeHtml(name)}" loading="lazy">`
      : '<div class="biligumi-lite-cover biligumi-lite-cover-placeholder">?</div>';
    const bindButton = canBind ? `<button class="biligumi-lite-bind" data-action="bind" data-subject-id="${subjectId}">绑定</button>` : "";
    const openLink = canOpen ? `<a class="biligumi-lite-open" href="${BGM_WEB_BASE}/subject/${subjectId}" target="_blank" rel="noreferrer">打开</a>` : "";
    return `
      <div class="biligumi-lite-result">
        ${cover}
        <div>
          <div class="biligumi-lite-name" title="${escapeHtml(name)}">${escapeHtml(name)}</div>
          <div class="biligumi-lite-sub">${escapeHtml(date)} · ${escapeHtml(eps)}</div>
        </div>
        <div class="biligumi-lite-actions">
          ${openLink}
          ${bindButton}
        </div>
      </div>
    `;
  }

  function renderSettingsDialog() {
    const currentHints = formatWhitelistHintCandidates();
    const autoWatchThreshold = getAutoWatchThreshold();
    const autoWatchScopeLabel = getAutoWatchScopeLabel();
    const opedSkipConfig = getOpedSkipConfig();
    const longVideoContext = getLongVideoSettingsContext();
    const opedSkipSubjectLabel = state.subjectId
      ? (state.subject ? displaySubjectName(state.subject) : `subject ${state.subjectId}`)
      : "";
    return `
      <div class="biligumi-settings-dialog biligumi-settings-main" data-action="noop">
        <div class="biligumi-settings-title">设置</div>
        <div class="biligumi-settings-body">
          <div class="biligumi-settings-section">
            <h3 class="biligumi-settings-section-title">账号与授权</h3>
            <div class="biligumi-settings-field">
              <label for="biligumi-token-input">Bangumi Access Token</label>
              <input id="biligumi-token-input" class="biligumi-secret-input" type="text" autocomplete="off" autocapitalize="none" spellcheck="false" data-role="settings-token" value="" placeholder="${state.token ? "粘贴新 Token 以替换现有 Token" : "粘贴 Bangumi Access Token"}">
              <div class="biligumi-settings-help" data-role="settings-token-help">${state.token ? `已保存 Token；粘贴完整 ${BANGUMI_ACCESS_TOKEN_LENGTH} 位新值会自动替换。清除时需要点击按钮并确认。` : `尚未保存 Token；粘贴完整 ${BANGUMI_ACCESS_TOKEN_LENGTH} 位后自动保存。可在 next.bgm.tv/demo/access-token 生成。`}</div>
              <button type="button" class="biligumi-button biligumi-token-clear-button" data-action="clear-settings-token" data-role="settings-token-clear-button" ${state.token ? "" : "disabled"}>清除已保存的 Access Token</button>
            </div>
            <div class="biligumi-settings-field">
              <label class="biligumi-settings-check">
                <input type="checkbox" data-role="settings-api-relay-auto-fallback" ${state.apiRelayAutoFallbackEnabled ? "checked" : ""}>
                <span>官方 API 连接失败后自动使用 api.bgmapi.com，不再逐次弹窗。</span>
              </label>
              <div class="biligumi-settings-help">始终先快速尝试官方 api.bgm.tv；启用后官方探测约 2 秒且不额外重试，仅在连接失败或超时后自动回退。该选择保存在当前浏览器中，可随时关闭。</div>
              <div class="biligumi-settings-help warning"><strong>危险：</strong>启用后，Bangumi Access Token、Authorization 请求头、收藏、评分和进度等 API 内容可能自动发送给第三方 api.bgmapi.com。它不是 Bangumi 官方服务，可能读取或记录这些信息。</div>
            </div>
          </div>
          <div class="biligumi-settings-section">
            <h3 class="biligumi-settings-section-title">名单</h3>
            <div class="biligumi-settings-field">
              <label for="biligumi-whitelist-input">Bilibili 白名单</label>
              <textarea class="biligumi-whitelist-store" id="biligumi-whitelist-input" data-role="settings-whitelist">${escapeHtml(formatWhitelistForSettings())}</textarea>
              ${renderWhitelistSettingsList()}
              <div class="biligumi-settings-help compact">当前页面候选：${escapeHtml(currentHints || "无")}</div>
            </div>
          </div>
          <div class="biligumi-settings-section">
            <h3 class="biligumi-settings-section-title">界面增强</h3>
            <div class="biligumi-settings-field">
              <label class="biligumi-settings-check">
                <input type="checkbox" data-role="settings-character-strip" ${state.characterStripEnabled ? "checked" : ""}>
                <span>在 Bilibili 正文评论区上方显示 Bangumi 角色 / CV 横栏。</span>
              </label>
              <div class="biligumi-settings-help">关闭后只隐藏正文横栏，右侧 Bangumi 面板不受影响。</div>
            </div>
            <div class="biligumi-settings-field">
              <label class="biligumi-settings-check">
                <input type="checkbox" data-role="settings-subject-info-panel" ${state.subjectInfoPanelEnabled ? "checked" : ""}>
                <span>在 Bilibili 正文显示 Bangumi 风格条目信息栏。</span>
              </label>
              <div class="biligumi-settings-help">默认关闭；会显示封面和公开 infobox 字段，并尽量解析 Bangumi 页面补全制作人员链接。</div>
              <div class="biligumi-settings-help warning">注意：此功能会对界面排版进行大量更改，并且带来一定性能开销。</div>
            </div>
          </div>
          <div class="biligumi-settings-section">
            <h3 class="biligumi-settings-section-title">播放</h3>
            <div class="biligumi-settings-field">
              <label class="biligumi-settings-check">
                <input type="checkbox" data-role="settings-long-video-episode-guess" ${state.longVideoEpisodeGuessEnabled ? "checked" : ""}>
                <span>遇到长视频时自动识别</span>
              </label>
              <div class="biligumi-threshold-line biligumi-long-video-offset-line">
                <input id="biligumi-long-video-offset" type="text" inputmode="numeric" data-role="settings-long-video-offset" value="${escapeHtml(formatTimecode(longVideoContext.offsetSeconds))}" placeholder="02:00:00" ${longVideoContext.ownerKey ? "" : "disabled"}>
                <span class="biligumi-threshold-value">首集开始</span>
              </div>
              <div class="biligumi-settings-help">${longVideoContext.ownerKey ? `当前 UP：${escapeHtml(longVideoContext.ownerLabel)}。首集开始时间按 UP 单独保存，可填 02:00:00、120:00 或 120 分钟。` : "暂未识别当前 UP，无法保存专属首集开始时间。"}</div>
              <div class="biligumi-settings-help">${longVideoContext.videoOffsetSeconds != null
                ? `本视频已设专属首集起点 ${escapeHtml(formatTimecode(longVideoContext.videoOffsetSeconds))}（优先于 UP 默认）；可在长视频推测提示条里重新取进度或清除。`
                : "本视频专属首集起点：未设置。启用分集推测后，可在提示条里一键取当前播放进度。"}</div>
              <div class="biligumi-settings-help">默认关闭。关闭时，普通 B站视频超过 2 小时会弹出确认，询问是否为“一个视频内包含多集正片”。勾选后遇到超长视频将不再询问，直接按多集长视频处理并启用分集推测。${escapeHtml(longVideoContext.statusText)}</div>
              <div class="biligumi-settings-help warning">这是基于 Bangumi 分集时长和人工偏移的估算；视频中插入额外片段时可能发生偏移。</div>
            </div>
            <div class="biligumi-settings-field">
              <label for="biligumi-auto-watch-threshold">自动标记本集已看</label>
              <div class="biligumi-threshold-line">
                <input id="biligumi-auto-watch-threshold" type="range" min="10" max="100" step="10" data-role="settings-auto-watch-threshold" value="${autoWatchThreshold}">
                <span class="biligumi-threshold-value" data-role="settings-auto-watch-threshold-value">${autoWatchThreshold}%</span>
              </div>
              <div class="biligumi-settings-help">当前来源：${escapeHtml(autoWatchScopeLabel)}。普通视频按本视频进度，自动分集按推测到的当前集局部进度；达到此比例后自动标记。单次向前跳转超过 5 分钟或打开页面时已在标准线之后，不会触发。</div>
            </div>
            <div class="biligumi-settings-field">
              <label class="biligumi-settings-check">
                <input type="checkbox" data-role="settings-oped-skip-enabled" ${opedSkipConfig.enabled ? "checked" : ""}>
                <span>在播放器下边栏显示一键跳过 OP/ED 按钮。</span>
              </label>
              <div class="biligumi-threshold-line biligumi-oped-seconds-line">
                <input id="biligumi-oped-skip-seconds" type="number" min="1" max="600" step="1" data-role="settings-oped-skip-seconds" value="${getGlobalOpedSkipSeconds()}">
                <span class="biligumi-threshold-value">秒</span>
              </div>
              <div class="biligumi-field biligumi-oped-hotkey-line">
                <input id="biligumi-oped-skip-hotkey" data-role="settings-oped-skip-hotkey" value="${escapeHtml(formatHotkey(state.opedSkipHotkey))}" readonly placeholder="点击后按下快捷键">
                <button type="button" class="biligumi-button" data-action="reset-oped-skip-hotkey">设为默认</button>
                <button type="button" class="biligumi-button" data-action="clear-oped-skip-hotkey">清空</button>
              </div>
              <div class="biligumi-settings-help">按钮默认常驻，无需绑定番剧即可使用。跳过秒数在这里设置为全局默认，播放器按钮不显示悬停滑条。</div>
              <div class="biligumi-settings-help">${state.subjectId ? `当前绑定：${escapeHtml(opedSkipSubjectLabel)}。按钮显示按 Bangumi 条目保存；当前${hasOpedSkipSecondsOverride() ? `沿用已保存的专属时长 ${getOpedSkipConfig().seconds} 秒，恢复默认可清除此专属时长` : "跟随全局默认时长"}。` : "当前未绑定：按钮显示开关保存为全局默认；已绑定番剧的专属设置仍优先。"}</div>
              <div class="biligumi-settings-help">快捷键为全局设置，默认 Ctrl+Alt+→；点击输入框后直接按组合键录入。若组合键被浏览器或系统拦截，可点“设为默认”。</div>
            </div>
          </div>
        </div>
        <div class="biligumi-settings-actions biligumi-update-actions">
          <div class="biligumi-update-meta">
            <div class="biligumi-update-version">当前版本 v${SCRIPT_VERSION}</div>
            <div class="biligumi-update-status" data-role="settings-update-status" role="status" aria-live="polite">打开设置后自动检查更新。</div>
          </div>
          <div class="biligumi-update-buttons">
            <button type="button" class="biligumi-button" data-action="open-script-update" data-role="settings-update-now" title="打开最新版用户脚本，由 Tampermonkey 确认安装或更新" disabled>立即更新</button>
            <button type="button" class="biligumi-button" data-action="open-script-update-gitcode" data-role="settings-update-gitcode" title="跳过 GitHub，使用 GitCode 备用源更新">GitCode 备用</button>
            <button type="button" class="biligumi-button" data-action="settings-reset">恢复默认</button>
          </div>
        </div>
      </div>
    `;
  }

  function formatWhitelistHintCandidates() {
    const candidates = getWhitelistCandidates()
      .map((value) => String(value || "").trim())
      .filter(Boolean)
      .map((value) => value.length > 42 ? `${value.slice(0, 39)}...` : value)
      .filter((value, index, list) => list.indexOf(value) === index);
    return candidates.slice(0, 5).join(", ");
  }

  function formatWhitelistForSettings() {
    return state.whitelist
      .map((item) => {
        const label = getWhitelistLabel(item);
        return label ? `${item} # ${label}` : item;
      })
      .join("\n");
  }

  function renderWhitelistSettingsList() {
    if (!state.whitelist.length) {
      return '<div class="biligumi-whitelist-empty" data-role="settings-whitelist-empty">白名单为空。</div>';
    }
    const rows = state.whitelist
      .map((item) => {
        const label = getWhitelistLabel(item);
        const value = label ? `${item} # ${label}` : item;
        const spaceUrl = getBilibiliSpaceUrlForWhitelistItem(item);
        return `
          <div class="biligumi-whitelist-row" data-role="settings-whitelist-row" data-value="${escapeHtml(value)}">
            <div class="biligumi-whitelist-main" title="${escapeHtml(value)}">
              <div class="biligumi-whitelist-name">${escapeHtml(label || item)}</div>
              ${label ? `<div class="biligumi-whitelist-token">${escapeHtml(item)}</div>` : ""}
            </div>
            <button class="biligumi-whitelist-open" data-action="open-whitelist-space" data-url="${escapeHtml(spaceUrl)}" ${spaceUrl ? "" : "disabled"} title="${spaceUrl ? "打开 Bilibili 空间" : "此项不是可识别的空间 UID"}">打开</button>
            <button class="biligumi-whitelist-delete" data-action="delete-whitelist-item" title="从白名单删除">删除</button>
          </div>
        `;
      })
      .join("");
    return `<div class="biligumi-whitelist-list" data-role="settings-whitelist-list">${rows}</div>`;
  }

  function renderCollectionEditorDialog() {
    const type = getCollectionType();
    const rate = getRate();
    const currentTags = state.collection && Array.isArray(state.collection.tags) ? state.collection.tags : [];
    const tags = currentTags.join(" ");
    const commonTags = getCommonTags();
    const comment = state.collection && state.collection.comment ? state.collection.comment : "";
    const isPrivate = Boolean(state.collection && state.collection.private);
    return `
      <div class="biligumi-settings-dialog biligumi-collection-dialog" data-action="noop">
        <div class="biligumi-settings-title">修改收藏</div>
        <div class="biligumi-edit-row">
          <div class="biligumi-edit-types">
            ${Object.entries(SUBJECT_TYPES).map(([value, label]) => `
              <label><input type="radio" name="biligumi-edit-type" data-role="edit-type" value="${value}" ${Number(value) === type ? "checked" : ""}> ${escapeHtml(label)}</label>
            `).join("")}
          </div>
          <div class="biligumi-edit-rate-heading">我的评价 <span class="biligumi-edit-rate-label" data-role="edit-rate-label">${escapeHtml(formatRatePreview(rate))}</span></div>
          <div class="biligumi-edit-stars" data-role="edit-rate-stars">
            <button class="biligumi-rate-clear" data-action="edit-rate" data-rate="0" title="清除评分">−</button>
            ${Array.from({ length: 10 }, (_, i) => {
              const value = i + 1;
              return `<button data-action="edit-rate" data-rate="${value}" class="${value <= rate ? "active" : ""}" title="${value} 分">★</button>`;
            }).join("")}
          </div>
          <input type="hidden" data-role="edit-rate" value="${rate}">
        </div>
        <div class="biligumi-edit-row">
          <div class="biligumi-settings-field">
            <label for="biligumi-edit-tags">标签（使用半角空格或逗号隔开，至多10个）</label>
            <input id="biligumi-edit-tags" data-role="edit-tags" value="${escapeHtml(tags)}">
            ${commonTags.length ? `
              <div class="biligumi-settings-help">常用标签</div>
              <div class="biligumi-tag-pills">
                ${commonTags.map((tag) => `<button class="biligumi-tag-pill ${currentTags.includes(tag) ? "selected" : ""}" data-action="add-edit-tag" data-tag="${escapeHtml(tag)}">${escapeHtml(tag)}</button>`).join("")}
              </div>
            ` : ""}
            ${currentTags.length ? `
              <div class="biligumi-settings-help">我的标签</div>
              <div class="biligumi-tag-pills">
                ${currentTags.map((tag) => `<button class="biligumi-tag-pill selected" data-action="add-edit-tag" data-tag="${escapeHtml(tag)}">${escapeHtml(tag)}</button>`).join("")}
              </div>
            ` : ""}
          </div>
        </div>
        <div class="biligumi-edit-row">
          <div class="biligumi-settings-field">
            <label class="biligumi-comment-label" for="biligumi-edit-comment">
              <span>吐槽</span>
              <span class="biligumi-comment-count" data-role="edit-comment-count"></span>
            </label>
            <textarea id="biligumi-edit-comment" data-role="edit-comment" maxlength="${COLLECTION_COMMENT_MAX_LENGTH}">${escapeHtml(comment)}</textarea>
            <div class="biligumi-settings-help">最多 ${COLLECTION_COMMENT_MAX_LENGTH} 字。</div>
          </div>
        </div>
        <div data-role="collection-recovery" aria-live="polite"></div>
        <div class="biligumi-settings-actions">
          <button class="biligumi-button primary" data-action="collection-save">保存</button>
          <label class="biligumi-edit-private"><input type="checkbox" data-role="edit-private" ${isPrivate ? "checked" : ""}> 仅自己可见</label>
          <button class="biligumi-button" data-action="collection-cancel">取消</button>
        </div>
      </div>
    `;
  }

  function renderSearchResults() {
    if (!state.searchResults.length) return "";
    return `
      <div class="biligumi-row biligumi-search-results">
        <div class="biligumi-search-results-head">
          <span>搜索结果</span>
        </div>
        ${state.searchResults.map(renderSearchResult).join("")}
        <div class="biligumi-search-results-actions">
          <button class="biligumi-button" data-action="clear-search">取消</button>
        </div>
      </div>
    `;
  }

  function renderSearchResult(subject) {
    return renderNonMainCandidate(subject, { canBind: true, canOpen: true });
  }

  function renderLongVideoBindingPrompt() {
    const pending = state.longVideoBindingPrompt;
    if (!pending) return "";
    const subjectText = pending.subjectName ? `准备绑定「${pending.subjectName}」。` : "";
    const partText = pending.partTitle ? `当前分P为「${pending.partTitle}」。` : "";
    const phase = pending.phase || "prompt";
    const settingsHint = "勾选设置中的「遇到长视频时自动识别」后，将不再询问并直接按多集处理。";
    const isIdentify = pending.mode === "identify";
    if (phase === "waiting") {
      return `
      <div class="biligumi-row biligumi-long-video-bind-prompt">
        <div class="biligumi-label">${isIdentify ? "识别长视频" : "准备绑定"}</div>
        <div class="biligumi-long-video-bind-prompt-text"><span class="biligumi-long-video-wait-indicator" aria-hidden="true"></span>${escapeHtml(pending.statusText || "正在读取视频时长…")}${subjectText ? ` ${escapeHtml(subjectText)}` : ""}</div>
        <div class="biligumi-long-video-bind-prompt-help">当前页面可能是超长合集视频。正在确认视频时长后，再询问是否为多集合一。${escapeHtml(partText)}</div>
        <div class="biligumi-long-video-bind-prompt-help">${escapeHtml(settingsHint)}</div>
        <div class="biligumi-long-video-bind-prompt-actions">
          <button class="biligumi-button" data-action="cancel-long-video-bind">取消</button>
        </div>
      </div>
    `;
    }
    if (phase === "timeout") {
      return `
      <div class="biligumi-row biligumi-long-video-bind-prompt">
        <div class="biligumi-label">暂时无法确认视频时长</div>
        <div class="biligumi-long-video-bind-prompt-text">${escapeHtml(pending.statusText || "暂时读取不到视频时长。")}${subjectText ? ` ${escapeHtml(subjectText)}` : ""}${partText ? ` ${escapeHtml(partText)}` : ""}</div>
        <div class="biligumi-long-video-bind-prompt-help">可以再等一会，或手动选择处理方式。选择“仍按多集长视频”后，若后续读到时长会再尝试推测。</div>
        <div class="biligumi-long-video-bind-prompt-help">${escapeHtml(settingsHint)}</div>
        <div class="biligumi-long-video-bind-prompt-actions">
          <button class="biligumi-button" data-action="cancel-long-video-bind">取消</button>
          <button class="biligumi-button" data-action="retry-long-video-bind-wait">再等一会</button>
          <button class="biligumi-button" data-action="decline-long-video-bind">${isIdentify ? "按普通视频处理" : "按普通视频绑定"}</button>
          <button class="biligumi-button primary" data-action="confirm-long-video-bind">${isIdentify ? "仍按多集长视频处理" : "仍按多集长视频绑定"}</button>
        </div>
      </div>
    `;
    }
    const durationText = formatTimecode(pending.durationSeconds || 0);
    return `
      <div class="biligumi-row biligumi-long-video-bind-prompt">
        <div class="biligumi-label">检测到超长视频</div>
        <div class="biligumi-long-video-bind-prompt-text">当前视频时长为 ${escapeHtml(durationText)}。${escapeHtml(partText)}${escapeHtml(subjectText)}这个视频是否在一个视频内连续包含多集正片？</div>
        <div class="biligumi-long-video-bind-prompt-help">选择“是”后，会根据首集开始时间和 Bangumi 分集时长推测当前集；选择“否”则继续按普通视频处理。</div>
        <div class="biligumi-long-video-bind-prompt-help">${escapeHtml(settingsHint)}</div>
        <div class="biligumi-long-video-bind-prompt-actions">
          <button class="biligumi-button" data-action="decline-long-video-bind">否，按普通视频</button>
          <button class="biligumi-button primary" data-action="confirm-long-video-bind">是，启用分集推测</button>
        </div>
      </div>
    `;
  }

  function getCollectionBindingStartOptions(context) {
    if (!context) return [];
    const rows = Array.isArray(context.sourceEpisodes) ? context.sourceEpisodes : [];
    const seen = new Set();
    const options = [];
    for (const row of rows) {
      const sourceStart = Number(row.episodeNo);
      if (!Number.isInteger(sourceStart) || sourceStart < 0 || seen.has(sourceStart)) continue;
      if (Number(row.fragmentIndex || 1) !== 1) continue;
      seen.add(sourceStart);
      options.push({ sourceStart, partNo: Number(row.partNo), title: String(row.title || '') });
    }
    if (!rows.length) {
      const start = Number(context.groupStart);
      const end = Number(context.groupEnd);
      if (Number.isInteger(start) && Number.isInteger(end) && end >= start && end - start < 2000) {
        for (let sourceStart = start; sourceStart <= end; sourceStart += 1) {
          options.push({ sourceStart, partNo: 0, title: '来源第' + sourceStart + '集' });
        }
      }
    }
    return options;
  }

  function reviseCollectionRangeBindingProposal(proposal, sourceStart) {
    const start = Number(sourceStart);
    if (!proposal || sourceStart == null || sourceStart === ''
      || !Number.isInteger(start)
      || !getCollectionBindingStartOptions(proposal.context).some((option) => option.sourceStart === start)) {
      throw new Error('请选择本条目第一集对应的分P');
    }
    const original = proposal.rule;
    const siblings = Array.isArray(proposal.siblingRules) ? proposal.siblingRules : [];
    if (siblings.some((rule) => start >= rule.sourceStart && start <= rule.sourceEnd)) {
      throw new Error('所选起点与已有范围映射重叠，请先调整已有映射');
    }
    const targetStart = start === Number(proposal.initialSourceStart)
      ? Number(proposal.initialTargetStart || 1) : 1;
    const remaining = Number(proposal.episodeCount) - targetStart + 1;
    if (!Number.isInteger(remaining) || remaining <= 0) throw new Error('该 Bangumi 条目的正片范围已经映射完成');
    const expectedEnd = start + remaining - 1;
    let sourceEnd = proposal.extendToExpectedEnd ? expectedEnd : Math.min(Number(proposal.context.groupEnd), expectedEnd);
    const next = siblings.filter((rule) => rule.sourceStart > start).sort((a, b) => a.sourceStart - b.sourceStart)[0];
    if (next) sourceEnd = Math.min(sourceEnd, next.sourceStart - 1);
    const current = Number(proposal.context.episodeNo);
    if (sourceEnd < start || current < start || current > sourceEnd) {
      throw new Error('所选起点不能覆盖当前播放集，请核对起点或选择正确的 Bangumi 条目');
    }
    return {
      ...proposal,
      startConfirmed: true,
      editError: '',
      rule: {
        ...original,
        id: original.seasonKey + ':' + start + '-' + sourceEnd,
        sourceStart: start,
        sourceEnd,
        targetStart,
        targetEpisodeZero: proposal.hasEpisodeZero === true,
      },
    };
  }

  function renderCollectionBindingEditor(proposal) {
    if (!proposal) return '';
    const rule = proposal.rule;
    const context = proposal.context;
    const selected = proposal.startConfirmed ? Number(rule.sourceStart) : null;
    const options = getCollectionBindingStartOptions(context);
    const optionHtml = options.map((option) => '<option value="' + option.sourceStart + '"'
      + (selected === option.sourceStart ? ' selected' : '') + '>'
      + escapeHtml((option.partNo ? 'P' + option.partNo + ' · ' : '') + option.title) + '</option>').join('');
    const label = proposal.startConfirmed && Number(rule.targetStart) > 1
      ? '映射起点（对应本条目第' + rule.targetStart + '集）'
      : '本条目第一集对应的分P';
    let preview = '请选择起点；无需切换播放位置或重新搜索。';
    if (proposal.startConfirmed) {
      const current = rule.targetStart + context.episodeNo - rule.sourceStart;
      const uploadedEnd = Math.min(context.groupEnd, rule.sourceEnd);
      const uploadedRule = { ...rule, sourceEnd: uploadedEnd };
      preview = '当前播放：' + context.title + ' → ' + formatCollectionTargetEpisodeLabel(current, rule)
        + '\n已上传范围：' + formatCollectionSourceRange(uploadedRule) + ' → ' + formatCollectionTargetRange(uploadedRule);
      if (rule.sourceEnd > uploadedEnd) {
        preview += '\n完整映射：' + formatCollectionSourceRange(rule) + ' → ' + formatCollectionTargetRange(rule)
          + '；同季后续新增分P将沿用此映射。';
      }
    }
    return '<div class="biligumi-collection-binding-editor">'
      + '<label>' + escapeHtml(label)
      + '<span class="biligumi-collection-start-control"><select class="biligumi-input" data-role="collection-binding-start">'
      + '<option value=""' + (selected == null ? ' selected' : '') + '>请选择分P</option>'
      + optionHtml + '</select></span></label>'
      + '<div class="biligumi-inline-confirm-text biligumi-collection-binding-preview" aria-live="polite">' + escapeHtml(preview) + '</div>'
      + (proposal.editError ? '<div class="biligumi-error" role="alert">' + escapeHtml(proposal.editError) + '</div>' : '')
      + '</div>';
  }

  function handleCollectionBindingStartChange(event) {
    if (!event || !event.isTrusted) return;
    const pending = state.inlineConfirm;
    if (!pending || !pending.collectionProposal) return;
    if (pending.isCurrent && !pending.isCurrent()) {
      settleInlineConfirm(false);
      return;
    }
    event.stopPropagation();
    const proposal = pending.collectionProposal;
    const value = event.target.value;
    try {
      if (value === '') {
        proposal.startConfirmed = false;
        proposal.editError = '';
      } else {
        Object.assign(proposal, reviseCollectionRangeBindingProposal(proposal, Number(value)));
      }
    } catch (error) {
      proposal.startConfirmed = false;
      proposal.editError = error.message;
    }
    render();
    const select = document.getElementById(PANEL_ID)?.querySelector('[data-role="collection-binding-start"]');
    if (select) select.focus();
  }

  function renderInlineConfirm() {
    const pending = state.inlineConfirm;
    if (!pending || pending.context !== "panel") return "";
    const proposal = pending.collectionProposal;
    const disabled = proposal && (!proposal.startConfirmed || proposal.editError);
    return '<div class="biligumi-row biligumi-inline-confirm">'
      + '<div class="biligumi-inline-confirm-text">' + escapeHtml(pending.message) + '</div>'
      + (proposal ? renderCollectionBindingEditor(proposal) : '')
      + '<div class="biligumi-inline-confirm-actions">'
      + '<button type="button" class="biligumi-button" data-action="inline-confirm-cancel">' + escapeHtml(pending.cancelLabel) + '</button>'
      + '<button type="button" class="biligumi-button ' + (pending.danger ? 'danger' : 'primary')
      + '" data-action="inline-confirm-accept"' + (disabled ? ' disabled' : '') + '>' + escapeHtml(pending.confirmLabel) + '</button>'
      + '</div></div>';
  }

  function renderScoreBox() {
    const rating = state.subject && state.subject.rating ? state.subject.rating : {};
    const mode = normalizeScoreDetailMode(state.scoreDetailMode);
    const complex = mode === "complex";
    const score = getPublicScoreValue(rating, mode);
    const total = getRatingTotal() || Number(rating.total) || 0;
    const rank = Number(rating.rank) || 0;
    return `
      <div class="biligumi-score-box">
        <div class="biligumi-score-icon">BGM</div>
        <div class="biligumi-score-content">
          <div class="biligumi-score-head">
            <div class="biligumi-score-summary">
              <div class="biligumi-score-main">
                <span class="biligumi-score-value">${escapeHtml(formatPublicScore(score, mode))}</span>
                ${escapeHtml(getScoreLabel(score))}
              </div>
              <div class="biligumi-score-extra">${rank ? `Bangumi Anime Ranked:#${rank}` : "Bangumi Anime Ranked: 暂无"}</div>
            </div>
            ${renderScoreModeToggle(mode)}
          </div>
          ${complex ? `
            <div class="biligumi-hist-votes">${escapeHtml(formatNumber(total))} votes</div>
            ${renderRatingHistogram()}
            <div class="biligumi-hist-footer">
              <span>标准差： ${escapeHtml(getRatingStdDev())}</span>
              <span>争议度： <span style="color:#159c62">${escapeHtml(getDisputeLabel())}</span></span>
            </div>
          ` : ""}
        </div>
      </div>
    `;
  }

  function renderScoreModeToggle(mode) {
    const normalized = normalizeScoreDetailMode(mode);
    return `
      <div class="biligumi-score-mode ${normalized}" role="group" aria-label="评分显示模式">
        <button type="button" class="biligumi-score-mode-btn ${normalized === "simple" ? "active" : ""}" data-action="set-score-mode" data-mode="simple" title="简易评分">简易</button>
        <button type="button" class="biligumi-score-mode-btn ${normalized === "complex" ? "active" : ""}" data-action="set-score-mode" data-mode="complex" title="复杂评分">复杂</button>
      </div>
    `;
  }

  function renderAutoProgressModeToggle() {
    const key = getCurrentVideoProgressKey();
    const paused = isCurrentVideoAutoProgressDisabled();
    const modeClass = paused ? "paused" : "auto";
    const disabledAttr = key ? "" : ' data-disabled="1"';
    return `
      <div class="biligumi-auto-progress-mode ${modeClass}" role="group" aria-label="本视频自动进度追踪"${disabledAttr} title="${key ? "按视频保存：暂停后不自动推测/高亮当前集，也不按进度自动标记看过；手动点集数不受影响" : "当前页面无法识别视频键"}">
        <button type="button" class="biligumi-auto-progress-mode-btn ${paused ? "" : "active"}" data-action="set-auto-progress-mode" data-mode="auto" title="开启本视频自动进度追踪" ${key ? "" : "disabled"}>自动</button>
        <button type="button" class="biligumi-auto-progress-mode-btn ${paused ? "active" : ""}" data-action="set-auto-progress-mode" data-mode="paused" title="暂停本视频自动进度追踪" ${key ? "" : "disabled"}>暂停</button>
      </div>
    `;
  }

  function renderRatingHistogram() {
    const counts = getRatingCounts();
    const max = Math.max(1, ...counts.map((item) => item.count));
    return `
      <div class="biligumi-histogram">
        ${counts.map((item) => {
          const height = Math.max(2, Math.round((item.count / max) * 94));
          return `
            <div class="biligumi-hist-col" title="${item.score}: ${item.count}">
              <div class="biligumi-hist-bar" style="height:${height}px"></div>
              <div>${item.score}</div>
            </div>
          `;
        }).join("")}
      </div>
    `;
  }

  function getRatingCounts() {
    const count = state.subject && state.subject.rating && state.subject.rating.count;
    return Array.from({ length: 10 }, (_, i) => {
      const score = 10 - i;
      return { score, count: Number(count && count[score]) || 0 };
    });
  }

  function getRatingTotal() {
    return getRatingCounts().reduce((sum, item) => sum + item.count, 0);
  }

  function getRatingStdDev() {
    const counts = getRatingCounts();
    const total = counts.reduce((sum, item) => sum + item.count, 0);
    if (!total) return "暂无";
    const mean = counts.reduce((sum, item) => sum + item.score * item.count, 0) / total;
    const variance = counts.reduce((sum, item) => sum + Math.pow(item.score - mean, 2) * item.count, 0) / total;
    return Math.sqrt(variance).toFixed(4);
  }

  function getDisputeLabel() {
    const std = Number(getRatingStdDev());
    if (!Number.isFinite(std)) return "暂无";
    if (std < 1) return "异口同声";
    if (std < 1.15) return "基本一致";
    if (std < 1.3) return "略有分歧";
    if (std < 1.45) return "莫衷一是";
    if (std < 1.6) return "各执一词";
    if (std < 1.75) return "你死我活";
    return "厨黑大战";
  }

  function getScoreLabel(score) {
    const value = Number(score) || 0;
    return value ? getRateLevel(Math.round(value), false) : "";
  }

  function formatPublicScore(score, mode = "complex") {
    const value = Number(score) || 0;
    if (!value) return "暂无";
    return value.toFixed(normalizeScoreDetailMode(mode) === "complex" ? 4 : 1);
  }

  function getPublicScoreValue(rating, mode = "complex") {
    const score = Number(rating && rating.score) || 0;
    if (normalizeScoreDetailMode(mode) === "simple") return score;
    const averageScore = calculateRatingAverage(rating && rating.count);
    return averageScore || score;
  }

  function normalizeScoreDetailMode(mode) {
    return mode === "complex" ? "complex" : "simple";
  }

  function calculateRatingAverage(count) {
    if (!count || typeof count !== "object") return 0;
    let total = 0;
    let weighted = 0;
    for (let score = 1; score <= 10; score += 1) {
      const votes = Number(count[score]) || 0;
      if (votes <= 0) continue;
      total += votes;
      weighted += score * votes;
    }
    return total ? weighted / total : 0;
  }

  function getCommonTags() {
    const tags = state.subject && Array.isArray(state.subject.tags) ? state.subject.tags : [];
    return tags
      .map((tag) => ({
        name: String(tag.name || "").trim(),
        count: Number(tag.count) || 0,
      }))
      .filter((tag) => tag.name)
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name))
      .slice(0, 16)
      .map((tag) => tag.name);
  }

  function renderEpisodeGrid() {
    const episodes = getNormalEpisodes();
    const collectionTypes = getEpisodeCollectionTypes();
    const progress = getProgressInfo(episodes, collectionTypes);
    const currentEpisode = getCurrentNormalEpisode(episodes);
    const longVideoHint = renderLongVideoEpisodeHint();
    const autoProgressToggle = renderAutoProgressModeToggle();
    if (!episodes.length) {
      return `
        <div class="biligumi-row">
          <div class="biligumi-episode-head">
            <div class="biligumi-label">我的完成度</div>
            ${autoProgressToggle}
          </div>
          <div class="biligumi-progress-summary" style="margin-top:6px;text-align:left">${escapeHtml(progress.summary)}</div>
        </div>
      `;
    }
    return `
      <div class="biligumi-row">
        ${longVideoHint}
        <div class="biligumi-episode-head">
          <div class="biligumi-label">我的完成度</div>
          ${autoProgressToggle}
        </div>
        <div class="biligumi-episode-grid">
          ${episodes.map((ep, index) => {
            const episodeId = Number(ep.id) || 0;
            const done = collectionTypes.get(episodeId) === 2;
            const localNo = index + 1;
            const displayNo = getEpisodeDisplayNo(ep, localNo, episodes);
            const current = ep === currentEpisode;
            const airState = done ? "watched" : getEpisodeAirState(ep);
            const airClass = airState === "unaired" ? "unaired" : airState === "onair" ? "onair" : "";
            return `<button class="biligumi-episode ${done ? "done" : ""} ${airClass} ${current ? "current" : ""}" data-action="toggle-episode" data-episode-id="${episodeId}" data-done="${done ? "1" : "0"}">${escapeHtml(formatEpisodeSort(displayNo))}</button>`;
          }).join("")}
        </div>
        <div class="biligumi-progress-edit">
          <div class="biligumi-progress-value">
            <input class="biligumi-progress-input" data-role="progress" type="number" min="0" max="${progress.total}" value="${progress.watched}">
            <span class="biligumi-progress-slash">/</span>
            <span class="biligumi-progress-total">${escapeHtml(String(progress.total || "??"))}</span>
          </div>
          <button class="biligumi-button primary" data-action="save-progress">更新</button>
          <span class="biligumi-progress-summary">${escapeHtml(progress.summary)}</span>
        </div>
      </div>
    `;
  }

  function bindPanelEvents() {
    const panel = document.getElementById(PANEL_ID);
    if (!panel) return;
    bindPanelInputDrafts(panel);
    const collectionStart = panel.querySelector("[data-role='collection-binding-start']");
    if (collectionStart && !panelEventNodes.has(collectionStart)) {
      panelEventNodes.add(collectionStart);
      collectionStart.addEventListener("change", handleCollectionBindingStartChange);
    }

    const typeSelect = panel.querySelector("[data-role='subject-type']");
    if (typeSelect && !panelEventNodes.has(typeSelect)) {
      panelEventNodes.add(typeSelect);
      typeSelect.addEventListener("change", (event) => {
        if (!event.isTrusted || state.routeRefreshPending) return;
        updateCollection({ type: Number(typeSelect.value) }).catch(showError);
      });
    }

    const rateSelect = panel.querySelector("[data-role='rate']");
    if (rateSelect && !panelEventNodes.has(rateSelect)) {
      panelEventNodes.add(rateSelect);
      rateSelect.addEventListener("change", (event) => {
        if (!event.isTrusted || state.routeRefreshPending) return;
        updateCollection({ rate: Number(rateSelect.value) }).catch(showError);
      });
    }

    const starBox = panel.querySelector("[data-role='rate-stars']");
    if (starBox && !panelEventNodes.has(starBox)) {
      panelEventNodes.add(starBox);
      starBox.addEventListener("mouseover", handleRatePreviewEvent);
      starBox.addEventListener("focusin", handleRatePreviewEvent);
      starBox.addEventListener("mouseout", handleRatePreviewLeave);
      starBox.addEventListener("focusout", handleRatePreviewLeave);
    }

    const episodeGrid = panel.querySelector(".biligumi-episode-grid");
    if (episodeGrid && !panelEventNodes.has(episodeGrid)) {
      panelEventNodes.add(episodeGrid);
      episodeGrid.addEventListener("mouseover", (event) => {
        episodeTooltipPointer.x = event.clientX;
        episodeTooltipPointer.y = event.clientY;
        const button = event.target.closest(".biligumi-episode");
        if (button && episodeGrid.contains(button)) showEpisodeTooltip(button);
      });
      episodeGrid.addEventListener("mouseout", (event) => {
        const button = event.target.closest(".biligumi-episode");
        if (!button || !episodeGrid.contains(button)) return;
        if (event.relatedTarget && button.contains(event.relatedTarget)) return;
        hideEpisodeTooltip();
      });
      episodeGrid.addEventListener("focusin", (event) => {
        const button = event.target.closest(".biligumi-episode");
        if (button && episodeGrid.contains(button)) showEpisodeTooltip(button);
      });
      episodeGrid.addEventListener("focusout", (event) => {
        const button = event.target.closest(".biligumi-episode");
        if (!button || !episodeGrid.contains(button)) return;
        if (event.relatedTarget && button.contains(event.relatedTarget)) return;
        if (event.relatedTarget && episodeGrid.contains(event.relatedTarget) && event.relatedTarget.closest(".biligumi-episode")) return;
        hideEpisodeTooltip();
      });
      episodeGrid.addEventListener("scroll", hideEpisodeTooltip);
    }
    if (episodeGrid) restoreEpisodeTooltipIfNeeded(episodeGrid);
  }

  document.addEventListener("click", handlePanelClick, true);
  document.addEventListener("keydown", handlePanelKeydown, true);
  document.addEventListener("contextmenu", handlePanelContextMenu, true);

  function handlePanelClick(event) {
    const panel = document.getElementById(PANEL_ID);
    const settings = document.getElementById(SETTINGS_ID);
    const apiRelay = document.getElementById(API_RELAY_ID);
    const inPanel = Boolean(panel && panel.contains(event.target));
    const inSettings = Boolean(settings && settings.contains(event.target));
    const inApiRelay = Boolean(apiRelay && apiRelay.contains(event.target));
    if (!inPanel && !inSettings && !inApiRelay) return;
    if (state.routeRefreshPending) {
      blockPanelEvent(event);
      return;
    }
    if (!event.isTrusted) {
      blockPanelEvent(event);
      return;
    }

    const target = event.target.closest("[data-action]");
    const actionRoot = inPanel ? panel : (inSettings ? settings : apiRelay);
    if (!target || !actionRoot || !actionRoot.contains(target)) return;

    const action = target.dataset.action;
    if (action === "noop") return;
    if (!shouldHandleModalAction(event, actionRoot, target, action)) {
      blockPanelEvent(event);
      return;
    }

    blockPanelEvent(event);

    if (state.collectionDeleteConfirmContext !== null && action !== "confirm-delete-collection" && action !== "cancel-delete-collection") {
      state.collectionDeleteConfirmContext = null;
    }

    if (action === "toggle-panel") togglePanelCollapsed();
    if (action === "toggle-standalone-search") toggleStandaloneSearchExpanded();
    if (action === "set-score-mode") setScoreDetailMode(target.dataset.mode);
    if (action === "set-auto-progress-mode") {
      setCurrentVideoAutoProgressDisabled(target.dataset.mode === "paused").catch(showError);
    }
    if (action === "capture-long-video-video-offset") {
      captureLongVideoVideoOffsetFromPlayer().catch(showError);
    }
    if (action === "clear-long-video-video-offset") {
      clearLongVideoVideoOffset()
        .then((cleared) => {
          if (cleared) {
            state.error = "";
            state.message = "已清除本视频专属首集开始时间。";
            if (!isCurrentVideoAutoProgressDisabled()) {
              const video = getActiveVideoElement();
              if (video) refreshLongVideoEpisodeGuess(video);
            }
            remountSettingsDialog();
            render();
          }
        })
        .catch(showError);
    }
    if (action === "settings") openSettings();
    if (action === "settings-cancel") closeSettings();
    if (action === "check-script-update") checkScriptUpdate({ force: true }).catch(() => {});
    if (action === "open-script-update") openLatestUserscript().catch(showError);
    if (action === "open-script-update-gitcode") openLatestUserscript("gitcode").catch(showError);
    if (action === "dismiss-script-update") dismissScriptUpdateNotice();
    if (action === "settings-reset") resetSettingsToDefaults().catch(showError);
    if (action === "clear-settings-token") clearSavedAccessToken().catch(showError);
    if (action === "open-whitelist-space") openWhitelistSpace(target);
    if (action === "delete-whitelist-item") deleteWhitelistSettingItem(target).catch(showError);
    if (action === "reset-oped-skip-hotkey") resetOpedSkipHotkeyInput();
    if (action === "clear-oped-skip-hotkey") clearOpedSkipHotkeyInput();
    if (action === "edit-rate") setEditorRate(Number(target.dataset.rate));
    if (action === "add-edit-tag") addEditorTag(target.dataset.tag || "");
    if (action === "add-whitelist") addCurrentPageToWhitelist();
    if (action === "refresh") {
      refreshBangumiStatus();
      const pending = pruneBgmApiRelayPrompt();
      if (pending) settleBgmApiRelayPrompt("official", { readsOnly: true });
      if (getCurrentBgmApiRelayRetryNotice()) retryBgmApiRelayNotice().catch(showError);
      else if (!pending || state.subjectId) loadSubjectBundle().catch(showError);
    }
    if (action === "refresh-non-main") retryNonMainPreviewSearch();
    if (action === "search") searchSubjects().catch(showError);
    if (action === "open-bangumi-search") openBangumiSearchFromInput();
    if (action === "clear-search") clearSearchResults();
    if (action === "bind") requestBindSubject(Number(target.dataset.subjectId)).catch(showError);
    if (action === "inline-confirm-accept") settleInlineConfirm(true);
    if (action === "inline-confirm-cancel") settleInlineConfirm(false);
    if (action === "dismiss-api-relay") settleBgmApiRelayPrompt("cancel");
    if (action === "retry-official-api") settleBgmApiRelayPrompt("official");
    if (action === "use-api-relay") settleBgmApiRelayPrompt(target.dataset.relay || "cancel");
    if (action === "dismiss-api-relay-retry") dismissBgmApiRelayRetryNotice();
    if (action === "retry-official-api-notice") retryBgmApiRelayNotice("official").catch(showError);
    if (action === "use-api-relay-notice") retryBgmApiRelayNotice(target.dataset.relay || "cancel").catch(showError);
    if (action === "confirm-long-video-bind") resolveLongVideoBindingPrompt(true).catch(showError);
    if (action === "decline-long-video-bind") resolveLongVideoBindingPrompt(false).catch(showError);
    if (action === "retry-long-video-bind-wait") retryLongVideoBindingWait();
    if (action === "cancel-long-video-bind") cancelLongVideoBindingPrompt();
    if (action === "edit-collection-mapping" && state.subjectId) requestBindSubject(Number(state.subjectId)).catch(showError);
    if (action === "unbind") unbindSubject().catch(showError);
    if (action === "edit-collection") openCollectionEditor();
    if (action === "collection-cancel") closeCollectionEditor();
    if (action === "collection-save") saveCollectionEditor().catch(showError);
    if (action === "set-collection-type") updateCollection({ type: Number(target.dataset.type) }).catch(showError);
    if (action === "delete-collection") showCollectionDeleteConfirmation();
    if (action === "cancel-delete-collection") cancelCollectionDeleteConfirmation();
    if (action === "confirm-delete-collection") confirmDeleteCollection().catch(showError);
    if (action === "cycle-type") cycleCollectionType().catch(showError);
    if (action === "rate-star") rateSubject(Number(target.dataset.rate)).catch(showError);
    if (action === "rate-clear") rateSubject(0).catch(showError);
    if (action === "save-progress") saveProgressFromInput().catch(showError);
    if (action === "toggle-episode") toggleEpisode(Number(target.dataset.episodeId), target.dataset.done === "1").catch(showError);
  }

  function blockPanelEvent(event) {
    event.preventDefault();
    event.stopPropagation();
    if (event.stopImmediatePropagation) event.stopImmediatePropagation();
  }

  function handlePanelKeydown(event) {
    if (state.routeRefreshPending) return;
    if (!event.isTrusted) return;
    if (event.key === "Escape") {
      const settings = document.getElementById(SETTINGS_ID);
      if (state.inlineConfirm && state.inlineConfirm.context === "panel" && !(settings && settings.contains(event.target))) {
        event.preventDefault();
        event.stopPropagation();
        settleInlineConfirm(false);
      }
      return;
    }
    if (event.key !== "Enter" || event.isComposing || event.keyCode === 229) return;

    const panel = document.getElementById(PANEL_ID);
    if (!panel || !panel.contains(event.target)) return;

    const input = event.target.closest("[data-role='search-keyword']");
    if (!input || !panel.contains(input)) return;

    event.preventDefault();
    event.stopPropagation();
    if (event.stopImmediatePropagation) event.stopImmediatePropagation();

    if (input.closest(".biligumi-free-search-panel")) {
      openBangumiSearchFromInput();
      return;
    }
    searchSubjects().catch(showError);
  }

  function handlePanelContextMenu(event) {
    if (state.routeRefreshPending) return;
    const panel = document.getElementById(PANEL_ID);
    if (!panel || !panel.contains(event.target)) return;

    const target = event.target.closest("[data-action='toggle-episode']");
    if (!target || !panel.contains(target)) return;
    if (!event.isTrusted) return;

    const discussionUrl = getEpisodeDiscussionUrl(target.dataset.episodeId);
    if (!discussionUrl) return;

    event.preventDefault();
    event.stopPropagation();
    if (event.stopImmediatePropagation) event.stopImmediatePropagation();

    const opened = window.open(discussionUrl, "_blank", "noopener,noreferrer");
    if (opened) opened.opener = null;
  }

  function handleRatePreviewEvent(event) {
    const star = event.target.closest("[data-rate]");
    if (!star) return;
    previewRate(Number(star.dataset.rate));
  }

  function handleRatePreviewLeave(event) {
    const starBox = event.currentTarget;
    const next = event.relatedTarget;
    if (next && starBox.contains(next)) return;
    previewRate(getRate());
  }

  function previewRate(score) {
    const panel = document.getElementById(PANEL_ID);
    if (!panel) return;
    const safeScore = Math.max(0, Math.min(10, Number(score) || 0));
    const label = panel.querySelector("[data-role='rate-preview']");
    if (label) label.textContent = formatRatePreview(safeScore);
    panel.querySelectorAll(".biligumi-star").forEach((star) => {
      const value = Number(star.dataset.rate) || 0;
      star.classList.toggle("preview", value <= safeScore);
      star.classList.toggle("active", value <= safeScore);
    });
  }

  function setEditorRate(rate) {
    const safeRate = Math.max(0, Math.min(10, Math.round(Number(rate) || 0)));
    const dialog = document.getElementById(SETTINGS_ID);
    if (!dialog) return;
    const input = dialog.querySelector("[data-role='edit-rate']");
    const label = dialog.querySelector("[data-role='edit-rate-label']");
    if (input) input.value = String(safeRate);
    if (label) label.textContent = formatRatePreview(safeRate);
    dialog.querySelectorAll("[data-action='edit-rate']").forEach((star) => {
      star.classList.toggle("active", Number(star.dataset.rate) <= safeRate);
      star.classList.toggle("preview", false);
    });
  }

  function previewEditorRate(rate) {
    const dialog = document.getElementById(SETTINGS_ID);
    if (!dialog) return;
    const safeRate = Math.max(0, Math.min(10, Math.round(Number(rate) || 0)));
    const label = dialog.querySelector("[data-role='edit-rate-label']");
    if (label) label.textContent = formatRatePreview(safeRate);
    dialog.querySelectorAll("[data-action='edit-rate']").forEach((star) => {
      star.classList.toggle("preview", Number(star.dataset.rate) <= safeRate);
    });
  }

  function restoreEditorRatePreview() {
    const dialog = document.getElementById(SETTINGS_ID);
    const input = dialog && dialog.querySelector("[data-role='edit-rate']");
    if (!input) return;
    previewEditorRate(Number(input.value));
    dialog.querySelectorAll("[data-action='edit-rate']").forEach((star) => star.classList.remove("preview"));
  }

  function addEditorTag(tag) {
    const input = document.querySelector(`#${SETTINGS_ID} [data-role='edit-tags']`);
    if (!input || !tag) return;
    const tags = parseTags(input.value);
    if (!tags.includes(tag) && tags.length < 10) tags.push(tag);
    input.value = tags.join(" ");
  }

  function isPanelSleeping() {
    if (shouldRenderFullPanel()) return state.panelCollapsed;
    const nonMainKeyword = getNonMainPreviewKeyword();
    return !nonMainKeyword
      && !state.standaloneSearchExpanded
      && !state.longVideoBindingPrompt
      && !(state.inlineConfirm && state.inlineConfirm.context === "panel");
  }

  function isScriptUpdateCheckActive() {
    return state.settingsOpen || !isPanelSleeping();
  }

  function togglePanelCollapsed() {
    state.panelCollapsed = !state.panelCollapsed;
    writeValue(STORAGE.panelCollapsed, state.panelCollapsed ? "1" : "0");
    if (state.panelCollapsed && state.apiRelayPrompt) settleBgmApiRelayPrompt("cancel", { preserveNotice: true });
    else render();
    if (isScriptUpdateCheckActive()) checkScriptUpdate().catch(() => {});
  }

  function setScoreDetailMode(mode) {
    const nextMode = normalizeScoreDetailMode(mode);
    if (nextMode === state.scoreDetailMode) return;
    state.scoreDetailMode = nextMode;
    writeValue(STORAGE.scoreDetailMode, state.scoreDetailMode);
    render();
  }

  function toggleStandaloneSearchExpanded() {
    state.standaloneSearchExpanded = !state.standaloneSearchExpanded;
    render();
    if (isScriptUpdateCheckActive()) checkScriptUpdate().catch(() => {});
  }

  async function cycleCollectionType() {
    const order = [3, 2, 1, 4, 5];
    const current = getCollectionType();
    const next = order[(Math.max(0, order.indexOf(current)) + 1) % order.length];
    await updateCollection({ type: next });
  }

  async function searchSubjects(options = {}) {
    const searchId = ++subjectSearchSeq;
    const origin = {
      pageKey: state.pageKey,
      routeSeq: routeRefreshSeq,
      href: location.href,
      subjectId: state.subjectId,
      token: state.token,
    };
    const isRequestActive = () => searchId === subjectSearchSeq
      && origin.pageKey === state.pageKey
      && origin.routeSeq === routeRefreshSeq
      && origin.href === location.href
      && origin.token === state.token;
    const isCurrent = () => isRequestActive() && origin.subjectId === state.subjectId;
    clearLongVideoBindingPrompt();
    const keyword = options.keyword ?? getSearchKeywordFromInput({ allowFallback: options.allowFallback !== false });
    if (!keyword) throw new Error("请输入番名再搜索");
    // Keep replacement controls mounted when setBusy clears an earlier load error,
    // even if the old subject data arrives after the search.
    if (state.subjectId && !state.subject) state.subjectSearchOpen = true;
    if (state.apiRelayRetryNotice?.mode === "search") state.apiRelayRetryNotice = null;
    if (options.openWeb) openBangumiSearch(keyword);

    const directSubjectId = parseBangumiSubjectId(keyword);
    if (directSubjectId) {
      try {
        await bindSubjectFromDirectInput(directSubjectId, isRequestActive, options.relayScope);
      } catch (error) {
        if (isRequestActive()) throw error;
      }
      return;
    }
    try {
      setBusy("正在搜索 Bangumi...");
      const response = await bgmRequest("/v0/search/subjects?limit=8", {
        relayMode: "search",
        relayKeyword: keyword,
        relayScope: options.relayScope,
        method: "POST",
        body: { keyword, sort: "match", filter: { type: [2] } },
        dedup: true,
      });
      if (!isCurrent()) return;
      state.searchResults = response.data || [];
      state.message = state.searchResults.length ? "请选择正确的 Bangumi 条目绑定。" : "没有搜到结果，可以换个关键词。";
      state.error = "";
      state.busy = false;
      render();
      checkAutoWatchProgress().catch((error) => {
        if (isCurrent()) showError(error);
      });
    } catch (error) {
      if (isCurrent()) throw error;
    }
  }

  function clearSearchResults() {
    subjectSearchSeq += 1;
    if (state.subject) state.subjectSearchOpen = false;
    state.searchResults = [];
    clearLongVideoBindingPrompt();
    state.message = "";
    state.error = "";
    state.busy = false;
    render();
  }

  function getSearchKeywordFromInput(options = {}) {
    const input = document.querySelector(`#${PANEL_ID} [data-role='search-keyword']`);
    const typed = input && input.value.trim();
    if (typed) return typed;
    return options.allowFallback === false ? "" : suggestSearchKeyword();
  }

  function openBangumiSearchFromInput() {
    const keyword = getSearchKeywordFromInput({ allowFallback: false });
    if (!keyword) {
      showError(new Error("请输入番名再打开 Bangumi 搜索"));
      return;
    }
    openBangumiSearch(keyword);
  }

  function openBangumiSearch(keyword) {
    const url = getBangumiSearchUrl(keyword);
    const opened = window.open(url, "_blank", "noopener,noreferrer");
    if (opened) opened.opener = null;
  }

  function getBangumiSearchUrl(keyword) {
    const directSubjectId = parseBangumiSubjectId(keyword);
    if (directSubjectId) return `${BGM_WEB_BASE}/subject/${directSubjectId}`;
    return `${BGM_WEB_BASE}/subject_search/${encodeURIComponent(String(keyword || "").trim())}?cat=all`;
  }

  function ensureNonMainPreviewSearch(keyword, relayScope = null) {
    if (state.routeRefreshPending) return;
    const searchKeyword = String(keyword || "").trim();
    if (!searchKeyword) return;
    if (state.nonMainKeyword === searchKeyword && (state.nonMainBusy || state.nonMainSearched || state.nonMainError)) return;
    const seq = ++state.nonMainSearchSeq;
    if (state.apiRelayRetryNotice?.mode === "preview") state.apiRelayRetryNotice = null;
    state.nonMainKeyword = searchKeyword;
    state.nonMainBusy = true;
    state.nonMainError = "";
    state.nonMainResults = [];
    state.nonMainSearched = false;
    const promise = loadNonMainPreviewCandidates(searchKeyword, seq, relayScope)
      .catch((error) => {
        if (seq !== state.nonMainSearchSeq) return;
        state.nonMainBusy = false;
        state.nonMainSearched = true;
        state.nonMainError = error && error.message ? error.message : "轻量匹配失败。";
        render();
      })
      .finally(() => {
        if (nonMainPreviewRequests.get(searchKeyword) === promise) nonMainPreviewRequests.delete(searchKeyword);
      });
    nonMainPreviewRequests.set(searchKeyword, promise);
    render();
  }

  function retryNonMainPreviewSearch(relayScope = null, retryKeyword = "") {
    const keyword = retryKeyword || state.nonMainKeyword || getNonMainPreviewKeyword() || getInlineAutoPreviewKeyword();
    state.nonMainKeyword = "";
    state.nonMainResults = [];
    state.nonMainError = "";
    state.nonMainBusy = false;
    state.nonMainSearched = false;
    state.nonMainSearchSeq += 1;
    ensureNonMainPreviewSearch(keyword, relayScope);
  }

  async function loadNonMainPreviewCandidates(keyword, seq, relayScope = null) {
    const response = await bgmRequest("/v0/search/subjects?limit=2", {
      relayMode: "preview",
      relayKeyword: keyword,
      relayScope,
      method: "POST",
      body: { keyword, sort: "match", filter: { type: [2] } },
      dedup: true,
    });
    if (seq !== state.nonMainSearchSeq) return;
    state.nonMainResults = (response.data || []).slice(0, 2);
    state.nonMainBusy = false;
    state.nonMainError = "";
    state.nonMainSearched = true;
    render();
  }

  function isCurrentPageContext(context) {
    return Boolean(
      context
      && context.pageKey === state.pageKey
      && context.routeSeq === routeRefreshSeq
    );
  }

  function withBindingsLock(callback) {
    if (navigator.locks && typeof navigator.locks.request === "function") {
      return navigator.locks.request(BINDINGS_LOCK_NAME, { mode: "exclusive" }, callback);
    }
    const run = bindingsUpdateQueue.catch(() => {}).then(callback);
    bindingsUpdateQueue = run.catch(() => {});
    return run;
  }

  function updateStoredBindings(mutator) {
    return withBindingsLock(async () => {
      const stored = readJsonValue(STORAGE.bindings, {});
      const bindings = stored && typeof stored === "object" && !Array.isArray(stored) ? { ...stored } : {};
      const changed = mutator(bindings) !== false;
      state.bindings = bindings;
      if (changed) writeJsonValue(STORAGE.bindings, bindings);
      return bindings;
    });
  }

  function updateStoredBindingSubjects(mutator) {
    return withBindingsLock(async () => {
      const stored = readJsonValue(STORAGE.bindingSubjects, {});
      const subjects = stored && typeof stored === "object" && !Array.isArray(stored) ? { ...stored } : {};
      const changed = mutator(subjects) !== false;
      state.bindingSubjects = subjects;
      if (changed) writeJsonValue(STORAGE.bindingSubjects, subjects);
      return subjects;
    });
  }

  function updateStoredCollectionMappings(mutator) {
    return withBindingsLock(async () => {
      const mappings = normalizeCollectionMappings(readJsonValue(STORAGE.collectionMappings, {}));
      const bindings = readJsonValue(STORAGE.bindings, {});
      const changed = mutator(mappings, bindings) !== false;
      state.collectionMappings = mappings;
      if (changed) writeJsonValue(STORAGE.collectionMappings, mappings);
      return mappings;
    });
  }

  function updateStoredCollectionSegmentProgress(mutator) {
    return withBindingsLock(async () => {
      const stored = readJsonValue(STORAGE.collectionSegmentProgress, {});
      const progress = normalizeCollectionSegmentProgress(stored);
      const normalizedChanged = JSON.stringify(progress) !== JSON.stringify(stored);
      const changed = mutator(progress) !== false;
      state.collectionSegmentProgress = progress;
      if (changed || normalizedChanged) writeJsonValue(STORAGE.collectionSegmentProgress, progress);
      return progress;
    });
  }

  async function bindSubjectFromDirectInput(subjectId, isCurrentRequest = () => true, relayScope = null) {
    const origin = { pageKey: state.pageKey, routeSeq: routeRefreshSeq };
    setBusy(`正在读取 Bangumi 条目 ${subjectId}...`);
    let subject;
    try {
      subject = await bgmRequest(`/v0/subjects/${subjectId}`, { relayMode: "search", relayKeyword: String(subjectId), relayScope });
    } catch (error) {
      if (!isCurrentPageContext(origin) || !isCurrentRequest()) return;
      throw error;
    }
    if (!isCurrentPageContext(origin) || !isCurrentRequest()) return;
    await rememberBindingSubject(subject);
    if (!isCurrentPageContext(origin) || !isCurrentRequest()) return;
    state.searchResults = [subject];
    state.message = `已读取 Bangumi 条目，正在准备绑定：${displaySubjectName(subject)}`;
    state.error = "";
    await requestBindSubject(subjectId, origin, isCurrentRequest);
  }

  async function requestBindSubject(subjectId, context = { pageKey: state.pageKey, routeSeq: routeRefreshSeq }, isCurrentRequest = () => true) {
    const callerIsCurrent = isCurrentRequest;
    const bindRequestSeq = ++subjectBindRequestSeq;
    const searchSeq = subjectSearchSeq;
    const tokenSnapshot = state.token;
    isCurrentRequest = () => callerIsCurrent() && bindRequestSeq === subjectBindRequestSeq
      && searchSeq === subjectSearchSeq && tokenSnapshot === state.token;
    const reportError = (error) => {
      if (isCurrentPageContext(context) && isCurrentRequest()) throw error;
    };
    const safeSubjectId = Number(subjectId);
    if (!Number.isFinite(safeSubjectId) || safeSubjectId <= 0 || !isCurrentPageContext(context) || !isCurrentRequest()) return;
    const readiness = await getLongVideoBindReadinessForSubject(safeSubjectId, getActiveVideoElement(), {
      classificationTimeoutMs: LONG_VIDEO_BIND_WAIT_TIMEOUT_MS,
    }).catch(reportError);
    if (!isCurrentPageContext(context) || !isCurrentRequest()) return;
    if (readiness.action === "prompt") {
      showLongVideoBindingPrompt(safeSubjectId, context, {
        phase: "prompt",
        durationSeconds: readiness.durationSeconds,
        isCurrentRequest,
      });
      return;
    }
    if (readiness.action === "wait") {
      beginLongVideoBindingWait(safeSubjectId, context, { isCurrentRequest });
      return;
    }
    if (readiness.action === "auto") {
      await setLongVideoEpisodeModeDecision(true).catch(reportError);
      if (!isCurrentPageContext(context) || !isCurrentRequest()) return;
      await bindSubject(safeSubjectId, context, isCurrentRequest).catch(reportError);
      return;
    }
    await bindSubject(safeSubjectId, context, isCurrentRequest).catch(reportError);
  }

  async function applyLongVideoAutoAccept(subjectId, routeContext, mode = "bind", isCurrentRequest = () => true) {
    const isCurrent = () => isCurrentPageContext(routeContext) && isCurrentRequest()
      && (mode !== "identify" || Number(state.subjectId) === Number(subjectId));
    const reportError = (error) => {
      if (isCurrent()) throw error;
    };
    if (!isCurrent()) return;
    await setLongVideoEpisodeModeDecision(true).catch(reportError);
    if (!isCurrent()) return;
    if (mode === "identify") {
      if (Number(state.subjectId) !== Number(subjectId)) return;
      state.message = "已自动识别为多集长视频。";
      state.error = "";
      render();
      refreshLongVideoEpisodeGuess(getActiveVideoElement());
      checkAutoWatchProgress().catch(showError);
      return;
    }
    if (!isCurrentPageContext(routeContext)) return;
    await bindSubject(Number(subjectId), routeContext, isCurrentRequest).catch(reportError);
  }

  function resolveLongVideoBindingSubject(subjectId) {
    return state.searchResults.find((item) => Number(item && item.id) === Number(subjectId))
      || (state.subject && Number(state.subject.id) === Number(subjectId) ? state.subject : null);
  }

  function getDeclaredTotalEpisodeCount(subject) {
    if (!subject || !Object.prototype.hasOwnProperty.call(subject, "total_episodes")) return null;
    const total = Number(subject.total_episodes);
    return Number.isFinite(total) && total > 0 ? Math.round(total) : 0;
  }

  function buildLongVideoBindingPromptState(subjectId, routeContext, extras = {}) {
    const subject = resolveLongVideoBindingSubject(subjectId);
    return {
      subjectId: Number(subjectId),
      subjectName: extras.subjectName || (subject ? displaySubjectName(subject) : ""),
      partTitle: extras.partTitle !== undefined ? String(extras.partTitle || "") : String(getCurrentVideoPartContext()?.title || ""),
      durationSeconds: Number(extras.durationSeconds) || 0,
      bindingContext: routeContext,
      isCurrentRequest: typeof extras.isCurrentRequest === "function" ? extras.isCurrentRequest : () => true,
      mode: extras.mode === "identify" ? "identify" : "bind",
      phase: extras.phase || "prompt",
      waitingFor: extras.waitingFor || "",
      statusText: extras.statusText || "",
    };
  }

  function getLongVideoIdentifyDismissKey() {
    return `${state.pageKey}|${getLongVideoPartCacheKey()}|${state.subjectId || 0}`;
  }

  function capturePageContext() {
    return { pageKey: state.pageKey, routeSeq: routeRefreshSeq };
  }

  function maybeOfferLongVideoAutoIdentify(video = getActiveVideoElement()) {
    if (!state.subjectId) return false;
    if (!state.subject || !getNormalEpisodes().length) return false;
    classifyAnimeMovieSubject(state.subjectId).catch(() => {});
    if (state.longVideoBindingPrompt) return false;
    if (state.longVideoIdentifyDismissedKey === getLongVideoIdentifyDismissKey()) return false;
    if (isOfficialBangumiPage() || !/\/video\//i.test(location.pathname)) return false;
    const readiness = getLongVideoBindReadiness(video);
    if (readiness.action === "auto") {
      if (longVideoAutoAcceptInFlight) return false;
      longVideoAutoAcceptInFlight = true;
      applyLongVideoAutoAccept(state.subjectId, capturePageContext(), "identify")
        .catch(showError)
        .finally(() => { longVideoAutoAcceptInFlight = false; });
      return true;
    }
    if (readiness.action === "prompt") {
      showLongVideoBindingPrompt(state.subjectId, capturePageContext(), {
        phase: "prompt",
        mode: "identify",
        durationSeconds: readiness.durationSeconds,
        subjectName: state.subject ? displaySubjectName(state.subject) : "",
      });
      return true;
    }
    if (readiness.action === "wait") {
      beginLongVideoBindingWait(state.subjectId, capturePageContext(), {
        mode: "identify",
        subjectName: state.subject ? displaySubjectName(state.subject) : "",
      });
      return true;
    }
    return false;
  }

  function cancelLongVideoBindingPrompt() {
    const pending = state.longVideoBindingPrompt;
    if (pending && pending.mode === "identify") {
      state.longVideoIdentifyDismissedKey = getLongVideoIdentifyDismissKey();
    }
    clearLongVideoBindingPrompt({ render: true });
  }

  function showLongVideoBindingPrompt(subjectId, routeContext, extras = {}) {
    stopLongVideoBindingWaitLoop();
    state.longVideoBindingPrompt = buildLongVideoBindingPromptState(subjectId, routeContext, extras);
    state.message = "";
    state.error = "";
    state.busy = false;
    render();
  }

  function stopLongVideoBindingWaitLoop() {
    longVideoBindWaitSeq += 1;
    if (longVideoBindWaitTimer) {
      window.clearInterval(longVideoBindWaitTimer);
      longVideoBindWaitTimer = 0;
    }
  }

  function clearLongVideoBindingPrompt(options = {}) {
    stopLongVideoBindingWaitLoop();
    const hadPrompt = Boolean(state.longVideoBindingPrompt);
    state.longVideoBindingPrompt = null;
    if (options.render && hadPrompt) render();
  }

  function requestInlineConfirm(options = {}) {
    settleInlineConfirm(false);
    const context = options.context === "settings" ? "settings" : "panel";
    if (context === "settings" && !document.getElementById(SETTINGS_ID)) {
      return Promise.resolve(false);
    }
    return new Promise((resolve) => {
      state.inlineConfirm = {
        message: String(options.message || ""),
        confirmLabel: options.confirmLabel ? String(options.confirmLabel) : "确定",
        cancelLabel: options.cancelLabel ? String(options.cancelLabel) : "取消",
        danger: Boolean(options.danger),
        collectionProposal: context === "panel" ? options.collectionProposal || null : null,
        isCurrent: typeof options.isCurrent === "function" ? options.isCurrent : null,
        context,
        returnFocus: context === "settings" ? document.activeElement : null,
        resolve,
      };
      if (state.inlineConfirm.context === "settings") {
        mountSettingsInlineConfirm();
      } else {
        render();
        focusInlineConfirmButton();
      }
    });
  }

  function settleInlineConfirm(accepted) {
    const pending = state.inlineConfirm;
    if (!pending) return;
    if (accepted && pending.isCurrent && !pending.isCurrent()) accepted = false;
    if (accepted && pending.collectionProposal) {
      const proposal = pending.collectionProposal;
      if (!proposal.startConfirmed || proposal.editError) return;
      try {
        Object.assign(proposal, reviseCollectionRangeBindingProposal(proposal, proposal.rule.sourceStart));
      } catch (error) {
        proposal.editError = error.message;
        render();
        return;
      }
    }
    state.inlineConfirm = null;
    if (pending.context === "settings") {
      removeSettingsInlineConfirm();
      if (pending.returnFocus && pending.returnFocus.isConnected && pending.returnFocus.focus) {
        pending.returnFocus.focus();
      }
    } else {
      render();
    }
    pending.resolve(Boolean(accepted));
  }

  function focusInlineConfirmButton() {
    const pending = state.inlineConfirm;
    if (!pending) return;
    const root = document.getElementById(pending.context === "settings" ? SETTINGS_ID : PANEL_ID);
    const collectionStart = pending.collectionProposal && root
      ? root.querySelector("[data-role='collection-binding-start']") : null;
    if (collectionStart && !pending.collectionProposal.startConfirmed) {
      collectionStart.focus();
      return;
    }
    const buttons = root
      ? root.querySelectorAll(".biligumi-inline-confirm-actions .biligumi-button, .biligumi-settings-confirm-actions .biligumi-button")
      : [];
    if (!buttons || !buttons.length) return;
    const target = buttons[pending.danger ? 0 : buttons.length - 1];
    if (target && target.focus) target.focus();
  }

  function beginLongVideoBindingWait(subjectId, routeContext, seed = {}) {
    const safeSubjectId = Number(subjectId);
    const isCurrentRequest = typeof seed.isCurrentRequest === "function" ? seed.isCurrentRequest : () => true;
    const isCurrent = () => isCurrentPageContext(routeContext) && isCurrentRequest();
    if (!Number.isFinite(safeSubjectId) || safeSubjectId <= 0 || !isCurrent()) return;
    stopLongVideoBindingWaitLoop();
    const seq = ++longVideoBindWaitSeq;
    const startedAt = Date.now();
    state.longVideoBindingPrompt = buildLongVideoBindingPromptState(safeSubjectId, routeContext, {
      ...seed,
      phase: "waiting",
      waitingFor: "duration",
      statusText: seed.statusText || "正在读取视频时长…",
      durationSeconds: 0,
    });
    state.message = "";
    state.error = "";
    state.busy = false;
    render();

    let pollInFlight = false;
    const poll = async () => {
      if (seq !== longVideoBindWaitSeq) return;
      if (pollInFlight) return;
      pollInFlight = true;
      try {
        if (!isCurrent()) {
          clearLongVideoBindingPrompt({ render: true });
          return;
        }
        const elapsedMs = Date.now() - startedAt;
        if (elapsedMs >= LONG_VIDEO_BIND_WAIT_TIMEOUT_MS) {
          stopLongVideoBindingWaitLoop();
          state.longVideoBindingPrompt = buildLongVideoBindingPromptState(safeSubjectId, routeContext, {
            subjectName: state.longVideoBindingPrompt && state.longVideoBindingPrompt.subjectName,
            mode: (state.longVideoBindingPrompt && state.longVideoBindingPrompt.mode) || seed.mode || "bind",
            isCurrentRequest,
            phase: "timeout",
            waitingFor: "duration",
            statusText: "暂时读取不到视频时长。",
            durationSeconds: 0,
          });
          render();
          return;
        }
        const readiness = await getLongVideoBindReadinessForSubject(safeSubjectId, getActiveVideoElement(), {
          classificationTimeoutMs: LONG_VIDEO_BIND_WAIT_TIMEOUT_MS - elapsedMs,
        });
        if (seq !== longVideoBindWaitSeq || !isCurrent()) return;
        const promptMode = (state.longVideoBindingPrompt && state.longVideoBindingPrompt.mode) || seed.mode || "bind";
        if (readiness.action === "prompt") {
          showLongVideoBindingPrompt(safeSubjectId, routeContext, {
            phase: "prompt",
            mode: promptMode,
            isCurrentRequest,
            durationSeconds: readiness.durationSeconds,
            subjectName: state.longVideoBindingPrompt && state.longVideoBindingPrompt.subjectName,
          });
          return;
        }
        if (readiness.action === "auto") {
          clearLongVideoBindingPrompt();
          applyLongVideoAutoAccept(safeSubjectId, routeContext, promptMode, isCurrentRequest).catch((error) => {
            if (isCurrent()) showError(error);
          });
          return;
        }
        if (readiness.action === "bind") {
          const wasIdentify = promptMode === "identify";
          clearLongVideoBindingPrompt();
          if (wasIdentify) {
            render();
            refreshLongVideoEpisodeGuess(getActiveVideoElement());
            return;
          }
          bindSubject(safeSubjectId, routeContext, isCurrentRequest).catch((error) => {
            if (isCurrent()) showError(error);
          });
          return;
        }
        if (Date.now() - startedAt >= LONG_VIDEO_BIND_WAIT_TIMEOUT_MS) {
          stopLongVideoBindingWaitLoop();
          state.longVideoBindingPrompt = buildLongVideoBindingPromptState(safeSubjectId, routeContext, {
            subjectName: state.longVideoBindingPrompt && state.longVideoBindingPrompt.subjectName,
            mode: promptMode,
            phase: "timeout",
            isCurrentRequest,
            waitingFor: readiness.waitingFor || "duration",
            statusText: "暂时读取不到视频时长。",
            durationSeconds: 0,
          });
          render();
          return;
        }
        const nextStatus = readiness.statusText || "正在读取视频时长…";
        const nextPartTitle = String(getCurrentVideoPartContext()?.title || "");
        const pending = state.longVideoBindingPrompt;
        if (pending && pending.phase === "waiting"
          && (pending.statusText !== nextStatus || pending.partTitle !== nextPartTitle)) {
          state.longVideoBindingPrompt = {
            ...pending,
            statusText: nextStatus,
            partTitle: nextPartTitle,
            waitingFor: readiness.waitingFor || "duration",
          };
          render();
        }
      } finally {
        pollInFlight = false;
      }
    };

    const reportPollError = (error) => {
      if (seq === longVideoBindWaitSeq && isCurrent()) showError(error);
    };
    longVideoBindWaitTimer = window.setInterval(() => poll().catch(reportPollError), LONG_VIDEO_BIND_WAIT_POLL_MS);
    const video = getActiveVideoElement();
    if (video) {
      const onMeta = () => {
        if (seq === longVideoBindWaitSeq) poll().catch(reportPollError);
      };
      video.addEventListener("loadedmetadata", onMeta, { once: true });
      video.addEventListener("durationchange", onMeta, { once: true });
    }
    poll().catch(reportPollError);
  }

  function retryLongVideoBindingWait() {
    const pending = state.longVideoBindingPrompt;
    if (!pending || !pending.bindingContext) return;
    if (!isCurrentPageContext(pending.bindingContext) || (pending.isCurrentRequest && !pending.isCurrentRequest())) {
      clearLongVideoBindingPrompt({ render: true });
      return;
    }
    beginLongVideoBindingWait(pending.subjectId, pending.bindingContext, {
      subjectName: pending.subjectName,
      mode: pending.mode,
      isCurrentRequest: pending.isCurrentRequest,
    });
  }

  async function resolveLongVideoBindingPrompt(enabled) {
    const pending = state.longVideoBindingPrompt;
    if (!pending) return;
    const isCurrentRequest = typeof pending.isCurrentRequest === "function" ? pending.isCurrentRequest : () => true;
    const isCurrent = () => isCurrentPageContext(pending.bindingContext) && isCurrentRequest();
    if (!isCurrent()) {
      clearLongVideoBindingPrompt({ render: true });
      return;
    }
    stopLongVideoBindingWaitLoop();
    await setLongVideoEpisodeModeDecision(Boolean(enabled)).catch((error) => {
      if (state.longVideoBindingPrompt === pending && isCurrent()) throw error;
    });
    if (state.longVideoBindingPrompt !== pending || !isCurrent()) return;
    const subjectId = Number(pending.subjectId);
    const mode = pending.mode || "bind";
    state.longVideoBindingPrompt = null;
    state.longVideoIdentifyDismissedKey = "";
    if (mode === "identify") {
      if (Number(state.subjectId) !== subjectId) return;
      state.message = enabled ? "已启用长视频分集推测。" : "已按普通视频处理。";
      state.error = "";
      render();
      refreshLongVideoEpisodeGuess(getActiveVideoElement());
      checkAutoWatchProgress().catch(showError);
      return;
    }
    await bindSubject(subjectId, pending.bindingContext, isCurrentRequest).catch((error) => {
      if (isCurrent()) throw error;
    });
  }

  function getCollectionBindingSourceSignature(context) {
    if (!context) return "";
    const text = (value) => String(value || "").normalize("NFKC").replace(/\s+/g, " ").trim();
    const rows = Array.isArray(context.sourceEpisodes) ? context.sourceEpisodes : [];
    return JSON.stringify([
      String(context.bvid || "").toUpperCase(),
      String(context.seasonKey || ""),
      Number(context.partNo),
      Number(context.episodeNo),
      Number(context.fragmentIndex || 1),
      Number(context.segmentCount || 1),
      Number(context.groupStart),
      Number(context.groupEnd),
      text(context.collectionTitle || context.videoTitle),
      text(context.title),
      rows.map((row) => [
        Number(row && row.partNo),
        Number(row && row.episodeNo),
        Number(row?.fragmentIndex ?? 1),
        Number(row?.fragmentCount ?? 1),
        text(row && row.title),
      ]),
    ]);
  }

  function ensureCollectionBindingSourceCurrent(proposal) {
    // Re-read semantic rows rather than DOM identities. Recycled nodes can change
    // their titles while the ordinary short-lived part-row cache still matches.
    if (typeof getCollectionPartRows === "function") getCollectionPartRows.cache = null;
    const current = getCurrentCollectionPartContext();
    const expected = getCollectionBindingSourceSignature(proposal && proposal.context);
    if (!expected || expected !== getCollectionBindingSourceSignature(current)) {
      throw new Error("合集分P列表或当前集已变化，请重新搜索并确认绑定");
    }
    return current;
  }


  async function bindSubject(subjectId, context = { pageKey: state.pageKey, routeSeq: routeRefreshSeq }, isCurrentRequest = () => true) {
    if (!isCurrentRequest()) return;
    if (!isCurrentPageContext(context)) return;
    const isCurrent = () => isCurrentPageContext(context) && isCurrentRequest();
    const legacyBindingKeys = getBindingKeysForCurrentPage();
    const collectionProposal = await buildCollectionRangeBindingProposal(subjectId, { isCurrent });
    if (!isCurrent()) return;
    const collectionContext = getCurrentCollectionPartContext();
    const declaredTotalEpisodes = getStoredSubjectDeclaredTotalEpisodeCount(subjectId);
    const isolatedCollectionPartKey = collectionContext
      && declaredTotalEpisodes != null
      && !isOrdinaryEpisodeCollectionForTotal(collectionContext, declaredTotalEpisodes)
      ? getCollectionPartBindingKey(collectionContext)
      : "";
    const directBindingKeys = isolatedCollectionPartKey ? [isolatedCollectionPartKey] : legacyBindingKeys;
    const longVideoRangeProposal = collectionProposal
      ? null
      : await buildLongVideoRangeGroupBindingProposal(subjectId);
    if (!isCurrent()) return;
    if (collectionProposal) ensureCollectionBindingSourceCurrent(collectionProposal);
    if (collectionProposal && !(await requestInlineConfirm({ message: formatCollectionRangeBindingPrompt(collectionProposal, subjectId), collectionProposal, isCurrent, confirmLabel: "保存绑定" }))) {
      if (!isCurrent()) return;
      state.busy = false;
      state.message = "已取消绑定；没有修改合集映射。";
      state.error = "";
      render();
      return;
    }
    if (!isCurrent()) return;
    let applied = false;
    let rangeGroupWriteOutcome = "";
    if (collectionProposal) {
      ensureCollectionBindingSourceCurrent(collectionProposal);
      await updateStoredCollectionMappings((mappings, bindings) => {
        if (!isCurrent()) return false;
        ensureCollectionBindingSourceCurrent(collectionProposal);
        validateCollectionRangeBindingWrite(mappings, collectionProposal, bindings);
        putCollectionMappingRule(mappings, { ...collectionProposal.rule, subjectId: Number(subjectId) });
        applied = true;
        return true;
      });
      if (applied && isCurrent()) {
        await updateStoredBindings((bindings) => {
          if (!isCurrent()) return false;
          let changed = false;
          for (const key of legacyBindingKeys) {
            if (!Object.prototype.hasOwnProperty.call(bindings, key)) continue;
            delete bindings[key];
            changed = true;
          }
          return changed;
        });
      }
    } else {
      const useLongVideoRangeGroup = Boolean(
        longVideoRangeProposal
        && (longVideoRangeProposal.alreadyBound
          || await requestInlineConfirm({ message: formatLongVideoRangeGroupBindingPrompt(longVideoRangeProposal, subjectId) }))
      );
      if (!isCurrent()) return;
      await updateStoredBindings((bindings) => {
        if (!isCurrent()) return false;
        if (useLongVideoRangeGroup) {
          rangeGroupWriteOutcome = applyLongVideoRangeGroupBinding(
            bindings,
            longVideoRangeProposal,
            directBindingKeys,
            subjectId,
          );
        } else {
          for (const key of directBindingKeys) bindings[key] = subjectId;
        }
        applied = true;
        return true;
      });
    }
    if (!applied || !isCurrent()) return;
    state.bindingGuardMessage = "";
    state.subject = resolveLongVideoBindingSubject(subjectId);
    state.subjectImageRelayBase = "";
    state.subjectId = subjectId;
    refreshCurrentEpisodeRecognitionState();
    state.collectionDeleteConfirmContext = null;
    state.subjectInfoLinks = {};
    state.subjectInfoWebRows = [];
    state.characters = [];
    state.characterError = "";
    state.previewSubject = null;
    state.previewImageRelayBase = "";
    state.previewCharacters = [];
    state.previewCharacterError = "";
    state.previewCharacterKey = "";
    state.previewCharacterBusy = false;
    state.previewCharacterFailedKey = "";
    state.searchResults = [];
    await loadSubjectBundle();
    if (!isCurrent()) return;
    if (rangeGroupWriteOutcome === "part-conflict") {
      state.message = "该连续范围组刚被其他页面绑定到不同条目；为避免覆盖，本次只绑定了当前分P。";
      state.error = "";
      render();
    }
  }

  async function unbindSubject() {
    if (!state.subjectId) {
      state.message = "当前页面没有绑定 Bangumi 条目。";
      state.error = "";
      render();
      return;
    }
    const collectionContext = getCurrentCollectionPartContext();
    const collectionRule = collectionContext && getCollectionMappingRule(collectionContext);
    const isolatedCollectionPartKey = collectionRule ? "" : getCollectionPartBindingKey(collectionContext);
    const hasIsolatedCollectionBinding = Boolean(
      isolatedCollectionPartKey
      && Number(state.bindings && state.bindings[isolatedCollectionPartKey]) === Number(state.subjectId)
    );
    const longVideoBindingSource = collectionRule ? null : getCurrentLongVideoBindingSource(state.subjectId);
    const context = { pageKey: state.pageKey, routeSeq: routeRefreshSeq };
    const subjectId = Number(state.subjectId);
    const ok = await requestInlineConfirm({
      danger: true,
      message: collectionRule
        ? `只删除合集范围“${formatCollectionSourceRange(collectionRule)}”的绑定，不会影响其他范围或删除 Bangumi 记录。确定解绑吗？`
        : longVideoBindingSource && longVideoBindingSource.type === "group"
        ? `当前条目继承自第${longVideoBindingSource.group.seasonNo}季 ${longVideoBindingSource.group.groupStart}-${longVideoBindingSource.group.groupEnd}集的范围组。解绑会停止该组其他分P继续继承，但不会删除已有的分P覆盖或 Bangumi 记录。确定吗？`
        : longVideoBindingSource && longVideoBindingSource.type === "part" && longVideoBindingSource.fallbackSubjectId
        ? "当前分P存在单独覆盖；删除后会恢复同一范围组的继承绑定。确定吗？"
        : "只解除当前 B站页面和 Bangumi 条目的绑定，不会删除 Bangumi 记录。确定解绑吗？",
    });
    if (!ok || !isCurrentPageContext(context)) return;
    let applied = false;
    if (collectionRule) {
      const progressBvid = collectionContext.bvid;
      const progressRuleId = collectionRule.id;
      await updateStoredCollectionMappings((mappings) => {
        if (!isCurrentPageContext(context)) return false;
        applied = removeCollectionMappingRule(mappings, progressBvid, progressRuleId);
        return applied;
      });
      if (applied) await clearCollectionSegmentProgressForRule(progressBvid, progressRuleId);
    } else {
      const bindingKeys = longVideoBindingSource
        ? [longVideoBindingSource.key]
        : hasIsolatedCollectionBinding
        ? [isolatedCollectionPartKey]
        : getBindingKeysForCurrentPage();
      await updateStoredBindings((bindings) => {
        if (!isCurrentPageContext(context)) return false;
        applied = true;
        let changed = false;
        for (const key of bindingKeys) {
          if (Number(bindings[key]) !== subjectId) continue;
          delete bindings[key];
          changed = true;
        }
        return changed;
      });
    }
    if (!applied || !isCurrentPageContext(context)) return;
    if (longVideoBindingSource && longVideoBindingSource.type === "part" && longVideoBindingSource.fallbackSubjectId) {
      const changed = refreshCurrentBindingIfChanged();
      state.message = "已删除当前分P覆盖，恢复同一连续范围组的继承绑定。";
      state.error = "";
      if (!changed) render();
      return;
    }
    state.subjectId = null;
    state.collectionDeleteConfirmContext = null;
    state.subject = null;
    state.subjectSearchOpen = false;
    state.subjectImageRelayBase = "";
    state.subjectInfoLinks = {};
    state.subjectInfoWebRows = [];
    state.characters = [];
    state.characterError = "";
    state.previewSubject = null;
    state.previewImageRelayBase = "";
    state.previewCharacters = [];
    state.previewCharacterError = "";
    state.previewCharacterKey = "";
    state.previewCharacterBusy = false;
    state.previewCharacterFailedKey = "";
    state.collection = null;
    state.episodes = [];
    state.episodeCollections = [];
    await clearLongVideoEpisodeModeDecision();
    state.message = collectionRule ? "已删除当前合集范围映射。" : "已解除当前 B站页面和 Bangumi 条目的绑定。";
    state.error = "";
    removeSubjectInfoPanel();
    removeCharacterStrip();
    render();
  }

  function getBindingKeysForCurrentPage() {
    const longVideoPartKey = getCurrentLongVideoPartBindingKey();
    if (longVideoPartKey) return [longVideoPartKey];
    const collectionLayout = getCurrentCollectionLayoutContext();
    if (collectionLayout && collectionLayout.currentKind !== "episode") {
      return getDirectBindingKeysForCurrentPage();
    }
    return [
      ...getDirectBindingKeysForCurrentPage(),
      getTitleBindingKey(),
    ].filter(Boolean).filter((value, index, list) => list.indexOf(value) === index);
  }

  function getDirectBindingKeysForCurrentPage() {
    const longVideoPartKey = getCurrentLongVideoPartBindingKey();
    if (longVideoPartKey) {
      return [longVideoPartKey, getCurrentLongVideoRangeGroupKey()].filter(Boolean);
    }
    const collectionLayout = getCurrentCollectionLayoutContext();
    if (collectionLayout && collectionLayout.currentKind !== "episode") {
      return [`bili:${collectionLayout.part.bvid}:p${collectionLayout.part.partNo}`];
    }
    const officialSectionKeys = getOfficialBangumiSectionBindingKeys();
    // Distinct sections stay isolated for write/read once the section key is
    // stable. Plain season/media keys are intentionally omitted here so
    // mini-sections do not inherit or overwrite the main-season binding.
    // Only the current live URL/DOM bases are allowed to avoid stale seasons.
    if (officialSectionKeys.length) return officialSectionKeys;
    const officialBaseKeys = getOfficialBangumiBaseBindingKeys();
    if (officialBaseKeys.length) return officialBaseKeys;
    return [
      state.pageKey,
      getStableBiliSubjectKey(),
      location.pathname,
      getBvIdFromUrl(),
    ].filter(Boolean).filter((value, index, list) => list.indexOf(value) === index);
  }

  function getCurrentLongVideoBindingSource(subjectId, bindings = state.bindings) {
    const safeSubjectId = Number(subjectId);
    const partKey = getCurrentLongVideoPartBindingKey();
    const group = getCurrentLongVideoRangeGroupContext();
    if (!safeSubjectId || !partKey) return null;
    if (Number(bindings && bindings[partKey]) === safeSubjectId) {
      return {
        type: "part",
        key: partKey,
        group,
        fallbackSubjectId: Number(group && bindings && bindings[group.key]) || null,
      };
    }
    if (group && Number(bindings && bindings[group.key]) === safeSubjectId) {
      return { type: "group", key: group.key, group, fallbackSubjectId: null };
    }
    return null;
  }

  function applyLongVideoRangeGroupBinding(bindings, proposal, partKeys, subjectId) {
    const safeSubjectId = Number(subjectId);
    const keys = Array.isArray(partKeys) ? partKeys.filter(Boolean) : [];
    const existingGroupSubjectId = Number(proposal && bindings && bindings[proposal.key]) || null;
    if (existingGroupSubjectId && existingGroupSubjectId !== safeSubjectId) {
      keys.forEach((key) => {
        bindings[key] = safeSubjectId;
      });
      return "part-conflict";
    }
    keys.forEach((key) => {
      delete bindings[key];
    });
    bindings[proposal.key] = safeSubjectId;
    return "group";
  }

  async function loadSubjectBundle(relayScope = null) {
    state.subjectSearchOpen = false;
    if (!state.subjectId) {
      state.message = "还没有绑定 Bangumi 条目。";
      state.error = "";
      render();
      return;
    }
    const subjectId = Number(state.subjectId);
    const pageContext = { pageKey: state.pageKey, routeSeq: routeRefreshSeq };
    const requestKey = `${subjectId}|${state.token || ""}|${pageContext.pageKey}|${pageContext.routeSeq}`;
    const existing = subjectBundleRequests.get(requestKey);
    if (existing && existing.collectionRefreshContext === state.collectionRefreshContext
      && isBgmApiRelayScopeActive(existing.relayScope)
      && (!relayScope || existing.relayScope.choice === relayScope.choice)) {
      existing.uiContext.searchSeq = subjectSearchSeq;
      return existing.promise;
    }
    const uiContext = { searchSeq: subjectSearchSeq };
    const scope = relayScope || createBgmApiRelayScope();
    if (existing) replaceBgmApiRelayScope(existing.relayScope, scope);
    const promise = loadSubjectBundleFresh(subjectId, state.token || "", pageContext, uiContext, scope)
      .finally(() => {
        if (subjectBundleRequests.get(requestKey)?.promise === promise) subjectBundleRequests.delete(requestKey);
      });
    subjectBundleRequests.set(requestKey, { promise, uiContext, relayScope: scope, collectionRefreshContext: state.collectionRefreshContext });
    return promise;
  }

  async function loadSubjectBundleFresh(subjectId, tokenSnapshot, pageContext = { pageKey: state.pageKey, routeSeq: routeRefreshSeq }, uiContext = { searchSeq: subjectSearchSeq }, relayScope = createBgmApiRelayScope()) {
    const reusableWriteVersion = state.collectionWriteCount ? null : (state.collectionWriteVersion || 0);
    if (state.apiRelayRetryNotice?.mode === "subject") state.apiRelayRetryNotice = null;
    setBusy("正在读取 Bangumi 数据...");
    let loadId = 0;
    const collectionRefreshContext = state.collectionRefreshContext;
    const isCurrent = () => !relayScope.closed && state.collectionRefreshContext === collectionRefreshContext
      && isCurrentPageContext(pageContext) && Number(state.subjectId) === Number(subjectId) && String(state.token || "") === String(tokenSnapshot || "");
    try {
      const collectionPath = tokenSnapshot ? await getCollectionReadPath(subjectId, tokenSnapshot, relayScope) : "";
      if (!isCurrent()) return;
      const total = tokenSnapshot ? (5 + (collectionPath ? 1 : 0)) : 3;
      loadId = beginPanelLoad(total, "正在读取 Bangumi 数据...");
      if (tokenSnapshot) advancePanelLoad("已确认账号与收藏路径", loadId);
      const trackProgress = (promise, label) => Promise.resolve(promise).then((value) => {
        advancePanelLoad(label, loadId);
        return value;
      });
      const [subject, episodes, charactersResult, collection, episodeCollections] = await Promise.all([
        trackProgress(bgmRequest(`/v0/subjects/${subjectId}`, { relayScope }), "已读取条目信息"),
        trackProgress(bgmRequestPagedData(`/v0/episodes?subject_id=${subjectId}&type=0`, { pageSize: 200, relayScope }), "已读取章节列表"),
        trackProgress(loadSubjectCharacters(subjectId, relayScope), "已读取角色信息"),
        collectionPath ? trackProgress(bgmRequest(collectionPath, { auth: true, authToken: tokenSnapshot, allow404: true, dedup: false, relayScope }), "已读取收藏状态") : Promise.resolve(null),
        tokenSnapshot ? trackProgress(bgmRequestPagedData(`/v0/users/-/collections/${subjectId}/episodes?episode_type=0`, { auth: true, authToken: tokenSnapshot, allow404: true, dedup: false, pageSize: 200, relayScope }), "已读取观看进度") : Promise.resolve(null),
      ]);
      if (!isCurrent()) return;
      await rememberBindingSubject(subject);
      if (!isCurrent()) return;
      state.subject = subject;
      state.subjectImageRelayBase = relayScope.imageRelayBase || "";
      state.subjectInfoLinks = {};
      state.subjectInfoWebRows = [];
      state.episodes = episodes.data || [];
      state.longVideoDetectionCache = null;
      state.characters = charactersResult.characters;
      state.characterError = charactersResult.error;
      state.collection = mergePendingCollection(collection);
      state.episodeCollections = episodeCollections && episodeCollections.data ? episodeCollections.data : [];
      state.subjectBundleContext = reusableWriteVersion !== null && reusableWriteVersion === (state.collectionWriteVersion || 0)
        ? { subjectId, token: String(tokenSnapshot || ""), collectionRefreshContext } : null;
      // A newer search owns the panel status, even while this subject's shared
      // data request is still valid and should finish populating its details.
      if (uiContext.searchSeq === subjectSearchSeq) {
        state.message = state.token ? "已同步 Bangumi 数据。" : "未设置 Access Token，只能查看公开条目信息。";
        state.error = "";
        state.busy = false;
      }
      render();
      refreshSubjectInfoLinksInBackground(subjectId);
      refreshStandaloneEpisodeInference().catch(() => {});
    } catch (error) {
      if (isCurrent() && uiContext.searchSeq === subjectSearchSeq) throw error;
    } finally {
      finishBgmApiRelayScope(relayScope);
      finishPanelLoad(loadId);
    }
  }

  async function loadSubjectBundlePreservingLocal(localCollection) {
    if (!state.subjectId) return;
    const reusableWriteVersion = state.collectionWriteCount ? null : (state.collectionWriteVersion || 0);
    const subjectId = Number(state.subjectId);
    const tokenSnapshot = state.token || "";
    const pageContext = { pageKey: state.pageKey, routeSeq: routeRefreshSeq };
    let loadId = 0;
    const collectionRefreshContext = state.collectionRefreshContext;
    const relayScope = createBgmApiRelayScope();
    try {
      const collectionPath = tokenSnapshot ? await getCollectionReadPath(subjectId, tokenSnapshot, relayScope) : "";
      const total = tokenSnapshot ? (5 + (collectionPath ? 1 : 0)) : 3;
      loadId = beginPanelLoad(total, "正在读取 Bangumi 数据...");
      if (tokenSnapshot) advancePanelLoad("已确认账号与收藏路径", loadId);
      if (state.collectionRefreshContext !== collectionRefreshContext || !isCurrentPageContext(pageContext) || Number(state.subjectId) !== Number(subjectId) || String(state.token || "") !== String(tokenSnapshot || "")) return;
      const trackProgress = (promise, label) => Promise.resolve(promise).then((value) => {
        advancePanelLoad(label, loadId);
        return value;
      });
      const [subject, episodes, charactersResult, collection, episodeCollections] = await Promise.all([
        trackProgress(bgmRequest(`/v0/subjects/${subjectId}`, { relayScope }), "已读取条目信息"),
        trackProgress(bgmRequestPagedData(`/v0/episodes?subject_id=${subjectId}&type=0`, { pageSize: 200, relayScope }), "已读取章节列表"),
        trackProgress(loadSubjectCharacters(subjectId, relayScope), "已读取角色信息"),
        collectionPath ? trackProgress(bgmRequest(collectionPath, { auth: true, authToken: tokenSnapshot, allow404: true, dedup: false, relayScope }), "已读取收藏状态") : Promise.resolve(null),
        tokenSnapshot ? trackProgress(bgmRequestPagedData(`/v0/users/-/collections/${subjectId}/episodes?episode_type=0`, { auth: true, authToken: tokenSnapshot, allow404: true, dedup: false, pageSize: 200, relayScope }), "已读取观看进度") : Promise.resolve(null),
      ]);
      if (state.collectionRefreshContext !== collectionRefreshContext || !isCurrentPageContext(pageContext) || Number(state.subjectId) !== Number(subjectId) || String(state.token || "") !== String(tokenSnapshot || "")) return;
      await rememberBindingSubject(subject);
      if (state.collectionRefreshContext !== collectionRefreshContext || !isCurrentPageContext(pageContext) || Number(state.subjectId) !== Number(subjectId) || String(state.token || "") !== String(tokenSnapshot || "")) return;
      state.subject = subject;
      state.subjectImageRelayBase = relayScope.imageRelayBase || "";
      state.subjectInfoLinks = {};
      state.subjectInfoWebRows = [];
      state.episodes = episodes.data || [];
      state.longVideoDetectionCache = null;
      state.characters = charactersResult.characters;
      state.characterError = charactersResult.error;
      state.collection = mergePendingCollection(collection);
      state.episodeCollections = episodeCollections && episodeCollections.data ? episodeCollections.data : [];
      state.subjectBundleContext = reusableWriteVersion !== null && reusableWriteVersion === (state.collectionWriteVersion || 0)
        ? { subjectId: Number(subjectId), token: String(tokenSnapshot || ""), collectionRefreshContext } : null;
      state.busy = false;
      state.error = "";
      render();
      refreshSubjectInfoLinksInBackground(subjectId);
      refreshStandaloneEpisodeInference().catch(() => {});
      checkAutoWatchProgress().catch(showError);
    } catch (error) {
      if (state.collectionRefreshContext === collectionRefreshContext && isCurrentPageContext(pageContext) && Number(state.subjectId) === Number(subjectId) && String(state.token || "") === String(tokenSnapshot || "")) throw error;
    } finally {
      finishBgmApiRelayScope(relayScope);
      finishPanelLoad(loadId);
    }
  }

  async function loadSubjectCharacters(subjectId, relayScope = null) {
    try {
      const apiResponse = await bgmRequest(`/v0/subjects/${subjectId}/characters`, { dedup: true, relayScope });
      const characters = Array.isArray(apiResponse) ? apiResponse : [];
      return { characters: sortCharactersLikeBangumi(characters), error: "" };
    } catch (error) {
      return {
        characters: [],
        error: error && error.message ? error.message : "角色信息读取失败",
      };
    }
  }

  function parseCharacterActorRelations(doc) {
    const relationsByCharacter = {};
    doc.querySelectorAll("#browserItemList .item").forEach((item) => {
      const characterAnchor = item.querySelector('h2.subtitle a[href*="/character/"]');
      const characterMatch = String(characterAnchor && characterAnchor.getAttribute("href") || "").match(/\/character\/(\d+)/);
      const characterId = Number(characterMatch && characterMatch[1]) || 0;
      if (!characterId) return;
      const relations = [];
      item.querySelectorAll(".actorBadge.badge_actor").forEach((badge, order) => {
        const actorAnchor = badge.querySelector('a.l[href*="/person/"]') || badge.querySelector('a[href*="/person/"]');
        const actorMatch = String(actorAnchor && actorAnchor.getAttribute("href") || "").match(/\/person\/(\d+)/);
        const actorId = Number(actorMatch && actorMatch[1]) || 0;
        const name = String(actorAnchor && actorAnchor.textContent || "").trim();
        if (!actorId || !name) return;
        const relationNode = badge.querySelector(".tip_j");
        const relation = String(
          badge.getAttribute("att-rlt-type-name")
          || badge.getAttribute("attr-rlt-type-name")
          || relationNode && relationNode.textContent
          || "CV",
        ).trim();
        relations.push({
          actorId,
          name,
          relation,
          primary: badge.getAttribute("attr-rlt-primary") === "1",
          order,
        });
      });
      if (relations.length) relationsByCharacter[characterId] = relations;
    });
    return relationsByCharacter;
  }

  function applyCharacterActorRelations(characters, relationsByCharacter) {
    const source = Array.isArray(characters) ? characters : [];
    const relationSource = relationsByCharacter && typeof relationsByCharacter === "object" ? relationsByCharacter : {};
    return source.map((character) => {
      const relations = relationSource[Number(character && character.id)] || [];
      if (!Array.isArray(relations) || !relations.length) return character;
      const relationByActorId = new Map(relations.map((entry) => [Number(entry.actorId), entry]));
      const seenActorIds = new Set();
      const actors = (Array.isArray(character.actors) ? character.actors : [])
        .filter((actor) => actor && actor.name)
        .map((actor) => {
          const actorId = Number(actor.id) || 0;
          const relation = relationByActorId.get(actorId);
          if (!relation) return { ...actor, _biligumiOrder: Number.MAX_SAFE_INTEGER };
          seenActorIds.add(actorId);
          return {
            ...actor,
            _biligumiRelation: relation.relation,
            _biligumiPrimary: relation.primary === true,
            _biligumiOrder: Number(relation.order) || 0,
          };
        });
      relations.forEach((relation) => {
        const actorId = Number(relation.actorId) || 0;
        if (!actorId || seenActorIds.has(actorId) || !relation.name) return;
        actors.push({
          id: actorId,
          name: relation.name,
          _biligumiRelation: relation.relation,
          _biligumiPrimary: relation.primary === true,
          _biligumiOrder: Number(relation.order) || 0,
        });
      });
      actors.sort((left, right) => left._biligumiOrder - right._biligumiOrder);
      return { ...character, actors };
    });
  }

  async function loadSubjectInfoSupplement(subjectId) {
    if (!state.subjectInfoPanelEnabled || !subjectId) return { links: {}, rows: [], actorRelations: {} };
    const key = String(subjectId);
    if (subjectInfoLinkCache.has(key)) return subjectInfoLinkCache.get(key);
    if (subjectInfoLinkRequests.has(key)) return subjectInfoLinkRequests.get(key);
    const promise = bgmWebRequest(`/subject/${encodeURIComponent(key)}`)
      .then(parseSubjectInfoSupplement)
      .then((supplement) => {
        subjectInfoLinkCache.set(key, supplement);
        return supplement;
      })
      .catch(() => ({ links: {}, rows: [], actorRelations: {} }))
      .finally(() => subjectInfoLinkRequests.delete(key));
    subjectInfoLinkRequests.set(key, promise);
    return promise;
  }

  function refreshSubjectInfoLinksInBackground(subjectId) {
    if (!state.subjectInfoPanelEnabled || !subjectId) return;
    const expectedSubjectId = Number(subjectId);
    loadSubjectInfoSupplement(subjectId)
      .then((supplement) => {
        if (Number(state.subjectId) !== expectedSubjectId) return;
        state.subjectInfoLinks = supplement && supplement.links ? supplement.links : {};
        state.subjectInfoWebRows = supplement && Array.isArray(supplement.rows) ? supplement.rows : [];
        const actorRelations = supplement && supplement.actorRelations ? supplement.actorRelations : {};
        if (Object.keys(actorRelations).length) {
          state.characters = applyCharacterActorRelations(state.characters, actorRelations);
          syncCharacterStrip();
        }
        syncSubjectInfoPanel();
      })
      .catch(() => {});
  }

  function parseSubjectInfoSupplement(html) {
    const links = {};
    const doc = new DOMParser().parseFromString(String(html || ""), "text/html");
    const anchors = doc.querySelectorAll("#infobox a[href], .infobox a[href]");
    anchors.forEach((anchor) => {
      const text = normalizeSubjectInfoLinkText(anchor.textContent || "");
      const href = getSubjectInfoHref(anchor.getAttribute("href") || "");
      if (text && href && !links[text]) links[text] = href;
    });
    return {
      links,
      rows: parseSubjectInfoWebRows(doc),
      actorRelations: parseCharacterActorRelations(doc),
    };
  }

  function parseSubjectInfoWebRows(doc) {
    return Array.from(doc.querySelectorAll("#infobox li, .infobox li"))
      .map(parseSubjectInfoWebRow)
      .filter(Boolean);
  }

  function parseSubjectInfoWebRow(row) {
    const tip = row.querySelector(".tip");
    if (!tip) return null;
    const key = String(tip.textContent || "").replace(/[：:]\s*$/, "").trim();
    if (!key) return null;
    const valueNode = row.cloneNode(true);
    const valueTip = valueNode.querySelector(".tip");
    if (valueTip) valueTip.remove();
    const value = parseSubjectInfoWebValue(valueNode);
    if (value == null || (Array.isArray(value) && !value.length)) return null;
    return { key, value };
  }

  function parseSubjectInfoWebValue(valueNode) {
    const anchors = Array.from(valueNode.querySelectorAll("a[href]"))
      .map((anchor) => {
        const text = normalizeSubjectInfoLinkText(anchor.textContent || "");
        const href = getSubjectInfoHref(anchor.getAttribute("href") || "");
        return text ? { v: text, href } : null;
      })
      .filter(Boolean);
    if (anchors.length) return anchors;
    const text = normalizeSubjectInfoLinkText(valueNode.textContent || "");
    return text || null;
  }

  function sortCharactersLikeBangumi(characters) {
    return [...characters]
      .map((character, index) => {
        return { character, index, rank: getCharacterRelationRank(character && character.relation) };
      })
      .sort((a, b) => {
        if (a.rank !== b.rank) return a.rank - b.rank;
        return a.index - b.index;
      })
      .map((entry) => entry.character);
  }

  function getCharacterRelationRank(relation) {
    const text = String(relation || "");
    if (text.includes("主")) return 0;
    if (text.includes("配")) return 1;
    if (text.includes("客串")) return 2;
    if (text.includes("旁白")) return 3;
    if (text.includes("闲") || text.includes("路人")) return 4;
    return 2;
  }

  function collectionMatchesPatch(collection, pending) {
    // A matching score alone does not confirm changes to tags, status or comment.
    return collection && ["type", "rate", "tags", "comment", "private"].every((key) => {
      if (!Object.prototype.hasOwnProperty.call(pending, key)) return true;
      if (key === "tags") {
        const normalize = (tags) => JSON.stringify(Array.from(new Set(Array.isArray(tags) ? tags : [])).sort());
        return normalize(collection.tags) === normalize(pending.tags);
      }
      if (key === "private") return Boolean(collection[key]) === Boolean(pending[key]);
      if (key === "comment") return String(collection[key] || "") === String(pending[key] || "");
      return Number(collection[key] || 0) === Number(pending[key] || 0);
    });
  }

  function mergePendingCollection(collection) {
    const pending = state.pendingCollection;
    if (!pending || Number(pending.subjectId) !== Number(state.subjectId)) return collection;
    if (Date.now() - Number(pending.createdAt || 0) > 5 * 60 * 1000) {
      state.pendingCollection = null;
      return collection;
    }
    const synchronized = collectionMatchesPatch(collection, pending);
    if (synchronized) {
      state.pendingCollection = null;
      return collection;
    }
    return { ...(collection || {}), ...pending };
  }

  async function getCollectionReadPath(subjectId = state.subjectId, tokenSnapshot = state.token || "", relayScope = null) {
    const username = await getCurrentUsername(tokenSnapshot, relayScope);
    return username ? `/v0/users/${encodeURIComponent(username)}/collections/${subjectId}` : "";
  }

  async function getCurrentUsername(tokenSnapshot = state.token || "", relayScope = null) {
    if (!tokenSnapshot) return "";
    if (state.username && String(tokenSnapshot) === String(state.token || "")) return state.username;
    const me = await bgmRequest("/v0/me", { auth: true, authToken: tokenSnapshot, relayScope });
    if (String(state.token || "") !== String(tokenSnapshot || "")) return "";
    state.username = me && me.username ? String(me.username) : "";
    const accountId = Number(me?.id);
    state.accountId = Number.isSafeInteger(accountId) && accountId > 0 ? accountId : null;
    return state.username;
  }

  function captureCollectionOperationContext() {
    return { subjectId: Number(state.subjectId), token: String(state.token || ""), accountVersion: state.accountVersion, pageContext: capturePageContext() };
  }

  function isCollectionOperationContextCurrent(context) {
    return Boolean(context
      && Number(state.subjectId) === context.subjectId
      && state.accountVersion === context.accountVersion
      && String(state.token || "") === context.token
      && isCurrentPageContext(context.pageContext));
  }

  async function updateCollection(patch) {
    ensureToken();
    if (!state.subjectId) throw new Error("请先绑定 Bangumi 条目");
    const context = captureCollectionOperationContext();
    state.collectionEditContext = context;
    state.collectionRefreshContext = context;
    setBusy("正在更新记录...");
    const payload = { ...patch };
    if (!state.collection && payload.type == null) payload.type = 3;
    try {
      await bgmRequest(`/v0/users/-/collections/${context.subjectId}`, {
        method: state.collection ? "PATCH" : "POST",
        auth: true,
        authToken: context.token,
        body: payload,
        expectNoContent: true,
      });
      if (isCollectionOperationContextCurrent(context) && state.collectionEditContext === context) await loadSubjectBundle();
    } catch (error) {
      if (isCollectionOperationContextCurrent(context) && state.collectionEditContext === context) throw error;
    }
  }

  async function rateSubject(rate) {
    ensureToken();
    if (!state.subjectId) throw new Error("请先绑定 Bangumi 条目");
    const context = captureCollectionOperationContext();
    state.collectionEditContext = context;
    state.collectionRefreshContext = context;
    const safeRate = Math.max(0, Math.min(10, Math.round(Number(rate) || 0)));

    const previousCollection = state.collection ? { ...state.collection } : null;
    const previousPendingCollection = state.pendingCollection;
    const type = getCollectionType();
    state.collection = { ...(state.collection || {}), type, rate: safeRate };
    const sameSubject = Number(previousPendingCollection?.subjectId) === context.subjectId
      && Date.now() - Number(previousPendingCollection.createdAt || 0) <= 5 * 60 * 1000;
    const pendingCollection = { ...(sameSubject ? previousPendingCollection : {}), subjectId: context.subjectId, type, rate: safeRate, createdAt: Date.now() };
    state.pendingCollection = pendingCollection;
    state.message = safeRate ? `正在更新评分为 ${safeRate} ${getRateLevel(safeRate)}...` : "正在清除评分...";
    state.error = "";
    state.busy = true;
    render();

    let submitted = false;
    try {
      await bgmRequest(`/v0/users/-/collections/${context.subjectId}`, {
        method: previousCollection ? "PATCH" : "POST",
        auth: true,
        authToken: context.token,
        body: { type, rate: safeRate },
        expectNoContent: true,
      });
      submitted = true;
      if (!isCollectionOperationContextCurrent(context) || state.collectionRefreshContext !== context) return;
      await loadSubjectBundlePreservingLocal(state.collection);
      if (!isCollectionOperationContextCurrent(context) || state.collectionRefreshContext !== context) return;
      state.message = safeRate ? `评分已更新为 ${safeRate} ${getRateLevel(safeRate)}。` : "评分已清除。";
      state.error = "";
      render();
      window.setTimeout(() => {
        if (isCollectionOperationContextCurrent(context) && state.collectionRefreshContext === context) loadSubjectBundlePreservingLocal(state.collection).catch(showError);
      }, 1200);
    } catch (error) {
      // An episode update invalidates bundle reads, but cannot supersede a rating.
      if (!isCollectionOperationContextCurrent(context) || state.collectionEditContext !== context) return;
      if (!submitted && state.pendingCollection === pendingCollection) {
        state.collection = previousCollection;
        state.pendingCollection = previousPendingCollection;
      }
      throw error;
    }
  }

  function showCollectionDeleteConfirmation() {
    if (!state.subjectId || !hasCollection() || state.busy) return;
    state.collectionDeleteConfirmContext = captureCollectionOperationContext();
    state.error = "";
    render();
    const confirmButton = document.querySelector(`#${PANEL_ID} [data-action='confirm-delete-collection']`);
    if (confirmButton) confirmButton.focus();
  }

  function cancelCollectionDeleteConfirmation() {
    state.collectionDeleteConfirmContext = null;
    render();
    const deleteButton = document.querySelector(`#${PANEL_ID} [data-action='delete-collection']`);
    if (deleteButton) deleteButton.focus();
  }

  async function confirmDeleteCollection() {
    if (state.busy) return;
    const context = state.collectionDeleteConfirmContext;
    state.collectionDeleteConfirmContext = null;
    if (!isCollectionOperationContextCurrent(context)) return;
    try {
      await deleteCollection(context.subjectId);
    } catch (error) {
      if (!isCollectionOperationContextCurrent(context)) return;
      state.collectionDeleteConfirmContext = context;
      throw error;
    }
  }

  async function deleteCollection(expectedSubjectId) {
    ensureToken();
    if (!state.subjectId) throw new Error("请先绑定 Bangumi 条目");
    if (Number(state.subjectId) !== Number(expectedSubjectId)) {
      throw new Error("当前番剧已经切换，请重新点击删除。");
    }
    if (!hasCollection()) {
      state.message = "这个条目当前没有 Bangumi 收藏记录。";
      state.error = "";
      render();
      return;
    }
    setBusy("正在删除 Bangumi 收藏记录...");
    const context = captureCollectionOperationContext();
    state.collectionEditContext = context;
    state.collectionRefreshContext = context;
    const subjectId = context.subjectId;
    const tokenUsername = await getCurrentUsername(context.token).catch((error) => {
      if (isCollectionOperationContextCurrent(context)) throw error;
      return "";
    });
    if (!isCollectionOperationContextCurrent(context)) return;
    if (!tokenUsername) throw new Error("无法读取 Access Token 对应的 Bangumi 账号，已停止删除。");
    try {
      await trackCollectionWrite(requestBangumiFirstPartyDelete(subjectId, tokenUsername, context.token, context));
    } catch (error) {
      if (isCollectionOperationContextCurrent(context)) throw error;
      return;
    }
    if (!isCollectionOperationContextCurrent(context)) return;
    state.collection = null;
    state.episodeCollections = [];
    state.pendingCollection = null;
    state.busy = false;
    state.message = "Bangumi 收藏记录已删除。";
    state.error = "";
    render();
    window.setTimeout(() => {
      if (isCollectionOperationContextCurrent(context)) loadSubjectBundle().catch(showError);
    }, 900);
  }

  async function requestBangumiFirstPartyDelete(subjectId, expectedUsername, tokenSnapshot = state.token || "", operationContext = null) {
    const nonce = createDeleteBridgeNonce();
    const createdAt = Date.now();
    const task = {
      version: 1,
      nonce,
      subjectId: Number(subjectId),
      expectedUsername: String(expectedUsername || ""),
      createdAt,
      status: "pending",
    };
    await withBindingsLock(async () => {
      const existing = await readJsonValueFresh(STORAGE.deleteBridge, null);
      if (isActiveDeleteBridgeTask(existing)) {
        throw new Error("已有一项 Bangumi 删除操作正在等待处理，请先完成或关闭已打开的 Bangumi 页面。");
      }
      if (operationContext && !isCollectionOperationContextCurrent(operationContext)) return;
      await writeJsonValueAsync(STORAGE.deleteBridge, task);
    });
    if (operationContext && !isCollectionOperationContextCurrent(operationContext)) {
      await clearDeleteBridgeTask(nonce);
      return;
    }

    const bridgeUrl = `${BGM_WEB_BASE}/subject/${task.subjectId}?${DELETE_BRIDGE_PARAM}=${encodeURIComponent(nonce)}`;
    let bridgeTab;
    let closedTab = null;
    const watchClose = (tab) => {
      if (!tab) return;
      try {
        tab.onclose = () => { closedTab = tab; };
      } catch (_) {
        // Some script managers only expose a read-only closed property.
      }
    };
    try {
      bridgeTab = GM_openInTab(bridgeUrl, { active: false, insert: true, setParent: true });
      watchClose(bridgeTab);
      if (bridgeTab && bridgeTab.ready && typeof bridgeTab.ready.then === "function") await bridgeTab.ready;
    } catch (_) {
      await clearDeleteBridgeTask(nonce);
      throw new Error("无法打开 Bangumi 登录页面，请允许 Tampermonkey 打开新标签页后重试。");
    }

    let loginNoticeShown = false;
    let cancelled = false;
    try {
      while (Date.now() - createdAt <= DELETE_BRIDGE_TTL_MS) {
        const current = readJsonValue(STORAGE.deleteBridge, null);
        if (!current || current.nonce !== nonce) {
          throw new Error("Bangumi 删除任务已被替换或取消，请重试。");
        }
        if (current.status === "success") {
          await confirmCollectionDeletedViaApi(subjectId, tokenSnapshot, expectedUsername);
          return;
        }
        if (current.status === "error") {
          throw new Error(getDeleteBridgeErrorMessage(current, expectedUsername));
        }
        if (current.status === "awaiting-login" && bridgeTab && (closedTab === bridgeTab || bridgeTab.closed === true)) {
          // A login redirect can finish and start the delete before the close
          // notification arrives. Never cancel processing or skip verification.
          cancelled = await clearDeleteBridgeTask(nonce, "awaiting-login");
          if (cancelled) {
            throw new Error("已关闭 Bangumi 登录页，已取消等待登录。可重新点击删除。");
          }
        } else if (current.status === "awaiting-login" && !loginNoticeShown) {
          loginNoticeShown = true;
          bridgeTab = bringDeleteBridgeToForeground(bridgeTab, bridgeUrl);
          watchClose(bridgeTab);
          if (!operationContext || isCollectionOperationContextCurrent(operationContext)) {
            state.message = "请在已打开的 Bangumi 页面完成登录；登录成功后会自动删除并关闭该页面。";
            state.error = "";
            render();
          }
        }
        await sleep(DELETE_BRIDGE_POLL_MS);
      }
      // TTL reached: re-read once so a late pending→processing/success edge is
      // not missed just because the last in-loop snapshot was stale.
      const afterTtl = readJsonValue(STORAGE.deleteBridge, null);
      if (afterTtl && afterTtl.nonce === nonce) {
        if (afterTtl.status === "success") {
          await confirmCollectionDeletedViaApi(subjectId, tokenSnapshot, expectedUsername);
          return;
        }
        if (afterTtl.status === "error") {
          throw new Error(getDeleteBridgeErrorMessage(afterTtl, expectedUsername));
        }
        if (afterTtl.status === "processing" || afterTtl.status === "pending") {
          const graceDeadline = Date.now() + DELETE_BRIDGE_GRACE_MS;
          while (Date.now() <= graceDeadline) {
            const current = readJsonValue(STORAGE.deleteBridge, null);
            if (current && current.nonce === nonce) {
              if (current.status === "success") {
                await confirmCollectionDeletedViaApi(subjectId, tokenSnapshot, expectedUsername);
                return;
              }
              if (current.status === "error") {
                throw new Error(getDeleteBridgeErrorMessage(current, expectedUsername));
              }
            }
            await sleep(DELETE_BRIDGE_POLL_MS);
          }
        }
      }
      // Status channel may have been lost after a real delete — last chance via API.
      if (await tryConfirmCollectionDeletedViaApi(subjectId, tokenSnapshot, expectedUsername)) return;
      throw new Error("等待 Bangumi 登录或删除结果超时，请重新点击删除后再试。");
    } finally {
      if (!cancelled) await clearDeleteBridgeTask(nonce);
      if (bridgeTab && typeof bridgeTab.close === "function") {
        try {
          bridgeTab.close();
        } catch (_) {
          // The first-party bridge normally closes itself after success.
        }
      }
    }
  }

  async function confirmCollectionDeletedViaApi(subjectId, tokenSnapshot = state.token || "", expectedUsername = "") {
    if (!(await tryConfirmCollectionDeletedViaApi(subjectId, tokenSnapshot, expectedUsername))) {
      throw new Error("Bangumi 收藏删除未确认成功（接口仍可查询到收藏），请稍后刷新后重试。");
    }
  }

  async function tryConfirmCollectionDeletedViaApi(subjectId, tokenSnapshot = state.token || "", expectedUsername = "") {
    const path = expectedUsername
      ? `/v0/users/${encodeURIComponent(expectedUsername)}/collections/${subjectId}`
      : await getCollectionReadPath(subjectId, tokenSnapshot);
    if (!path) return false;
    for (let attempt = 0; attempt < DELETE_VERIFY_ATTEMPTS; attempt += 1) {
      try {
        const collection = await bgmRequest(path, { auth: true, authToken: tokenSnapshot, allow404: true });
        if (collection == null) return true;
      } catch (_error) {
        // Transient API/network errors: keep polling; do not treat as deleted.
      }
      if (attempt + 1 < DELETE_VERIFY_ATTEMPTS) await sleep(DELETE_VERIFY_POLL_MS);
    }
    return false;
  }

  function bringDeleteBridgeToForeground(bridgeTab, bridgeUrl) {
    if (bridgeTab && typeof bridgeTab.focus === "function") {
      bridgeTab.focus();
      return bridgeTab;
    }
    if (bridgeTab && typeof bridgeTab.closed === "boolean" && !bridgeTab.closed) {
      // Tab is still open (likely mid-login) but we cannot focus it programmatically.
      // Do NOT close it — that would discard an in-progress login form. Let the
      // user switch to it manually; the parent panel message directs them there.
      return bridgeTab;
    }
    return GM_openInTab(bridgeUrl, { active: true, insert: true, setParent: true });
  }

  function isActiveDeleteBridgeTask(task) {
    if (!task || typeof task !== "object") return false;
    if (!Number.isFinite(Number(task.createdAt))) return false;
    if (Date.now() - Number(task.createdAt) > DELETE_BRIDGE_TTL_MS) return false;
    return ["pending", "awaiting-login", "processing"].includes(String(task.status || ""));
  }

  function createDeleteBridgeNonce() {
    const bytes = new Uint8Array(16);
    crypto.getRandomValues(bytes);
    return Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
  }

  async function clearDeleteBridgeTask(nonce, requiredStatus = "") {
    const matches = (task) => task?.nonce === nonce && (!requiredStatus || task.status === requiredStatus);
    return withBindingsLock(async () => {
      const current = await readJsonValueFresh(STORAGE.deleteBridge, null);
      if (!matches(current)) return false;
      try {
        GM_deleteValue(STORAGE.deleteBridge);
      } catch (_) {
        const latest = await readJsonValueFresh(STORAGE.deleteBridge, null);
        if (!matches(latest)) return false;
        await writeJsonValueAsync(STORAGE.deleteBridge, null);
      }
      return true;
    });
  }

  function getDeleteBridgeErrorMessage(task, expectedUsername) {
    switch (String(task && task.errorCode || "")) {
      case "account-mismatch":
        return `Bangumi 网页登录账号（${String(task.actualUsername || "未知")}）和 Access Token 账号（${String(expectedUsername || "未知")}）不一致，已停止删除。`;
      case "remove-token-missing":
        return "无法从 Bangumi 页面读取删除令牌，请确认这个条目仍在网页端收藏中。";
      case "task-expired":
        return "Bangumi 登录或删除任务已经过期，请重新点击删除。";
      case "task-invalid":
        return "Bangumi 删除任务无效或已被其他页面处理，请重试。";
      case "remove-request-failed":
        return "Bangumi 网页端删除请求失败，请稍后重试。";
      default:
        return "Bangumi 第一方页面未能完成删除，请在打开的页面中确认登录状态后重试。";
    }
  }

  async function runBangumiDeleteBridgePage() {
    const match = location.pathname.match(/^\/subject\/(\d+)\/?$/);
    const nonce = new URLSearchParams(location.search).get(DELETE_BRIDGE_PARAM) || "";
    if (!match || !/^[a-f0-9]{32}$/.test(nonce)) return;

    const subjectId = Number(match[1]);
    const task = readJsonValue(STORAGE.deleteBridge, null);
    if (!isValidDeleteBridgeTask(task, nonce, subjectId)) {
      if (task && task.nonce === nonce && task.status === "success") {
        closeBangumiDeleteBridgeTab();
        return;
      }
      // If the nonce matches but the task is invalid (wrong subject, unexpected
      // status, etc.), signal an error so the parent fails fast instead of
      // waiting until the TTL. Leave "processing"/"success" tasks untouched —
      // another bridge tab is handling or has already completed them.
      if (task && task.nonce === nonce && !["processing", "success"].includes(String(task.status))) {
        await updateDeleteBridgeTask(task, { status: "error", errorCode: "task-invalid", completedAt: Date.now() });
      }
      return;
    }
    if (Date.now() - Number(task.createdAt) > DELETE_BRIDGE_TTL_MS) {
      await updateDeleteBridgeTask(task, { status: "error", errorCode: "task-expired", completedAt: Date.now() });
      return;
    }

    const pageHtml = document.documentElement.outerHTML;
    const webUsername = parseBangumiWebUsername(pageHtml);
    if (!webUsername) {
      if (!await updateDeleteBridgeTask(task, { status: "awaiting-login", loginRequestedAt: Date.now() })) return;
      // Pass the full subject URL (with the bridge nonce) as the return target so
      // Bangumi redirects back here after login even if the Referer header is stripped.
      const returnUrl = `${location.pathname}${location.search}`;
      location.assign(`/login?referer=${encodeURIComponent(returnUrl)}`);
      return;
    }
    if (webUsername !== String(task.expectedUsername || "")) {
      await updateDeleteBridgeTask(task, {
        status: "error",
        errorCode: "account-mismatch",
        actualUsername: webUsername,
        completedAt: Date.now(),
      });
      return;
    }

    const gh = parseSubjectRemoveHash(pageHtml, subjectId);
    if (!gh) {
      await updateDeleteBridgeTask(task, { status: "error", errorCode: "remove-token-missing", completedAt: Date.now() });
      return;
    }

    if (!await updateDeleteBridgeTask(task, { status: "processing", processingAt: Date.now() })) return;
    let response;
    try {
      response = await fetch(`/subject/${subjectId}/remove?gh=${encodeURIComponent(gh)}`, {
        method: "GET",
        credentials: "same-origin",
        redirect: "follow",
        cache: "no-store",
      });
    } catch (_) {
      await updateDeleteBridgeTask(task, { status: "error", errorCode: "remove-request-failed", completedAt: Date.now() });
      return;
    }
    if (!response.ok) {
      await updateDeleteBridgeTask(task, { status: "error", errorCode: "remove-request-failed", completedAt: Date.now() });
      return;
    }
    const responseHtml = await response.text();
    // Bridge-side HTML checks are fail-fast only (still-present remove token /
    // lost session). They are NOT positive proof of deletion — soft-fail pages
    // can also lack the remove link. The parent confirms via Token API 404.
    if (
      parseBangumiWebUsername(responseHtml) !== webUsername
      || parseSubjectRemoveHash(responseHtml, subjectId)
    ) {
      await updateDeleteBridgeTask(task, { status: "error", errorCode: "remove-request-failed", completedAt: Date.now() });
      return;
    }

    await updateDeleteBridgeTask(task, { status: "success", completedAt: Date.now() });
    window.setTimeout(closeBangumiDeleteBridgeTab, 250);
  }

  function isValidDeleteBridgeTask(task, nonce, subjectId) {
    return Boolean(
      task
      && task.version === 1
      && task.nonce === nonce
      && Number(task.subjectId) === Number(subjectId)
      && typeof task.expectedUsername === "string"
      && task.expectedUsername
      && ["pending", "awaiting-login"].includes(String(task.status || ""))
    );
  }

  async function updateDeleteBridgeTask(task, patch) {
    // Serialize claims from multiple bgm.tv pages. The opener runs on a
    // different origin, so also verify the saved nonce before each transition.
    return withBindingsLock(async () => {
      const current = await readJsonValueFresh(STORAGE.deleteBridge, null);
      if (!current || current.nonce !== task.nonce) return false;
      if (["processing", "awaiting-login"].includes(patch.status)
        && !isValidDeleteBridgeTask(current, task.nonce, task.subjectId)) return false;
      // Flush before navigation or close so the opener sees the result.
      await writeJsonValueAsync(STORAGE.deleteBridge, { ...current, ...patch });
      return true;
    });
  }

  async function failBangumiDeleteBridgeFromPage(errorCode) {
    const nonce = new URLSearchParams(location.search).get(DELETE_BRIDGE_PARAM) || "";
    const task = readJsonValue(STORAGE.deleteBridge, null);
    if (!task || task.nonce !== nonce || !isActiveDeleteBridgeTask(task)) return;
    await updateDeleteBridgeTask(task, { status: "error", errorCode, completedAt: Date.now() });
  }

  function closeBangumiDeleteBridgeTab() {
    try {
      if (typeof GM_closeTab === "function") {
        GM_closeTab();
        return;
      }
    } catch (_) {
      // Fall through to the standard window API.
    }
    window.close();
  }

  async function saveProgressFromInput() {
    ensureToken();
    ensureCollectionForEpisodeSync();
    const context = captureCollectionOperationContext();
    const input = document.querySelector(`#${PANEL_ID} [data-role='progress']`);
    const episodes = getNormalEpisodes();
    const value = String(input?.value ?? "").trim();
    const count = Number(value);
    if (!value || input?.validity?.valid === false || !Number.isInteger(count) || count < 0 || count > episodes.length) {
      state.error = "请输入 0 到 " + episodes.length + " 之间的整数。输入 0 会重置观看进度。";
      render();
      return;
    }
    const wantedDone = new Set(episodes.slice(0, count).map((ep) => Number(ep.id)));
    const toDone = [];
    const toUndone = [];

    for (const ep of episodes) {
      const episodeId = Number(ep.id);
      const isDone = getEpisodeCollectionType(episodeId) === 2;
      if (wantedDone.has(episodeId) && !isDone) toDone.push(episodeId);
      if (!wantedDone.has(episodeId) && isDone) toUndone.push(episodeId);
    }

    if (!toDone.length && !toUndone.length) {
      state.message = `章节进度已经是 ${count}/${episodes.length}。`;
      state.error = "";
      render();
      return;
    }

    setBusy("正在同步章节进度...");
    if (toDone.length && !(await patchEpisodes(toDone, 2, "正在标记已看章节...", false, context))) return;
    if (toUndone.length && !(await patchEpisodes(toUndone, 0, "正在取消多余章节...", false, context))) return;
    if (!isCollectionOperationContextCurrent(context)) return;
    applyLocalEpisodeProgress(wantedDone);
    state.busy = false;
    state.message = `章节进度已提交为 ${count}/${episodes.length}。`;
    state.error = "";
    render();
    window.setTimeout(() => {
      if (isCollectionOperationContextCurrent(context)) loadSubjectBundle().catch(showError);
    }, 900);
  }

  async function toggleEpisode(episodeId, isDone) {
    ensureToken();
    ensureCollectionForEpisodeSync();
    await patchEpisodes([episodeId], isDone ? 0 : 2, isDone ? "正在取消章节标记..." : "正在标记章节看过...");
  }

  async function patchEpisodes(episodeIds, type, message, reload = true, context = captureCollectionOperationContext()) {
    if (!isCollectionOperationContextCurrent(context)) return false;
    if (!state.subjectId) throw new Error("请先绑定 Bangumi 条目");
    ensureCollectionForEpisodeSync();
    if (!episodeIds.length) {
      if (reload) await loadSubjectBundle();
      return isCollectionOperationContextCurrent(context);
    }
    state.collectionRefreshContext = context;
    if (message) setBusy(message);
    try {
      await bgmRequest(`/v0/users/-/collections/${context.subjectId}/episodes`, {
        method: "PATCH",
        auth: true,
        authToken: context.token,
        body: { episode_id: episodeIds, type },
        expectNoContent: true,
      });
    } catch (error) {
      if (!isCollectionOperationContextCurrent(context)) return false;
      throw error;
    }
    if (!isCollectionOperationContextCurrent(context)) return false;
    if (type === 2) recordEpisodeSync(episodeIds);
    if (reload) await loadSubjectBundle();
    return isCollectionOperationContextCurrent(context);
  }

  function recordEpisodeSync(episodeIds) {
    const byId = new Map(getNormalEpisodes().map((ep) => [Number(ep.id), ep]));
    const now = Date.now();
    let changed = false;
    for (const episodeId of episodeIds) {
      const ep = byId.get(Number(episodeId));
      if (!ep) continue;
      const sort = Number(ep.sort);
      const key = `${state.subjectId}_${Number.isFinite(sort) ? sort : episodeId}`;
      state.syncHistory[key] = {
        subjectId: state.subjectId,
        episodeId: Number(episodeId),
        episodeSort: Number.isFinite(sort) ? sort : null,
        subjectName: state.subject ? displaySubjectName(state.subject) : "",
        syncedAt: now,
      };
      changed = true;
    }
    if (changed) {
      pruneSyncHistory();
      writeJsonValue(STORAGE.syncHistory, state.syncHistory);
    }
  }

  function pruneSyncHistory() {
    const entries = Object.entries(state.syncHistory || {})
      .sort((a, b) => Number(b[1] && b[1].syncedAt || 0) - Number(a[1] && a[1].syncedAt || 0));
    state.syncHistory = Object.fromEntries(entries.slice(0, 300));
  }

  function applyLocalEpisodeProgress(wantedDone) {
    const byId = new Map(state.episodeCollections.map((entry) => [Number(entry.episode && entry.episode.id), entry]));
    for (const ep of getNormalEpisodes()) {
      const episodeId = Number(ep.id);
      const nextType = wantedDone.has(episodeId) ? 2 : 0;
      const existing = byId.get(episodeId);
      if (existing) {
        existing.type = nextType;
      } else {
        state.episodeCollections.push({ episode: ep, type: nextType, updated_at: 0 });
      }
    }
    render();
  }

  function bindAutoWatchProgressEvents() {
    if (window.__biligumiAutoWatchEventsBound) return;
    window.__biligumiAutoWatchEventsBound = true;
    document.addEventListener("timeupdate", () => {
      const now = Date.now();
      if (now - autoWatchTimeupdateLastRunAt < AUTO_WATCH_TIMEUPDATE_MIN_INTERVAL_MS) return;
      autoWatchTimeupdateLastRunAt = now;
      checkAutoWatchProgress().catch(showError);
    }, true);
    ["playing", "loadedmetadata", "durationchange", "ended"].forEach((eventName) => {
      document.addEventListener(eventName, () => {
        checkAutoWatchProgress().catch(showError);
      }, true);
    });
    document.addEventListener("seeking", (event) => {
      const video = event.target && event.target.tagName === "VIDEO" ? event.target : null;
      if (video) {
        // At "seeking", currentTime may already be the destination.
        state.autoWatchSeekStartTime = state.autoWatchBoundary?.guess.currentTime ?? (Number(video.currentTime) || 0);
        state.autoWatchBoundary = null;
      }
    }, true);
    document.addEventListener("seeked", (event) => {
      const video = event.target && event.target.tagName === "VIDEO" ? event.target : null;
      if (video) handleAutoWatchSeekEnd(video);
      checkAutoWatchProgress().catch(showError);
    }, true);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "hidden") {
        state.autoWatchSawHiddenSinceLastObservation = true;
      }
    });
    window.setInterval(() => {
      checkAutoWatchProgress().catch(showError);
    }, 5000);
  }

  async function checkAutoWatchProgress() {
    const previous = state.autoWatchBoundary;
    state.autoWatchBoundary = null;
    if (state.routeRefreshPending || isVideoCollectionSelectionAheadOfRoute()) return;
    if (!isSupportedWatchPage()) return;
    if (isCurrentVideoAutoProgressDisabled()) return;
    const video = getActiveVideoElement();
    maybeOfferLongVideoAutoIdentify(video);
    let longVideoGuess = video ? refreshLongVideoEpisodeGuess(video) : null;
    const longVideoModeEnabled = getLongVideoEpisodeModeDecision() === true;
    if (!video || !state.token || !state.subjectId || !hasCollection() || state.autoEpisodeSyncing) return;
    const threshold = getAutoWatchThreshold();
    const trackBoundary = longVideoModeEnabled && threshold === 100 && longVideoGuess?.active
      && longVideoGuess.autoMarkSafe && longVideoGuess.timeline && !video.seeking && state.autoWatchSeekStartTime == null;
    // At 100% inference already points at the next episode or the outro. Only
    // complete the previous episode on a continuous advance in the same timeline.
    let finishedEpisode = null;
    if (trackBoundary && previous && previous.video === video && previous.guess.timeline === longVideoGuess.timeline
        && previous.guess.episode !== longVideoGuess.episode && previous.syncKey === state.autoWatchLastVideoKey) {
      const advance = longVideoGuess.currentTime - previous.guess.currentTime;
      const elapsed = Math.max(0, (Date.now() - state.autoWatchLastObservedAt) / 1000);
      if (advance > 0 && advance < AUTO_WATCH_LARGE_FORWARD_JUMP_SECONDS && advance <= elapsed * 4 + 2) {
        finishedEpisode = previous.guess.episode;
        longVideoGuess = { ...previous.guess, episodeElapsed: previous.guess.episodeDuration };
      }
    }
    if (!isCurrentCollectionPartAutoMarkEligible(longVideoGuess)) return;
    if (longVideoModeEnabled && (!longVideoGuess || !longVideoGuess.active || !longVideoGuess.episode || !longVideoGuess.autoMarkSafe)) return;
    const currentEpisode = finishedEpisode || getCurrentNormalEpisode();
    if (!currentEpisode || getEpisodeCollectionType(currentEpisode.id) === 2) return;
    if (longVideoGuess && longVideoGuess.active && (!longVideoGuess.episode || !longVideoGuess.autoMarkSafe)) return;
    const progress = getAutoWatchProgressSample(video, longVideoGuess);
    if (!progress) return;
    const watchedPercent = progress.watchedPercent;
    const context = captureCollectionOperationContext();
    const syncKey = `${state.subjectId}:${Number(currentEpisode.id)}:${getAutoWatchScopeKey()}`;
    if (finishedEpisode && previous.syncKey !== syncKey) return;
    updateAutoWatchJumpState(video, syncKey, watchedPercent);
    if (state.autoWatchBlockedKey === syncKey) return;
    if (watchedPercent < threshold) {
      if (trackBoundary) state.autoWatchBoundary = { video, guess: longVideoGuess, syncKey };
      return;
    }
    if (!(await recordCurrentCollectionSegmentProgressIfNeeded())) return;
    if (!isCollectionOperationContextCurrent(context) || state.autoEpisodeSyncing) return;
    if (state.autoEpisodeSyncLastKey === syncKey) return;
    if (state.autoWatchAuthBlocked) return;
    const failure = getAutoWatchFailureRecord(syncKey);
    if (failure && failure.circuitOpen) return;
    const now = Date.now();
    if (state.autoWatchRateLimitRetryAt && now < state.autoWatchRateLimitRetryAt) return;
    if (failure && failure.retryAt && now < failure.retryAt) return;

    state.autoEpisodeSyncing = true;
    state.autoEpisodeSyncLastKey = syncKey;
    try {
      if (!(await patchEpisodes([Number(currentEpisode.id)], 2, "", false, context))) return;
      applySingleEpisodeProgress(Number(currentEpisode.id), 2);
      await clearCurrentCollectionSegmentProgress();
      if (!isCollectionOperationContextCurrent(context)) return;
      clearAutoWatchFailureRecord(syncKey);
      state.busy = false;
      state.message = `已自动标记第 ${formatEpisodeSort(getEpisodeDisplayNo(currentEpisode))} 集看过。`;
      state.error = "";
      render();
      window.setTimeout(() => {
        if (isCollectionOperationContextCurrent(context)) loadSubjectBundle().catch(showError);
      }, 900);
    } catch (error) {
      if (!isCollectionOperationContextCurrent(context)) return;
      state.autoEpisodeSyncLastKey = "";
      handleAutoWatchSyncFailure(error, syncKey);
    } finally {
      if (isCollectionOperationContextCurrent(context)) state.autoEpisodeSyncing = false;
    }
  }

  function getAutoWatchProgressSample(video, longVideoGuess) {
    const usesInferredEpisode = Boolean(longVideoGuess && longVideoGuess.active);
    const duration = usesInferredEpisode ? Number(longVideoGuess.episodeDuration) : Number(video && video.duration);
    const elapsed = usesInferredEpisode ? Number(longVideoGuess.episodeElapsed) : Number(video && video.currentTime);
    if (!Number.isFinite(duration) || duration <= 0 || !Number.isFinite(elapsed) || elapsed <= 0) return null;
    return {
      duration,
      elapsed,
      watchedPercent: Math.max(0, Math.min(100, Math.floor((elapsed / duration) * 100))),
      usesInferredEpisode,
    };
  }

  function getAutoWatchFailureRecord(syncKey) {
    const failures = state.autoWatchFailures;
    if (!failures || typeof failures !== "object") return null;
    return failures[syncKey] || null;
  }

  function writeAutoWatchFailureRecord(syncKey, record) {
    if (!state.autoWatchFailures || typeof state.autoWatchFailures !== "object") state.autoWatchFailures = {};
    if (record) state.autoWatchFailures[syncKey] = record;
    else delete state.autoWatchFailures[syncKey];
    const keys = Object.keys(state.autoWatchFailures);
    if (keys.length > AUTO_WATCH_FAILURE_RECORD_MAX_KEYS) {
      keys.slice(0, keys.length - AUTO_WATCH_FAILURE_RECORD_MAX_KEYS).forEach((key) => {
        delete state.autoWatchFailures[key];
      });
    }
  }

  function clearAutoWatchFailureRecord(syncKey) {
    if (getAutoWatchFailureRecord(syncKey)) writeAutoWatchFailureRecord(syncKey, null);
    state.autoWatchAuthBlocked = false;
  }

  function handleAutoWatchSyncFailure(error, syncKey) {
    const status = Number(error && error.status);
    if (status === 401 || status === 403) {
      state.autoWatchAuthBlocked = true;
      showAutoWatchSyncNotice(`自动标记已暂停：Bangumi 拒绝了访问凭证（${status}）；更新 Access Token 后自动恢复。`);
      return;
    }
    if (status === 429) {
      const retryAfterSeconds = Number(error && error.retryAfterSeconds);
      const cooldownSeconds = Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0
        ? Math.max(1, Math.min(Math.ceil(retryAfterSeconds), AUTO_WATCH_RATE_LIMIT_MAX_SECONDS))
        : AUTO_WATCH_RATE_LIMIT_DEFAULT_SECONDS;
      state.autoWatchRateLimitRetryAt = Date.now() + cooldownSeconds * 1000;
      showAutoWatchSyncNotice(`自动标记已暂停：Bangumi 请求过于频繁（429），约 ${cooldownSeconds} 秒后自动恢复。`);
      return;
    }
    const previous = getAutoWatchFailureRecord(syncKey) || {};
    const count = (Number(previous.count) || 0) + 1;
    if (!isRetryableApiError(error)) {
      writeAutoWatchFailureRecord(syncKey, { count, retryAt: 0, circuitOpen: true });
      showAutoWatchSyncNotice(`自动标记失败：${error && error.message ? error.message : error}。已暂停当前集数的自动标记，切换视频或刷新页面后重试。`);
      return;
    }
    if (count >= AUTO_WATCH_MAX_FAILURE_ROUNDS) {
      writeAutoWatchFailureRecord(syncKey, { count, retryAt: 0, circuitOpen: true });
      showAutoWatchSyncNotice(`自动标记连续 ${count} 轮失败，已熔断当前集数的自动标记；切换集数、视频或页面后可恢复。`);
      return;
    }
    const cooldownMs = AUTO_WATCH_FAILURE_COOLDOWN_BASE_MS * Math.pow(2, count - 1);
    writeAutoWatchFailureRecord(syncKey, { count, retryAt: Date.now() + cooldownMs, circuitOpen: false });
    showAutoWatchSyncNotice(`自动标记失败：${error && error.message ? error.message : error}；约 ${Math.round(cooldownMs / 1000)} 秒后自动重试。`);
  }

  function showAutoWatchSyncNotice(message) {
    if (state.error === message) return;
    state.busy = false;
    state.error = message;
    render();
  }

  function getActiveVideoElement() {
    return Array.from(document.querySelectorAll("video"))
      .filter((video) => {
        const rect = video.getBoundingClientRect();
        return video.readyState > 0 && rect.width > 120 && rect.height > 80;
      })
      .sort((a, b) => (b.clientWidth * b.clientHeight) - (a.clientWidth * a.clientHeight))[0] || null;
  }

  function bindOpedSkipButtonEvents() {
    if (window.__biligumiOpedSkipEventsBound) return;
    window.__biligumiOpedSkipEventsBound = true;
    let refreshTimer = 0;
    const scheduleRefresh = () => {
      if (refreshTimer) return;
      refreshTimer = window.setTimeout(() => {
        refreshTimer = 0;
        refreshOpedSkipButton();
      }, 250);
    };
    const observer = new MutationObserver(scheduleRefresh);
    observer.observe(document.documentElement, { childList: true, subtree: true });
    ["loadedmetadata", "durationchange", "playing"].forEach((eventName) => {
      document.addEventListener(eventName, scheduleRefresh, true);
    });
    document.addEventListener("keydown", handleOpedSkipHotkey, true);
    window.setInterval(refreshOpedSkipButton, 2000);
    refreshOpedSkipButton();
  }

  function refreshOpedSkipButton() {
    const placement = shouldShowOpedSkipButton() ? findOpedSkipButtonPlacement() : null;
    const host = placement && placement.host;
    const existingButtons = Array.from(document.querySelectorAll(`.${OPED_SKIP_BUTTON_CLASS}`));
    if (!host) {
      existingButtons.forEach((button) => button.remove());
      return;
    }

    existingButtons.forEach((button) => {
      if (!host.contains(button)) button.remove();
    });

    let button = host.querySelector(`.${OPED_SKIP_BUTTON_CLASS}`);
    const config = getOpedSkipConfig();
    if (!button) {
      button = document.createElement("span");
      button.className = OPED_SKIP_BUTTON_CLASS;
      const label = document.createElement("span");
      label.className = "biligumi-oped-skip-btn-label";
      label.setAttribute("role", "button");
      label.tabIndex = 0;
      label.textContent = "跳OP/ED";
      button.appendChild(label);
      button.addEventListener("mousedown", handleOpedSkipButtonMouseDown, true);
      button.addEventListener("click", handleOpedSkipButtonClick, true);
      label.addEventListener("keydown", handleOpedSkipButtonKeydown, true);
    }
    if (placement.after && placement.after.parentElement === host && button.previousElementSibling !== placement.after) {
      placement.after.insertAdjacentElement("afterend", button);
    } else if (!button.parentElement) {
      host.appendChild(button);
    }
    button.title = `向后跳过 ${config.seconds} 秒`;
    const disabled = !getActiveVideoElement();
    button.setAttribute("aria-disabled", disabled ? "true" : "false");
    const label = button.querySelector(".biligumi-oped-skip-btn-label");
    if (label) label.setAttribute("aria-disabled", disabled ? "true" : "false");
    alignOpedSkipButtonToTime(button, placement.after);
  }

  function alignOpedSkipButtonToTime(button, timeNode) {
    if (!button || !timeNode) return;
    const timeStyle = window.getComputedStyle(timeNode);
    button.style.fontFamily = timeStyle.fontFamily;
    button.style.fontSize = timeStyle.fontSize;
    button.style.fontWeight = timeStyle.fontWeight;
    button.style.lineHeight = timeStyle.lineHeight;
    button.style.height = `${Math.max(1, timeNode.getBoundingClientRect().height)}px`;
    button.style.transform = "";

    const timeRect = timeNode.getBoundingClientRect();
    const buttonRect = button.getBoundingClientRect();
    if (!timeRect.height || !buttonRect.height) return;
    const offset = (timeRect.top + timeRect.height / 2) - (buttonRect.top + buttonRect.height / 2);
    button.style.transform = `translateY(${offset.toFixed(2)}px)`;
  }













  function bindDanmakuEnhancementEvents() {
    if (window.__biligumiDanmakuEnhancementEventsBound) return;
    window.__biligumiDanmakuEnhancementEventsBound = true;
    let refreshTimer = 0;
    const scheduleRefresh = () => {
      if (refreshTimer) return;
      refreshTimer = window.setTimeout(() => {
        refreshTimer = 0;
        refreshDanmakuFavoriteButtons();
        refreshOfficialDanmakuActionButtons();
      }, 250);
    };
    const observer = new MutationObserver(scheduleRefresh);
    observer.observe(document.documentElement, { childList: true, subtree: true });
    document.addEventListener("pointerover", handleDanmakuPointerOver, true);
    document.addEventListener("pointermove", handleDanmakuPointerMove, true);
    document.addEventListener("pointerout", handleDanmakuPointerOut, true);
    document.addEventListener("keydown", handleDanmakuEnhancementKeydown, true);
    document.addEventListener("pointerdown", handleDanmakuEnhancementPointerDown, true);
    document.addEventListener("click", handleDanmakuEnhancementClick, true);
    window.addEventListener("scroll", () => hideDanmakuHoverBarSoon(), true);
    window.addEventListener("resize", () => hideDanmakuHoverBar(), true);
    window.setInterval(refreshDanmakuFavoriteButtons, 2000);
    refreshDanmakuFavoriteButtons();
  }

  function refreshDanmakuFavoriteButtons() {
    const roots = Array.from(document.querySelectorAll(".bpx-player-dm-root"));
    const activeRoots = new Set();
    roots.forEach((root) => {
      const hint = root.querySelector(".bpx-player-dm-hint");
      if (!hint || !isVisible(root) || !isVisible(hint)) return;
      activeRoots.add(root);
      let button = root.querySelector(`.${DANMAKU_FAVORITE_BUTTON_CLASS}`);
      if (!button) {
        button = document.createElement("button");
        button.type = "button";
        button.className = DANMAKU_FAVORITE_BUTTON_CLASS;
        button.dataset.action = "open-danmaku-favorites";
        button.textContent = "收藏";
      }
      button.title = `打开弹幕收藏（${state.danmakuFavorites.length}）`;
      if (button.nextElementSibling !== hint) {
        hint.insertAdjacentElement("beforebegin", button);
      }
    });

    Array.from(document.querySelectorAll(`.${DANMAKU_FAVORITE_BUTTON_CLASS}`)).forEach((button) => {
      const root = button.closest(".bpx-player-dm-root");
      if (!root || !activeRoots.has(root)) button.remove();
    });
  }

  function handleDanmakuPointerOver(event) {
    const node = getDanmakuCommentNode(event.target);
    if (!node) return;
    const text = normalizeDanmakuText(node.textContent);
    if (!text) return;
    showDanmakuHoverBar(node, text);
  }

  function handleDanmakuPointerMove(event) {
    if (isDanmakuActionSurface(event.target)) return;
    const directNode = getDanmakuCommentNode(event.target);
    if (directNode) {
      const text = normalizeDanmakuText(directNode.textContent);
      if (text) showDanmakuHoverBar(directNode, text);
      return;
    }
    if (currentDanmakuHoverText && findOfficialDanmakuActionBar()) return;
    const node = findDanmakuCommentNodeAtPoint(event.clientX, event.clientY);
    if (node) {
      const text = normalizeDanmakuText(node.textContent);
      if (text) showDanmakuHoverBar(node, text);
      return;
    }
    if (!isPointInsideDanmakuArea(event.clientX, event.clientY)) hideDanmakuHoverBarSoon();
  }

  function handleDanmakuPointerOut(event) {
    const node = getDanmakuCommentNode(event.target);
    if (!node) return;
    const related = event.relatedTarget;
    const hoverBar = getDanmakuHoverBar(false);
    if (node.contains(related) || (hoverBar && hoverBar.contains(related))) return;
    hideDanmakuHoverBarSoon();
  }

  function handleDanmakuEnhancementKeydown(event) {
    if (event.key !== "Escape") return;
    if (document.getElementById(DANMAKU_FAVORITES_OVERLAY_ID)) {
      event.preventDefault();
      event.stopPropagation();
      closeDanmakuFavoritesDialog();
      return;
    }
    hideDanmakuHoverBar();
  }

  function handleDanmakuEnhancementPointerDown(event) {
    if (!event.isTrusted || event.button !== 0 || event.isPrimary === false) return;
    const target = event.target && event.target.closest ? event.target.closest(`.${DANMAKU_OFFICIAL_ACTION_CLASS}[data-action]`) : null;
    if (!target) return;
    // Keep the player from taking focus or dismissing its tip. A press alone
    // (including a cancelled drag) must never send or favorite anything.
    event.preventDefault();
    event.stopPropagation();
  }

  function handleDanmakuEnhancementClick(event) {
    if (!event.isTrusted || event.button !== 0) return;
    const target = event.target && event.target.closest ? event.target.closest("[data-action]") : null;
    if (target) void runDanmakuEnhancementAction(event, target);
  }

  async function runDanmakuEnhancementAction(event, target) {
    const action = target.dataset.action;
    if (!action || (!action.startsWith("danmaku-") && action !== "open-danmaku-favorites")) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.stopImmediatePropagation) event.stopImmediatePropagation();

    try {
      if (action === "open-danmaku-favorites") {
        openDanmakuFavoritesDialog();
      } else if (action === "danmaku-repeat") {
        if (!beginDanmakuRepeatAction()) return;
        let shouldKeepCooldown = false;
        try {
          const route = routeRefreshSeq;
          const text = await getDanmakuActionText(target, action);
          if (route !== routeRefreshSeq) return;
          shouldKeepCooldown = true;
          await sendBilibiliDanmaku(text, { restoreOnBlocked: true });
        } finally {
          finishDanmakuRepeatAction(shouldKeepCooldown);
        }
      } else if (action === "danmaku-favorite") {
        const text = await getDanmakuActionText(target, action);
        await addDanmakuFavorite(text);
      } else if (action === "danmaku-send-favorite") {
        const text = await getDanmakuActionText(target, action);
        await sendBilibiliDanmaku(text, { restoreOnBlocked: true });
      } else if (action === "danmaku-fill-favorite") {
        const text = await getDanmakuActionText(target, action);
        setBilibiliDanmakuInputText(text);
        showDanmakuToast("已填入弹幕输入框。");
      } else if (action === "danmaku-delete-favorite") {
        await deleteDanmakuFavorite(target.dataset.favoriteId);
      } else if (action === "danmaku-add-current") {
        await addCurrentDanmakuInputToFavorites();
      } else if (action === "danmaku-close-favorites") {
        closeDanmakuFavoritesDialog();
      }
    } catch (error) {
      showDanmakuToast(error && error.message ? error.message : String(error));
    }
  }

  function getDanmakuCommentNode(target) {
    const node = target && target.closest ? target.closest(".bili-danmaku-x-dm[role='comment'], .bili-danmaku-x-dm") : null;
    if (!node || !isVisible(node) || node.closest(`.${DANMAKU_HOVER_BAR_CLASS}, .${DANMAKU_OFFICIAL_ACTION_CLASS}`)) return null;
    return node;
  }

  function findDanmakuCommentNodeAtPoint(x, y) {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
    const nodes = Array.from(document.querySelectorAll(".bili-danmaku-x-dm[role='comment'], .bili-danmaku-x-dm"))
      .filter((node) => {
        if (!isVisible(node) || !normalizeDanmakuText(node.textContent)) return false;
        const rect = node.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0
          && x >= rect.left && x <= rect.right
          && y >= rect.top && y <= rect.bottom;
      });
    return nodes.sort((a, b) => {
      const aRect = a.getBoundingClientRect();
      const bRect = b.getBoundingClientRect();
      return (aRect.width * aRect.height) - (bRect.width * bRect.height);
    })[0] || null;
  }

  function isPointInsideDanmakuArea(x, y) {
    return Array.from(document.querySelectorAll(".bpx-player-video-area, .bpx-player-row-dm-wrap, .bpx-player-dm-mask-wrap"))
      .filter(isVisible)
      .some((node) => {
        const rect = node.getBoundingClientRect();
        return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
      });
  }

  function showDanmakuHoverBar(anchor, text) {
    currentDanmakuHoverAnchor = anchor || null;
    currentDanmakuHoverText = normalizeDanmakuText(text);
    window.clearTimeout(danmakuHoverHideTimer);
    removeLegacyDanmakuHoverBar();
    [0, 80, 180, 360].forEach((delay) => {
      window.setTimeout(() => refreshOfficialDanmakuActionButtons(), delay);
    });
  }

  function refreshOfficialDanmakuActionButtons() {
    const text = normalizeDanmakuText(currentDanmakuHoverText);
    if (!text) {
      removeOfficialDanmakuActionButtons();
      return false;
    }
    const bar = findOfficialDanmakuActionBar();
    if (!bar) {
      removeOfficialDanmakuActionButtons();
      return false;
    }
    const host = getOfficialDanmakuActionHost(bar);
    if (!host) return false;
    if (!isOfficialDanmakuActionBarNearAnchor(bar, currentDanmakuHoverAnchor)) {
      return Boolean(host.querySelector(`.${DANMAKU_OFFICIAL_ACTION_CLASS}`));
    }
    removeLegacyDanmakuHoverBar();
    removeOfficialDanmakuActionButtons(host);
    host.dataset.biligumiDanmakuText = text;
    upsertOfficialDanmakuActionButton(host, "danmaku-repeat", "+1", "用当前弹幕设置发送同样内容", text);
    upsertOfficialDanmakuActionButton(host, "danmaku-favorite", "★", "收藏这条弹幕", text);
    return true;
  }

  function upsertOfficialDanmakuActionButton(host, action, label, title, text) {
    let button = host.querySelector(`.${DANMAKU_OFFICIAL_ACTION_CLASS}[data-action="${action}"]`);
    if (!button) {
      button = document.createElement("button");
      button.type = "button";
      button.className = DANMAKU_OFFICIAL_ACTION_CLASS;
      button.dataset.action = action;
      host.appendChild(button);
    }
    button.type = "button";
    button.className = DANMAKU_OFFICIAL_ACTION_CLASS;
    button.dataset.action = action;
    button.dataset.danmakuText = text;
    button.textContent = label;
    button.title = title;
    button.setAttribute("aria-label", title);
  }

  function findOfficialDanmakuActionBar() {
    const officialTip = Array.from(document.querySelectorAll(".bpx-player-dm-tip.bpx-player-showB, .bpx-player-dm-tip"))
      .find((node) => isVisible(node) && node.querySelector(".bpx-player-dm-tip-copy, .bpx-player-dm-tip-back"));
    if (officialTip) return officialTip;
    const selectors = [
      ".bpx-player-dm-tip.bpx-player-showB",
      ".bpx-player-dm-tip",
      "[class*='danmaku'][class*='menu']",
      "[class*='danmaku'][class*='bar']",
      "[class*='danmaku'][class*='tip']",
      "[class*='danmaku'][class*='panel']",
      "[class*='dm'][class*='menu']",
      "[class*='dm'][class*='bar']",
      "[class*='dm'][class*='tip']",
      "[class*='bpx'][class*='menu']",
      "[class*='bpx'][class*='tip']",
      "[class*='bpx'][class*='popup']",
      "[class*='tooltip']",
      "[class*='popover']",
      "[class*='contextmenu']",
      "[role='tooltip']",
    ];
    const nodes = new Set();
    selectors.forEach((selector) => {
      document.querySelectorAll(selector).forEach((node) => nodes.add(node));
    });
    const actionPattern = /复制|举报|copy|report/i;
    return Array.from(nodes)
      .filter((node) => {
        if (!isVisible(node) || node.closest(`#${DANMAKU_FAVORITES_OVERLAY_ID}, .${DANMAKU_HOVER_BAR_CLASS}`)) return false;
        const rect = node.getBoundingClientRect();
        if (rect.width < 24 || rect.height < 12 || rect.width > 720 || rect.height > 160) return false;
        if (!isNodeNearPlayerArea(node)) return false;
        return actionPattern.test(getOfficialDanmakuActionSearchText(node));
      })
      .sort((a, b) => {
        const aRect = a.getBoundingClientRect();
        const bRect = b.getBoundingClientRect();
        return (aRect.width * aRect.height) - (bRect.width * bRect.height);
      })[0] || null;
  }

  function getOfficialDanmakuActionHost(bar) {
    const host = bar && bar.closest ? bar.closest(".bpx-player-dm-tip") || bar : bar;
    if (!host || !host.appendChild) return null;
    return host;
  }

  function isDanmakuActionSurface(target) {
    if (!target || !target.closest) return false;
    return Boolean(target.closest(`.${DANMAKU_OFFICIAL_ACTION_CLASS}, .bpx-player-dm-tip`));
  }

  function isOfficialDanmakuActionBarNearAnchor(bar, anchor) {
    if (!bar || !anchor || !anchor.isConnected || !isVisible(anchor)) return true;
    const barRect = bar.getBoundingClientRect();
    const anchorRect = anchor.getBoundingClientRect();
    if (!barRect.width || !barRect.height || !anchorRect.width || !anchorRect.height) return true;
    const horizontalOverlap = barRect.right >= anchorRect.left - 16 && barRect.left <= anchorRect.right + 16;
    const verticalGap = Math.min(
      Math.abs(barRect.top - anchorRect.bottom),
      Math.abs(anchorRect.top - barRect.bottom),
      Math.abs((barRect.top + barRect.height / 2) - (anchorRect.top + anchorRect.height / 2))
    );
    return horizontalOverlap && verticalGap <= 56;
  }

  function getOfficialDanmakuActionSearchText(node) {
    const parts = [
      node.innerText || node.textContent || "",
      String(node.className || ""),
      node.getAttribute && node.getAttribute("title") || "",
      node.getAttribute && node.getAttribute("aria-label") || "",
    ];
    if (node.querySelectorAll) {
      node.querySelectorAll("[title], [aria-label]").forEach((item) => {
        parts.push(item.getAttribute("title") || "", item.getAttribute("aria-label") || "");
      });
      node.querySelectorAll("[class]").forEach((item) => {
        parts.push(String(item.className || ""));
      });
    }
    return parts.join(" ").slice(0, 1200);
  }

  function isNodeNearPlayerArea(node) {
    const player = Array.from(document.querySelectorAll(".bpx-player-video-area, .bpx-player-container, .bpx-player-primary-area"))
      .filter(isVisible)
      .sort((a, b) => {
        const aRect = a.getBoundingClientRect();
        const bRect = b.getBoundingClientRect();
        return (bRect.width * bRect.height) - (aRect.width * aRect.height);
      })[0];
    if (!player) return true;
    const rect = node.getBoundingClientRect();
    const playerRect = player.getBoundingClientRect();
    const expand = 56;
    return rect.right >= playerRect.left - expand
      && rect.left <= playerRect.right + expand
      && rect.bottom >= playerRect.top - expand
      && rect.top <= playerRect.bottom + expand;
  }

  function removeOfficialDanmakuActionButtons(exceptHost) {
    document.querySelectorAll(`.${DANMAKU_OFFICIAL_ACTION_CLASS}`).forEach((button) => {
      if (exceptHost && exceptHost.contains(button)) return;
      button.remove();
    });
    document.querySelectorAll(".bpx-player-dm-tip[data-biligumi-danmaku-text]").forEach((host) => {
      if (exceptHost && host === exceptHost) return;
      delete host.dataset.biligumiDanmakuText;
    });
  }

  function removeLegacyDanmakuHoverBar() {
    const hoverBar = getDanmakuHoverBar(false);
    if (hoverBar) hoverBar.remove();
  }

  function getDanmakuHoverBar(create) {
    let hoverBar = document.querySelector(`.${DANMAKU_HOVER_BAR_CLASS}`);
    const host = getDanmakuOverlayHost();
    if (hoverBar && create && hoverBar.parentElement !== host) host.appendChild(hoverBar);
    if (!hoverBar && create) {
      hoverBar = document.createElement("div");
      hoverBar.className = DANMAKU_HOVER_BAR_CLASS;
      hoverBar.hidden = true;
      hoverBar.addEventListener("pointerenter", () => {
        window.clearTimeout(Number(hoverBar.dataset.hideTimer) || 0);
      });
      hoverBar.addEventListener("pointerleave", () => hideDanmakuHoverBarSoon());
      host.appendChild(hoverBar);
    }
    return hoverBar;
  }

  function positionDanmakuHoverBar(hoverBar, anchor) {
    const rect = anchor.getBoundingClientRect();
    const width = Math.max(88, hoverBar.offsetWidth || 88);
    const height = Math.max(34, hoverBar.offsetHeight || 34);
    const left = Math.max(8, Math.min(window.innerWidth - width - 8, rect.left + rect.width / 2 - width / 2));
    const topCandidate = rect.bottom + 6;
    const top = topCandidate + height + 8 <= window.innerHeight ? topCandidate : Math.max(8, rect.top - height - 6);
    hoverBar.style.left = `${Math.round(left)}px`;
    hoverBar.style.top = `${Math.round(top)}px`;
  }

  function hideDanmakuHoverBarSoon() {
    window.clearTimeout(danmakuHoverHideTimer);
    danmakuHoverHideTimer = window.setTimeout(hideDanmakuHoverBar, 160);
    const hoverBar = getDanmakuHoverBar(false);
    if (!hoverBar) return;
    window.clearTimeout(Number(hoverBar.dataset.hideTimer) || 0);
    hoverBar.dataset.hideTimer = String(window.setTimeout(hideDanmakuHoverBar, 160));
  }

  function hideDanmakuHoverBar() {
    window.clearTimeout(danmakuHoverHideTimer);
    danmakuHoverHideTimer = 0;
    currentDanmakuHoverText = "";
    currentDanmakuHoverAnchor = null;
    removeOfficialDanmakuActionButtons();
    const hoverBar = getDanmakuHoverBar(false);
    if (!hoverBar) return;
    window.clearTimeout(Number(hoverBar.dataset.hideTimer) || 0);
    hoverBar.remove();
  }

  function beginDanmakuRepeatAction() {
    const now = Date.now();
    if (danmakuRepeatBusy || now - lastDanmakuRepeatActionAt < DANMAKU_REPEAT_COOLDOWN_MS) {
      showDanmakuToast("操作太快，等一下再试。");
      return false;
    }
    window.clearTimeout(danmakuRepeatUnlockTimer);
    danmakuRepeatBusy = true;
    return true;
  }

  function finishDanmakuRepeatAction(keepCooldown) {
    window.clearTimeout(danmakuRepeatUnlockTimer);
    if (!keepCooldown) {
      danmakuRepeatBusy = false;
      return;
    }
    lastDanmakuRepeatActionAt = Date.now();
    danmakuRepeatUnlockTimer = window.setTimeout(() => {
      danmakuRepeatBusy = false;
      danmakuRepeatUnlockTimer = 0;
    }, DANMAKU_REPEAT_COOLDOWN_MS);
  }

  async function sendBilibiliDanmaku(text, options = {}) {
    const value = normalizeDanmakuText(text);
    if (!value) throw new Error("弹幕内容为空。");
    const input = findBilibiliDanmakuInput();
    if (!input) throw new Error("没有找到 B 站弹幕输入框。");
    const previousValue = getBilibiliDanmakuInputText(input);
    const sendButton = findVisibleElement([
      ".bpx-player-dm-btn-send",
      ".bpx-player-dm-root [class*='btn-send']",
      ".bpx-player-sending-area [class*='send']",
    ]);
    if (!sendButton) throw new Error("没有找到 B 站弹幕发送按钮。");
    if (isBilibiliDanmakuSendDisabled(sendButton)) throw new Error("B 站弹幕发送冷却中，等一下再试。");
    const route = routeRefreshSeq;
    let edited = false;
    const onEdit = (event) => { if (event.isTrusted) edited = true; };
    input.addEventListener("input", onEdit);
    try {
      setBilibiliDanmakuInputText(value, { focus: false, input });
      sendButton.click();
      if (!options.restoreOnBlocked) return;
      await wait(320);
      if (edited || route !== routeRefreshSeq || findBilibiliDanmakuInput() !== input) return;
      const current = getBilibiliDanmakuInputText(input);
      if (current !== "" && current !== value) return;
      if (current !== previousValue) {
        setBilibiliDanmakuInputText(previousValue, { allowEmpty: true, preserveDraft: true, focus: false, input });
      }
      if (current === value) throw new Error("B 站弹幕发送冷却中，等一下再试。");
    } finally {
      input.removeEventListener("input", onEdit);
    }
  }

  function setBilibiliDanmakuInputText(text, options = {}) {
    const value = options.preserveDraft ? String(text ?? "") : normalizeDanmakuText(text);
    if (!value && !options.allowEmpty) throw new Error("弹幕内容为空。");
    const input = options.input || findBilibiliDanmakuInput();
    if (!input) throw new Error("没有找到 B 站弹幕输入框。");
    setNativeInputValue(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    input.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
    if (options.focus !== false && typeof input.focus === "function") input.focus();
    return input;
  }

  function findBilibiliDanmakuInput() {
    return findVisibleElement([
      ".bpx-player-dm-input",
      ".bpx-player-dm-root input",
      ".bpx-player-sending-area input",
      ".bpx-player-sending-area textarea",
    ]);
  }

  function getBilibiliDanmakuInputText(input) {
    if (!input) return "";
    if ("value" in input) return String(input.value || "");
    return String(input.textContent || "");
  }

  function isBilibiliDanmakuSendDisabled(button) {
    if (!button) return true;
    const className = String(button.className || "");
    return Boolean(button.disabled || button.getAttribute("aria-disabled") === "true" || /\bdisabled\b/.test(className));
  }

  function setNativeInputValue(input, value) {
    const proto = input.tagName === "TEXTAREA" ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
    const descriptor = Object.getOwnPropertyDescriptor(proto, "value");
    if (descriptor && descriptor.set) {
      descriptor.set.call(input, value);
    } else {
      input.value = value;
    }
  }

  function findVisibleElement(selectors) {
    for (const selector of selectors) {
      const node = Array.from(document.querySelectorAll(selector)).find((item) => isVisible(item));
      if (node) return node;
    }
    return null;
  }

  function openDanmakuFavoritesDialog() {
    state.danmakuFavorites = normalizeDanmakuFavorites(readJsonValue(STORAGE.danmakuFavorites, []));
    closeDanmakuFavoritesDialog();
    const overlay = document.createElement("div");
    overlay.id = DANMAKU_FAVORITES_OVERLAY_ID;
    overlay.innerHTML = `
      <div class="biligumi-danmaku-favorites-dialog" role="dialog" aria-modal="true" aria-label="弹幕收藏">
        <div class="biligumi-danmaku-favorites-head">
          <div class="biligumi-danmaku-favorites-title">弹幕收藏</div>
          <button type="button" data-action="danmaku-add-current">收藏当前输入</button>
          <button type="button" data-action="danmaku-close-favorites" title="关闭">关闭</button>
        </div>
        <div class="biligumi-danmaku-favorites-tools">
          <input type="search" data-role="danmaku-favorites-search" placeholder="搜索收藏弹幕" autocomplete="off">
        </div>
        <div class="biligumi-danmaku-favorites-list" data-role="danmaku-favorites-list"></div>
      </div>
    `;
    overlay.addEventListener("click", (event) => {
      if (event.target === overlay) closeDanmakuFavoritesDialog();
    });
    const search = overlay.querySelector("[data-role='danmaku-favorites-search']");
    if (search) search.addEventListener("input", () => renderDanmakuFavoritesList());
    getDanmakuOverlayHost().appendChild(overlay);
    renderDanmakuFavoritesList();
    if (search) search.focus();
  }

  function closeDanmakuFavoritesDialog() {
    const overlay = document.getElementById(DANMAKU_FAVORITES_OVERLAY_ID);
    if (overlay) overlay.remove();
  }

  function renderDanmakuFavoritesList() {
    const overlay = document.getElementById(DANMAKU_FAVORITES_OVERLAY_ID);
    if (!overlay) return;
    const list = overlay.querySelector("[data-role='danmaku-favorites-list']");
    if (!list) return;
    const searchInput = overlay.querySelector("[data-role='danmaku-favorites-search']");
    const search = normalizeDanmakuText(searchInput && searchInput.value);
    const items = state.danmakuFavorites.filter((item) => !search || item.text.includes(search));
    if (!items.length) {
      list.innerHTML = `<div class="biligumi-danmaku-favorites-empty">${state.danmakuFavorites.length ? "没有匹配的收藏弹幕。" : "还没有收藏弹幕。"}</div>`;
      refreshDanmakuFavoriteButtons();
      return;
    }
    list.innerHTML = items.map((item) => `
      <div class="biligumi-danmaku-favorite-row" data-favorite-id="${escapeHtml(item.id)}">
        <div class="biligumi-danmaku-favorite-text" title="${escapeHtml(item.text)}">${escapeHtml(item.text)}</div>
        <div class="biligumi-danmaku-favorite-actions">
          <button type="button" data-action="danmaku-send-favorite" data-favorite-id="${escapeHtml(item.id)}">发送</button>
          <button type="button" data-action="danmaku-fill-favorite" data-favorite-id="${escapeHtml(item.id)}">填入</button>
          <button type="button" data-action="danmaku-delete-favorite" data-favorite-id="${escapeHtml(item.id)}">删除</button>
        </div>
      </div>
    `).join("");
    refreshDanmakuFavoriteButtons();
  }

  function addCurrentDanmakuInputToFavorites() {
    const input = findVisibleElement([".bpx-player-dm-input", ".bpx-player-dm-root input", ".bpx-player-sending-area input", ".bpx-player-sending-area textarea"]);
    const text = normalizeDanmakuText(input && (input.value || input.textContent));
    if (!text) throw new Error("当前弹幕输入框为空。");
    return addDanmakuFavorite(text);
  }

  async function updateStoredDanmakuFavorites(update) {
    return withBindingsLock(async () => {
      const items = normalizeDanmakuFavorites(await readJsonValueFresh(STORAGE.danmakuFavorites, []));
      const next = update(items);
      if (next) await writeJsonValueAsync(STORAGE.danmakuFavorites, next);
      state.danmakuFavorites = next || items;
      renderDanmakuFavoritesList();
      return Boolean(next);
    });
  }

  async function addDanmakuFavorite(text) {
    const value = normalizeStoredDanmakuFavoriteText(text);
    if (!value) throw new Error("弹幕内容为空。");
    const title = state.rawTitle || document.title || "";
    const url = location.href;
    const createdAt = Date.now();
    // A stale delete must not match a newer item, even within one clock tick.
    const id = `${createdAt}-${crypto.getRandomValues(new Uint32Array(2)).join("-")}`;
    const entry = { id, text: value, title, url, createdAt };
    await updateStoredDanmakuFavorites((items) =>
      [entry, ...items.filter((item) => item.text !== value)].slice(0, 300));
    showDanmakuToast("已收藏弹幕。");
  }

  async function deleteDanmakuFavorite(id) {
    const deleted = await updateStoredDanmakuFavorites((items) => {
      const next = items.filter((item) => item.id !== String(id || ""));
      return next.length === items.length ? null : next;
    });
    if (deleted) showDanmakuToast("已删除收藏。");
  }

  function getDanmakuActionRowText(target) {
    const id = target && target.dataset ? target.dataset.favoriteId : "";
    const item = state.danmakuFavorites.find((entry) => entry.id === id);
    return item ? item.text : "";
  }

  async function getDanmakuActionText(target, action) {
    if (target && target.classList && target.classList.contains(DANMAKU_OFFICIAL_ACTION_CLASS)) {
      const text = cleanOfficialDanmakuActionText(await getOfficialCopiedDanmakuText(target));
      if (!text) throw new Error("无法确认当前弹幕，请重新悬停后再试。");
      return text;
    }
    if (action === "danmaku-repeat" || action === "danmaku-favorite") {
      return normalizeDanmakuText(target && target.dataset ? target.dataset.danmakuText : "");
    }
    return normalizeDanmakuText(target && target.dataset && target.dataset.danmakuText || getDanmakuActionRowText(target));
  }

  async function getOfficialCopiedDanmakuText(target) {
    const host = target && target.closest ? target.closest(".bpx-player-dm-tip") : null;
    const copyButton = host && host.querySelector ? host.querySelector(".bpx-player-dm-tip-copy") : null;
    if (!copyButton || typeof copyButton.click !== "function") return "";
    let copiedByEvent = "";
    const captureCopy = (event) => {
      const clipboardText = event && event.clipboardData && event.clipboardData.getData
        ? event.clipboardData.getData("text/plain")
        : "";
      copiedByEvent = normalizeDanmakuText(clipboardText || String(document.getSelection && document.getSelection() || ""));
      if (event && event.preventDefault) event.preventDefault();
      if (event && event.stopPropagation) event.stopPropagation();
      if (event && event.stopImmediatePropagation) event.stopImmediatePropagation();
    };
    document.addEventListener("copy", captureCopy, true);
    try {
      suppressOfficialDanmakuCopyTooltip(host);
      copyButton.click();
      hideOfficialDanmakuCopyTooltip(host);
      await wait(60);
      hideOfficialDanmakuCopyTooltip(host);
    } finally {
      document.removeEventListener("copy", captureCopy, true);
    }
    if (copiedByEvent) return copiedByEvent;
    return "";
  }

  function suppressOfficialDanmakuCopyTooltip(host) {
    hideOfficialDanmakuCopyTooltip(host);
    const root = document.body || document.documentElement;
    if (!root || typeof MutationObserver !== "function") return;
    const observer = new MutationObserver(() => hideOfficialDanmakuCopyTooltip(host));
    observer.observe(root, { childList: true, subtree: true });
    window.setTimeout(() => {
      observer.disconnect();
      hideOfficialDanmakuCopyTooltip(host);
    }, 500);
  }

  function hideOfficialDanmakuCopyTooltip(host) {
    const roots = [];
    const playerRoot = host && host.closest
      ? host.closest(".bpx-player-container, .bpx-player-primary-area, #bilibili-player")
      : null;
    if (playerRoot) roots.push(playerRoot);
    if (document.body) roots.push(document.body);
    const seen = new Set();
    roots.forEach((root) => {
      if (!root || !root.querySelectorAll) return;
      root.querySelectorAll("[class*='tooltip'], [class*='toast'], [class*='tip'], [class*='pop'], [class*='notice']").forEach((node) => {
        if (!node || seen.has(node)) return;
        seen.add(node);
        if (node.closest(`.${DANMAKU_TOAST_CLASS}, #${DANMAKU_FAVORITES_OVERLAY_ID}`)) return;
        const text = normalizeDanmakuText(node.textContent || "");
        if (text === "已复制" || text === "复制成功" || text === "复制失败") node.remove();
      });
    });
  }

  function wait(ms) {
    return new Promise((resolve) => window.setTimeout(resolve, ms));
  }

  function cleanOfficialDanmakuActionText(value) {
    const text = normalizeDanmakuText(value);
    const hoverText = normalizeDanmakuText(currentDanmakuHoverText);
    if (hoverText && text !== hoverText && text.endsWith(hoverText)) return hoverText;
    return text.replace(/^(?:(?:\+1|★|收藏)\s+)+/, "").trim();
  }

  function normalizeDanmakuFavorites(value) {
    const list = Array.isArray(value) ? value : [];
    const seen = new Set();
    return list
      .map((item, index) => {
        const rawText = typeof item === "string" ? item : item && item.text;
        const text = normalizeStoredDanmakuFavoriteText(rawText);
        if (!text || seen.has(text)) return null;
        seen.add(text);
        const createdAt = Number(item && item.createdAt) || Date.now();
        return {
          id: String(item && item.id || `${createdAt}-${index}`),
          text,
          title: String(item && item.title || ""),
          url: String(item && item.url || ""),
          createdAt,
        };
      })
      .filter(Boolean)
      .slice(0, 300);
  }

  function normalizeDanmakuText(value) {
    return String(value == null ? "" : value).replace(/\s+/g, " ").trim();
  }

  function normalizeStoredDanmakuFavoriteText(value) {
    return normalizeDanmakuText(value).replace(/^(?:(?:\+1|★|收藏)\s+)+/, "").trim();
  }

  function getDanmakuOverlayHost() {
    return document.fullscreenElement || document.body || document.documentElement;
  }

  function showDanmakuToast(message) {
    const host = getDanmakuOverlayHost();
    let toast = host.querySelector(`.${DANMAKU_TOAST_CLASS}`);
    if (!toast) {
      toast = document.createElement("div");
      toast.className = DANMAKU_TOAST_CLASS;
      host.appendChild(toast);
    }
    toast.textContent = String(message || "");
    window.clearTimeout(Number(toast.dataset.hideTimer) || 0);
    toast.dataset.hideTimer = String(window.setTimeout(() => toast.remove(), 1800));
  }

  function handleOpedSkipButtonClick(event) {
    event.preventDefault();
    event.stopPropagation();
    if (event.stopImmediatePropagation) event.stopImmediatePropagation();
    if (event.currentTarget && event.currentTarget.getAttribute("aria-disabled") === "true") return;
    skipOpedForActiveVideo();
    releaseOpedSkipButtonFocus(event.currentTarget);
  }

  function handleOpedSkipButtonMouseDown(event) {
    event.preventDefault();
  }

  function releaseOpedSkipButtonFocus(button) {
    if (button && document.activeElement === button && typeof button.blur === "function") button.blur();
  }

  function handleOpedSkipButtonKeydown(event) {
    if (event.key !== "Enter" && event.key !== " ") return;
    handleOpedSkipButtonClick(event);
  }

  function handleOpedSkipHotkey(event) {
    if (event.repeat) return;
    if (isCapturingOpedSkipHotkey(event.target) || isEditableTarget(event.target)) return;
    const hotkey = getKeyboardEventHotkey(event);
    if (!hotkey || hotkey !== state.opedSkipHotkey || !shouldShowOpedSkipButton()) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.stopImmediatePropagation) event.stopImmediatePropagation();
    skipOpedForActiveVideo();
  }

  function skipOpedForActiveVideo() {
    const config = getOpedSkipConfig();
    if (!config.enabled) return;
    const video = getActiveVideoElement();
    if (!video) return;
    const currentTime = Number(video.currentTime) || 0;
    const duration = Number(video.duration);
    const target = Number.isFinite(duration) && duration > 0
      ? Math.min(duration, currentTime + config.seconds)
      : currentTime + config.seconds;
    try {
      video.currentTime = target;
      state.autoWatchLastVideoTime = target;
      state.message = `已跳过 ${config.seconds} 秒。`;
      state.error = "";
      render();
    } catch (error) {
      showError(error);
    }
  }

  function shouldShowOpedSkipButton() {
    return getOpedSkipConfig().enabled;
  }

  function findOpedSkipButtonPlacement() {
    // Only anchor to the rendered time label. Falling back to the bare
    // bottom-left container made the button flash at the video corner on
    // page load, before the control bar finished rendering.
    const timeNode = findOpedSkipTimeNode();
    if (timeNode && timeNode.parentElement && isVisible(timeNode.parentElement)) {
      return { host: timeNode.parentElement, after: timeNode };
    }
    return null;
  }

  function findOpedSkipTimeNode() {
    const selectors = [
      ".bpx-player-control-wrap .bpx-player-ctrl-time",
      ".bpx-player-control-wrap [class*='ctrl-time']",
      ".bpx-player-control-wrap [class*='control-time']",
      ".bpx-player-control-wrap [class*='ControlTime']",
      ".bpx-player-control-wrap [class*='time']",
    ];
    const nodes = selectors
      .flatMap((selector) => Array.from(document.querySelectorAll(selector)))
      .filter((node, index, list) => list.indexOf(node) === index)
      .filter((node) => isVisible(node) && isOpedSkipTimeText(node.textContent));
    return nodes[0] || findOpedSkipTimeNodeByText();
  }

  function findOpedSkipTimeNodeByText() {
    const controlWrap = document.querySelector(".bpx-player-control-wrap");
    if (!controlWrap) return null;
    const nodes = Array.from(controlWrap.querySelectorAll("*"))
      .filter((node) => isVisible(node) && isOpedSkipTimeText(node.textContent));
    return nodes.sort((a, b) => {
      const aArea = a.clientWidth * a.clientHeight;
      const bArea = b.clientWidth * b.clientHeight;
      return aArea - bArea;
    })[0] || null;
  }

  function isOpedSkipTimeText(value) {
    return /^\s*\d{1,2}:\d{2}(?::\d{2})?\s*\/\s*\d{1,2}:\d{2}(?::\d{2})?(?:\s*跳OP\/ED)?\s*$/.test(String(value || ""));
  }

  function handleAutoWatchSeekEnd(video) {
    state.autoWatchBoundary = null;
    if (state.routeRefreshPending || isVideoCollectionSelectionAheadOfRoute()) return;
    if (isCurrentVideoAutoProgressDisabled()) {
      state.autoWatchSeekStartTime = null;
      return;
    }
    const start = Number(state.autoWatchSeekStartTime);
    const end = Number(video.currentTime);
    state.autoWatchSeekStartTime = null;
    if (!Number.isFinite(start) || !Number.isFinite(end)) return;
    const longVideoGuess = refreshLongVideoEpisodeGuess(video);
    if (getLongVideoEpisodeModeDecision() === true && (!longVideoGuess || !longVideoGuess.active || !longVideoGuess.episode || !longVideoGuess.autoMarkSafe)) return;
    const currentEpisode = getCurrentNormalEpisode();
    if (!currentEpisode) return;
    const syncKey = `${state.subjectId}:${Number(currentEpisode.id)}:${getAutoWatchScopeKey()}`;
    const progress = getAutoWatchProgressSample(video, longVideoGuess);
    if (end - start >= AUTO_WATCH_LARGE_FORWARD_JUMP_SECONDS && progress) {
      state.autoWatchBlockedKey = syncKey;
    }
  }

  function isNaturalAutoWatchTimeAdvance(lastTime, currentTime, lastObservedAt, now) {
    const videoDelta = currentTime - lastTime;
    if (!(videoDelta >= AUTO_WATCH_LARGE_FORWARD_JUMP_SECONDS)) return true;
    if (state.autoWatchSawHiddenSinceLastObservation) return true;
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return true;
    const observedAt = Number(lastObservedAt);
    if (!Number.isFinite(observedAt) || observedAt <= 0) return true;
    const wallDeltaSec = Math.max(0, (Number(now) - observedAt) / 1000);
    // Allow up to 4x playback plus a small slack so background timer coalescing
    // and modest speed-ups stay natural; silent seeks have tiny wall deltas.
    return videoDelta <= wallDeltaSec * 4 + 30;
  }

  function updateAutoWatchJumpState(video, syncKey, watchedPercent) {
    const currentTime = Number(video.currentTime);
    if (!Number.isFinite(currentTime)) return;
    const now = Date.now();
    if (typeof document !== "undefined" && document.visibilityState === "hidden") {
      state.autoWatchSawHiddenSinceLastObservation = true;
    }
    if (state.autoWatchLastVideoKey && state.autoWatchLastVideoKey !== syncKey) {
      if (state.autoWatchBlockedKey !== syncKey) state.autoWatchBlockedKey = "";
      state.autoWatchSeekStartTime = null;
      state.autoWatchLastObservedAt = 0;
      state.autoWatchSawHiddenSinceLastObservation = false;
    }
    const lastTime = state.autoWatchLastVideoKey === syncKey ? Number(state.autoWatchLastVideoTime) : 0;
    const lastObservedAt = state.autoWatchLastVideoKey === syncKey ? Number(state.autoWatchLastObservedAt) : 0;
    const firstObservationAtOrPastThreshold = !lastTime && watchedPercent >= getAutoWatchThreshold();
    // Explicit seeks are blocked in handleAutoWatchSeekEnd even below threshold.
    // Here only treat large currentTime gaps as jumps when wall-clock time cannot
    // explain them (background/throttle/tab restore must remain natural).
    const jumpedForward = lastTime > 0
      && currentTime - lastTime >= AUTO_WATCH_LARGE_FORWARD_JUMP_SECONDS
      && !isNaturalAutoWatchTimeAdvance(lastTime, currentTime, lastObservedAt, now);
    if (firstObservationAtOrPastThreshold || jumpedForward) {
      state.autoWatchBlockedKey = syncKey;
    } else if (
      state.autoWatchBlockedKey === syncKey
      && watchedPercent < getAutoWatchThreshold()
      && lastTime > 0
      && currentTime < lastTime
    ) {
      state.autoWatchBlockedKey = "";
    }
    state.autoWatchLastVideoKey = syncKey;
    state.autoWatchLastVideoTime = currentTime;
    state.autoWatchLastObservedAt = now;
    state.autoWatchSawHiddenSinceLastObservation = false;
  }

  function resetAutoWatchObservationState() {
    state.autoWatchBoundary = null;
    state.autoWatchLastVideoKey = "";
    state.autoWatchLastVideoTime = 0;
    state.autoWatchLastObservedAt = 0;
    state.autoWatchSawHiddenSinceLastObservation = false;
    state.autoWatchSeekStartTime = null;
    state.autoWatchBlockedKey = "";
  }

  function getCurrentNormalEpisode(episodes = getNormalEpisodes()) {
    const currentNo = Number(state.currentEpisodeNo);
    if (!Number.isFinite(currentNo)) return null;
    if (state.currentEpisodeNo != null && state.currentEpisodeNumberSource === "label") {
      const directNo = getEpisodeLabelLocalNo(currentNo, episodes);
      if (directNo != null) return episodes[directNo - 1];
      const inferred = state.standaloneEpisodeInference?.result && getStandaloneEpisodeInferenceResult();
      return inferred ? episodes.find((ep) => Number(ep.id) === inferred.episodeId) || null : null;
    }
    return episodes.find((ep, index) => isCurrentEpisodeNumber(ep, index + 1, episodes.length)) || null;
  }

  function applySingleEpisodeProgress(episodeId, type) {
    const byId = new Map(getNormalEpisodes().map((ep) => [Number(ep.id), ep]));
    const episode = byId.get(Number(episodeId));
    if (!episode) return;
    const existing = state.episodeCollections.find((entry) => entry.episode && Number(entry.episode.id) === Number(episodeId));
    if (existing) {
      existing.type = type;
    } else {
      state.episodeCollections.push({ episode, type, updated_at: 0 });
    }
  }

  function parseUserscriptVersion(source) {
    const metadata = String(source || "").match(/^\/\/ ==UserScript==\s*$([\s\S]*?)^\/\/ ==\/UserScript==\s*$/m);
    if (!metadata) return "";
    const version = metadata[1].match(/^\/\/\s*@version\s+([^\s]+)\s*$/m);
    return version ? version[1].trim() : "";
  }

  function compareScriptVersions(left, right) {
    const parse = (value) => {
      const normalized = String(value || "").trim().replace(/^v/i, "");
      const [core, ...suffixParts] = normalized.split("-");
      return {
        core: core.split(".").map((part) => /^\d+$/.test(part) ? Number(part) : Number.NaN),
        suffix: suffixParts.join("-").split(/[.-]/).filter(Boolean),
      };
    };
    const a = parse(left);
    const b = parse(right);
    const length = Math.max(a.core.length, b.core.length);
    for (let index = 0; index < length; index += 1) {
      const aPart = a.core[index] === undefined ? 0 : a.core[index];
      const bPart = b.core[index] === undefined ? 0 : b.core[index];
      if (Number.isNaN(aPart) || Number.isNaN(bPart)) {
        if (Number.isNaN(aPart) === Number.isNaN(bPart)) continue;
        return Number.isNaN(aPart) ? -1 : 1;
      }
      const difference = aPart - bPart;
      if (difference) return difference > 0 ? 1 : -1;
    }
    if (!a.suffix.length || !b.suffix.length) {
      if (a.suffix.length === b.suffix.length) return 0;
      return a.suffix.length ? -1 : 1;
    }
    const suffixLength = Math.max(a.suffix.length, b.suffix.length);
    for (let index = 0; index < suffixLength; index += 1) {
      const aPart = a.suffix[index];
      const bPart = b.suffix[index];
      if (aPart === undefined || bPart === undefined) return aPart === undefined ? -1 : 1;
      if (aPart === bPart) continue;
      const aNumber = /^\d+$/.test(aPart) ? Number(aPart) : null;
      const bNumber = /^\d+$/.test(bPart) ? Number(bPart) : null;
      if (aNumber !== null && bNumber !== null) return aNumber > bNumber ? 1 : -1;
      if (aNumber !== null || bNumber !== null) return aNumber !== null ? -1 : 1;
      return aPart > bPart ? 1 : -1;
    }
    return 0;
  }

  function normalizeScriptUpdateSource(source) {
    if (!source || !source.url) return null;
    const sourceId = String(source.id || source.sourceId || "");
    const url = String(source.url || "");
    const github = SCRIPT_UPDATE_SOURCES.find((item) => item.id === "github");
    if (sourceId === "github" && github && url === github.url) return { ...github };

    const gitcode = SCRIPT_UPDATE_SOURCES.find((item) => item.id === "gitcode");
    if (sourceId !== "gitcode" || !gitcode || !url.startsWith(gitcode.rawUrlPrefix) || !url.endsWith(gitcode.rawUrlSuffix)) return null;
    const commit = url.slice(gitcode.rawUrlPrefix.length, url.length - gitcode.rawUrlSuffix.length);
    if (!/^[a-f0-9]{40}$/i.test(commit) || String(source.checkUrl || url) !== url) return null;
    return { ...gitcode, url, checkUrl: url, commit };
  }

  function readCachedScriptUpdateState() {
    const cached = readJsonValue(STORAGE.scriptUpdateCache, null);
    if (!cached || !cached.remoteVersion || !cached.url) return { status: "idle", remoteVersion: "", source: null };
    const checkedAt = Number(cached.checkedAt) || 0;
    const cacheAge = Date.now() - checkedAt;
    const source = normalizeScriptUpdateSource({
      id: cached.sourceId,
      url: cached.url,
      checkUrl: cached.checkUrl || cached.url,
    });
    if (!source || checkedAt <= 0 || cacheAge < 0 || cacheAge > SCRIPT_UPDATE_CACHE_TTL_MS) {
      return { status: "idle", remoteVersion: "", source: null };
    }
    return {
      status: compareScriptVersions(cached.remoteVersion, SCRIPT_VERSION) > 0 ? "available" : "current",
      remoteVersion: String(cached.remoteVersion),
      source,
      checkedAt,
    };
  }

  function cacheScriptUpdateState(updateState) {
    if (!updateState || !updateState.source || !updateState.remoteVersion) return;
    writeJsonValue(STORAGE.scriptUpdateCache, {
      remoteVersion: updateState.remoteVersion,
      sourceId: updateState.source.id,
      sourceLabel: updateState.source.label,
      url: updateState.source.url,
      checkUrl: updateState.source.checkUrl || updateState.source.url,
      checkedAt: Date.now(),
    });
  }

  function buildScriptUpdateCheckUrl(source) {
    const checkUrl = source.checkUrl || source.url;
    const separator = checkUrl.includes("?") ? "&" : "?";
    return `${checkUrl}${separator}_biligumi_update=${Date.now()}`;
  }

  function requestScriptUpdateText(url, options = {}) {
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: "GET",
        url,
        timeout: SCRIPT_UPDATE_TIMEOUT_MS,
        responseType: "text",
        headers: options.headers || { Accept: "text/plain,*/*" },
        onload(response) {
          const status = Number(response && response.status);
          const text = String(response && response.responseText || "");
          if (status >= 200 && status < 300 && text) {
            resolve(text);
            return;
          }
          reject(new Error(`更新源响应异常（${status || "无状态码"}）`));
        },
        onerror() {
          reject(new Error("更新源连接失败"));
        },
        ontimeout() {
          reject(new Error("更新源连接超时"));
        },
      });
    });
  }

  async function resolveScriptUpdateSource(source) {
    if (source.id !== "gitcode") return source;
    const branchText = await requestScriptUpdateText(`${source.branchUrl}?_biligumi_update=${Date.now()}`, { headers: { Accept: "application/json" } });
    const branch = JSON.parse(branchText);
    const commit = String(branch && branch.commit && branch.commit.id || "").trim();
    if (!/^[a-f0-9]{40}$/i.test(commit)) throw new Error("GitCode 未返回有效提交版本");
    const url = `${source.rawUrlPrefix}${commit}${source.rawUrlSuffix}`;
    return { ...source, url, checkUrl: url, commit };
  }

  function fetchScriptSource(source) {
    return requestScriptUpdateText(buildScriptUpdateCheckUrl(source));
  }

  async function checkScriptUpdate(options = {}) {
    if (!isScriptUpdateCheckActive()) return scriptUpdateState;
    if (scriptUpdateCheckPromise && !options.force) return scriptUpdateCheckPromise;
    if (!options.force && scriptUpdateState.source && scriptUpdateState.checkedAt && Date.now() - scriptUpdateState.checkedAt < SCRIPT_UPDATE_CACHE_TTL_MS) {
      syncSettingsUpdateUi();
      return scriptUpdateState;
    }
    const checkSeq = ++scriptUpdateCheckSeq;
    const previousState = scriptUpdateState;
    scriptUpdateState = { status: "checking", remoteVersion: "", source: null };
    syncSettingsUpdateUi();

    const task = (async () => {
      for (const configuredSource of SCRIPT_UPDATE_SOURCES) {
        if (!isScriptUpdateCheckActive()) {
          if (checkSeq === scriptUpdateCheckSeq) {
            scriptUpdateState = previousState;
            syncSettingsUpdateUi();
            render();
          }
          return scriptUpdateState;
        }
        try {
          const source = await resolveScriptUpdateSource(configuredSource);
          const scriptSource = await fetchScriptSource(source);
          const remoteVersion = parseUserscriptVersion(scriptSource);
          if (!remoteVersion) throw new Error("更新源未返回有效用户脚本");
          if (checkSeq !== scriptUpdateCheckSeq) return scriptUpdateState;
          if (!isScriptUpdateCheckActive()) {
            scriptUpdateState = previousState;
            syncSettingsUpdateUi();
            render();
            return scriptUpdateState;
          }
          scriptUpdateState = {
            status: compareScriptVersions(remoteVersion, SCRIPT_VERSION) > 0 ? "available" : "current",
            remoteVersion,
            source,
            checkedAt: Date.now(),
          };
          cacheScriptUpdateState(scriptUpdateState);
          syncSettingsUpdateUi();
          render();
          return scriptUpdateState;
        } catch (_) {
          // Try the next source. GitHub is preferred; GitCode is the fallback.
        }
      }
      if (checkSeq === scriptUpdateCheckSeq) {
        scriptUpdateState = previousState && previousState.source
          ? previousState
          : { status: "error", remoteVersion: "", source: null };
        syncSettingsUpdateUi();
        render();
      }
      return scriptUpdateState;
    })();

    scriptUpdateCheckPromise = task;
    try {
      return await task;
    } finally {
      if (scriptUpdateCheckPromise === task) scriptUpdateCheckPromise = null;
    }
  }

  function syncSettingsUpdateUi(root = document.getElementById(SETTINGS_ID)) {
    if (!isSettingsDialogOpen(root)) return;
    const status = root.querySelector("[data-role='settings-update-status']");
    const updateButton = root.querySelector("[data-role='settings-update-now']");
    const gitcodeButton = root.querySelector("[data-role='settings-update-gitcode']");
    if (!status || !updateButton || !gitcodeButton) return;

    status.classList.remove("available", "warning");
    status.replaceChildren();
    status.setAttribute("aria-busy", scriptUpdateState.status === "checking" ? "true" : "false");
    const sourceSuffix = scriptUpdateState.source && scriptUpdateState.source.id === "gitcode" ? "（来自 GitCode）" : "";
    let message = "打开设置后自动检查更新。";
    if (scriptUpdateState.status === "checking") message = "正在检查更新…";
    if (scriptUpdateState.status === "current") message = `已是最新版本${sourceSuffix}`;
    if (scriptUpdateState.status === "available") {
      message = `发现新版本 v${scriptUpdateState.remoteVersion}${sourceSuffix}`;
      status.classList.add("available");
    }
    if (scriptUpdateState.status === "error") {
      message = "暂时无法检查更新。";
      status.classList.add("warning");
    }
    status.append(document.createTextNode(message));
    if (scriptUpdateState.status === "error") {
      const retry = document.createElement("button");
      retry.type = "button";
      retry.dataset.action = "check-script-update";
      retry.textContent = "重试";
      retry.setAttribute("aria-label", "重新检查插件更新");
      status.appendChild(retry);
    }

    const hasUpdate = scriptUpdateState.status === "available";
    updateButton.classList.toggle("primary", hasUpdate);
    updateButton.disabled = scriptUpdateOpening || scriptUpdateState.status === "checking" || scriptUpdateState.status === "error";
    gitcodeButton.disabled = scriptUpdateOpening;
    gitcodeButton.hidden = Boolean(scriptUpdateState.source && scriptUpdateState.source.id === "gitcode");
    updateButton.textContent = hasUpdate ? "立即更新" : "重新安装";
    updateButton.setAttribute("aria-label", hasUpdate
      ? `打开 v${scriptUpdateState.remoteVersion} 用户脚本，由 Tampermonkey 确认更新`
      : "打开当前版本用户脚本，由 Tampermonkey 确认重新安装");
  }

  async function resolvePreferredScriptUpdateSource(preferredSourceId = "") {
    if (preferredSourceId === "gitcode") {
      const configuredSource = SCRIPT_UPDATE_SOURCES.find((item) => item.id === "gitcode");
      if (!configuredSource) throw new Error("未配置 GitCode 备用更新源。");
      const source = await resolveScriptUpdateSource(configuredSource);
      const scriptSource = await fetchScriptSource(source);
      const remoteVersion = parseUserscriptVersion(scriptSource);
      if (!remoteVersion) throw new Error("GitCode 未返回有效用户脚本。");
      if (scriptUpdateState.remoteVersion && compareScriptVersions(remoteVersion, scriptUpdateState.remoteVersion) < 0) {
        throw new Error(`GitCode 尚未同步 v${scriptUpdateState.remoteVersion}，当前备用源为 v${remoteVersion}。`);
      }
      return source;
    }

    let result = scriptUpdateState;
    if (!result.source) result = await checkScriptUpdate();
    const source = normalizeScriptUpdateSource(result && result.source);
    if (!source) throw new Error("更新地址未通过安全校验，请重新检查更新后再试。");
    return source;
  }

  async function openLatestUserscript(preferredSourceId = "") {
    if (scriptUpdateOpening) return;
    scriptUpdateOpening = true;
    scriptUpdateReturn = null;
    syncSettingsUpdateUi();
    try {
      const source = await resolvePreferredScriptUpdateSource(preferredSourceId);
      const updateTab = GM_openInTab(source.url, { active: true, insert: true, setParent: true });
      if (!updateTab || typeof updateTab !== "object" || updateTab.closed === true) {
        throw new Error("未能打开用户脚本安装页，请重试。");
      }
      // Tampermonkey does not expose installation confirmation to this page.
      scriptUpdateReturn = {
        openedAt: Date.now(),
        leftForUpdate: document.visibilityState === "hidden",
      };
    } finally {
      window.setTimeout(() => {
        scriptUpdateOpening = false;
        syncSettingsUpdateUi();
      }, 1200);
    }
  }

  function bindScriptUpdateReturnReload() {
    document.addEventListener("visibilitychange", handleScriptUpdateReturnVisibility);
    window.addEventListener("focus", reloadAfterScriptUpdateReturn);
  }

  function handleScriptUpdateReturnVisibility() {
    const pending = scriptUpdateReturn;
    if (!pending) return;
    const elapsed = Date.now() - pending.openedAt;
    if (elapsed < 0 || elapsed > SCRIPT_UPDATE_RETURN_TTL_MS) {
      scriptUpdateReturn = null;
      return;
    }
    if (document.visibilityState === "hidden") {
      if (elapsed <= SCRIPT_UPDATE_TAB_ACTIVATION_MS) pending.leftForUpdate = true;
      else if (!pending.leftForUpdate) scriptUpdateReturn = null;
      return;
    }
    reloadAfterScriptUpdateReturn();
  }

  function reloadAfterScriptUpdateReturn() {
    const pending = scriptUpdateReturn;
    if (!pending) return;
    const elapsed = Date.now() - pending.openedAt;
    if (elapsed < 0 || elapsed > SCRIPT_UPDATE_RETURN_TTL_MS) {
      scriptUpdateReturn = null;
      return;
    }
    if (!pending.leftForUpdate || document.visibilityState !== "visible" || !document.hasFocus()) return;
    scriptUpdateReturn = null;
    location.reload();
  }

  function openSettings() {
    state.settingsOpen = true;
    state.collectionEditorOpen = false;
    state.error = "";
    mountModal("settings-cancel", renderSettingsDialog());
    syncSettingsUpdateUi();
    checkScriptUpdate().catch(() => {});
    render();
  }

  function closeSettings() {
    settleInlineConfirm(false);
    state.settingsOpen = false;
    removeModal();
    render();
  }

  function setAccessTokenState(token) {
    const nextToken = String(token || "");
    if (nextToken === state.token) return false;
    state.token = nextToken;
    state.subjectBundleContext = null;
    state.username = "";
    state.accountId = null;
    state.accountVersion = (state.accountVersion || 0) + 1;
    for (const scope of state.collectionWriteScopes.values()) scope.closed = true;
    state.collectionWriteScopes.clear();
    state.collectionEditContext = null;
    state.collectionRefreshContext = null;
    state.collectionDeleteConfirmContext = null;
    state.autoWatchBoundary = null;
    state.collection = null;
    state.episodeCollections = [];
    state.pendingCollection = null;
    state.autoEpisodeSyncing = false;
    state.autoEpisodeSyncLastKey = "";
    state.autoWatchAuthBlocked = false;
    state.collectionEditorOpen = false;
    state.collectionEditorContext = null;
    pendingRequests.clear();
    return true;
  }

  function syncAccessTokenFromStorage(token) {
    if (!setAccessTokenState(token)) return;
    refreshSettingsTokenHelp(document.getElementById(SETTINGS_ID));
    render();
    if (shouldRenderFullPanel() && state.subjectId) loadSubjectBundle().catch(showError);
  }

  function syncApiRelayAutoFallbackFromStorage(value) {
    state.apiRelayAutoFallbackEnabled = value === "1";
    const input = document.getElementById(SETTINGS_ID)?.querySelector("[data-role='settings-api-relay-auto-fallback']");
    if (input) input.checked = state.apiRelayAutoFallbackEnabled;
  }

  function bindAccessTokenChanges() {
    if (typeof GM_addValueChangeListener !== "function") return;
    GM_addValueChangeListener(STORAGE.apiRelayAutoFallback, (_key, _previous, value, remote) => {
      if (remote) syncApiRelayAutoFallbackFromStorage(value);
    });
    GM_addValueChangeListener(STORAGE.token, (_key, _previous, nextToken, remote) => {
      if (remote) syncAccessTokenFromStorage(nextToken);
    });
  }

  function getApiRelayAutoFallbackSetting(input) {
    if (state.apiRelayAutoFallbackConfirmationPending) return state.apiRelayAutoFallbackEnabled;
    return Boolean(input && input.checked);
  }

  function applySettingsFromDialog({ saveRelay = false } = {}) {
    const settings = document.getElementById(SETTINGS_ID);
    if (!isSettingsDialogOpen(settings)) return false;

    const tokenInput = settings.querySelector("[data-role='settings-token']");
    const whitelistInput = settings.querySelector("[data-role='settings-whitelist']");
    const apiRelayAutoFallbackInput = settings.querySelector("[data-role='settings-api-relay-auto-fallback']");
    const characterStripInput = settings.querySelector("[data-role='settings-character-strip']");
    const subjectInfoPanelInput = settings.querySelector("[data-role='settings-subject-info-panel']");
    const longVideoEpisodeGuessInput = settings.querySelector("[data-role='settings-long-video-episode-guess']");
    const longVideoOffsetInput = settings.querySelector("[data-role='settings-long-video-offset']");
    const autoWatchThresholdInput = settings.querySelector("[data-role='settings-auto-watch-threshold']");
    const opedSkipEnabledInput = settings.querySelector("[data-role='settings-oped-skip-enabled']");
    const opedSkipSecondsInput = settings.querySelector("[data-role='settings-oped-skip-seconds']");
    const opedSkipHotkeyInput = settings.querySelector("[data-role='settings-oped-skip-hotkey']");
    const replacementToken = normalizeAccessTokenInput(tokenInput && tokenInput.value);
    const hasValidReplacementToken = isValidAccessToken(replacementToken);
    const hasInvalidReplacementToken = Boolean(replacementToken) && !hasValidReplacementToken;
    const nextToken = hasValidReplacementToken ? replacementToken : state.token;
    const nextApiRelayAutoFallbackEnabled = getApiRelayAutoFallbackSetting(apiRelayAutoFallbackInput);
    const nextCharacterStripEnabled = Boolean(characterStripInput && characterStripInput.checked);
    const nextSubjectInfoPanelEnabled = Boolean(subjectInfoPanelInput && subjectInfoPanelInput.checked);
    const nextLongVideoEpisodeGuessEnabled = Boolean(longVideoEpisodeGuessInput && longVideoEpisodeGuessInput.checked);
    const longVideoContext = getLongVideoSettingsContext();
    const parsedOffsetSeconds = parseTimecode(longVideoOffsetInput && longVideoOffsetInput.value);
    const offsetIsInvalid = Boolean(longVideoContext.ownerKey) && parsedOffsetSeconds === null;
    // Keep custom validity in sync with parse result — do not clear it first.
    // The offset blur handler reports validity; clearing here would flash/wipe
    // the message immediately after reportValidity().
    if (longVideoOffsetInput) {
      longVideoOffsetInput.setCustomValidity(
        offsetIsInvalid ? "首集开始时间格式无效，请填写 02:00:00、120:00 或 120 分钟。" : "",
      );
    }
    // An invalid/mid-edit offset must not abort the rest of the dialog save.
    // Fall back to the previously stored offset so we neither clobber it with the
    // default nor drop unrelated settings (checkboxes, token, threshold, ...).
    const nextLongVideoOffsetSeconds = offsetIsInvalid
      ? normalizeLongVideoOffsetSeconds(state.longVideoEpisodeOffsets[longVideoContext.ownerKey])
      : normalizeLongVideoOffsetSeconds(parsedOffsetSeconds);
    const nextAutoWatchThreshold = normalizeAutoWatchThreshold(autoWatchThresholdInput && autoWatchThresholdInput.value);
    const nextOpedSkipEnabled = Boolean(opedSkipEnabledInput && opedSkipEnabledInput.checked);
    const nextOpedSkipSeconds = normalizeOpedSkipSeconds(opedSkipSecondsInput && opedSkipSecondsInput.value);
    const nextOpedSkipHotkey = normalizeHotkey(opedSkipHotkeyInput && opedSkipHotkeyInput.dataset.hotkey || opedSkipHotkeyInput && opedSkipHotkeyInput.value);
    const tokenChanged = nextToken !== state.token;
    const characterStripChanged = nextCharacterStripEnabled !== state.characterStripEnabled;
    const subjectInfoPanelChanged = nextSubjectInfoPanelEnabled !== state.subjectInfoPanelEnabled;
    const normalizedLongVideoOffsetSeconds = normalizeLongVideoOffsetSeconds(nextLongVideoOffsetSeconds);
    const longVideoSettingsChanged = nextLongVideoEpisodeGuessEnabled !== state.longVideoEpisodeGuessEnabled
      || Boolean(longVideoContext.ownerKey
        && normalizedLongVideoOffsetSeconds !== normalizeLongVideoOffsetSeconds(state.longVideoEpisodeOffsets[longVideoContext.ownerKey]));

    setAccessTokenState(nextToken);
    if (saveRelay) state.apiRelayAutoFallbackEnabled = nextApiRelayAutoFallbackEnabled;
    state.characterStripEnabled = nextCharacterStripEnabled;
    state.subjectInfoPanelEnabled = nextSubjectInfoPanelEnabled;
    state.longVideoEpisodeGuessEnabled = nextLongVideoEpisodeGuessEnabled;
    if (longVideoContext.ownerKey) {
      state.longVideoEpisodeOffsets = {
        ...state.longVideoEpisodeOffsets,
        [longVideoContext.ownerKey]: normalizedLongVideoOffsetSeconds,
      };
    }
    const parsedWhitelist = parseWhitelistInput(String(whitelistInput && whitelistInput.value || ""));
    state.whitelist = parsedWhitelist.items;
    state.whitelistLabels = pruneWhitelistLabels({ ...state.whitelistLabels, ...parsedWhitelist.labels }, state.whitelist);
    setAutoWatchThreshold(nextAutoWatchThreshold);
    state.opedSkipSeconds = nextOpedSkipSeconds;
    setOpedSkipEnabled(nextOpedSkipEnabled);
    state.opedSkipHotkey = nextOpedSkipHotkey;

    if (hasValidReplacementToken) writeValue(STORAGE.token, nextToken);
    if (saveRelay) writeValue(STORAGE.apiRelayAutoFallback, state.apiRelayAutoFallbackEnabled ? "1" : "0");
    writeListValue(STORAGE.whitelist, state.whitelist);
    writeJsonValue(STORAGE.whitelistLabels, state.whitelistLabels);
    writeValue(STORAGE.characterStrip, state.characterStripEnabled ? "1" : "0");
    writeValue(STORAGE.subjectInfoPanel, state.subjectInfoPanelEnabled ? "1" : "0");
    writeValue(STORAGE.longVideoEpisodeGuess, state.longVideoEpisodeGuessEnabled ? "1" : "0");
    writeJsonValue(STORAGE.longVideoEpisodeOffsets, state.longVideoEpisodeOffsets);
    writeJsonValue(STORAGE.autoWatchThresholds, state.autoWatchThresholds);
    writeJsonValue(STORAGE.opedSkips, state.opedSkips);
    writeValue(STORAGE.opedSkipSeconds, String(state.opedSkipSeconds));
    writeValue(STORAGE.opedSkipHotkey, state.opedSkipHotkey);

    if (longVideoSettingsChanged) {
      state.longVideoDetectionCache = null;
      resetAutoWatchObservationState();
      if (state.longVideoEpisodeGuessEnabled) {
        state.longVideoIdentifyDismissedKey = "";
        clearLongVideoBindingPrompt();
        maybeOfferLongVideoAutoIdentify();
      }
    }

    if (tokenInput && hasValidReplacementToken) tokenInput.value = "";
    refreshSettingsTokenHelp(settings, {
      invalidToken: hasInvalidReplacementToken,
      draftToken: hasInvalidReplacementToken ? replacementToken : "",
    });
    if (autoWatchThresholdInput) {
      autoWatchThresholdInput.value = String(nextAutoWatchThreshold);
      updateAutoWatchThresholdPreview(settings);
    }
    if (opedSkipSecondsInput) opedSkipSecondsInput.value = String(nextOpedSkipSeconds);

    if (characterStripChanged || subjectInfoPanelChanged) {
      syncSubjectInfoPanel();
      syncCharacterStrip();
      layoutPanelWithoutOwningBiliDom();
    }
    refreshOpedSkipButton();
    state.error = "";
    if (tokenChanged && shouldRenderFullPanel() && state.subjectId) {
      loadSubjectBundle().catch(showError);
    }
    return true;
  }

  function normalizeAccessTokenInput(value) {
    return String(value == null ? "" : value).trim();
  }

  function isValidAccessToken(value) {
    const token = normalizeAccessTokenInput(value);
    // Bangumi stores access tokens as varchar(40); reject short/partial input.
    return token.length === BANGUMI_ACCESS_TOKEN_LENGTH && !/\s/.test(token);
  }

  async function resetSettingsToDefaults() {
    if (!(await requestInlineConfirm({ context: "settings", danger: true, confirmLabel: "恢复默认", message: "将界面与自动回退设置恢复为默认值？\n自动回退会关闭；Access Token 与白名单不会被清除。" }))) return;

    state.apiRelayAutoFallbackEnabled = false;
    state.characterStripEnabled = DEFAULT_CHARACTER_STRIP_ENABLED;
    state.subjectInfoPanelEnabled = DEFAULT_SUBJECT_INFO_PANEL_ENABLED;
    state.longVideoEpisodeGuessEnabled = false;
    state.longVideoDetectionCache = null;
    resetAutoWatchObservationState();
    setAutoWatchThreshold(DEFAULT_AUTO_WATCH_THRESHOLD);
    state.opedSkipSeconds = DEFAULT_OPED_SKIP_SECONDS;
    clearOpedSkipSecondsOverride();
    setOpedSkipEnabled(true, 0);
    if (state.subjectId) setOpedSkipEnabled(true);
    state.opedSkipHotkey = DEFAULT_OPED_SKIP_HOTKEY;

    writeValue(STORAGE.apiRelayAutoFallback, "0");
    writeValue(STORAGE.characterStrip, state.characterStripEnabled ? "1" : "0");
    writeValue(STORAGE.subjectInfoPanel, state.subjectInfoPanelEnabled ? "1" : "0");
    writeValue(STORAGE.longVideoEpisodeGuess, "0");
    writeJsonValue(STORAGE.autoWatchThresholds, state.autoWatchThresholds);
    writeJsonValue(STORAGE.opedSkips, state.opedSkips);
    writeValue(STORAGE.opedSkipSeconds, String(state.opedSkipSeconds));
    writeValue(STORAGE.opedSkipHotkey, state.opedSkipHotkey);

    state.message = "已恢复默认设置。";
    state.error = "";
    remountSettingsDialog();
    syncSubjectInfoPanel();
    syncCharacterStrip();
    layoutPanelWithoutOwningBiliDom();
    refreshOpedSkipButton();
    render();
  }

  function remountSettingsDialog() {
    if (!state.settingsOpen) return;
    removeModal();
    mountModal("settings-cancel", renderSettingsDialog());
    syncSettingsUpdateUi();
  }

  function renderSettingsInlineConfirm() {
    const pending = state.inlineConfirm;
    if (!pending || pending.context !== "settings") return "";
    return `
      <div class="biligumi-settings-confirm-card" data-action="noop" role="alertdialog" aria-modal="true" aria-label="确认操作">
        <div class="biligumi-settings-confirm-text">${escapeHtml(pending.message)}</div>
        <div class="biligumi-settings-confirm-actions">
          <button type="button" class="biligumi-button" data-action="inline-confirm-cancel">${escapeHtml(pending.cancelLabel)}</button>
          <button type="button" class="biligumi-button ${pending.danger ? "danger" : "primary"}" data-action="inline-confirm-accept">${escapeHtml(pending.confirmLabel)}</button>
        </div>
      </div>
    `;
  }

  function mountSettingsInlineConfirm() {
    const settings = document.getElementById(SETTINGS_ID);
    if (!settings) return;
    removeSettingsInlineConfirm();
    const overlay = document.createElement("div");
    overlay.className = "biligumi-settings-confirm-overlay";
    overlay.dataset.action = "inline-confirm-cancel";
    overlay.innerHTML = renderSettingsInlineConfirm();
    settings.appendChild(overlay);
    focusInlineConfirmButton();
  }

  function removeSettingsInlineConfirm() {
    const settings = document.getElementById(SETTINGS_ID);
    const overlay = settings && settings.querySelector(".biligumi-settings-confirm-overlay");
    if (overlay) overlay.remove();
  }

  function trapSettingsInlineConfirmFocus(event, wrapper) {
    if (!event || event.key !== "Tab" || !state.inlineConfirm || state.inlineConfirm.context !== "settings") return false;
    const overlay = wrapper && wrapper.querySelector
      ? wrapper.querySelector(".biligumi-settings-confirm-overlay")
      : null;
    const buttons = overlay && overlay.querySelectorAll
      ? Array.from(overlay.querySelectorAll(".biligumi-settings-confirm-actions .biligumi-button:not([disabled])"))
      : [];
    if (!buttons.length) return false;
    const first = buttons[0];
    const last = buttons[buttons.length - 1];
    const active = document.activeElement;
    if (event.shiftKey ? active !== first : active !== last) return false;
    event.preventDefault();
    (event.shiftKey ? last : first).focus();
    return true;
  }

  function refreshSettingsTokenHelp(settings, options = {}) {
    const help = settings && settings.querySelector("[data-role='settings-token-help']");
    const tokenInput = settings && settings.querySelector("[data-role='settings-token']");
    const draftToken = normalizeAccessTokenInput(options.draftToken);
    const invalidToken = Boolean(options.invalidToken) || (Boolean(draftToken) && !isValidAccessToken(draftToken));
    if (help) {
      if (invalidToken) {
        const length = draftToken.length;
        help.textContent = `Token 长度应为 ${BANGUMI_ACCESS_TOKEN_LENGTH} 位（当前 ${length} 位），未保存。请粘贴完整 Access Token。`;
        help.classList.add("warning");
      } else {
        help.textContent = state.token
          ? `已保存 Token；粘贴完整 ${BANGUMI_ACCESS_TOKEN_LENGTH} 位新值会自动替换。清除时需要点击按钮并确认。`
          : `尚未保存 Token；粘贴完整 ${BANGUMI_ACCESS_TOKEN_LENGTH} 位后自动保存。可在 next.bgm.tv/demo/access-token 生成。`;
        help.classList.remove("warning");
      }
    }
    if (tokenInput) {
      tokenInput.placeholder = state.token ? "粘贴新 Token 以替换现有 Token" : "粘贴 Bangumi Access Token";
    }
    const clearButton = settings && settings.querySelector("[data-role='settings-token-clear-button']");
    if (clearButton) clearButton.disabled = !state.token;
  }

  async function clearSavedAccessToken() {
    if (!state.token) return;
    const tokenSnapshot = state.token;
    if (!(await requestInlineConfirm({ context: "settings", danger: true, message: "确定清除已保存的 Access Token 吗？\n清除后需要重新填写 Token 才能访问需要登录的 Bangumi 功能。" }))) return;
    if (state.token !== tokenSnapshot) return;
    setAccessTokenState("");
    writeValue(STORAGE.token, "");

    const settings = document.getElementById(SETTINGS_ID);
    const tokenInput = settings && settings.querySelector("[data-role='settings-token']");
    if (tokenInput) tokenInput.value = "";
    refreshSettingsTokenHelp(settings);
    state.message = "已清除 Access Token。";
    state.error = "";
    render();
    if (shouldRenderFullPanel() && state.subjectId) {
      loadSubjectBundle().catch(showError);
    }
  }

  function openWhitelistSpace(target) {
    const url = target && target.dataset ? String(target.dataset.url || "") : "";
    if (!url) return;
    window.open(url, "_blank", "noopener,noreferrer");
  }

  async function deleteWhitelistSettingItem(target) {
    const settings = document.getElementById(SETTINGS_ID);
    const row = target && target.closest ? target.closest("[data-role='settings-whitelist-row']") : null;
    if (!settings || !row) return;
    const value = String(row.dataset.value || "").trim();
    const label = value || "这条白名单";
    if (!(await requestInlineConfirm({ context: "settings", danger: true, message: `确定删除白名单「${label}」吗？` }))) return;
    row.remove();
    syncSettingsWhitelistInput(settings);
    const whitelistInput = settings.querySelector("[data-role='settings-whitelist']");
    const parsedWhitelist = parseWhitelistInput(String(whitelistInput && whitelistInput.value || ""));
    state.whitelist = parsedWhitelist.items;
    state.whitelistLabels = pruneWhitelistLabels({ ...state.whitelistLabels, ...parsedWhitelist.labels }, state.whitelist);
    writeListValue(STORAGE.whitelist, state.whitelist);
    writeJsonValue(STORAGE.whitelistLabels, state.whitelistLabels);
    const list = settings.querySelector("[data-role='settings-whitelist-list']");
    if (list && !list.querySelector("[data-role='settings-whitelist-row']")) {
      list.replaceWith(createWhitelistEmptyNode());
    }
    state.message = `已删除白名单。当前共 ${state.whitelist.length} 项。`;
    state.error = "";
    render();
  }

  function syncSettingsWhitelistInput(settings) {
    const whitelistInput = settings.querySelector("[data-role='settings-whitelist']");
    if (!whitelistInput) return;
    const rows = Array.from(settings.querySelectorAll("[data-role='settings-whitelist-row']"));
    whitelistInput.value = rows
      .map((row) => String(row.dataset.value || "").trim())
      .filter(Boolean)
      .join("\n");
  }

  function createWhitelistEmptyNode() {
    const node = document.createElement("div");
    node.className = "biligumi-whitelist-empty";
    node.dataset.role = "settings-whitelist-empty";
    node.textContent = "白名单为空。";
    return node;
  }

  function openCollectionEditor() {
    state.collectionEditorContext = {
      subjectId: state.subjectId,
      pageKey: state.pageKey,
      routeSeq: routeRefreshSeq,
    };
    state.collectionDeleteConfirmContext = null;
    state.collectionEditorOpen = true;
    state.settingsOpen = false;
    state.error = "";
    mountModal("collection-cancel", renderCollectionEditorDialog());
    if (state.apiRelayPrompt) render();
  }

  function closeCollectionEditor() {
    if (state.collectionEditorContext?.saving) return;
    state.collectionEditorOpen = false;
    state.collectionEditorContext = null;
    removeModal();
    render();
  }

  function setCollectionEditorSaving(editorContext, saving) {
    editorContext.saving = saving;
    if (state.collectionEditorContext !== editorContext) return;
    const editor = document.querySelector(`#${SETTINGS_ID} .biligumi-collection-dialog`);
    if (!editor) return;
    editor.querySelectorAll("input, textarea, button").forEach((input) => {
      input.disabled = saving;
    });
  }

  async function saveCollectionEditor() {
    ensureToken();
    const editorContext = state.collectionEditorContext;
    if (editorContext && editorContext.saving) return;
    if (!editorContext || !editorContext.subjectId) throw new Error("请先绑定 Bangumi 条目");
    if (!isCurrentPageContext(editorContext) || Number(editorContext.subjectId) !== Number(state.subjectId)) {
      state.collectionEditorOpen = false;
      state.collectionEditorContext = null;
      removeModal();
      throw new Error("页面已经切换，本次保存已取消。请在当前页面重新打开编辑器。");
    }
    const context = captureCollectionOperationContext();
    state.collectionEditContext = context;
    state.collectionRefreshContext = context;
    const searchSeq = subjectSearchSeq;
    const subjectId = Number(editorContext.subjectId);
    const typeInput = document.querySelector(`#${SETTINGS_ID} [data-role='edit-type']:checked`);
    const rateInput = document.querySelector(`#${SETTINGS_ID} [data-role='edit-rate']`);
    const tagsInput = document.querySelector(`#${SETTINGS_ID} [data-role='edit-tags']`);
    const commentInput = document.querySelector(`#${SETTINGS_ID} [data-role='edit-comment']`);
    const privateInput = document.querySelector(`#${SETTINGS_ID} [data-role='edit-private']`);
    const comment = String(commentInput && commentInput.value || "");
    if (comment.length > COLLECTION_COMMENT_MAX_LENGTH) {
      throw new Error(`吐槽最多 ${COLLECTION_COMMENT_MAX_LENGTH} 字，当前 ${comment.length} 字。`);
    }
    const payload = {
      type: Number(typeInput && typeInput.value) || getCollectionType(),
      rate: Math.max(0, Math.min(10, Math.round(Number(rateInput && rateInput.value) || 0))),
      tags: parseTags(tagsInput && tagsInput.value),
      comment,
      private: Boolean(privateInput && privateInput.checked),
    };
    const hadCollection = hasCollection();
    const previousCollection = state.collection;
    const previousPendingCollection = state.pendingCollection;
    setCollectionEditorSaving(editorContext, true);
    state.collection = { ...(state.collection || {}), ...payload };
    const pendingCollection = { subjectId, ...payload, createdAt: Date.now() };
    state.pendingCollection = pendingCollection;
    setBusy("正在保存记录...");
    try {
      await bgmRequest(`/v0/users/-/collections/${subjectId}`, {
        method: hadCollection ? "PATCH" : "POST",
        auth: true,
        authToken: context.token,
        body: payload,
        expectNoContent: true,
      });
    } catch (error) {
      if (!isCollectionOperationContextCurrent(context) || state.collectionEditContext !== context) return;
      if (state.pendingCollection === pendingCollection) {
        state.collection = previousCollection;
        state.pendingCollection = previousPendingCollection;
      }
      state.busy = false;
      throw error;
    } finally {
      setCollectionEditorSaving(editorContext, false);
    }
    if (!isCollectionOperationContextCurrent(context) || state.collectionEditContext !== context) return;
    if (state.collectionEditorContext === editorContext) {
      state.collectionEditorOpen = false;
      state.collectionEditorContext = null;
      removeModal();
    }
    await refreshCollectionAfterSave(context, pendingCollection, searchSeq);
  }

  async function refreshCollectionAfterSave(context, pendingCollection, searchSeq = subjectSearchSeq) {
    const isCurrent = () => isCollectionOperationContextCurrent(context)
      && state.collectionRefreshContext === context
      && (!state.pendingCollection || state.pendingCollection === pendingCollection);
    const ownsStatus = () => isCurrent() && subjectSearchSeq === searchSeq;
    if (!isCurrent()) return;
    const relayScope = createBgmApiRelayScope();
    if (ownsStatus()) {
      state.message = "记录已保存，正在同步最新数据...";
      state.error = "";
      render();
    }
    let lastError = null;
    let synchronized = false;
    try {
      for (let attempt = 0; attempt < 3; attempt += 1) {
        if (attempt) await sleep(800 * Math.pow(2, attempt - 1));
        if (!isCurrent()) return;
        try {
          const collectionPath = await getCollectionReadPath(context.subjectId, context.token, relayScope);
          if (!isCurrent()) return;
          if (!collectionPath) throw new Error("暂时无法确认收藏读取路径");
          // Only mutable user data needs refreshing after an edit. Bypass reads
          // cached before the write; retries here must never repeat the write.
          const options = { auth: true, authToken: context.token, allow404: true, dedup: false, relayScope };
          const [collection, episodeCollections] = await Promise.all([
            bgmRequest(collectionPath, options),
            bgmRequestPagedData(`/v0/users/-/collections/${context.subjectId}/episodes?episode_type=0`, { ...options, pageSize: 200 }),
          ]);
          if (!isCurrent()) return;
          state.collection = mergePendingCollection(collection);
          if (episodeCollections) state.episodeCollections = episodeCollections.data || [];
          lastError = null;
          synchronized = !state.pendingCollection;
          if (synchronized) break;
        } catch (error) {
          if (!isCurrent()) return;
          lastError = error;
          if (!isRetryableApiError(error)) break;
        }
      }
    } finally {
      finishBgmApiRelayScope(relayScope);
    }
    if (!isCurrent()) return;
    if (ownsStatus()) {
      state.busy = false;
      state.error = "";
      state.message = lastError
        ? `记录已保存，暂时无法刷新最新数据：${lastError.message || String(lastError)}`
        : synchronized ? "记录已保存。" : "记录已保存，Bangumi 数据仍在同步，当前显示本次修改。";
    }
    render();
  }

  function mountModal(cancelAction, html) {
    removeModal();
    const wrapper = document.createElement("div");
    wrapper.id = SETTINGS_ID;
    wrapper.dataset.action = cancelAction;
    wrapper.innerHTML = html;
    document.body.appendChild(wrapper);
    bindModalEvents(wrapper);
  }

  function bindModalEvents(wrapper) {
    wrapper.addEventListener("pointerdown", handleModalPointerDown, true);
    wrapper.addEventListener("pointerup", handleModalPointerUp, true);

    // Bubble-phase Escape-to-close (settings/collection). Runs after inner
    // capture-phase handlers (e.g. OP/ED hotkey input clears on Escape and
    // stops propagation), so those keep their behavior.
    wrapper.addEventListener("keydown", (event) => {
      if (trapSettingsInlineConfirmFocus(event, wrapper)) {
        event.stopPropagation();
        return;
      }
      if (event.key !== "Escape") return;
      if (state.inlineConfirm && state.inlineConfirm.context === "settings") {
        event.stopPropagation();
        settleInlineConfirm(false);
      } else if (state.collectionEditorOpen) {
        event.stopPropagation();
        closeCollectionEditor();
      } else if (state.settingsOpen) {
        event.stopPropagation();
        closeSettings();
      }
    });

    const editStars = wrapper.querySelector("[data-role='edit-rate-stars']");
    if (editStars) {
      editStars.addEventListener("mouseover", (event) => {
        const star = event.target.closest("[data-action='edit-rate'][data-rate]");
        if (star) previewEditorRate(Number(star.dataset.rate));
      });
      editStars.addEventListener("focusin", (event) => {
        const star = event.target.closest("[data-action='edit-rate'][data-rate]");
        if (star) previewEditorRate(Number(star.dataset.rate));
      });
      editStars.addEventListener("mouseout", (event) => {
        if (event.relatedTarget && editStars.contains(event.relatedTarget)) return;
        restoreEditorRatePreview();
      });
      editStars.addEventListener("focusout", (event) => {
        if (event.relatedTarget && editStars.contains(event.relatedTarget)) return;
        restoreEditorRatePreview();
      });
    }

    const commentInput = wrapper.querySelector("[data-role='edit-comment']");
    if (commentInput) {
      commentInput.addEventListener("input", () => updateCollectionCommentCounter(wrapper));
      updateCollectionCommentCounter(wrapper);
    }

    const autoWatchThresholdInput = wrapper.querySelector("[data-role='settings-auto-watch-threshold']");
    if (autoWatchThresholdInput) {
      autoWatchThresholdInput.addEventListener("input", () => {
        updateAutoWatchThresholdPreview(wrapper);
        applySettingsFromDialog();
      });
      updateAutoWatchThresholdPreview(wrapper);
    }

    const opedSkipHotkeyInput = wrapper.querySelector("[data-role='settings-oped-skip-hotkey']");
    if (opedSkipHotkeyInput) {
      opedSkipHotkeyInput.dataset.hotkey = state.opedSkipHotkey;
      opedSkipHotkeyInput.addEventListener("focus", () => {
        opedSkipHotkeyInput.placeholder = "请按下快捷键";
      });
      opedSkipHotkeyInput.addEventListener("blur", () => {
        opedSkipHotkeyInput.placeholder = "点击后按下快捷键";
      });
      opedSkipHotkeyInput.addEventListener("keydown", captureOpedSkipHotkeyInput, true);
    }

    bindSettingsAutoSave(wrapper);
  }

  function isSettingsDialogOpen(root = document.getElementById(SETTINGS_ID)) {
    return Boolean(root && root.querySelector(".biligumi-settings-dialog") && !root.querySelector(".biligumi-collection-dialog"));
  }

  function bindSettingsAutoSave(wrapper) {
    if (!isSettingsDialogOpen(wrapper)) return;

    const autoSave = () => applySettingsFromDialog();
    const changeRoles = [
      "settings-character-strip",
      "settings-subject-info-panel",
      "settings-long-video-episode-guess",
      "settings-oped-skip-enabled",
    ];
    changeRoles.forEach((role) => {
      const input = wrapper.querySelector(`[data-role='${role}']`);
      if (input) input.addEventListener("change", autoSave);
    });

    const relayAutoFallbackInput = wrapper.querySelector("[data-role='settings-api-relay-auto-fallback']");
    if (relayAutoFallbackInput) {
      relayAutoFallbackInput.addEventListener("change", async () => {
        if (relayAutoFallbackInput.checked && !state.apiRelayAutoFallbackEnabled) {
          state.apiRelayAutoFallbackConfirmationPending = true;
          let confirmed = false;
          try {
            confirmed = await requestInlineConfirm({
              context: "settings",
              danger: true,
              confirmLabel: "启用自动回退",
              message: "启用后，官方 API 连接失败或超时时，将自动把包括 Bangumi Access Token、Authorization 请求头、收藏、评分和进度在内的请求内容发送到第三方 api.bgmapi.com。\n该站点不是 Bangumi 官方服务，可能读取或记录这些信息。确定启用吗？",
            });
          } finally {
            state.apiRelayAutoFallbackConfirmationPending = false;
          }
          if (!confirmed) {
            relayAutoFallbackInput.checked = false;
            applySettingsFromDialog();
            return;
          }
        }
        applySettingsFromDialog({ saveRelay: true });
      });
    }

    const tokenInput = wrapper.querySelector("[data-role='settings-token']");
    if (tokenInput) {
      const handleTokenDraft = () => {
        const draft = normalizeAccessTokenInput(tokenInput.value);
        if (!draft) {
          refreshSettingsTokenHelp(wrapper);
          return;
        }
        if (isValidAccessToken(draft)) {
          applySettingsFromDialog();
          return;
        }
        refreshSettingsTokenHelp(wrapper, { invalidToken: true, draftToken: draft });
      };
      tokenInput.addEventListener("input", handleTokenDraft);
      tokenInput.addEventListener("change", handleTokenDraft);
      tokenInput.addEventListener("blur", handleTokenDraft);
    }

    const opedSkipSecondsInput = wrapper.querySelector("[data-role='settings-oped-skip-seconds']");
    if (opedSkipSecondsInput) {
      opedSkipSecondsInput.addEventListener("change", autoSave);
      opedSkipSecondsInput.addEventListener("blur", autoSave);
    }

    const longVideoOffsetInput = wrapper.querySelector("[data-role='settings-long-video-offset']");
    if (longVideoOffsetInput) {
      const handleLongVideoOffset = () => {
        const ctx = getLongVideoSettingsContext();
        const parsed = parseTimecode(longVideoOffsetInput.value);
        if (ctx.ownerKey && parsed === null) {
          longVideoOffsetInput.setCustomValidity("首集开始时间格式无效，请填写 02:00:00、120:00 或 120 分钟。");
          longVideoOffsetInput.reportValidity();
        } else {
          longVideoOffsetInput.setCustomValidity("");
        }
        applySettingsFromDialog();
      };
      longVideoOffsetInput.addEventListener("change", handleLongVideoOffset);
      longVideoOffsetInput.addEventListener("blur", handleLongVideoOffset);
    }
  }

  function isModalBackdropTarget(wrapper, target) {
    return target === wrapper
      || Boolean(target && target.classList && target.classList.contains("biligumi-settings-confirm-overlay"));
  }

  function handleModalPointerDown(event) {
    const wrapper = event.currentTarget;
    wrapper.dataset.backdropPointerStarted = isModalBackdropTarget(wrapper, event.target) ? "1" : "0";
    wrapper.dataset.backdropPointerEnded = "0";
  }

  function handleModalPointerUp(event) {
    const wrapper = event.currentTarget;
    wrapper.dataset.backdropPointerEnded = isModalBackdropTarget(wrapper, event.target) ? "1" : "0";
  }

  function shouldHandleModalAction(event, settings, target, action) {
    if (action !== "settings-cancel" && action !== "collection-cancel" && action !== "inline-confirm-cancel" && action !== "dismiss-api-relay") return true;
    if (!isModalBackdropTarget(settings, target)) return true;
    const closeFromBackdropClick = isModalBackdropTarget(settings, event.target)
      && settings.dataset.backdropPointerStarted === "1"
      && settings.dataset.backdropPointerEnded === "1";
    settings.dataset.backdropPointerStarted = "0";
    settings.dataset.backdropPointerEnded = "0";
    return closeFromBackdropClick;
  }

  function updateCollectionCommentCounter(wrapper) {
    const commentInput = wrapper.querySelector("[data-role='edit-comment']");
    const count = wrapper.querySelector("[data-role='edit-comment-count']");
    if (!commentInput || !count) return;
    const remaining = COLLECTION_COMMENT_MAX_LENGTH - String(commentInput.value || "").length;
    count.textContent = `剩余 ${remaining}`;
    count.classList.toggle("warning", remaining <= 20);
  }

  function updateAutoWatchThresholdPreview(wrapper) {
    const input = wrapper.querySelector("[data-role='settings-auto-watch-threshold']");
    const value = wrapper.querySelector("[data-role='settings-auto-watch-threshold-value']");
    if (!input || !value) return;
    value.textContent = `${normalizeAutoWatchThreshold(input.value)}%`;
  }

  function removeModal() {
    const existing = document.getElementById(SETTINGS_ID);
    if (existing) existing.remove();
  }

  function syncSettingsDialog() {
    const existing = document.getElementById(SETTINGS_ID);
    if (state.settingsOpen && !existing) mountModal("settings-cancel", renderSettingsDialog());
    if (state.collectionEditorOpen) {
      if (!existing) mountModal("collection-cancel", renderCollectionEditorDialog());
      // Keep the form and draft intact. Only the recovery actions change during a retry.
      const slot = document.getElementById(SETTINGS_ID)?.querySelector("[data-role='collection-recovery']");
      if (slot) {
        const html = renderBgmApiRelayPrompt(true) || renderBgmApiRetryNotice() || escapeHtml(state.error || "");
        if (slot.innerHTML !== html) slot.innerHTML = html;
      }
    }
    if (!state.settingsOpen && !state.collectionEditorOpen && existing) removeModal();
  }

  function addCurrentPageToWhitelist() {
    const candidate = getPreferredWhitelistCandidate();
    if (!candidate) {
      state.error = "没有找到可加入白名单的当前页面标识。";
      render();
      return;
    }
    if (!state.whitelist.includes(candidate)) {
      state.whitelist.push(candidate);
      state.whitelist = parseList(state.whitelist.join("\n"));
      writeListValue(STORAGE.whitelist, state.whitelist);
    }
    updateCurrentWhitelistLabel(candidate);
    state.message = `已加入白名单：${candidate}`;
    state.error = "";
    render();
    if (state.subjectId) loadSubjectBundle().catch(showError);
  }

  function ensureToken() {
    if (!state.token) throw new Error("请先点右上角设置 Bangumi Access Token");
  }

  function beginPanelLoad(total, label) {
    panelLoadProgress.loadId += 1;
    panelLoadProgress.total = total;
    panelLoadProgress.done = 0;
    panelLoadProgress.label = label || "";
    updatePanelProgressBar();
    return panelLoadProgress.loadId;
  }

  function advancePanelLoad(label, loadId) {
    if (loadId !== undefined && loadId !== panelLoadProgress.loadId) return;
    if (panelLoadProgress.total > 0 && panelLoadProgress.done < panelLoadProgress.total) {
      panelLoadProgress.done += 1;
    }
    if (label) panelLoadProgress.label = label;
    updatePanelProgressBar();
  }

  function finishPanelLoad(loadId) {
    if (loadId !== undefined && loadId !== panelLoadProgress.loadId) return;
    panelLoadProgress.total = 0;
    panelLoadProgress.done = 0;
    panelLoadProgress.label = "";
    updatePanelProgressBar();
  }

  function isSubjectDataLoading() {
    return Boolean(state.subjectId && !state.subject && !state.subjectSearchOpen && !state.error);
  }

  function isPanelLoadActive() {
    // A saved binding can exist in search-only mode without loading subject data.
    const fullPanelLoading = shouldRenderFullPanel()
      && (isSubjectDataLoading() || Boolean(state.busy && state.subjectId));
    return fullPanelLoading || Boolean(state.nonMainBusy);
  }

  function getPanelProgressState() {
    const active = isPanelLoadActive();
    const determinate = Boolean(state.subjectId) && panelLoadProgress.total > 0 && !state.nonMainBusy;
    const percent = determinate
      ? Math.max(6, Math.round((panelLoadProgress.done / panelLoadProgress.total) * 100))
      : 0;
    return { active, indeterminate: active && !determinate, percent };
  }

  function renderPanelProgressSlot() {
    const progress = getPanelProgressState();
    return `<div class="biligumi-progress-slot${progress.active ? " active" : ""}${progress.indeterminate ? " indeterminate" : ""}" aria-hidden="true"><div class="biligumi-load-bar" style="width:${progress.percent}%"></div></div>`;
  }

  function updatePanelProgressBar() {
    const panel = document.getElementById(PANEL_ID);
    if (!panel) return;
    const progress = getPanelProgressState();
    const slot = panel.querySelector(".biligumi-progress-slot");
    if (slot) {
      slot.classList.toggle("active", progress.active);
      slot.classList.toggle("indeterminate", progress.indeterminate);
      const bar = slot.querySelector(".biligumi-load-bar");
      if (bar) bar.style.width = `${progress.percent}%`;
    }
    const note = panel.querySelector(".biligumi-skel-note");
    if (note && panelLoadProgress.label) note.textContent = panelLoadProgress.label;
  }

  function renderSubjectLoadingSkeleton() {
    const label = panelLoadProgress.label || state.message || "正在读取 Bangumi 数据...";
    return `
      <div class="biligumi-loading-skeleton${state.token ? " with-token" : ""}">
        <div class="biligumi-skel-block biligumi-skel-line w-60"></div>
        <div class="biligumi-skel-block biligumi-skel-line w-40"></div>
        <div class="biligumi-skel-block biligumi-skel-buttons"></div>
        <div class="biligumi-skel-block biligumi-skel-stars"></div>
        <div class="biligumi-skel-grid">${Array.from({ length: 12 }, () => '<div class="biligumi-skel-block biligumi-skel-ep"></div>').join("")}</div>
        <div class="biligumi-skel-block biligumi-skel-score"></div>
        <div class="biligumi-skel-note">${escapeHtml(label)}</div>
      </div>
    `;
  }

  function stabilizePanelReserve(panel, measured) {
    const loading = panel && panel.classList.contains("biligumi-panel-loading");
    const collapsed = panel && panel.classList.contains("biligumi-panel-collapsed");
    const last = Number(window.__biligumiStableReserve) || 0;
    if (loading && !collapsed) {
      const peak = Math.max(measured, last);
      window.__biligumiStableReserve = peak;
      return peak;
    }
    window.__biligumiStableReserve = measured;
    return measured;
  }

  function setBusy(message) {
    state.busy = true;
    state.message = message;
    state.error = "";
    render();
  }

  function showError(error) {
    state.busy = false;
    state.error = error && error.message ? error.message : String(error);
    render();
  }

  function createBgmApiRelayScope(choice = "") {
    return { choice, closed: false };
  }

  function finishBgmApiRelayScope(scope) {
    scope.closed = true;
    // Promise.all can finish before its other reads exhaust their retries.
    if (state.apiRelayPrompt || bgmApiRetryRequests.size) {
      pruneBgmApiRelayPrompt();
      render();
    }
  }

  function isBgmApiRelayScopeActive(scope) {
    return !scope?.closed && scope?.choice !== "cancel"
      && (!scope?.origin || isBgmApiRetryContextCurrent(scope.origin, "subject"));
  }

  function replaceBgmApiRelayScope(previous, next) {
    previous.closed = true;
    // The replacement bundle reads the same subject, but may await /v0/me
    // before rejoining its public GETs. Keep those choices available meanwhile.
    for (const request of pendingRequests.values()) {
      if (!request.readOnly || request.cancelled || request.initialChoice !== next.choice) continue;
      const consumer = request.consumers.find((item) => item.relayScope === previous);
      if (consumer) {
        consumer.relayScope = next;
        consumer.reserved = true;
      }
    }
  }

  function isBgmApiRelayConsumerCurrent(consumer) {
    return isBgmApiRelayScopeActive(consumer.relayScope)
      && isBgmApiRetryContextCurrent(consumer.context, consumer.mode || "subject");
  }

  function pruneBgmApiRelayPrompt() {
    const pending = state.apiRelayPrompt;
    if (!pending) return null;
    for (const [request, resolve] of pending.waiters) {
      if (request.consumers.some(isBgmApiRelayConsumerCurrent)) continue;
      pending.waiters.delete(request);
      request.cancelled = true;
      resolve("cancel");
    }
    if (!pending.waiters.size) {
      removeBgmApiRelayPrompt();
      return null;
    }
    pending.authenticated = Array.from(pending.waiters.keys()).some((request) => request.authenticated);
    return pending;
  }

  function requestBgmApiFallbackChoice(request) {
    const consumers = request.consumers.filter(isBgmApiRelayConsumerCurrent);
    if (!consumers.length) {
      request.cancelled = true;
      return Promise.resolve("cancel");
    }
    const chosen = consumers.find((consumer) => !consumer.reserved && consumer.relayScope?.choice);
    if (chosen) return Promise.resolve(chosen.relayScope.choice);

    const previous = pruneBgmApiRelayPrompt();
    const pending = previous || { authenticated: false, returnFocus: document.activeElement, waiters: new Map() };
    const needsRender = !previous || (request.authenticated && !pending.authenticated);
    const result = new Promise((resolve) => pending.waiters.set(request, resolve));
    if (!previous) {
      state.apiRelayRetryNotice = null;
      state.apiRelayPrompt = pending;
      document.addEventListener("keydown", handleBgmApiRelayKeydown, true);
    }
    if (request.authenticated) pending.authenticated = true;
    if (state.panelCollapsed && shouldRenderFullPanel()) {
      settleBgmApiRelayPrompt("cancel", { preserveNotice: true });
    } else if (needsRender) {
      mountBgmApiRelayPrompt();
    }
    return result;
  }

  function renderBgmApiRelayPrompt(inEditor = false) {
    if (Boolean(state.collectionEditorOpen) !== inEditor) return "";
    const pending = pruneBgmApiRelayPrompt();
    if (!pending) return "";
    const authDetail = pending.authenticated
      ? "本次失败的请求需要认证，切换后会立即把 Authorization 请求头中的 Bangumi Access Token 发往所选第三方。"
      : "本次请求可能不需要认证，但后续带 Token 的请求仍会有相同风险。";
    return [
      '<div id="' + API_RELAY_ID + '" class="biligumi-api-relay-inline"><div class="biligumi-api-relay-card" data-action="noop" role="alert" aria-labelledby="biligumi-api-relay-title" aria-describedby="biligumi-api-relay-warning">',
      '<div id="biligumi-api-relay-title" class="biligumi-api-relay-title">无法连接官方 Bangumi API</div>',
      '<div class="biligumi-api-relay-text">已多次尝试 api.bgm.tv，请求超时或无法到达。你可以重试官方接口，或手动选择一个第三方中继，仅重试当前这批失败的请求。</div>',
      '<div id="biligumi-api-relay-warning" class="biligumi-api-relay-warning">危险：切换中继后，Bangumi Access Token、Authorization 请求头、收藏和进度等 API 请求内容会经过第三方服务器。对方可能读取或记录这些信息；这不是 Bangumi 官方服务。' + escapeHtml(authDetail) + ' 请只在你信任该站点时继续。</div>',
      '<div class="biligumi-api-relay-help">未启用设置中的自动回退时，不会自动选择或记住中继。点击红色按钮即代表你明确同意仅为当前这批失败请求使用对应第三方地址。</div>',
      '<div class="biligumi-api-relay-actions">',
      '<button type="button" class="biligumi-button" data-action="dismiss-api-relay">稍后再说</button>',
      '<button type="button" class="biligumi-button primary" data-action="retry-official-api">重试官方 API</button>',
      '<button type="button" class="biligumi-button danger" data-action="use-api-relay" data-relay="api.bgmapi.com" aria-describedby="biligumi-api-relay-warning">使用 api.bgmapi.com</button>',
      '</div>',
      '</div>',
      '</div>',
    ].join("");
  }

  function getCurrentBgmApiRelayRetryNotice() {
    const notice = state.apiRelayRetryNotice;
    if (notice && !isBgmApiRetryContextCurrent(notice.context, notice.mode)) {
      state.apiRelayRetryNotice = null;
      return null;
    }
    return notice;
  }

  function renderBgmApiRelayRetryNotice() {
    const notice = getCurrentBgmApiRelayRetryNotice();
    if (!notice || state.apiRelayPrompt) return "";
    const authDetail = notice.authenticated
      ? "中继请求会把 Authorization 请求头中的 Bangumi Access Token 发往第三方。"
      : "本次请求可能不需要认证，但后续带 Token 的请求仍有相同风险。";
    return [
      '<div id="' + API_RELAY_ID + '" class="biligumi-api-relay-inline"><div class="biligumi-api-relay-card" data-action="noop" role="alert" aria-labelledby="biligumi-api-relay-title" aria-describedby="biligumi-api-relay-warning">',
      '<div id="biligumi-api-relay-title" class="biligumi-api-relay-title">官方 Bangumi API 连接失败</div>',
      '<div class="biligumi-api-relay-text">面板折叠时已取消上一批等待中的请求。你可以重新尝试官方接口，或明确选择第三方中继重新加载当前面板数据。</div>',
      '<div id="biligumi-api-relay-warning" class="biligumi-api-relay-warning">危险：第三方服务器可能读取或记录 Token、Authorization 请求头、收藏、评分和进度等请求内容。' + escapeHtml(authDetail) + ' 请只在你信任该站点时继续。</div>',
      '<div class="biligumi-api-relay-actions">',
      '<button type="button" class="biligumi-button" data-action="dismiss-api-relay-retry">不再提示</button>',
      '<button type="button" class="biligumi-button primary" data-action="retry-official-api-notice">重试官方 API</button>',
      '<button type="button" class="biligumi-button danger" data-action="use-api-relay-notice" data-relay="api.bgmapi.com" aria-describedby="biligumi-api-relay-warning">使用 api.bgmapi.com</button>',
      '</div>',
      '</div>',
      '</div>',
    ].join("");
  }

  function dismissBgmApiRelayRetryNotice() {
    state.apiRelayRetryNotice = null;
    render();
  }

  async function retryBgmApiRelayNotice(choice = "") {
    const notice = getCurrentBgmApiRelayRetryNotice();
    if (!notice || (choice && choice !== "official" && !Object.prototype.hasOwnProperty.call(BGM_API_RELAYS, choice))) return;
    state.apiRelayRetryNotice = null;
    render();
    const relayScope = createBgmApiRelayScope(choice);
    if (notice.mode === "preview") {
      retryNonMainPreviewSearch(relayScope, notice.keyword);
    } else if (notice.mode === "search") {
      await searchSubjects({ relayScope, keyword: notice.keyword });
    } else {
      await loadSubjectBundle(relayScope);
    }
  }

  function mountBgmApiRelayPrompt() {
    if (!state.apiRelayPrompt) return;
    render();
    const wrapper = document.getElementById(API_RELAY_ID);
    const retry = wrapper && wrapper.querySelector('[data-action="retry-official-api"]');
    if (retry && retry.focus) retry.focus();
  }

  function handleBgmApiRelayKeydown(event) {
    const wrapper = document.getElementById(API_RELAY_ID);
    if (!wrapper || !event || event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    settleBgmApiRelayPrompt("cancel");
  }

  function settleBgmApiRelayPrompt(choice, options = {}) {
    const pending = pruneBgmApiRelayPrompt();
    if (!pending) return;
    const allowed = choice === "official" || Object.prototype.hasOwnProperty.call(BGM_API_RELAYS, choice);
    state.apiRelayRetryNotice = null;
    if (options.preserveNotice) {
      const consumers = Array.from(pending.waiters.keys()).flatMap((request) => request.consumers.filter(isBgmApiRelayConsumerCurrent));
      const failed = consumers.find((consumer) => consumer.mode === "search")
        || consumers.find((consumer) => consumer.mode === "preview") || consumers[0];
      state.apiRelayRetryNotice = {
        authenticated: pending.authenticated,
        mode: failed.mode || (state.subjectId ? "subject" : (state.nonMainBusy || state.nonMainKeyword ? "preview" : "search")),
        keyword: failed.keyword,
        context: failed.context,
      };
    }
    for (const [request, resolve] of pending.waiters) {
      // A header refresh must not replay a pending collection write.
      const decision = allowed && (!options.readsOnly || request.readOnly) ? choice : "cancel";
      request.cancelled = decision === "cancel";
      for (const consumer of request.consumers) {
        // Only a load that has actually requested these data inherits consent.
        if (!consumer.reserved && consumer.relayScope && isBgmApiRelayConsumerCurrent(consumer)) consumer.relayScope.choice = decision;
      }
      resolve(decision);
    }
    pending.waiters.clear();
    removeBgmApiRelayPrompt();
    render();
    if (pending.returnFocus && pending.returnFocus.isConnected && pending.returnFocus.focus) pending.returnFocus.focus();
  }

  function removeBgmApiRelayPrompt() {
    const pending = state.apiRelayPrompt;
    if (pending) {
      state.apiRelayPrompt = null;
      document.removeEventListener("keydown", handleBgmApiRelayKeydown, true);
      for (const [request, resolve] of pending.waiters) {
        request.cancelled = true;
        resolve("cancel");
      }
    }
    const existing = document.getElementById(API_RELAY_ID);
    if (existing) existing.remove();
  }

  function beginCollectionWrite(path, body, origin) {
    // Only overlapping edits must wait. An older retry never owns a newer field.
    const fields = Array.isArray(body?.episode_id) ? body.episode_id : Object.keys(body || {});
    const keys = (fields.length ? fields : ["*"]).map((field) => path + ":" + field);
    const active = state.collectionWriteScopes;
    const predecessors = new Set();
    const scope = {
      origin, closed: false, transport: null, uncertain: false,
      release() {
        for (const key of keys) if (active.get(key) === scope) active.delete(key);
      },
    };
    for (const key of keys) {
      const previous = active.get(key);
      if (previous && previous !== scope) {
        previous.closed = true;
        if (previous.transport) predecessors.add(previous.transport);
      }
      active.set(key, scope);
    }
    if (predecessors.size) scope.transport = Promise.allSettled(predecessors);
    if (state.apiRelayPrompt) pruneBgmApiRelayPrompt();
    return scope;
  }

  async function hasAutomaticRelayConsent() {
    if (!state.apiRelayAutoFallbackEnabled) return false;
    try {
      const enabled = await readValueFresh(STORAGE.apiRelayAutoFallback, "0");
      return enabled === "1" && state.apiRelayAutoFallbackEnabled;
    } catch (_error) {
      return false;
    }
  }

  function bgmRequest(path, options = {}) {
    const method = options.method || "GET";
    const url = buildBgmApiUrl(path, API_BASE);
    const data = options.body ? JSON.stringify(options.body) : undefined;
    const shouldDedup = options.dedup === true || (options.dedup !== false && method === "GET");
    const authToken = options.authToken != null ? String(options.authToken || "") : String(state.token || "");
    const authKey = options.auth ? `auth:${authToken}` : "public";
    const retryContext = captureBgmApiRetryContext();
    const isWrite = options.auth && /^(POST|PATCH|DELETE)$/i.test(method) && path.startsWith("/v0/users/-/collections/");
    if (isWrite && authToken !== retryContext.token) return Promise.reject(new Error("账号已切换，写入已取消。"));
    const writeScope = isWrite ? beginCollectionWrite(path, options.body, retryContext) : null;
    const retryScope = writeScope || (options.relayScope && typeof options.relayScope === "object" ? options.relayScope : null);
    // Later pages of the same load must keep its original route, subject and account.
    if (retryScope && !retryScope.origin) retryScope.origin = retryContext;
    if (!isBgmApiRelayScopeActive(retryScope)) return Promise.reject(new Error("这批 Bangumi API 请求已结束。"));
    const forcedRetryChoice = retryScope?.choice || "";
    const dedupKey = `${method} ${url} ${authKey} ${forcedRetryChoice || "default"} ${data || ""}`;
    const consumer = {
      context: retryContext, relayScope: retryScope,
      mode: options.relayMode, keyword: options.relayKeyword,
    };
    const shared = !isWrite && shouldDedup && pendingRequests.get(dedupKey);
    if (shared && !shared.cancelled) {
      // One transport can still serve a new panel after its original load ends.
      const reservation = retryScope && shared.consumers.find((item) => item.reserved && item.relayScope === retryScope);
      if (reservation) Object.assign(reservation, consumer, { reserved: false });
      else shared.consumers.push(consumer);
      return applyBgmApiRequestScope(shared, retryScope);
    }

    const request = {
      promise: null, imageRelayBase: "", initialChoice: forcedRetryChoice,
      consumers: [consumer], authenticated: Boolean(options.auth),
      readOnly: method === "GET" || (method === "POST" && path.startsWith("/v0/search/")),
    };
    const requestOptions = { ...options, authToken, writeScope, retryContext: consumer.context, relayConsumers: request.consumers };
    let requestBase = forcedRetryChoice && forcedRetryChoice !== "official" ? BGM_API_RELAYS[forcedRetryChoice] : API_BASE;
    const officialRequestOptions = state.apiRelayAutoFallbackEnabled
      ? { ...requestOptions, maxRetries: 0, requestTimeoutMs: BGM_API_AUTO_FALLBACK_PROBE_TIMEOUT_MS }
      : requestOptions;
    const promise = (forcedRetryChoice && forcedRetryChoice !== "official"
      ? bgmRequestWithRetry(method, buildBgmApiUrl(path, BGM_API_RELAYS[forcedRetryChoice]), data, requestOptions)
      : bgmRequestWithRetry(method, url, data, officialRequestOptions)).catch(async (error) => {
      if (!isRelayEligibleTransportError(error) || forcedRetryChoice || writeScope?.closed) throw error;
      const automaticRelay = state.apiRelayAutoFallbackEnabled && await hasAutomaticRelayConsent();
      const choice = automaticRelay ? "api.bgmapi.com" : await requestBgmApiFallbackChoice(request);
      if (choice === "cancel" || !request.consumers.some((item) => isBgmApiRelayScopeActive(item.relayScope))) throw error;
      const retryBase = choice === "official" ? API_BASE : BGM_API_RELAYS[choice];
      if (!retryBase) throw error;
      requestBase = retryBase;
      return bgmRequestWithRetry(method, buildBgmApiUrl(path, retryBase), data, { ...requestOptions, replay: true, automaticRelay });
    }).then((response) => {
      request.imageRelayBase = requestBase === API_BASE ? "" : requestBase;
      return response;
    });
    request.promise = promise;
    if (!isWrite && shouldDedup) {
      pendingRequests.set(dedupKey, request);
      const forget = () => {
        if (pendingRequests.get(dedupKey) === request) pendingRequests.delete(dedupKey);
      };
      promise.then(() => window.setTimeout(forget, REQUEST_DEDUP_TTL), forget);
    }
    const result = applyBgmApiRequestScope(request, retryScope);
    return writeScope ? trackCollectionWrite(result.finally(writeScope.release)) : result;
  }

  function applyBgmApiRequestScope(request, relayScope) {
    if (!relayScope) return request.promise;
    return request.promise.then((response) => {
      // Every consumer of a shared request must inherit its successful source.
      if (request.imageRelayBase) relayScope.imageRelayBase = request.imageRelayBase;
      return response;
    });
  }

  function buildBgmApiUrl(path, baseUrl = API_BASE) {
    const normalizedPath = String(path || "");
    const allowedBases = new Set([API_BASE, ...Object.values(BGM_API_RELAYS)]);
    if (!normalizedPath.startsWith("/v0/") || !allowedBases.has(baseUrl)) {
      throw new Error("Blocked Bangumi API target");
    }
    return `${baseUrl}${normalizedPath}`;
  }

  function trackCollectionWrite(promise) {
    state.collectionWriteCount = (state.collectionWriteCount || 0) + 1;
    state.collectionWriteVersion = (state.collectionWriteVersion || 0) + 1;
    state.subjectBundleContext = null;
    return Promise.resolve(promise).finally(() => {
      state.collectionWriteCount -= 1;
      state.collectionWriteVersion += 1;
      // A read that raced this write cannot become a reusable snapshot.
      state.subjectBundleContext = null;
    });
  }

  async function bgmRequestPagedData(path, options = {}) {
    const { pageSize = 100, ...requestOptions } = options;
    const limit = Math.max(1, Math.min(1000, Number(pageSize) || 100));
    let offset = 0;
    let total = null;
    const data = [];

    for (;;) {
      const response = await bgmRequest(appendQuery(path, { limit, offset }), requestOptions);
      if (!response) break;
      const pageData = Array.isArray(response.data) ? response.data : [];
      data.push(...pageData);

      const responseTotal = Number(response.total);
      if (Number.isFinite(responseTotal)) total = responseTotal;
      const responseLimit = Math.max(1, Number(response.limit) || limit);
      const responseOffset = Math.max(0, Number(response.offset) || offset);

      if (!pageData.length) break;
      if (total != null && data.length >= total) break;
      if (pageData.length < responseLimit && total == null) break;
      offset = responseOffset + responseLimit;
      if (offset <= responseOffset) break;
    }

    return {
      data,
      total: total == null ? data.length : total,
      limit,
      offset: 0,
    };
  }

  function appendQuery(path, params) {
    const query = Object.entries(params)
      .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(value)}`)
      .join("&");
    return `${path}${path.includes("?") ? "&" : "?"}${query}`;
  }

  async function assertBgmReplayAllowed(options) {
    const { auth, authToken, automaticRelay, relayConsumers } = options;
    if (auth && authToken && (await readValueFresh(STORAGE.token, "")) !== authToken) {
      throw new Error("Access Token 已更改，重试已取消。");
    }
    if (automaticRelay && !(await hasAutomaticRelayConsent())) {
      throw new Error("自动回退已关闭，重试已取消。");
    }
    if ((auth && authToken !== String(state.token || ""))
      || (relayConsumers && !relayConsumers.some((item) => isBgmApiRelayScopeActive(item.relayScope)))) {
      throw new Error("这批 Bangumi API 请求已结束。");
    }
  }

  async function verifyTimedOutCollectionWrite(url, data, options) {
    // A timeout may mean a lost response. Read from the approved origin without
    // using the GET cache or recursively prompting for another fallback.
    const { origin, pathname } = new URL(url);
    const body = JSON.parse(data);
    const read = async (path) => {
      await assertBgmReplayAllowed(options);
      return bgmRequestOnce("GET", buildBgmApiUrl(path, origin), undefined, {
        auth: true, authToken: options.authToken, allow404: true,
      });
    };
    if (Array.isArray(body.episode_id)) {
      const wanted = new Set(body.episode_id.map(Number));
      let offset = 0;
      while (wanted.size) {
        const page = await read(pathname + "?episode_type=0&limit=200&offset=" + offset);
        const entries = page?.data;
        if (!Array.isArray(entries) || (!entries.length && offset < page.total)) {
          throw new Error("写入超时，未能完整读取章节进度。请刷新后核对。");
        }
        for (const entry of entries) {
          const id = Number(entry.episode?.id);
          if (wanted.has(id) && Number(entry.type) !== Number(body.type)) return false;
          wanted.delete(id);
        }
        offset += entries.length;
        if (!entries.length || (page.total == null ? entries.length < (page.limit || 200) : offset >= page.total)) break;
      }
      return !wanted.size || Number(body.type) === 0;
    }
    const username = state.username || (await read("/v0/me"))?.username;
    if (!username) throw new Error("写入超时，无法确认当前账号。请刷新后检查收藏。");
    const collection = await read(pathname.replace("/users/-/", "/users/" + encodeURIComponent(username) + "/"));
    if (collection && !Number(collection.type)) throw new Error("写入超时，未能读取收藏状态。请刷新后核对。");
    return collectionMatchesPatch(collection, body);
  }

  async function bgmRequestWithRetry(method, url, data, options) {
    const maxRetries = Number.isInteger(options.maxRetries) ? Math.max(0, options.maxRetries) : REQUEST_MAX_RETRIES;
    const retryId = {};
    const context = options.retryContext || captureBgmApiRetryContext();
    const canRetry = () => !options.relayConsumers || options.relayConsumers.some((item) => isBgmApiRelayScopeActive(item.relayScope));
    const write = options.writeScope;
    const waiting = !options.replay && write?.transport;
    try {
      if (waiting) await waiting;
      for (let attempt = 0; ; attempt += 1) {
        if (write?.uncertain) {
          if (await verifyTimedOutCollectionWrite(url, data, options)) return null;
          write.uncertain = false;
        }
        if (waiting || attempt || options.replay) await assertBgmReplayAllowed(options);
        try {
          const transport = bgmRequestOnce(method, url, data, options);
          if (write) write.transport = transport;
          return await transport;
        } catch (error) {
          if (write && error.transportKind === "timeout") write.uncertain = true;
          if (!isRetryableApiError(error) || attempt >= maxRetries || !canRetry()) throw error;
          const message = error.transportKind === "timeout"
            ? "Bangumi API 请求超时，正在自动重试…"
            : "Bangumi API 请求暂时失败，正在自动重试…";
          bgmApiRetryRequests.set(retryId, { context, consumers: options.relayConsumers, message });
          render();
          await sleep(REQUEST_RETRY_BASE_MS * Math.pow(2, attempt));
          if (!canRetry()) throw error;
        }
      }
    } finally {
      if (bgmApiRetryRequests.delete(retryId)) render();
    }
  }

  function bgmRequestOnce(method, url, data, options) {
    const headers = {
      "Accept": "application/json",
      "Content-Type": "application/json",
      "User-Agent": `biligumi-connector/${SCRIPT_VERSION} (https://github.com/krkr521/biligumi-connector)`,
    };
    if (options.auth) headers.Authorization = `Bearer ${options.authToken != null ? options.authToken : state.token}`;

    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method,
        url,
        headers,
        data,
        responseType: "json",
        timeout: Number(options.requestTimeoutMs) > 0 ? Number(options.requestTimeoutMs) : BGM_API_REQUEST_TIMEOUT_MS,
        onload: (response) => {
          if (!isExpectedBgmApiFinalUrl(response.finalUrl, url)) {
            reject(new Error("Bangumi API 请求发生了跨站重定向，已拒绝响应；Token 可能已被第三方转发，请立即吊销并重新生成。"));
            return;
          }
          if (options.allow404 && response.status === 404) {
            resolve(null);
            return;
          }
          if (options.expectNoContent && response.status === 204) {
            resolve(null);
            return;
          }
          if (response.status < 200 || response.status >= 300) {
            reject(makeApiError(response));
            return;
          }
          resolve(response.response || tryParseJson(response.responseText) || {});
        },
        onerror: () => reject(makeNetworkError("Bangumi API 请求失败，可能是网络或 userscript 跨域权限问题", "connection")),
        ontimeout: () => reject(makeNetworkError("Bangumi API 请求超时", "timeout")),
      });
    });
  }

  function bgmWebRequest(path) {
    const url = `${BGM_WEB_BASE}${path}`;
    return new Promise((resolve, reject) => {
      GM_xmlhttpRequest({
        method: "GET",
        url,
        headers: {
          "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
          "User-Agent": `biligumi-connector/${SCRIPT_VERSION} (https://github.com/krkr521/biligumi-connector)`,
        },
        anonymous: false,
        withCredentials: true,
        timeout: 30000,
        onload: (response) => {
          if (response.status < 200 || response.status >= 400) {
            reject(new Error(`Bangumi 网页请求返回 ${response.status}`));
            return;
          }
          resolve(response.responseText || "");
        },
        onerror: () => reject(makeNetworkError("Bangumi 网页请求失败，可能是网络或 userscript 跨域权限问题")),
        ontimeout: () => reject(makeNetworkError("Bangumi 网页请求超时")),
      });
    });
  }

  function makeApiError(response) {
    const error = new Error(extractApiError(response));
    error.status = Number(response.status) || 0;
    const retryAfterSeconds = parseRetryAfterSeconds(response);
    if (retryAfterSeconds != null) error.retryAfterSeconds = retryAfterSeconds;
    return error;
  }

  function parseRetryAfterSeconds(response) {
    const headers = String(response && response.responseHeaders || "");
    const match = headers.match(/^\s*retry-after\s*:\s*(.+?)\s*$/im);
    if (!match) return null;
    const value = match[1];
    if (/^\d+(?:\.\d+)?$/.test(value)) return Number(value);
    const date = Date.parse(value);
    if (Number.isFinite(date)) return Math.max(0, (date - Date.now()) / 1000);
    return null;
  }

  function isExpectedBgmApiFinalUrl(finalUrl, requestedUrl) {
    try {
      const requested = new URL(String(requestedUrl || ""));
      if (!finalUrl) return requested.origin === API_BASE;
      const actual = new URL(String(finalUrl || ""));
      return requested.origin === actual.origin && requested.pathname === actual.pathname;
    } catch (_error) {
      return false;
    }
  }

  function makeNetworkError(message, transportKind = "connection") {
    const error = new Error(message);
    error.status = 0;
    error.transportKind = transportKind;
    error.isTransportFailure = true;
    return error;
  }

  function isRelayEligibleTransportError(error) {
    return Boolean(
      error
      && error.isTransportFailure === true
      && (error.transportKind === "connection" || error.transportKind === "timeout")
    );
  }

  function parseBangumiWebUsername(html) {
    const match = String(html || "").match(/\bCHOBITS_USERNAME\s*=\s*'((?:\\'|[^'])*)'/);
    return match ? decodeJsString(match[1]).trim() : "";
  }

  function parseSubjectRemoveHash(html, subjectId) {
    const id = String(Number(subjectId));
    const text = String(html || "");
    const escapedId = id.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const callPattern = new RegExp(`eraseSubjectCollect\\(\\s*${escapedId}\\s*,\\s*'((?:\\\\'|[^'])+)'\\s*\\)`);
    const callMatch = text.match(callPattern);
    if (callMatch) return decodeJsString(callMatch[1]);
    const hrefPattern = new RegExp(`/subject/${escapedId}/remove\\?gh=([^"'&\\s<>]+)`);
    const hrefMatch = text.match(hrefPattern);
    return hrefMatch ? decodeURIComponent(hrefMatch[1]) : "";
  }

  function decodeJsString(value) {
    return String(value || "")
      .replace(/\\u([0-9a-fA-F]{4})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/\\x([0-9a-fA-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)))
      .replace(/\\'/g, "'")
      .replace(/\\"/g, '"')
      .replace(/\\\\/g, "\\");
  }

  function isRetryableApiError(error) {
    const status = Number(error && error.status);
    return status === 0 || status >= 500;
  }

  function extractApiError(response) {
    const data = response.response || tryParseJson(response.responseText) || {};
    return data.description || data.title || data.message || `Bangumi API 返回 ${response.status}`;
  }

  function getPageKey() {
    return getOfficialBangumiSectionBindingKey() || getStableBiliSubjectKey() || getCurrentRouteKey();
  }

  function getCurrentRouteSelectionKey() {
    const routeKey = getCurrentRouteKey();
    return /\/video\/BV[\w]+/i.test(routeKey)
      ? `${routeKey.toUpperCase()}:p${getCurrentPartNoFromUrl() || 1}`
      : routeKey;
  }

  function getCurrentRouteKey() {
    const url = new URL(location.href);
    const match = url.pathname.match(/\/bangumi\/play\/(ss\d+|ep\d+|md\d+)|\/video\/(BV[\w]+)/i);
    return match ? match[0] : url.pathname;
  }

  function isSupportedWatchPage() {
    return /\/video\//i.test(location.pathname) || isOfficialBangumiPage();
  }

  function isOfficialBangumiPage() {
    return /\/bangumi\/play\//i.test(location.pathname);
  }

  function getStableBiliSubjectKey() {
    const initial = getPageInitialState();
    const mediaInfo = initial.mediaInfo || initial.media_info || {};
    const seasonId = initial.season_id || mediaInfo.season_id || mediaInfo.seasonId || mediaInfo.season_id_str;
    const mediaId = initial.media_id || mediaInfo.media_id || mediaInfo.mediaId || mediaInfo.media_id_str;
    const pathSeason = getPathToken("ss");
    const pathMedia = getPathToken("md");
    if (pathSeason) return `bili:ss${stripBiliPrefix(pathSeason, "ss")}`;
    if (pathMedia) return `bili:md${stripBiliPrefix(pathMedia, "md")}`;
    const liveMediaId = getOfficialBangumiMediaIdFromDom();
    if (liveMediaId) return `bili:md${liveMediaId}`;
    if (isOfficialBangumiPage()) {
      const domMediaIds = Array.from(document.querySelectorAll("a[href*='/bangumi/media/md']"))
        .map((node) => String(node.getAttribute("href") || "").match(/\/bangumi\/media\/md(\d+)/i)?.[1] || "")
        .filter(Boolean)
        .filter((value, index, list) => list.indexOf(value) === index);
      // On EP routes __INITIAL_STATE__ can belong to the previously selected
      // season. Multiple live media identities without a canonical title link
      // are ambiguous, so do not fall back to that potentially stale state.
      if (domMediaIds.length > 1) return "";
    }
    const season = seasonId;
    const media = mediaId;
    if (season) return `bili:ss${stripBiliPrefix(season, "ss")}`;
    if (media) return `bili:md${stripBiliPrefix(media, "md")}`;
    return "";
  }

  function getOfficialBangumiMediaIdFromDom() {
    if (!isOfficialBangumiPage()) return "";
    const titleLink = document.querySelector("a[class*='mediainfo_mediaTitle'][href*='/bangumi/media/md']");
    const titleHref = String(titleLink && titleLink.getAttribute("href") || "");
    const titleMatch = titleHref.match(/\/bangumi\/media\/md(\d+)/i);
    if (titleMatch) return titleMatch[1];
    const ids = [];
    for (const node of Array.from(document.querySelectorAll("a[href*='/bangumi/media/md']"))) {
      const match = String(node.getAttribute("href") || "").match(/\/bangumi\/media\/md(\d+)/i);
      if (match) ids.push(match[1]);
    }
    const unique = ids.filter((value, index, list) => list.indexOf(value) === index);
    // Multiple different media links: do not guess from document order.
    return unique.length === 1 ? unique[0] : "";
  }

  function getOfficialBangumiSectionBindingKey() {
    return getOfficialBangumiSectionBindingKeys()[0] || "";
  }

  function getOfficialBangumiBaseBindingKeys() {
    if (!isOfficialBangumiPage()) return [];
    const liveKeys = [];
    const pathSeason = getPathToken("ss");
    const pathMedia = getPathToken("md");
    if (pathMedia) liveKeys.push(`bili:md${stripBiliPrefix(pathMedia, "md")}`);
    const mediaId = getOfficialBangumiMediaIdFromDom();
    if (mediaId) liveKeys.push(`bili:md${mediaId}`);
    if (pathSeason) liveKeys.push(`bili:ss${stripBiliPrefix(pathSeason, "ss")}`);
    if (liveKeys.length) return liveKeys.filter((value, index, list) => list.indexOf(value) === index);
    const fallbackKey = getStableBiliSubjectKey();
    return fallbackKey ? [fallbackKey] : [];
  }

  function getOfficialBangumiSectionBindingKeys() {
    const sectionTitle = getOfficialBangumiDistinctSectionTitle();
    if (!sectionTitle) return [];
    const sectionToken = normalizeBindingToken(sectionTitle);
    if (!sectionToken) return [];
    // Only live URL/DOM bases participate when available. This prevents stale
    // __INITIAL_STATE__ from carrying a previous season into a SPA switch.
    return getOfficialBangumiBaseBindingKeys()
      .map((baseKey) => `${baseKey}|section:${sectionToken}`);
  }

  function getTitleBindingKey() {
    const titleToken = getTitleBindingTitleToken();
    if (!titleToken) return "";
    const owner = getPageOwnerInfo();
    const ownerKey = owner.mid || owner.uid || owner.name || "";
    return `title:${normalizeBindingToken(ownerKey)}|${titleToken}`;
  }

  function getTitleBindingTitleToken() {
    return getTitleBindingInfo().token;
  }

  function getTitleBindingInfo() {
    const rawTitle = getPageTitle();
    const sourceTitle = shouldUseRawTitleForPreview(rawTitle)
      ? rawTitle
      : getOfficialBangumiContextTitle() || getSeriesTitle() || rawTitle;
    const cleanedTitle = resolveCurrentPageTitle(rawTitle);
    const seasonNo = getTitleSeasonNumber(sourceTitle)
      || getTitleSeasonNumber(getSeriesTitle())
      || getTitleSeasonNumber(rawTitle);
    const sourceToken = normalizeTitleMatchToken(sourceTitle);
    const token = normalizeBindingToken(cleanedTitle);
    const matchToken = normalizeTitleMatchToken(cleanedTitle);
    const suspiciousToken = /^(?:(?:第)?\d+(?:话|話|集)?|第|话|話|集|pv\d*|op\d*|ed\d*|预告|預告|番宣|动画|動畫|动漫|動漫|新番)$/i.test(matchToken);
    const sourceLength = Array.from(sourceToken).length;
    const cleanedLength = Array.from(matchToken).length;
    const retainedRatio = sourceLength ? cleanedLength / sourceLength : 0;
    let confidence = 1;
    if (!matchToken) confidence = 0;
    else if (suspiciousToken) confidence = 0.1;
    else if (cleanedLength <= 2) confidence = 0.35;
    else if (sourceLength >= 8 && cleanedLength <= 3) confidence = 0.4;
    else if (sourceLength >= 12 && cleanedLength <= 6 && retainedRatio < 0.28) confidence = 0.5;
    return { sourceTitle, cleanedTitle, token, matchToken, seasonNo, confidence, lowConfidence: confidence < 0.6,
      subdivisionTitles: [sourceTitle, getSeriesTitle(), rawTitle].filter(Boolean) };
  }

  function canReuseTitleBinding(subjectId) {
    const titleInfo = getTitleBindingInfo();
    const evidence = state.bindingSubjects && state.bindingSubjects[String(subjectId)];
    const names = evidence && Array.isArray(evidence.names) ? evidence.names : [];
    const currentSeason = titleInfo.seasonNo || getTitleSeasonNumber(titleInfo.sourceTitle);
    const evidenceSeasons = names.map(getTitleSeasonNumber).filter((value) => value > 0);
    const seasonConflict = currentSeason > 1
      ? !evidenceSeasons.includes(currentSeason)
      : evidenceSeasons.length > 0 && !evidenceSeasons.includes(currentSeason || 1);
    if (seasonConflict || hasTitleSubdivisionConflict(titleInfo.subdivisionTitles || titleInfo.sourceTitle, names)) {
      state.bindingGuardMessage = "当前视频的季度或篇章与已有标题绑定不一致或缺少对应证据，已暂停自动绑定；请确认正确的 Bangumi 条目。";
      state.message = state.bindingGuardMessage;
      return false;
    }
    if (!titleInfo.lowConfidence) {
      if (state.message === state.bindingGuardMessage) state.message = "";
      state.bindingGuardMessage = "";
      return true;
    }
    if (doesCurrentTitleMatchSubjectEvidence(evidence, titleInfo)) {
      if (state.message === state.bindingGuardMessage) state.message = "";
      state.bindingGuardMessage = "";
      return true;
    }
    const hasEvidence = evidence && Array.isArray(evidence.names) && evidence.names.length;
    state.bindingGuardMessage = hasEvidence
      ? "检测到低置信度标题，且完整标题与已记录的 Bangumi 名称/别名不一致，已暂停自动绑定；请搜索并确认正确条目。"
      : "检测到低置信度标题，但旧绑定缺少 Bangumi 名称/别名资料，已暂停自动绑定；请搜索并确认正确条目。";
    state.message = state.bindingGuardMessage;
    return false;
  }

  function doesCurrentTitleMatchSubjectEvidence(evidence, titleInfo = getTitleBindingInfo()) {
    const names = evidence && Array.isArray(evidence.names) ? evidence.names : [];
    if (!names.length) return false;
    const rawTitle = getPageTitle();
    const normalizedRawTitle = normalizeTitleText(rawTitle);
    const fullTitles = [getOfficialBangumiContextTitle(), getSeriesTitle(), rawTitle].filter(Boolean);
    const candidates = [
      getOfficialBangumiContextTitle(),
      getSeriesTitle(),
      rawTitle,
      titleInfo.cleanedTitle,
      state.pageTitle,
      extractAnimeWorkTitle(normalizedRawTitle),
      extractQuotedWorkTitle(normalizedRawTitle),
    ].map(normalizeTitleMatchToken).filter(Boolean);
    return names.some((name) => {
      const subjectName = normalizeTitleMatchToken(name);
      if (fullTitles.some((fullTitle) => hasTitleSeasonConflict(fullTitle, name))) return false;
      return candidates.some((candidate) => isTitleEvidenceMatch(candidate, subjectName));
    });
  }

  function isTitleEvidenceMatch(candidate, subjectName) {
    if (!candidate || !subjectName) return false;
    if (hasTitleSeasonConflict(candidate, subjectName)) return false;
    if (candidate === subjectName) return true;
    const candidateLength = Array.from(candidate).length;
    const nameLength = Array.from(subjectName).length;
    if (nameLength >= 3 && candidate.includes(subjectName)) return true;
    if (candidateLength >= 4 && subjectName.includes(candidate) && candidateLength / nameLength >= 0.65) return true;
    const lengthRatio = Math.min(candidateLength, nameLength) / Math.max(candidateLength, nameLength);
    return candidateLength >= 4 && nameLength >= 4 && lengthRatio >= 0.6 && getTitleBigramDice(candidate, subjectName) >= 0.78;
  }

  function getTitleSubdivisionInfo(value) {
    const titles = Array.isArray(value) ? value : [value];
    const words = { one: 1, first: 1, two: 2, second: 2, three: 3, third: 3, four: 4, fourth: 4, five: 5, fifth: 5, six: 6, sixth: 6, seven: 7, seventh: 7, eight: 8, eighth: 8, nine: 9, ninth: 9, ten: 10, tenth: 10, eleven: 11, eleventh: 11, twelve: 12, twelfth: 12 };
    const cn = "(?:\\d{1,2}|[一二两兩三四五六七八九十]{1,3})";
    const en = "(?:\\d{1,2}(?:st|nd|rd|th)?|" + Object.keys(words).join("|") + "|[ivxlcdm]+)";
    const ordinal = "(?:\\d{1,2}(?:st|nd|rd|th)|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|[ivxlcdm]+)";
    const patterns = [
      new RegExp("(?<![a-z0-9])(?:part|cour)\\s*[:._-]?\\s*(" + en + ")(?=$|[^a-z0-9])", "gu"),
      new RegExp("(?<![a-z0-9])(" + ordinal + ")\\s*(?:part|cour)\\b", "gu"),
      new RegExp("第\\s*(" + cn + ")\\s*部(?:分)?", "gu"),
    ];
    const number = (token) => {
      const raw = String(token || "").replace(/^(\d+)(?:st|nd|rd|th)$/, "$1");
      if (/^\d+$/.test(raw)) return Number(raw);
      if (words[raw]) return words[raw];
      if (/^(?=.+)(?:xc|xl|l?x{0,3})(?:ix|iv|v?i{0,3})$/.test(raw)) {
        const roman = { i: 1, v: 5, x: 10, l: 50, c: 100 };
        return [...raw].reduce((total, char, index) => total + (roman[char] < (roman[raw[index + 1]] || 0) ? -roman[char] : roman[char]), 0);
      }
      return parseChineseTitleNumber(raw);
    };
    const parsed = titles.flatMap((title) => {
      const text = String(title || "").normalize("NFKC").toLowerCase();
      return patterns.flatMap((pattern, index) => Array.from(text.matchAll(pattern))
        .filter((match) => index !== 1 || !/(?<![a-z0-9])(?:season|s|シーズン)\s*[:._-]?\s*$/u.test(text.slice(0, match.index)))
        .map((match) => number(match[1])));
    });
    const numbers = [...new Set(parsed.filter((item) => Number.isInteger(item) && item > 0 && item < 100))];
    return { explicit: parsed.length > 0, number: numbers.length === 1 ? numbers[0] : 0,
      ambiguous: numbers.length > 1 || parsed.some((item) => !Number.isInteger(item) || item <= 0 || item >= 100) };
  }

  function hasTitleSubdivisionConflict(candidate, subjectName) {
    const current = getTitleSubdivisionInfo(candidate);
    const stored = getTitleSubdivisionInfo(subjectName);
    if (current.ambiguous || stored.ambiguous) return true;
    if (!current.explicit && !stored.explicit) return false;
    return !current.explicit || !stored.explicit || current.number !== stored.number;
  }

  function hasTitleSeasonConflict(candidate, subjectName) {
    if (hasTitleSubdivisionConflict(candidate, subjectName)) return true;
    const candidateSeason = getTitleSeasonNumber(candidate);
    const subjectSeason = getTitleSeasonNumber(subjectName);
    if (candidateSeason && subjectSeason) return candidateSeason !== subjectSeason;
    return candidateSeason > 1 && !subjectSeason;
  }

  function getTitleSeasonNumber(value) {
    const text = String(value || "").normalize("NFKC").toLowerCase();
    const words = { one: 1, first: 1, two: 2, second: 2, three: 3, third: 3, four: 4, fourth: 4, five: 5, fifth: 5, six: 6, sixth: 6, seven: 7, seventh: 7, eight: 8, eighth: 8, nine: 9, ninth: 9, ten: 10, tenth: 10, eleven: 11, eleventh: 11, twelve: 12, twelfth: 12 };
    const cn = "(?:\\d{1,2}|[零〇一二两兩三四五六七八九十]{1,3})";
    const en = "(?:\\d{1,2}(?:st|nd|rd|th)?|" + Object.keys(words).join("|") + "|[ivxlcdm]+)";
    const ordinal = "(?:\\d{1,2}(?:st|nd|rd|th)|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|[ivxlcdm]+)";
    const number = (token) => {
      const raw = String(token || "").replace(/^(\d+)(?:st|nd|rd|th)$/, "$1");
      if (/^\d+$/.test(raw)) return Number(raw);
      if (words[raw]) return words[raw];
      if (/^(?=.+)(?:xc|xl|l?x{0,3})(?:ix|iv|v?i{0,3})$/.test(raw)) {
        const values = { i: 1, v: 5, x: 10, l: 50, c: 100 };
        return [...raw].reduce((total, char, index) => total + (values[char] < (values[raw[index + 1]] || 0) ? -values[char] : values[char]), 0);
      }
      return parseChineseTitleNumber(raw);
    };
    const separator = "(?:[-~～–—/、,+&]|至|到|和|与|及|\\bto\\b|\\band\\b)";
    const rangePatterns = [
      "(?:全|共)\\s*(?:第\\s*)?" + cn + "\\s*(?:季|期)",
      "(?:第\\s*)?" + cn + "\\s*(?:季|期)?\\s*(?:" + separator + "\\s*(?:第\\s*)?" + cn + "\\s*(?:季|期)?\\s*)+(?:季|期)",
      "\\b(?:seasons?|s)\\s*" + en + "\\s*(?:" + separator + "\\s*(?:(?:seasons?|s)\\s*)?" + en + "\\b)",
      "\\b" + ordinal + "\\s*(?:" + separator + "\\s*" + ordinal + "\\s*)+seasons?\\b",
      "\\b(?:all|complete)\\s+" + en + "\\s+seasons?\\b",
    ];
    if (rangePatterns.some((pattern) => new RegExp(pattern, "iu").test(text))) return 0;
    const patterns = [
      new RegExp("第\\s*(" + cn + ")\\s*(?:季|期|シーズン)", "gu"),
      new RegExp("(?:^|[^\\p{L}\\p{N}])(" + cn + ")\\s*(?:季|期)(?=$|[\\s\\p{P}\\p{S}])", "gu"),
      /(?<!\d)(\d{1,2})\s*(?:季|期)(?=$|[\s\p{P}\p{S}])/gu,
      new RegExp("(?<![a-z0-9])(" + ordinal + ")\\s*(?:season\\b|シーズン)", "gu"),
      new RegExp("(?<![a-z0-9])(?:season|シーズン)\\s*[:._-]?\\s*(" + en + ")(?=$|[^a-z0-9])", "gu"),
      /(?<![a-z0-9])s\s*[:._-]?\s*(\d{1,2})(?=$|[^a-z0-9]|e(?:p(?:isode)?)?\.?\s*\d)/gu,
    ];
    const seasons = [...new Set(patterns.flatMap((pattern, index) => Array.from(text.matchAll(pattern))
      .filter((match) => index !== 3 || !/(?<![a-z0-9])(?:part|cour|season|s|シーズン)\s*[:._-]?\s*$/iu.test(text.slice(0, match.index)))
      .map((match) => number(match[1]))).filter((season) => season > 0 && season < 100))];
    if (seasons.length) return seasons.length === 1 ? seasons[0] : 0;
    // Keep legacy part/cour evidence for title-binding isolation, but a real
    // season marker above always takes precedence over these subdivisions.
    const subdivision = text.match(new RegExp("(?<![a-z0-9])(?:part|cour)\\s*(" + en + ")(?=$|[^a-z0-9])", "u"))
      || text.match(new RegExp("(?<![a-z0-9])(" + en + ")\\s*(?:part|cour)\\b", "u"))
      || text.match(new RegExp("第\\s*(" + cn + ")\\s*部", "u"));
    return subdivision ? number(subdivision[1]) : 0;
  }

  function parseChineseTitleNumber(value) {
    const digits = { 一: 1, 二: 2, 两: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
    const text = String(value || "");
    if (text === "十") return 10;
    const parts = text.split("十");
    if (parts.length === 2) return (digits[parts[0]] || 1) * 10 + (digits[parts[1]] || 0);
    return digits[text] || 0;
  }

  function getTitleBigramDice(left, right) {
    const leftChars = Array.from(left);
    const rightChars = Array.from(right);
    if (leftChars.length < 2 || rightChars.length < 2) return 0;
    const rightPairs = new Map();
    for (let index = 0; index < rightChars.length - 1; index += 1) {
      const pair = `${rightChars[index]}${rightChars[index + 1]}`;
      rightPairs.set(pair, (rightPairs.get(pair) || 0) + 1);
    }
    let matches = 0;
    for (let index = 0; index < leftChars.length - 1; index += 1) {
      const pair = `${leftChars[index]}${leftChars[index + 1]}`;
      const count = rightPairs.get(pair) || 0;
      if (!count) continue;
      matches += 1;
      rightPairs.set(pair, count - 1);
    }
    return (2 * matches) / (leftChars.length + rightChars.length - 2);
  }

  function normalizeTitleMatchToken(value) {
    const text = String(value || "");
    const normalized = typeof text.normalize === "function" ? text.normalize("NFKC") : text;
    return normalized
      .toLowerCase()
      .replace(/_哔哩哔哩_bilibili.*$/i, "")
      .replace(/[\s\p{P}\p{S}]+/gu, "")
      .trim();
  }

  async function rememberBindingSubject(subject) {
    const subjectId = Number(subject && subject.id);
    const extractedNames = extractSubjectBindingNames(subject);
    const declaredTotalEpisodes = getDeclaredTotalEpisodeCount(subject);
    if (!subjectId || (!extractedNames.length && declaredTotalEpisodes == null)) return;
    await updateStoredBindingSubjects((subjects) => {
      const key = String(subjectId);
      const previous = subjects[key] && typeof subjects[key] === "object" ? subjects[key] : {};
      const previousNames = Array.isArray(previous.names) ? previous.names : [];
      const names = uniqueSubjectBindingNames([...extractedNames, ...previousNames]).slice(0, 40);
      const previousTotalEpisodes = Object.prototype.hasOwnProperty.call(previous, "totalEpisodes")
        ? Number(previous.totalEpisodes)
        : null;
      const nextTotalEpisodes = declaredTotalEpisodes == null ? previousTotalEpisodes : declaredTotalEpisodes;
      if (
        JSON.stringify(names) === JSON.stringify(previousNames)
        && nextTotalEpisodes === previousTotalEpisodes
      ) return false;
      subjects[key] = {
        ...previous,
        names,
        ...(nextTotalEpisodes == null ? {} : { totalEpisodes: nextTotalEpisodes }),
        updatedAt: Date.now(),
      };
      return true;
    });
  }

  function extractSubjectBindingNames(subject) {
    const values = [subject && subject.name_cn, subject && subject.name];
    const infobox = subject && Array.isArray(subject.infobox) ? subject.infobox : [];
    infobox.forEach((item) => {
      const key = normalizeSubjectInfoKey(item && item.key).toLowerCase();
      if (["别名", "別名", "alias", "aliases"].includes(key)) collectSubjectBindingNameValues(item.value, values);
    });
    return uniqueSubjectBindingNames(values);
  }

  function collectSubjectBindingNameValues(value, target) {
    if (Array.isArray(value)) {
      value.forEach((item) => collectSubjectBindingNameValues(item, target));
      return;
    }
    if (value && typeof value === "object") {
      collectSubjectBindingNameValues(value.v || value.value || value.name || value.title, target);
      return;
    }
    if (typeof value === "string") {
      value.split(/[\r\n]+/).map((item) => item.trim()).filter(Boolean).forEach((item) => target.push(item));
    }
  }

  function uniqueSubjectBindingNames(values) {
    const seen = new Set();
    return values.map((value) => String(value || "").trim()).filter((value) => {
      const token = normalizeTitleMatchToken(value);
      if (!token || seen.has(token)) return false;
      seen.add(token);
      return true;
    });
  }

  function getCrossOwnerTitleBinding() {
    if (!isWhitelistedOwner()) return null;
    const titleToken = getTitleBindingTitleToken();
    return getUniqueTitleBindingByToken(titleToken, getTitleBindingKey());
  }

  function getNonMainTitleBinding() {
    if (!isNonMainPreviewPage()) return null;
    const titleToken = getNonMainPreviewTitleToken();
    return getUniqueTitleBindingByToken(titleToken, getTitleBindingKey());
  }

  function getUniqueTitleBindingByToken(titleToken, excludeKey) {
    const uniqueSubjectIds = getTitleBindingSubjectIdsByToken(titleToken, excludeKey);
    return uniqueSubjectIds.length === 1 ? uniqueSubjectIds[0] : null;
  }

  function getTitleBindingSubjectIdsByToken(titleToken, excludeKey = "") {
    if (!titleToken) return [];
    const titleSuffix = `|${titleToken}`;
    const subjectIds = Object.entries(state.bindings || {})
      .filter(([key, subjectId]) => key.startsWith("title:") && key.endsWith(titleSuffix) && key !== excludeKey && subjectId)
      .map(([, subjectId]) => String(subjectId));
    return subjectIds.filter((subjectId, index, list) => list.indexOf(subjectId) === index);
  }

  function getPathToken(prefix) {
    const match = location.pathname.match(new RegExp(`\\/${prefix}(\\d+)`, "i"));
    return match ? `${prefix}${match[1]}` : "";
  }

  function stripBiliPrefix(value, prefix) {
    return String(value || "").replace(new RegExp(`^${prefix}`, "i"), "");
  }

  function normalizeBindingToken(value) {
    return String(value || "").trim().toLowerCase().replace(/\s+/g, "");
  }

  function parseBangumiSubjectId(value) {
    const text = String(value || "").trim();
    if (/^\d{1,9}$/.test(text)) return Number(text);
    const match = text.match(/(?:bgm\.tv|bangumi\.tv|chii\.in)\/subject\/(\d{1,9})/i)
      || text.match(/\/subject\/(\d{1,9})/i);
    return match ? Number(match[1]) : null;
  }

  function isWhitelistedPage() {
    if (!state.whitelist.length) return false;
    const candidates = getWhitelistCandidates().map(normalizeWhitelistToken).filter(Boolean);
    return state.whitelist.some((entry) => {
      const normalized = normalizeWhitelistToken(entry);
      return normalized && candidates.some((candidate) => candidate === normalized || candidate.includes(normalized));
    });
  }

  function isWhitelistedOwner() {
    if (!state.whitelist.length) return false;
    const owner = getPageOwnerInfo();
    const candidates = [owner.mid, owner.uid, owner.name, owner.username]
      .map(normalizeWhitelistToken)
      .filter(Boolean);
    if (!candidates.length) return false;
    return state.whitelist.some((entry) => {
      const normalized = normalizeWhitelistToken(entry);
      return normalized && candidates.some((candidate) => candidate === normalized || candidate.includes(normalized));
    });
  }

  function getWhitelistCandidates() {
    const owner = getPageOwnerInfo();
    return [
      state.pageKey,
      location.pathname,
      location.href,
      owner.mid,
      sanitizeWhitelistToken(owner.name),
      sanitizeWhitelistToken(owner.username),
      owner.uid,
      getBvIdFromUrl(),
    ]
      .map((value) => String(value || "").trim())
      .filter(Boolean)
      .filter((value, index, list) => list.indexOf(value) === index);
  }

  function getPreferredWhitelistCandidate() {
    const owner = getPageOwnerInfo();
    return String(
      owner.mid
      || owner.uid
      || sanitizeWhitelistToken(owner.name)
      || getStableBiliSubjectKey()
      || getCurrentRouteKey()
      || ""
    ).trim();
  }

  function getAutoWatchScopeKey() {
    return normalizeWhitelistToken(getPreferredWhitelistCandidate())
      || normalizeWhitelistToken(getStableBiliSubjectKey())
      || normalizeWhitelistToken(getCurrentRouteKey())
      || "default";
  }

  function getAutoWatchScopeLabel() {
    const preferred = getPreferredWhitelistCandidate();
    if (preferred) return getDisplayNameForWhitelistCandidate(preferred);
    return getStableBiliSubjectKey() || getCurrentRouteKey() || "默认";
  }

  function getAutoWatchThreshold() {
    return normalizeAutoWatchThreshold(state.autoWatchThresholds[getAutoWatchScopeKey()]);
  }

  function setAutoWatchThreshold(value) {
    state.autoWatchThresholds = {
      ...(state.autoWatchThresholds || {}),
      [getAutoWatchScopeKey()]: normalizeAutoWatchThreshold(value),
    };
  }

  function normalizeAutoWatchThreshold(value) {
    const raw = Number(value);
    if (!Number.isFinite(raw)) return DEFAULT_AUTO_WATCH_THRESHOLD;
    return Math.max(10, Math.min(100, Math.round(raw / 10) * 10));
  }

  function getOpedSkipConfig(subjectId = state.subjectId) {
    const key = String(Number(subjectId) || "");
    const raw = key && state.opedSkips && typeof state.opedSkips === "object" ? state.opedSkips[key] : null;
    const defaults = state.opedSkips && typeof state.opedSkips === "object" ? state.opedSkips.default : null;
    return {
      enabled: raw && Object.prototype.hasOwnProperty.call(raw, "enabled")
        ? Boolean(raw.enabled)
        : (defaults && Object.prototype.hasOwnProperty.call(defaults, "enabled") ? Boolean(defaults.enabled) : true),
      seconds: raw && Object.prototype.hasOwnProperty.call(raw, "seconds")
        ? normalizeOpedSkipSeconds(raw.seconds)
        : getGlobalOpedSkipSeconds(),
    };
  }

  function getGlobalOpedSkipSeconds() {
    return normalizeOpedSkipSeconds(state.opedSkipSeconds);
  }

  function hasOpedSkipSecondsOverride(subjectId = state.subjectId) {
    const key = String(Number(subjectId) || "");
    const raw = key && state.opedSkips && typeof state.opedSkips === "object" ? state.opedSkips[key] : null;
    return Boolean(raw && Object.prototype.hasOwnProperty.call(raw, "seconds"));
  }

  function setOpedSkipEnabled(enabled, subjectId = state.subjectId) {
    const key = String(Number(subjectId) || "default");
    const existing = state.opedSkips && typeof state.opedSkips === "object" ? state.opedSkips[key] : null;
    state.opedSkips = {
      ...(state.opedSkips && typeof state.opedSkips === "object" ? state.opedSkips : {}),
      [key]: {
        ...(existing && typeof existing === "object" ? existing : {}),
        enabled: Boolean(enabled),
      },
    };
  }


  function clearOpedSkipSecondsOverride(subjectId = state.subjectId) {
    const key = String(Number(subjectId) || "");
    if (!key) return;
    const existing = state.opedSkips && typeof state.opedSkips === "object" ? state.opedSkips[key] : null;
    if (!existing || typeof existing !== "object" || !Object.prototype.hasOwnProperty.call(existing, "seconds")) return;
    const next = { ...existing };
    delete next.seconds;
    state.opedSkips = {
      ...(state.opedSkips && typeof state.opedSkips === "object" ? state.opedSkips : {}),
      [key]: next,
    };
  }



  function normalizeOpedSkipSeconds(value) {
    const raw = Number(value);
    if (!Number.isFinite(raw)) return DEFAULT_OPED_SKIP_SECONDS;
    return Math.max(1, Math.min(600, Math.round(raw)));
  }


  function captureOpedSkipHotkeyInput(event) {
    if (event.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    if (event.stopImmediatePropagation) event.stopImmediatePropagation();
    const input = event.currentTarget;
    if (event.key === "Backspace" || event.key === "Delete" || event.key === "Escape") {
      setOpedSkipHotkeyInputValue(input, "");
      return;
    }
    const hotkey = getKeyboardEventHotkey(event);
    if (!hotkey || isModifierOnlyKey(event.key)) return;
    setOpedSkipHotkeyInputValue(input, hotkey);
  }

  function clearOpedSkipHotkeyInput() {
    const input = document.querySelector(`#${SETTINGS_ID} [data-role='settings-oped-skip-hotkey']`);
    if (input) setOpedSkipHotkeyInputValue(input, "");
  }

  function resetOpedSkipHotkeyInput() {
    const input = document.querySelector(`#${SETTINGS_ID} [data-role='settings-oped-skip-hotkey']`);
    if (input) setOpedSkipHotkeyInputValue(input, DEFAULT_OPED_SKIP_HOTKEY);
  }

  function setOpedSkipHotkeyInputValue(input, hotkey) {
    const normalized = normalizeHotkey(hotkey);
    input.dataset.hotkey = normalized;
    input.value = formatHotkey(normalized);
    applySettingsFromDialog();
  }

  function getKeyboardEventHotkey(event) {
    if (!event || isModifierOnlyKey(event.key)) return "";
    const key = normalizeHotkeyKey(event.key);
    if (!key) return "";
    const parts = [];
    if (event.ctrlKey) parts.push("Ctrl");
    if (event.altKey) parts.push("Alt");
    if (event.shiftKey) parts.push("Shift");
    if (event.metaKey) parts.push("Meta");
    parts.push(key);
    return normalizeHotkey(parts.join("+"));
  }

  function normalizeHotkey(value) {
    const text = String(value || "").trim();
    if (!text) return "";
    const parts = text.split("+").map((part) => part.trim()).filter(Boolean);
    const modifiers = [];
    let key = "";
    for (const part of parts) {
      const normalizedPart = normalizeHotkeyKey(part);
      if (!normalizedPart) continue;
      if (["Ctrl", "Alt", "Shift", "Meta"].includes(normalizedPart)) {
        if (!modifiers.includes(normalizedPart)) modifiers.push(normalizedPart);
      } else {
        key = normalizedPart;
      }
    }
    if (!key) return "";
    const orderedModifiers = ["Ctrl", "Alt", "Shift", "Meta"].filter((modifier) => modifiers.includes(modifier));
    return [...orderedModifiers, key].join("+");
  }

  function normalizeHotkeyKey(value) {
    const key = String(value || "").trim();
    if (!key) return "";
    const lower = key.toLowerCase();
    const aliases = {
      control: "Ctrl",
      ctrl: "Ctrl",
      alt: "Alt",
      option: "Alt",
      shift: "Shift",
      meta: "Meta",
      cmd: "Meta",
      command: "Meta",
      win: "Meta",
      arrowright: "ArrowRight",
      right: "ArrowRight",
      "→": "ArrowRight",
      arrowleft: "ArrowLeft",
      left: "ArrowLeft",
      "←": "ArrowLeft",
      arrowup: "ArrowUp",
      up: "ArrowUp",
      "↑": "ArrowUp",
      arrowdown: "ArrowDown",
      down: "ArrowDown",
      "↓": "ArrowDown",
      spacebar: "Space",
      " ": "Space",
      esc: "Escape",
    };
    if (aliases[lower]) return aliases[lower];
    if (/^f(?:[1-9]|1\d|2[0-4])$/i.test(key)) return key.toUpperCase();
    if (key.length === 1) return key.toUpperCase();
    return key;
  }

  function formatHotkey(value) {
    return normalizeHotkey(value).replace("ArrowRight", "→").replace("ArrowLeft", "←").replace("ArrowUp", "↑").replace("ArrowDown", "↓");
  }

  function isModifierOnlyKey(key) {
    return ["Control", "Ctrl", "Alt", "Shift", "Meta"].includes(String(key || ""));
  }

  function isCapturingOpedSkipHotkey(target) {
    return Boolean(target && target.closest && target.closest(`#${SETTINGS_ID} [data-role='settings-oped-skip-hotkey']`));
  }

  function isEditableTarget(target) {
    const node = target && target.closest && target.closest("input, textarea, select, [contenteditable]");
    return Boolean(node);
  }

  function getWhitelistHint() {
    const preferred = getPreferredWhitelistCandidate();
    const label = getDisplayNameForWhitelistCandidate(preferred);
    return preferred
      ? `当前页面标识：${label}。可直接搜索；点 + 仍可加入白名单显示完整面板。`
      : "可直接搜索；点齿轮仍可管理白名单。";
  }

  function getDisplayNameForWhitelistCandidate(candidate) {
    const token = String(candidate || "").trim();
    if (!token) return "";
    const owner = getPageOwnerInfo();
    const name = cleanOwnerName(owner.name || owner.username || getOfficialBangumiWhitelistLabel() || getWhitelistLabel(token));
    return name && name !== token ? `${name}（${token}）` : token;
  }

  function updateCurrentWhitelistLabel(preferredToken = "") {
    const owner = getPageOwnerInfo();
    const label = cleanOwnerName(owner.name || owner.username || getOfficialBangumiWhitelistLabel());
    if (!label) return;
    const ownerTokens = [owner.mid, owner.uid, preferredToken, getStableBiliSubjectKey(), getCurrentRouteKey()]
      .map((value) => String(value || "").trim())
      .filter(Boolean);
    if (!ownerTokens.length) return;
    let changed = false;
    const nextLabels = { ...state.whitelistLabels };
    for (const entry of state.whitelist) {
      const entryToken = normalizeWhitelistToken(stripWhitelistComment(entry));
      if (!entryToken) continue;
      const matched = ownerTokens.some((token) => normalizeWhitelistToken(token) === entryToken);
      if (matched && nextLabels[entry] !== label) {
        nextLabels[entry] = label;
        changed = true;
      }
    }
    if (changed) {
      state.whitelistLabels = pruneWhitelistLabels(nextLabels, state.whitelist);
      writeJsonValue(STORAGE.whitelistLabels, state.whitelistLabels);
    }
  }

  function getOfficialBangumiWhitelistLabel() {
    if (!isOfficialBangumiPage()) return "";
    return cleanTitle(getSeriesTitle() || getPageTitle() || document.title);
  }

  function getWhitelistLabel(item) {
    const direct = state.whitelistLabels[item];
    if (direct) return direct;
    const normalized = normalizeWhitelistToken(item);
    const matchedKey = Object.keys(state.whitelistLabels || {}).find((key) => normalizeWhitelistToken(key) === normalized);
    return matchedKey ? state.whitelistLabels[matchedKey] : "";
  }

  function getBilibiliSpaceUrlForWhitelistItem(item) {
    const token = stripWhitelistComment(item);
    const directMatch = token.match(/(?:space\.bilibili\.com\/|\/space\/)(\d+)/i);
    const mid = directMatch ? directMatch[1] : (/^\d{2,20}$/.test(token) ? token : "");
    return mid ? `https://space.bilibili.com/${mid}` : "";
  }

  function pruneWhitelistLabels(labels, whitelist) {
    const valid = new Set(whitelist.map((item) => normalizeWhitelistToken(item)).filter(Boolean));
    return Object.fromEntries(Object.entries(labels || {})
      .filter(([key, value]) => valid.has(normalizeWhitelistToken(key)) && String(value || "").trim())
      .map(([key, value]) => [stripWhitelistComment(key), cleanOwnerName(value)]));
  }

  function getPageOwnerInfo() {
    const initial = getPageInitialState();
    const videoData = initial.videoData || {};
    const domOwner = getPrimaryDomOwnerInfo();
    const domMid = String(domOwner.mid || domOwner.uid || "").trim();
    if (domMid) {
      return {
        mid: domMid,
        uid: String(domOwner.uid || domMid),
        name: cleanOwnerName(domOwner.name),
        username: String(domOwner.username || ""),
      };
    }
    const currentBvidMatch = location.pathname.match(/\/video\/(BV[\w]+)/i);
    const currentBvid = currentBvidMatch ? currentBvidMatch[1].toUpperCase() : "";
    const initialBvid = String(videoData.bvid || initial.bvid || "").toUpperCase();
    const initialMatchesPage = !currentBvid || (initialBvid && initialBvid === currentBvid);
    const owner = initialMatchesPage ? getInitialOwnerInfo(initial, videoData) : {};
    const mid = String(owner.mid || owner.uid || (initialMatchesPage ? videoData.mid : "") || "").trim();
    if (mid) {
      return {
        mid,
        uid: String(owner.uid || mid),
        name: cleanOwnerName(owner.name || findDomOwnerNameByMid(mid)),
        username: String(owner.username || ""),
      };
    }
    return {
      mid: "",
      uid: "",
      name: cleanOwnerName(owner.name || domOwner.name),
      username: String(owner.username || ""),
    };
  }

  function getInitialOwnerInfo(initial, videoData) {
    const candidates = [
      videoData.owner,
      initial.owner,
      initial.aidData && initial.aidData.owner,
      initial.videoInfo && initial.videoInfo.owner,
      initial.arc && initial.arc.owner,
      initial.view && initial.view.owner,
    ];
    return candidates.find((owner) => owner && (owner.mid || owner.uid || owner.name || owner.username)) || {};
  }

  function getPrimaryDomOwnerInfo() {
    const teamOwner = findDomOwnerByRole();
    if (teamOwner.mid || teamOwner.name) return teamOwner;
    const directAnchor = document.querySelector(
      ".up-name[href*='space.bilibili.com'], .upname[href*='space.bilibili.com'], .up-detail-top a[href*='space.bilibili.com'], .up-detail a[href*='space.bilibili.com'], .up-info-container a[href*='space.bilibili.com'], .up-panel-container a[href*='space.bilibili.com']"
    );
    if (directAnchor && !isNonOwnerSpaceAnchor(directAnchor)) return ownerInfoFromAnchor(directAnchor);
    const domName = document.querySelector(".up-name, .upname, .up-detail-top a, .up-detail a")?.textContent;
    return { mid: "", uid: "", name: cleanOwnerName(domName), username: "" };
  }

  function findDomOwnerByRole() {
    const roots = Array.from(document.querySelectorAll(
      ".membersinfo-container, .membersinfo-upcard-wrap, .membersinfo-upcard, .membersinfo-normalcard, .membersinfo-card, .up-card, .up-panel-container, .up-info-container, .up-info--left, .up-detail, .up-detail-top"
    ));
    const anchors = uniqueElements(roots.flatMap((root) => Array.from(root.querySelectorAll("a[href*='space.bilibili.com']"))));
    for (const anchor of anchors) {
      if (isNonOwnerSpaceAnchor(anchor)) continue;
      const card = anchor.closest(".membersinfo-upcard-wrap, .membersinfo-upcard, .membersinfo-normalcard, .membersinfo-card, .up-card")
        || findOwnerRoleContainer(anchor);
      const text = String(card && card.textContent || anchor.textContent || "");
      if (/UP主/i.test(text)) return ownerInfoFromAnchor(anchor, card);
    }
    return { mid: "", uid: "", name: "", username: "" };
  }

  function uniqueElements(elements) {
    return elements.filter((element, index, list) => element && list.indexOf(element) === index);
  }

  function isNonOwnerSpaceAnchor(anchor) {
    return Boolean(anchor && anchor.closest(
      ".video-desc-container, .desc-info, .basic-desc-info, .video-desc, .reply, .comment, .bili-comment, .activity-m-v1, .tag-panel, .video-tag-container"
    ));
  }

  function findOwnerRoleContainer(anchor) {
    let node = anchor;
    for (let depth = 0; node && depth < 6; depth += 1) {
      const text = String(node.textContent || "");
      if (/UP主/i.test(text)) return node;
      node = node.parentElement;
    }
    return null;
  }

  function ownerInfoFromAnchor(anchor, card) {
    const href = anchor && anchor.getAttribute("href") || "";
    const mid = getSpaceMidFromHref(href);
    const name = getOwnerNameNearAnchor(anchor, card);
    return { mid, uid: mid, name, username: "" };
  }

  function findDomOwnerNameByMid(mid) {
    const ownerMid = String(mid || "").trim();
    if (!ownerMid) return "";
    const anchors = Array.from(document.querySelectorAll(`a[href*='space.bilibili.com/${ownerMid}']`));
    for (const anchor of anchors) {
      if (isNonOwnerSpaceAnchor(anchor)) continue;
      const name = getOwnerNameNearAnchor(anchor, anchor.closest(".membersinfo-upcard-wrap, .membersinfo-upcard, .membersinfo-normalcard, .membersinfo-card, .up-card, .up-panel-container, .up-info-container, .up-info--left, .up-detail, .up-detail-top"));
      if (name) return name;
    }
    return "";
  }

  function getOwnerNameNearAnchor(anchor, card) {
    const direct = cleanOwnerName(anchor && (anchor.getAttribute("title") || anchor.getAttribute("aria-label") || anchor.textContent) || "");
    if (direct) return direct;
    const imageName = cleanOwnerName(anchor && anchor.querySelector("img") && (anchor.querySelector("img").getAttribute("alt") || anchor.querySelector("img").getAttribute("title")) || "");
    if (imageName) return imageName;
    return extractOwnerNameFromText(card && card.textContent || "");
  }

  function extractOwnerNameFromText(value) {
    const text = String(value || "").replace(/\s+/g, " ").trim();
    if (!text) return "";
    const beforeRole = text.split(/UP主|发消息|已关注|关注|充电|谢谢大家|个人认证|bilibili个人认证|bilibili机构认证|参演|策划/)[0];
    return cleanOwnerName(beforeRole);
  }

  function getSpaceMidFromHref(href) {
    const match = String(href || "").match(/space\.bilibili\.com\/(\d+)/i) || String(href || "").match(/\/space\/(\d+)/i);
    return match ? match[1] : "";
  }

  function cleanOwnerName(value) {
    const text = String(value || "")
      .replace(/UP主/gi, " ")
      .replace(/\s+/g, " ")
      .trim();
    return isSuspiciousOwnerName(text) ? "" : text;
  }

  function isSuspiciousOwnerName(value) {
    const text = String(value || "").trim();
    return !text
      || text.length > 40
      || /[{};]/.test(text)
      || /\b(?:window|document|function|var|let|const|performance|playerInfo|embedPlayer)\b/i.test(text);
  }

  function getBvIdFromUrl() {
    const match = location.pathname.match(/\/video\/(BV[\w]+)/i);
    return match ? match[1] : "";
  }

  function normalizeWhitelistToken(value) {
    return String(value || "")
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\/(www\.)?bilibili\.com/i, "")
      .replace(/\s+/g, "");
  }

  function getPageTitle() {
    const titleSelectors = [
      "h1.video-title",
      ".video-title",
      ".media-title",
      ".tit",
      "h1",
    ];
    for (const selector of titleSelectors) {
      const el = document.querySelector(selector);
      const text = el && getElementTitleText(el);
      if (text) return text;
    }
    return document.title;
  }

  function getBilibiliCollectionTitle() {
    if (isOfficialBangumiPage()) return "";
    const selectors = [
      ".video-pod__header a[href*='/channel/collectiondetail'][title]",
      ".video-pod__header a[href*='/channel/collectiondetail']",
      "#multi_page a[href*='/channel/collectiondetail'][title]",
      ".video-pod__item.simple .simple-base-item.active.head .title[title]",
      ".bpx-player-ctrl-eplist-episodes-title.bpx-state-multi-active-item .bpx-player-ctrl-eplist-episodes-title-text",
    ];
    for (const selector of selectors) {
      const element = document.querySelector(selector);
      const title = element && getElementTitleText(element);
      const cleanedTitle = title && cleanTitle(title);
      if (cleanedTitle && !isBilibiliCollectionArchiveTitle(cleanedTitle)) return title;
    }
    return "";
  }

  function isBilibiliCollectionArchiveTitle(value) {
    const raw = String(value || "");
    const normalized = typeof raw.normalize === "function" ? raw.normalize("NFKC") : raw;
    const compact = normalized
      .replace(/^[「『《【\[]+|[」』》】\]]+$/g, "")
      .replace(/[\s\\/／＼.．_-]+/g, "")
      .replace(/新番|番剧|番劇|动画|動畫|动漫|動漫|合集|补档|補檔|补番|補番|补|補/g, "")
      .trim();
    // Only pure calendar metadata is an archive; keep work names such as 7月与安生.
    return /^(?:(?:\d{2}|\d{4})年)?(?:0?[1-9]|1[0-2])月$/.test(compact)
      || /^(?:0?[1-9]|1[0-2])月(?:\d{2}|\d{4})年$/.test(compact);
  }

  function getElementTitleText(element) {
    const attrTitleRaw = String(element && element.getAttribute("title") || "").replace(/\s+/g, " ").trim();
    const visibleTitleRaw = String(element && element.textContent || "").replace(/\s+/g, " ").trim();
    const attrTitle = normalizeTitleText(attrTitleRaw);
    const visibleTitle = normalizeTitleText(visibleTitleRaw);
    if (!visibleTitle) return attrTitle;
    if (!attrTitle) return visibleTitle;
    if (isTitleMetaTag(attrTitle) && !isTitleMetaTag(visibleTitle)) return visibleTitleRaw;
    return visibleTitle.length > attrTitle.length + 4 ? visibleTitleRaw : attrTitleRaw;
  }

  function getSeriesTitle() {
    const liveOfficialTitle = getOfficialBangumiMediaTitleFromDom();
    if (liveOfficialTitle) return liveOfficialTitle;
    const initial = getPageInitialState();
    const mediaInfo = initial.mediaInfo || initial.media_info || {};
    const epInfo = initial.epInfo || initial.ep_info || {};
    const candidates = [
      mediaInfo.title,
      mediaInfo.name,
      mediaInfo.season_title,
      mediaInfo.seasonTitle,
      initial.season_title,
      initial.seasonTitle,
      epInfo.season_title,
      epInfo.seasonTitle,
      document.querySelector(".media-title, .media-info-title, .media-name")?.textContent,
    ];
    return candidates.map((value) => String(value || "").trim()).find(Boolean) || "";
  }

  function getOfficialBangumiMediaTitleFromDom() {
    if (!isOfficialBangumiPage()) return "";
    const direct = document.querySelector("a[class*='mediainfo_mediaTitle'][href*='/bangumi/media/md']");
    const directText = String(direct && direct.textContent || "").replace(/\s+/g, " ").trim();
    if (directText) return directText;
    const mediaId = getOfficialBangumiMediaIdFromDom();
    const candidates = Array.from(document.querySelectorAll("a[href*='/bangumi/media/md']"))
      .map((node) => ({
        text: String(node.textContent || "").replace(/\s+/g, " ").trim(),
        href: String(node.getAttribute("href") || ""),
      }))
      .filter((item) => item.text);
    if (mediaId) {
      const matched = candidates.find((item) => new RegExp(`/bangumi/media/md${mediaId}(?:\\D|$)`, "i").test(item.href));
      if (matched) return matched.text;
    }
    return candidates.sort((left, right) => right.text.length - left.text.length)[0]?.text || "";
  }

  function stripOfficialBangumiProgressSuffix(value) {
    return String(value || "")
      .replace(/[（(]\s*0*[0-9]{1,3}(?:\.[0-9]+)?\s*\/\s*0*[0-9]{1,3}(?:\.[0-9]+)?\s*[）)]/g, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function getOfficialBangumiSectionTitle() {
    if (!isOfficialBangumiPage()) return "";
    const playingSectionTitle = getOfficialBangumiPlayingSectionTitle();
    if (playingSectionTitle) return playingSectionTitle;
    // Prefer live DOM section UI first. Skipping DOM when the list does not yet
    // contain the current ep was racing section switches against page-title extract.
    const selectors = [
      "[class*='SectionSelector_sectionItem'][class*='SectionSelector_active']",
      "[class*='sectionItem'][class*='active']",
      "[class*='eplist_list_title'] h4",
      "[class*='eplist_list_title']",
    ];
    for (const selector of selectors) {
      const text = stripOfficialBangumiProgressSuffix(
        String(document.querySelector(selector)?.textContent || "").replace(/\s+/g, " ").trim(),
      );
      if (text) return text;
    }
    return extractOfficialBangumiSectionTitleFromPageTitle();
  }

  function getOfficialBangumiPlayingSectionTitle() {
    const href = location.href;
    const mediaIdentity = `${getOfficialBangumiMediaIdFromDom()}|${getSeriesTitle()}`;
    const cached = state.officialBangumiPlayingSection;
    if (cached && (cached.href !== href || cached.mediaIdentity !== mediaIdentity)) state.officialBangumiPlayingSection = null;
    const routeEpisodeId = location.pathname.match(/\/bangumi\/play\/ep(\d+)/i)?.[1] || "";
    const nodes = Array.from(document.querySelectorAll("[class*='SectionPanel_panel'] a[href*='/bangumi/play/ep']"));
    const sectionTitles = new Set();
    for (const node of nodes) {
      if (!isVisible(node)) continue;
      const episodeId = String(node.getAttribute("href") || "").match(/\/bangumi\/play\/ep(\d+)(?:[/?#]|$)/i)?.[1] || "";
      // A selected tab only says which list is being browsed. On ss routes,
      // the playing item is the only DOM evidence of the history-resumed EP.
      if (routeEpisodeId ? episodeId !== routeEpisodeId : !node.matches("[class*='EpisodeVirtualList_activeItem'], [class*='EpisodeVirtualList_activeNumber']")) continue;
      const panel = node.closest("[class*='SectionPanel_panel']");
      const title = stripOfficialBangumiProgressSuffix(panel?.querySelector("h3")?.textContent);
      if (title) sectionTitles.add(title);
    }
    if (sectionTitles.size === 1) state.officialBangumiPlayingSection = { href, mediaIdentity, title: [...sectionTitles][0] };
    // Virtual lists unmount the playing item when scrolled or while another tab
    // is browsed. Keep its confirmed section until playback or route changes.
    return state.officialBangumiPlayingSection?.title || "";
  }

  function extractOfficialBangumiSectionTitleFromPageTitle(rawTitle = getPageTitle(), seriesTitle = getSeriesTitle()) {
    const raw = normalizeTitleText(rawTitle);
    const series = normalizeTitleText(seriesTitle);
    if (!raw || !series || !raw.toLowerCase().startsWith(series.toLowerCase())) return "";
    let remainder = raw.slice(series.length)
      .replace(/^[\s\-~～〜－–—―|｜·・•、，,;；:：／/]+/, "")
      .replace(/^[#＃]\s*0*\d{1,3}(?:\.\d+)?\s*/i, "")
      .trim();
    // Always strip explicit episode markers (第N话 / N集).
    remainder = remainder.replace(/(?:第\s*)?0*\d{1,3}(?:\.\d+)?\s*(?:话|話|集)\s*$/i, "").trim();
    // Strip bare trailing episode numbers only after CJK so OVA2 / 电影1-style
    // ASCII+digit labels are preserved, while "元祖迷你42" still cleans to 元祖迷你.
    remainder = remainder.replace(/(.*[\u3400-\u9fff\u3040-\u30ff\u31f0-\u31ff])(?:第\s*)?0*\d{1,3}(?:\.\d+)?\s*$/u, "$1").trim();
    return remainder;
  }

  function normalizeOfficialBangumiSectionTitle(value) {
    return cleanTitle(stripOfficialBangumiProgressSuffix(value)).replace(/\s*(?:动画|動畫)\s*$/i, "").trim();
  }

  function isOfficialBangumiSectionContainedInSeries(sectionTitle, seriesTitle = getSeriesTitle()) {
    const seriesToken = normalizeBindingToken(cleanTitle(seriesTitle));
    const sectionToken = normalizeBindingToken(sectionTitle);
    if (!sectionToken || !seriesToken) return false;
    if (seriesToken === sectionToken) return true;
    // Season/part tags are usually a trailing fragment of the series title
    // (e.g. series "...第三季", section "第三季"). Avoid broad includes() that
    // drops short legitimate section labels merely appearing mid-series.
    if (seriesToken.endsWith(sectionToken)) return true;
    if (/^(?:第?[0-9一二三四五六七八九十百千两兩]+(?:季|期|部|部分|章|篇)|season\s*\d+|s\d+)$/i.test(sectionTitle)
      && seriesToken.includes(sectionToken)) {
      return true;
    }
    return false;
  }

  function getOfficialBangumiDistinctSectionTitle() {
    const sectionTitle = normalizeOfficialBangumiSectionTitle(getOfficialBangumiSectionTitle());
    if (!sectionTitle || /^(?:正片|本篇|选集|選集|剧集|劇集|全部|全集)$/i.test(sectionTitle)) return "";
    const sectionToken = normalizeBindingToken(sectionTitle);
    if (!sectionToken || isOfficialBangumiSectionContainedInSeries(sectionTitle)) return "";
    return sectionTitle;
  }

  function getOfficialBangumiContextTitle() {
    const seriesTitle = cleanTitle(getSeriesTitle());
    const sectionTitle = getOfficialBangumiDistinctSectionTitle();
    if (!sectionTitle) return seriesTitle;
    if (!seriesTitle) return sectionTitle;
    return `${seriesTitle} ${sectionTitle}`;
  }

  function resolveCurrentPageTitle(rawTitle = getPageTitle()) {
    if (shouldUseRawTitleForPreview(rawTitle)) return cleanTitle(rawTitle);
    return cleanTitle(getOfficialBangumiContextTitle() || getSeriesTitle() || rawTitle);
  }

  function cleanTitle(title) {
    const normalized = normalizeTitleText(title);
    const normalizedAnimeWorkTitle = extractAnimeWorkTitle(normalized);
    if (normalizedAnimeWorkTitle) return cleanupAnimeTitle(normalizedAnimeWorkTitle);
    const titleBeforeQuotedEpisode = extractTitleBeforeEpisodeMarker(normalized);
    if (titleBeforeQuotedEpisode) return cleanupAnimeTitle(titleBeforeQuotedEpisode);
    const raw = stripEpisodeMarkersAtEdges(normalized);
    if (!raw) return "";

    const animeWorkTitle = extractAnimeWorkTitle(raw);
    if (animeWorkTitle) return cleanupAnimeTitle(animeWorkTitle);

    if (isNonMainEpisodeTitle(raw) || isWhitelistNewsNonMainTitle(raw)) {
      const edgeStrippedTitle = stripNonMainEdgeBracketTags(raw);
      const markerStrippedTitle = stripNonMainMarkerTail(edgeStrippedTitle);
      const promoStrippedTitle = stripNonMainPromoSuffix(markerStrippedTitle);
      const strippedTitle = cleanupAnimeTitle(extractQuotedWorkTitle(promoStrippedTitle) || getNonMainTitleSource(promoStrippedTitle));
      return strippedTitle;
    }

    const titleBeforeEpisode = extractTitleBeforeEpisodeMarker(raw);
    if (titleBeforeEpisode) return cleanupAnimeTitle(titleBeforeEpisode);

    const titleAfterJapaneseQuote = extractTitleAfterJapaneseQuoteBeforeEpisode(raw);
    if (titleAfterJapaneseQuote) return cleanupAnimeTitle(titleAfterJapaneseQuote);

    const bookTitle = raw.match(/《([^》]+)》/);
    if (bookTitle && !isTitlePropertyTag(bookTitle[1])) return cleanupAnimeTitle(bookTitle[1]);

    const cornerTitle = raw.match(/『([^』]+)』/);
    if (cornerTitle && !isTitlePropertyTag(cornerTitle[1])) return cleanupAnimeTitle(cornerTitle[1]);

    const fullBracket = raw.match(/【([^】]+)】/);
    if (fullBracket) {
      const content = fullBracket[1].trim();
      const afterBracket = raw.replace(/【[^】]+】/, " ").trim();
      const afterTitle = cleanupAnimeTitle(afterBracket);
      if (isNonMainEpisodeTitle(afterBracket) && !isTitleMetaTag(content)) return cleanupAnimeTitle(content);
      if (afterTitle && (isTitleMetaTag(content) || detectEpisodeNo(afterBracket))) return afterTitle;
      if (!isTitleMetaTag(content)) return cleanupAnimeTitle(content);
      if (afterTitle) return afterTitle;
    }

    const squareBracket = raw.match(/\[([^\]]+)\]/);
    if (squareBracket) {
      const content = squareBracket[1].trim();
      const afterBracket = raw.replace(/\[[^\]]+\]/, " ").trim();
      const afterTitle = cleanupAnimeTitle(afterBracket);
      if (isNonMainEpisodeTitle(afterBracket) && !isTitleMetaTag(content) && !/^[0-9]+(?:\.[0-9]+)?$/.test(content)) return cleanupAnimeTitle(content);
      if (afterTitle && (isTitleMetaTag(content) || detectEpisodeNo(afterBracket))) return afterTitle;
      if (!isTitleMetaTag(content) && !/^[0-9]+(?:\.[0-9]+)?$/.test(content)) return cleanupAnimeTitle(content);
      if (afterTitle) return afterTitle;
    }

    return cleanupAnimeTitle(raw);
  }

  function extractAnimeWorkTitle(title) {
    const text = String(title || "");
    const patterns = [
      /(?:TV\s*)?(?:动画|動畫|アニメ|anime|ANIME|电视动画|電視動畫)[^「」『』《》【】"'“”]{0,18}[「『《【"'“]([^」』》】"'”]+)[」』》】"'”]/i,
      /[「『《【"'“]([^」』》】"'”]+)[」』》】"'”]\s*(?:TV\s*)?(?:动画|動畫|アニメ|anime|ANIME|电视动画|電視動畫)/i,
    ];
    for (const pattern of patterns) {
      const match = text.match(pattern);
      if (match && match[1] && !isTitleMetaTag(match[1])) return match[1].trim();
    }
    return "";
  }

  function extractQuotedWorkTitle(title) {
    const text = String(title || "");
    const patterns = [
      /《([^》]+)》/,
      /『([^』]+)』/,
      /「([^」]+)」/,
      /“([^”]+)”/,
      /"([^"]+)"/,
    ];
    for (const pattern of patterns) {
      const match = text.match(pattern);
      if (match && match[1] && !isTitleMetaTag(match[1])) return match[1].trim();
    }
    return "";
  }

  function getNonMainTitleSource(title) {
    const withoutLeadingMeta = String(title || "").replace(/^[【\[]([^】\]]+)[】\]]\s*/i, (match, content) => (isTitleMetaTag(content) ? " " : match)).trim();
    const parts = withoutLeadingMeta.split(/\s*[\/／]\s*/).map((part) => part.trim()).filter(Boolean);
    return parts.length > 1 ? parts[parts.length - 1] : withoutLeadingMeta;
  }

  function extractTitleBeforeEpisodeMarker(title) {
    const text = String(title || "");
    const quotedSubtitle = "(?:《[^》]+》|「[^」]+」|『[^』]+』|“[^”]+”|\"[^\"]+\")";
    const leadingMeta = "(?:\\s*[【\\[][^\\]】]+[\\]】])?\\s*";
    const trailingMeta = "(?:\\s*[【\\[][^\\]】]+[\\]】])*\\s*";
    const patterns = [
      new RegExp(`^${leadingMeta}(.+?)\\s+${EPISODE_MARKER_SOURCE}\\s*${quotedSubtitle}${trailingMeta}$`, "i"),
      new RegExp(`^${leadingMeta}(.+?)${quotedSubtitle}\\s*${EPISODE_MARKER_SOURCE}${trailingMeta}$`, "i"),
      new RegExp(`^${leadingMeta}(.+?)\\s+${EPISODE_MARKER_SOURCE}\\s*$`, "i"),
    ];
    for (const pattern of patterns) {
      const match = text.match(pattern);
      if (match && match[1]) return match[1].trim();
    }
    return "";
  }

  function extractTitleAfterJapaneseQuoteBeforeEpisode(title) {
    const text = String(title || "");
    const match = text.match(/^[\s【\[][^\]】]+[\]】]\s*[「『][^」』]+[」』]\s*(.+?)\s+(?:S\d+\s*)?0*\d{1,3}(?:\s*[\[【]|$)/i)
      || text.match(/^[「『][^」』]+[」』]\s*(.+?)\s+(?:S\d+\s*)?0*\d{1,3}(?:\s*[\[【]|$)/i);
    return match && match[1] ? match[1].trim() : "";
  }

  function stripNonMainEdgeBracketTags(title) {
    return String(title || "")
      .replace(/^(?:\s*[【\[][^\]】]+[\]】])+\s*/i, " ")
      .replace(/\s*(?:[【\[][^\]】]+[\]】]\s*)+$/i, " ")
      .trim();
  }

  function stripNonMainMarkerTail(title) {
    return String(title || "")
      .replace(/\s*(?:(?:TV\s*)?(?:动画化|動畫化|アニメ化|anime化)\s*(?:决定|決定|确定|確定|企划|企劃|制作决定|制作決定|发表|發表|公布)|(?:剧场|劇場)?上映\s*(?:决定|決定|确定|確定)).*$/i, "")
      .replace(/(^|[^A-Za-z])(?:(?:正式|主|第\s*\d+\s*(?:[弹彈]|话|話|集)|先导|先導|定档|定檔|超|特报|特報|预告|預告)\s*)?(?:PV|CM|Blu\s*-?\s*ray\s*(?:[&＆/+]\s*DVD)?|DVD|(?:NC\s*[-_ ]?\s*)?OP|(?:NC\s*[-_ ]?\s*)?ED|番宣|预告|預告|预告片|預告片|正式预告|正式預告|主预告|主預告|先导预告|先導預告|先导|先導|特报|特報|告知|情报|情報|回顾|回顧|映像|插入曲|插入歌|主题曲|主題曲|片头曲|片頭曲|片尾曲|片头|片尾|无字幕OP|无字幕ED)\s*\d*(?:\.\d+)?.*$/, "$1")
      .trim();
  }

  function stripNonMainPromoSuffix(title) {
    return String(title || "")
      .replace(/\s*(?:新|主|先导|先導)?\s*(?:视觉图|視覺圖|主视觉图|主視覺圖|视觉海报|視覺海報|海报|海報)\s*(?:公开|公開|解禁|释出|釋出)?\s*(?:[&＆+＋]\s*)?$/i, "")
      .replace(/\s*(?:公开|公開|解禁|释出|釋出)\s*(?:[&＆+＋]\s*)?$/i, "")
      .trim();
  }

  function normalizeTitleText(title) {
    return String(title || "")
      .replace(/_哔哩哔哩_bilibili.*$/i, "")
      .replace(/\s*-\s*(?:番剧|番劇|国创|國創|动漫|動畫|动画|全集|高清|独家|獨家|在线观看|線上觀看)(?:\s*-\s*[^-]+)*\s*-\s*(?:bilibili|哔哩哔哩|嗶哩嗶哩).*$/i, "")
      .replace(/\s*-\s*哔哩哔哩.*$/i, "")
      .replace(/[~～〜－–—―|｜·・•、，,;；:：]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function cleanupAnimeTitle(title) {
    return stripEpisodeMarkersAtEdges(title)
      .replace(new RegExp(`\\s*${EPISODE_MARKER_SOURCE}\\s*`, "gi"), " ")
      // A leading total count is metadata, but the text after it is the work title.
      .replace(/^\s*全\s*\d+(?:\.\d+)?\s*[话話集]\s*/i, "")
      .replace(/\s*全\s*\d+(?:\.\d+)?\s*[话話集].*$/i, "")
      .replace(/\s*\d+(?:\.\d+)?(?:\s*[-~]\s*\d+(?:\.\d+)?)?\s*[话話集]\s*$/i, "")
      .replace(new RegExp(`\\s*S(?:EASON)?\\s*0*(\\d+)\\s*(?:EPISODE|E(?:P)?\\.?)\\s*${EPISODE_NUMBER_SOURCE}\\s*[-~～〜－–—―至到]\\s*(?:(?:EPISODE|E(?:P)?\\.?)\\s*)?${EPISODE_NUMBER_SOURCE}\\s*$`, "i"), (_, season) => ` S${Number(season)}`)
      .replace(new RegExp(`\\s*(?:EPISODE|EP\\.?|#)\\s*${EPISODE_NUMBER_SOURCE}\\s*[-~～〜－–—―至到]\\s*(?:EPISODE|EP\\.?|#)?\\s*${EPISODE_NUMBER_SOURCE}\\s*$`, "i"), "")
      .replace(/\s*S(?:EASON)?\s*0*(\d+)\s*(?:EPISODE|E(?:P)?\.?)\s*\d+(?:\.\d+)?\s*$/i, (_, season) => ` S${Number(season)}`)
      .replace(/\s*(?:EPISODE|EP\.?|#)\s*\d+(?:\.\d+)?\s*$/i, "")
      .replace(/\s*[\[【]\s*\d+(?:\.\d+)?\s*[\]】]\s*$/i, "")
      .replace(/^[【\[]([^】\]]+)[】\]]\s*/i, (match, content) => (isTitleMetaTag(content) ? " " : match))
      .replace(/【[^】]*(?:4K|1080P|720P|480P|HDR|SDR|BDRIP|WEBRIP|BD|WEB|简中|繁中|简体|繁体|中字|中日|中文字幕|中文|字幕组?|汉化组|漢化組|压制|超清|高清|标清|新番|完结|全集)[^】]*】/gi, " ")
      .replace(/\[[^\]]*(?:4K|1080P|720P|480P|HDR|SDR|BDRIP|WEBRIP|BD|WEB|简中|繁中|简体|繁体|中字|中日|中文字幕|中文|字幕组?|汉化组|漢化組|压制|超清|高清|标清|新番|完结|全集)[^\]]*\]/gi, " ")
      .replace(/\s+0*([0-9]{1,3})\s*$/i, (match, value, _offset, whole) => (
        isCommonResolutionNumber(value) || getTitleSeasonNumber(whole) === Number(value) ? match : " "
      ))
      .replace(/\s+(?:NC\s*[-_ ]?\s*)?(?:OP|ED)\s*\d*(?:\s*[&＆/+]\s*(?:NC\s*[-_ ]?\s*)?(?:OP|ED)\s*\d*)+(?:\s*[【\[].*?[】\]])?\s*$/, "")
      .replace(/[《》『』【】\[\]]/g, " ")
      .replace(/\s*(?:NC\s*[-_ ]?\s*)?(?:OP|ED)\s*\d*(?:\s*[&＆/+]\s*(?:NC\s*[-_ ]?\s*)?(?:OP|ED)\s*\d*)+\s*$/, "")
      .replace(/\s*(?:(?:定档|定檔|放送|播出|开播|開播)\s*)?(?:告知|情报|情報)(?:\s*[+＋&＆/]\s*(?:(?:第\s*)?[一二三四五六七八九十\d]+\s*季\s*)?(?:回顾|回顧|回顾映像|回顧映像|映像|总集篇|總集篇))*\s*$/i, "")
      .replace(/\s*(?:(?:第\s*)?[一二三四五六七八九十\d]+\s*季\s*)?(?:回顾|回顧|回顾映像|回顧映像|映像|总集篇|總集篇)\s*$/i, "")
      .replace(/\s*(?:(?:正式|主|第\s*\d+\s*[弹彈]|先导|先導)\s*)?(?:PV|CM|(?:NC\s*[-_ ]?\s*)?OP|(?:NC\s*[-_ ]?\s*)?ED|OVA|OAD|SP|MAD|MMD|LIVE|MV|PV\d+|OP\d+|ED\d+|番宣|预告|預告|先导|先導|特报|特報|特典|片头|片尾|无字幕OP|无字幕ED)(?:\s*\d+(?:\.\d+)?)?\s*$/, "")
      .replace(/[\s\-~～〜－–—―|｜·・•、，,;；:：／/]+/g, " ")
      .trim();
  }

  function stripEpisodeMarkersAtEdges(title) {
    return String(title || "")
      .replace(new RegExp(`^(?:\\s*[【\\[]\\s*)?${EPISODE_MARKER_SOURCE}(?:\\s*[】\\]])?[：:\\s]*`, "i"), " ")
      .replace(new RegExp(`\\s*(?:[【\\[]\\s*)?${EPISODE_MARKER_SOURCE}(?:\\s*[】\\]])?\\s*$`, "i"), " ")
      .trim();
  }

  function isTitleMetaTag(value) {
    const text = String(value || "").trim();
    if (!text) return false;
    return isTitlePropertyTag(text) || isSeasonMarker(text) || isEpisodeMarkerToken(text) || isReleaseInfoTag(text);
  }

  function isTitlePropertyTag(value) {
    const raw = String(value || "").trim();
    const normalized = typeof raw.normalize === "function" ? raw.normalize("NFKC") : raw;
    const upper = normalized.toUpperCase();
    if (!upper) return false;
    let remainder = upper.replace(/[\s/&＆+＋|｜,，;；:_-]+/g, "");
    TITLE_PROPERTY_TAGS
      .map((tag) => tag.toUpperCase())
      .sort((left, right) => right.length - left.length)
      .forEach((tag) => {
        remainder = remainder.split(tag).join("");
      });
    return remainder.length === 0;
  }

  function isSeasonMarker(value) {
    const text = String(value || "").normalize("NFKC").trim().toLowerCase();
    const word = "(?:one|first|two|second|three|third|four|fourth|five|fifth|six|sixth|seven|seventh|eight|eighth|nine|ninth|ten|tenth|eleven|eleventh|twelve|twelfth)";
    const roman = "(?=[ivxlc])(?:xc|xl|l?x{0,3})(?:ix|iv|v?i{0,3})";
    const englishNumber = "(?:\\d{1,3}(?:st|nd|rd|th)?|" + word + "|" + roman + ")";
    return /^(\d{1,2})\s*月\s*(?:新番)?$/i.test(text)
      || /^第\s*[一二两兩三四五六七八九十\d]{1,3}\s*(?:季|期|部|シーズン)$/i.test(text)
      || /^\d{1,3}(?:st|nd|rd|th)\s*(?:season|part|cour)$/i.test(text)
      || /^(?:season|s|part|cour)\s*0*\d{1,3}$/i.test(text)
      || new RegExp("^(?:season|シーズン|part|cour)\\s*[:._-]?\\s*" + englishNumber + "$", "u").test(text)
      || new RegExp("^" + englishNumber + "\\s*(?:season|シーズン|part|cour)$", "u").test(text);
  }

  function isEpisodeMarkerToken(value) {
    const text = String(value || "").trim();
    return new RegExp(`^${EPISODE_MARKER_SOURCE}$`, "i").test(text);
  }

  function isCommonResolutionNumber(value) {
    const number = Number(String(value || "").trim());
    return Number.isInteger(number) && COMMON_RESOLUTIONS.has(number);
  }

  function isReleaseInfoTag(value) {
    const dateTag = /(?:\d{4}\s*年\s*)?\d{1,2}\s*(?:月|[/.])\s*\d{0,2}\s*(?:日|号|號)?/.source;
    const releaseTag = /(?:定档|定檔|放送|播出|开播|開播)\s*(?:\d{1,2}\s*月|\d{1,2}\s*(?:月|[/.])\s*\d{0,2}\s*(?:日|号|號)?)/.source;
    const broadcastTag = /(?:首日|初回|首播)?\s*(?:[一二两兩三四五六七八九十\d]+\s*)?(?:集|话|話)?\s*(?:连播|連播|连续放送|連續放送|连续播出|連續播出)/.source;
    const infoTag = `(?:${releaseTag}|${dateTag}|${broadcastTag}|插入曲|插入歌|主题曲|主題曲|片头曲|片頭曲|片尾曲|附歌词|附歌詞|歌词|歌詞|最终章|最終章|完结篇|完結篇|剧场版|劇場版|特别篇|特別篇)`;
    return new RegExp(`^${infoTag}(?:\\s*[/／|｜-]\\s*${infoTag})*$`, "i").test(String(value || "").trim());
  }

  function isNonMainEpisodeTitle(value) {
    const title = normalizeTitleText(value);
    return NON_MAIN_KEYWORD_PATTERN.test(title) || NON_MAIN_EPISODE_PATTERN.test(title);
  }

  function isAutoPreviewTitle(value) {
    return AUTO_PREVIEW_TITLE_PATTERN.test(normalizeTitleText(value));
  }

  function isWhitelistNewsNonMainTitle(value) {
    return WHITELIST_NEWS_NON_MAIN_PATTERN.test(normalizeTitleText(value));
  }

  function shouldUseRawTitleForPreview(rawTitle = state.rawTitle || getPageTitle()) {
    return state.nonMainPreviewEnabled
      && (isNonMainEpisodeTitle(rawTitle) || (isWhitelistedPage() && isWhitelistNewsNonMainTitle(rawTitle)));
  }

  function isNonMainPreviewPage() {
    return shouldUseRawTitleForPreview();
  }

  function getNonMainPreviewKeyword() {
    const rawTitle = state.rawTitle || getPageTitle();
    if (!isNonMainPreviewPage() || !isAutoPreviewTitle(rawTitle)) return "";
    return cleanTitle(rawTitle);
  }

  function getInlineAutoPreviewKeyword() {
    if (!(isWhitelistedPage() || shouldAutoShowOfficialBangumiPanel()) || state.subjectId || state.subject) return "";
    return suggestSearchKeyword();
  }

  function getNonMainPreviewTitleToken() {
    const keyword = getNonMainPreviewKeyword();
    return keyword ? normalizeBindingToken(keyword) : "";
  }

  function suggestSearchKeyword() {
    return state.subject
      ? displaySubjectName(state.subject)
      : getCurrentSeasonSearchKeyword() || getCurrentPageSearchKeyword() || cleanTitle(getBilibiliCollectionTitle());
  }

  function getCurrentPageSearchKeyword() {
    const keyword = String(state.pageTitle || "").trim();
    if (!keyword) return "";
    const rawTitle = String(state.rawTitle || getPageTitle() || "").trim();
    return isStandaloneBilibiliPartTitle(rawTitle) ? "" : keyword;
  }

  function isStandaloneBilibiliPartTitle(value) {
    const raw = String(value || "");
    const normalized = typeof raw.normalize === "function" ? raw.normalize("NFKC").trim() : raw.trim();
    if (!normalized) return false;
    // Only part-style wrappers make a bare number metadata. Quoted numbers may be real titles such as 『86』.
    if (/^[（(【\[]\s*\d+(?:\.\d+)?\s*[）)】\]]$/.test(normalized)) return true;
    const unwrapped = normalized
      .replace(/^[「『《【\[]\s*/, "")
      .replace(/\s*[」』》】\]]$/, "")
      .trim();
    return new RegExp(`^${EPISODE_MARKER_SOURCE}$`, "i").test(unwrapped);
  }

  function getCurrentSeasonSearchKeyword() {
    const words = { one: 1, first: 1, two: 2, second: 2, three: 3, third: 3, four: 4, fourth: 4, five: 5, fifth: 5, six: 6, sixth: 6, seven: 7, seventh: 7, eight: 8, eighth: 8, nine: 9, ninth: 9, ten: 10, tenth: 10, eleven: 11, eleventh: 11, twelve: 12, twelfth: 12 };
    const cn = "(?:\\d{1,2}|[零〇一二两兩三四五六七八九十]{1,3})";
    const en = "(?:\\d{1,2}(?:st|nd|rd|th)?|" + Object.keys(words).join("|") + "|[ivxlcdm]+)";
    const ordinal = "(?:\\d{1,2}(?:st|nd|rd|th)|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|[ivxlcdm]+)";
    const separator = "(?:[-~～–—/、,+&]|至|到|和|与|及|\\bto\\b|\\band\\b)";
    const rangePatterns = [
      "(?:全|共)\\s*(?:第\\s*)?" + cn + "\\s*(?:季|期)",
      "(?:第\\s*)?" + cn + "\\s*(?:季|期)?\\s*(?:" + separator + "\\s*(?:第\\s*)?" + cn + "\\s*(?:季|期)?\\s*)+(?:季|期)",
      "\\b(?:seasons?|s)\\s*" + en + "\\s*(?:" + separator + "\\s*(?:(?:seasons?|s)\\s*)?" + en + "\\b)",
      "\\b" + ordinal + "\\s*(?:" + separator + "\\s*" + ordinal + "\\s*)+seasons?\\b",
      "\\b(?:all|complete)\\s+" + en + "\\s+seasons?\\b",
    ];
    const patterns = [
      new RegExp("第\\s*(" + cn + ")\\s*(?:季|期|シーズン)", "gu"),
      new RegExp("(?:^|[^\\p{L}\\p{N}])(" + cn + ")\\s*(?:季|期)(?=$|[\\s\\p{P}\\p{S}])", "gu"),
      /(?<!\d)(\d{1,2})\s*(?:季|期)(?=$|[\s\p{P}\p{S}])/gu,
      new RegExp("(?<![a-z0-9])(" + ordinal + ")\\s*(?:season\\b|シーズン)", "gu"),
      new RegExp("(?<![a-z0-9])(?:season|シーズン)\\s*[:._-]?\\s*(" + en + ")(?=$|[^a-z0-9])", "gu"),
      /(?<![a-z0-9])s\s*[:._-]?\s*(\d{1,2})(?=$|[^a-z0-9]|e(?:p(?:isode)?)?\.?\s*\d)/gu,
    ];
    const collectionContext = getCurrentCollectionPartContext();
    const partContext = collectionContext || getCurrentVideoPartContext();
    const partTitle = String(partContext && partContext.title || "").normalize("NFKC").toLowerCase();
    const explicitPartSeason = patterns.some((pattern, index) => Array.from(partTitle.matchAll(pattern)).some((match) => index !== 3 || !/(?<![a-z0-9])(?:part|cour|season|s|シーズン)\s*[:._-]?\s*$/iu.test(partTitle.slice(0, match.index))))
      ? getTitleSeasonNumber(partTitle) : 0;
    const seasonNo = Number(partContext && partContext.seasonNo) || explicitPartSeason;
    if (!Number.isInteger(seasonNo) || seasonNo <= 0) return "";
    let sourceTitle = String(state.rawTitle || getPageTitle() || "").normalize("NFKC");
    for (const pattern of rangePatterns) sourceTitle = sourceTitle.replace(new RegExp(pattern, "giu"), " ");
    for (const [index, pattern] of patterns.entries()) {
      sourceTitle = sourceTitle.replace(new RegExp(pattern.source, "giu"), (match, token, offset, title) =>
        index === 3 && /(?<![a-z0-9])(?:part|cour|season|s|シーズン)\s*[:._-]?\s*$/iu.test(title.slice(0, offset)) ? match : " ");
    }
    let baseTitle = cleanTitle(sourceTitle.replace(/\s+/g, " ").trim());
    const numericWorkTitle = sourceTitle.match(/^\s*[【\[「『《]?\s*(\d+\s*\/\s*\d+)\s*[】\]」』》]?\s*$/);
    if (numericWorkTitle) baseTitle = numericWorkTitle[1].replace(/\s+/g, "");
    if (!baseTitle) return "";
    // Use the active, qualified part's season after removing collection-wide
    // season ranges/counts and stale individual season labels from its title.
    return seasonNo === 1 ? baseTitle : baseTitle + " 第" + seasonNo + "季";
  }

  function detectEpisodeNo(text, options = {}) {
    const title = String(text || "");
    if (isNonMainEpisodeTitle(title)) return null;
    if (hasEpisodeRangeMarker(title)) return null;
    const allowBare = options && options.allowBare === true;
    const seasonOnlyContext = /(?:^|[^a-z0-9])(?:season|s|part|cour)\s*0*\d{1,3}\s*$/i.test(title)
      || /\d{1,3}(?:st|nd|rd|th)\s*(?:season|part|cour)\s*$/i.test(title)
      || /第\s*[一二两兩三四五六七八九十\d]{1,3}\s*(?:季|期|部)\s*$/i.test(title);
    for (const [index, pattern] of EPISODE_PATTERNS.entries()) {
      const match = title.match(pattern);
      if (!match) continue;
      const hasExplicitEpisodeUnit = /[话話集]\s*$/i.test(String(match[0] || ""));
      if (index >= 5 && (!allowBare || seasonOnlyContext) && !hasExplicitEpisodeUnit) continue;
      if (isEpisodeRangeMatch(match)) continue;
      if (isTotalEpisodeCountMatch(title, match)) continue;
      const token = String(match[1] || "");
      const value = /^\d/.test(token) ? Number(token) : parseChineseNumber(token);
      if (!Number.isFinite(value) || value < 0 || (value === 0 && !(options && options.allowZero)) || value > 9999) continue;
      if (index >= 3 && value >= 1900 && value <= 2099) continue;
      if (index >= 5 && !hasExplicitEpisodeUnit && isCommonResolutionNumber(value)) continue;
      return value;
    }
    return null;
  }

  function isTotalEpisodeCountMatch(title, match) {
    const index = typeof match.index === "number" ? match.index : -1;
    if (index < 0) return false;
    const source = String(title || "");
    const before = source.slice(0, index);
    const after = source.slice(index + String(match[0] || "").length);
    return /(?:全|共|总共|總共|一共|更新至|更新到|已更新至|已更新到|連載至|连载至|連載到|连载到)\s*$/.test(before)
      || /^\s*(?:[【\[(（]\s*)?(?:全|完|完结|完結|全集|已完结|已完結)(?:\s*[】\])）])?(?:\s|$|[【\[(（])/i.test(after);
  }

  function isEpisodeRangeMatch(match) {
    return /[0-9]+(?:\.[0-9]+)?\s*[-~～至到]\s*[0-9]+(?:\.[0-9]+)?/.test(String(match && match[0] || ""));
  }

  function hasEpisodeRangeMarker(text) {
    const title = String(text || "");
    return new RegExp(EPISODE_RANGE_MARKER_SOURCE, "i").test(title)
      || new RegExp(LABELED_EPISODE_RANGE_SOURCE, "i").test(title)
      || new RegExp(`第\\s*${EPISODE_NUMBER_SOURCE}\\s+(?:第\\s*)?${EPISODE_NUMBER_SOURCE}\\s*[话話集]`, "i").test(title)
      || /(?:^|[\s#\[])[0-9]+(?:\.[0-9]+)?\s*[-~～至到]\s*[0-9]+(?:\.[0-9]+)?\s*(?:话|話|集|]|$)/i.test(title);
  }

  function detectCurrentEpisodeNo(rawTitle) {
    const recognized = (value, source = "label") => {
      if (value != null && typeof state !== "undefined") state.currentEpisodeNumberSource = source;
      return value;
    };
    const collectionContext = getCurrentCollectionPartContext();
    if (collectionContext && !isCurrentOrdinaryEpisodeCollection(collectionContext)) {
      const collectionRule = getCollectionMappingRule(collectionContext);
      if (collectionRule) return recognized(getCollectionMappedEpisodeNo(collectionContext, collectionRule), "ordinal");
      return null;
    }
    const layout = getCurrentCollectionLayoutContext();
    if (layout && (layout.currentKind === "unmapped" || layout.currentKind === "long-range")) {
      // Mixed collections: long-range episodes come only from long-video inference.
      // Never leave a stale single-episode number from a previous mapped part.
      return null;
    }
    // Official Bangumi pages expose the current item as a 1-based position
    // such as "(2/13)". Prefer that ordinal over a visible label such as
    // "第1集": a season with a real episode 0 uses label 1 for item 2.
    const officialProgressNo = getOfficialBangumiProgressEpisodeNo();
    if (officialProgressNo) return recognized(officialProgressNo, "ordinal");
    const titleEpisodeNo = detectEpisodeNo(rawTitle, { allowZero: true });
    if (titleEpisodeNo != null) return recognized(titleEpisodeNo);
    if (hasEpisodeRangeMarker(rawTitle)) return recognized(detectEpisodeNo(getActiveEpisodeText(), { allowBare: true, allowZero: true }) ?? getCurrentVideoPartEpisodeNo());
    if (isNonMainEpisodeTitle(rawTitle)) return null;
    return recognized(detectEpisodeNo(getActiveEpisodeText(), { allowBare: true, allowZero: true }) ?? getCurrentVideoPartEpisodeNo());
  }

  function scheduleEpisodeContextRefresh() {
    const seq = ++episodeContextRefreshSeq;
    [250, 800, 1600, 3000, 5000].forEach((delay) => {
      window.setTimeout(() => refreshEpisodeContextIfChanged(seq), delay);
    });
    observeEpisodeContextUntilSettled(seq);
  }

  function observeEpisodeContextUntilSettled(seq) {
    if (!isOfficialBangumiPage()) return;
    if (episodeContextObserver) episodeContextObserver.disconnect();
    if (episodeContextObserverStopTimer) window.clearTimeout(episodeContextObserverStopTimer);
    episodeContextObserver = new MutationObserver(() => {
      if (seq !== episodeContextRefreshSeq || episodeContextRefreshTimer) return;
      episodeContextRefreshTimer = window.setTimeout(() => {
        episodeContextRefreshTimer = 0;
        refreshEpisodeContextIfChanged(seq);
      }, 160);
    });
    episodeContextObserver.observe(document.documentElement, { childList: true, subtree: true, characterData: true });
    episodeContextObserverStopTimer = window.setTimeout(() => {
      if (seq === episodeContextRefreshSeq && episodeContextObserver) {
        episodeContextObserver.disconnect();
        episodeContextObserver = null;
      }
    }, 8000);
  }

  function refreshEpisodeContextIfChanged(seq) {
    if (state.routeRefreshPending || seq !== episodeContextRefreshSeq) return;
    // A collection click can select the next BV or P in the sidebar more than a
    // second before Bilibili changes the URL. The old page must not adopt that
    // half-updated selection and invalidate its loaded subject bundle.
    if (isVideoCollectionSelectionAheadOfRoute()) return;
    const rawTitle = getPageTitle();
    refreshCurrentBindingIfChanged();
    refreshStandaloneEpisodeInference().catch(() => {});
    if (isCurrentVideoAutoProgressDisabled()) {
      if (state.currentEpisodeNo !== null) {
        state.rawTitle = rawTitle;
        state.currentEpisodeNo = null;
        render(true);
      }
      return;
    }
    if (getLongVideoEpisodeModeDecision() === true || (state.longVideoEpisodeGuess && state.longVideoEpisodeGuess.active)) return;
    const previousNumberSource = state.currentEpisodeNumberSource;
    const nextEpisodeNo = detectCurrentEpisodeNo(rawTitle);
    const safeNextEpisodeNo = Number(nextEpisodeNo);
    if (nextEpisodeNo == null || !Number.isFinite(safeNextEpisodeNo) || safeNextEpisodeNo < 0) {
      const layout = getCurrentCollectionLayoutContext();
      if (
        state.currentEpisodeNo != null
        && layout
        && (layout.currentKind === "unmapped" || layout.currentKind === "long-range")
      ) {
        state.rawTitle = rawTitle;
        state.currentEpisodeNo = null;
        render(true);
      }
      return;
    }
    if (state.currentEpisodeNo != null && Number(state.currentEpisodeNo) === safeNextEpisodeNo
      && previousNumberSource === state.currentEpisodeNumberSource) return;
    state.rawTitle = rawTitle;
    state.currentEpisodeNo = safeNextEpisodeNo;
    render(true);
  }

  function isVideoCollectionSelectionAheadOfRoute() {
    const routeBvid = String(getBvIdFromUrl() || "").toUpperCase();
    if (!routeBvid || !document || typeof document.querySelectorAll !== "function") return false;
    const selectedItems = Array.from(document.querySelectorAll(
      ".video-pod__list .video-pod__item[data-key] .simple-base-item.active:is(.head, .normal)"
    )).map((node) => node.closest(".video-pod__item[data-key]")).filter(Boolean);
    const selectedBvids = new Set(selectedItems.map((item) => String(item.getAttribute("data-key") || "").toUpperCase())
      .filter((value) => /^BV[\w]+$/i.test(value)));
    if (selectedBvids.size !== 1) return false;
    if (!selectedBvids.has(routeBvid)) return true;
    const selectedItem = selectedItems.find((item) => String(item.getAttribute("data-key") || "").toUpperCase() === routeBvid);
    const parts = selectedItem && Array.from(selectedItem.querySelectorAll(".page-list .page-item")) || [];
    const activeParts = parts.map((node, index) => isActiveVideoPartNode(node) ? index + 1 : 0).filter(Boolean);
    return activeParts.length === 1 && activeParts[0] !== (getCurrentPartNoFromUrl() || 1);
  }

  function refreshCurrentBindingIfChanged() {
    const nextSubjectId = Number(getCurrentBinding()) || null;
    const currentSubjectId = Number(state.subjectId) || null;
    if (nextSubjectId === currentSubjectId) return false;
    // The multi-P list can appear after the panel has already read a legacy
    // whole-BV binding. Invalidate that early load once the real layout settles.
    routeRefreshSeq += 1;
    state.subjectId = nextSubjectId;
    state.subject = null;
    state.subjectSearchOpen = false;
    state.subjectImageRelayBase = "";
    state.subjectInfoLinks = {};
    state.subjectInfoWebRows = [];
    state.characters = [];
    state.characterError = "";
    state.previewSubject = null;
    state.previewImageRelayBase = "";
    state.previewCharacters = [];
    state.previewCharacterError = "";
    state.previewCharacterKey = "";
    state.previewCharacterBusy = false;
    state.collection = null;
    state.episodes = [];
    state.episodeCollections = [];
    state.searchResults = [];
    state.busy = false;
    state.error = "";
    state.message = state.bindingGuardMessage || "";
    state.autoEpisodeSyncing = false;
    state.autoEpisodeSyncLastKey = "";
    state.autoWatchFailures = {};
    state.longVideoEpisodeGuess = null;
    state.longVideoEpisodeRenderKey = "";
    state.longVideoDetectionCache = null;
    state.longVideoDetectionKeyMemo = null;
    clearLongVideoBindingPrompt();
    state.longVideoIdentifyDismissedKey = "";
    finishPanelLoad();
    removeSubjectInfoPanel();
    removeCharacterStrip();
    refreshCurrentEpisodeRecognitionState();
    render();
    if (nextSubjectId && shouldRenderFullPanel()) loadSubjectBundle().catch(showError);
    return true;
  }

  function validateCollectionRangeBindingWrite(mappings, proposal, bindings = {}) {
    const rule = proposal && proposal.rule;
    const context = proposal && proposal.context || {};
    const bvid = String(rule && rule.bvid || context.bvid || "").toUpperCase();
    if (!rule || !/^BV[\w]+$/i.test(bvid)
      || !Number.isInteger(Number(rule.sourceStart)) || Number(rule.sourceStart) < 0
      || !Number.isInteger(Number(rule.sourceEnd)) || Number(rule.sourceEnd) < Number(rule.sourceStart)
      || !Number.isInteger(Number(rule.subjectId)) || Number(rule.subjectId) <= 0) {
      throw new Error("合集映射范围无效，请重新选择首集");
    }
    const existing = mappings && Array.isArray(mappings[bvid]) ? mappings[bvid] : [];
    const replaced = proposal.replacesRule || null;
    const replacementFields = ["id", "seasonKey", "sourceStart", "sourceEnd", "targetStart", "subjectId", "targetEpisodeZero", "segmentCount", "autoProgress"];
    const sameRule = (left, right) => replacementFields.every((key) => {
      if (key === "id" || key === "seasonKey") return String(left[key] || "") === String(right[key] || "");
      if (key === "targetEpisodeZero") return (left[key] === true) === (right[key] === true);
      if (key === "autoProgress") return (left[key] !== false) === (right[key] !== false);
      return left[key] == null || right[key] == null ? left[key] == null && right[key] == null : Number(left[key]) === Number(right[key]);
    });
    if (replaced && !existing.some((item) => sameRule(item, replaced))) {
      throw new Error("已有合集映射已被修改或删除，请重新确认范围");
    }
    for (const item of existing) {
      const overlaps = item.seasonKey === rule.seasonKey
        && Number(item.sourceStart) <= Number(rule.sourceEnd)
        && Number(item.sourceEnd) >= Number(rule.sourceStart);
      if (!overlaps && String(item.id || "") !== String(rule.id || "")) continue;
      if (replaced && sameRule(item, replaced)) continue;
      throw new Error("该范围已有其他合集映射，请重新选择首集或先解除冲突绑定");
    }
    const rows = Array.isArray(context.sourceEpisodes) ? context.sourceEpisodes : [];
    for (const row of rows) {
      const episodeNo = Number(row && row.episodeNo);
      const partNo = Number(row && row.partNo);
      if (!Number.isInteger(episodeNo) || episodeNo < Number(rule.sourceStart) || episodeNo > Number(rule.sourceEnd)
        || !Number.isInteger(partNo) || partNo <= 0) continue;
      const isolatedSubjectId = Number(bindings && bindings[`bili:${bvid}:p${partNo}`]);
      if (isolatedSubjectId && isolatedSubjectId !== Number(rule.subjectId)) {
        throw new Error(`P${partNo} 已单独绑定其他 Bangumi 条目，请先解除该分P绑定`);
      }
    }
    return true;
  }

  function normalizeCollectionMappings(value) {
    const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
    const result = {};
    for (const [rawBvid, rawRules] of Object.entries(source)) {
      const bvid = String(rawBvid || "").toUpperCase();
      if (!/^BV[\w]+$/i.test(bvid) || !Array.isArray(rawRules)) continue;
      const rules = rawRules.map(normalizeCollectionMappingRule).filter(Boolean);
      if (rules.length) result[bvid] = rules;
    }
    return result;
  }

  function normalizeCollectionMappingRule(value) {
    const rule = value && typeof value === "object" ? value : {};
    const seasonKey = String(rule.seasonKey || "").trim();
    const sourceStart = Number(rule.sourceStart);
    const sourceEnd = Number(rule.sourceEnd);
    const targetStart = rule.targetStart == null ? null : Number(rule.targetStart);
    const subjectId = Number(rule.subjectId);
    if (!seasonKey || !Number.isFinite(sourceStart) || !Number.isFinite(sourceEnd) || sourceEnd < sourceStart) return null;
    if (!Number.isFinite(subjectId) || subjectId <= 0) return null;
    if (targetStart != null && (!Number.isFinite(targetStart) || targetStart <= 0)) return null;
    return {
      id: String(rule.id || `${seasonKey}:${sourceStart}-${sourceEnd}`),
      seasonKey,
      sourceStart,
      sourceEnd,
      targetStart,
      subjectId,
      targetEpisodeZero: rule.targetEpisodeZero === true,
      segmentCount: Math.max(1, Math.min(MAX_COLLECTION_SEGMENTS, Math.round(Number(rule.segmentCount) || 1))),
      autoProgress: rule.autoProgress !== false && targetStart != null,
      createdAt: Number(rule.createdAt) || Date.now(),
    };
  }

  function normalizeCollectionSegmentProgress(value) {
    const source = value && typeof value === "object" && !Array.isArray(value) ? value : {};
    const now = Date.now();
    const cutoff = now - COLLECTION_SEGMENT_PROGRESS_MAX_AGE_MS;
    const entries = [];
    for (const [key, rawEntry] of Object.entries(source)) {
      const entry = rawEntry && typeof rawEntry === "object" ? rawEntry : {};
      const completed = Array.from(new Set((Array.isArray(entry.completed) ? entry.completed : [])
        .map(Number)
        .filter((part) => Number.isInteger(part) && part > 0 && part <= MAX_COLLECTION_SEGMENTS)))
        .sort((left, right) => left - right);
      if (!completed.length) continue;
      const updatedAt = Number(entry.updatedAt) || now;
      if (updatedAt < cutoff) continue;
      entries.push([String(key), { completed, updatedAt }]);
    }
    return Object.fromEntries(
      entries
        .sort((left, right) => right[1].updatedAt - left[1].updatedAt)
        .slice(0, COLLECTION_SEGMENT_PROGRESS_MAX_ENTRIES),
    );
  }

  function parseCollectionPartTitle(value) {
    const raw = String(value || "");
    const normalized = typeof raw.normalize === "function" ? raw.normalize("NFKC") : raw;
    const text = stripTrailingDurationText(normalized.replace(/\s+/g, " ").trim())
      .replace(/[‐‑‒–—−]/g, "-")
      .replace(/[【】\[\]()「」『』《》〈〉]/g, " ")
      .replace(/\s+/g, " ")
      .trim();
    if (!text || isNonMainEpisodeTitle(text)) return null;

    const makeResult = (seasonNo, episodeNo, fragmentIndex = null, hierarchical = false) => {
      if (seasonNo != null && (!Number.isInteger(seasonNo) || seasonNo <= 0 || seasonNo > 99)) return null;
      if (!Number.isInteger(episodeNo) || episodeNo < 0 || episodeNo > 999) return null;
      if (fragmentIndex != null && (!Number.isInteger(fragmentIndex) || fragmentIndex < 1 || fragmentIndex > MAX_COLLECTION_SEGMENTS)) return null;
      const result = {
        seasonKey: seasonNo == null ? "default" : "season:" + seasonNo,
        seasonNo,
        episodeNo,
        fragmentIndex: fragmentIndex == null ? 1 : fragmentIndex,
        fragmentCount: fragmentIndex == null ? 1 : Math.max(2, fragmentIndex),
      };
      if (hierarchical) result.hierarchical = true;
      result.label = text;
      return result;
    };
    const hasDescriptionBoundary = (tail) => !tail || /^(?:\s+|[:：]\s*)\S/.test(tail);
    const parseEpisodeTail = (tail) => {
      const match = String(tail || "").match(/^(?:(?:EPISODE|EP|E)\s*|第\s*)?([\d零〇一二两兩三四五六七八九十百]+)(?:\s*[话話集])?(.*)$/i);
      if (!match) return null;
      const episodeNo = parseChineseNumber(match[1]);
      const rest = match[2];
      if (/^\s*(?:(?:EPISODE|EP|E)\s*[\d零〇一二两兩三四五六七八九十百]|第\s*[\d零〇一二两兩三四五六七八九十百]+\s*[话話集])/i.test(rest)) return null;
      // A numeric hyphen after an episode denotes a range, not its second fragment.
      if (/^\s*[-~～至到/]\s*(?:(?:EPISODE|EP|E|第)\s*)?[\d零〇一二两兩三四五六七八九十百]/i.test(rest)) return null;
      if (/^\s*[-_.]?\s*(?:上\s*中\s*下|(?:上|前)(?:篇|半段|半|部分)?\s*(?:[/、&+和及-]\s*|\s+)(?:中|下|后|後))/.test(rest)) return null;
      const fragment = rest.match(/^\s*(?:[._]\s*0*([1-8])|[-_.]?\s*((?:上|下|前|后|後)(?:半(?:部分|段|部|集)?|篇|部分|部)?|A|B)|[-_.]?\s*(?:(?:第\s*)?([\d零〇一二两兩三四五六七八九十百]+)\s*(?:段|部分)|(?:PART|PT\.?)\s*0*(\d+)))(.*)$/i);
      if (fragment && hasDescriptionBoundary(fragment[5])) {
        const fragmentIndex = fragment[1] ? Number(fragment[1]) : fragment[4] ? Number(fragment[4])
          : fragment[3] ? parseChineseNumber(fragment[3]) : parseCollectionFragment(fragment[2].charAt(0)).index;
        return { episodeNo, fragmentIndex, explicitFragment: !fragment[1] };
      }
      // Explicit but invalid/ambiguous fragment labels must not become free-text
      // descriptions, which would incorrectly turn a partial upload into a full episode.
      if (/^\s*(?:[._]\s*\d|[-_.]?\s*(?:(?:PART|PT\.?)(?:\s|[\d.]|$)|(?:第\s*)?[\d零〇一二两兩三四五六七八九十百]+\s*(?:段|部分)|[上中下前后後](?:半|篇|段|部分|部|中|下|$|\s)))/i.test(rest)) return null;
      return hasDescriptionBoundary(rest) ? { episodeNo, fragmentIndex: null } : null;
    };
    const romanNumber = (value) => {
      const token = String(value || "").toUpperCase();
      const digits = { I: 1, V: 5, X: 10, L: 50, C: 100 };
      if (!/^[IVXLC]+$/.test(token)) return NaN;
      let total = 0;
      for (let index = 0; index < token.length; index += 1) {
        const current = digits[token[index]];
        total += current < (digits[token[index + 1]] || 0) ? -current : current;
      }
      let remaining = total;
      let canonical = "";
      for (const [amount, symbol] of [[90, "XC"], [50, "L"], [40, "XL"], [10, "X"], [9, "IX"], [5, "V"], [4, "IV"], [1, "I"]]) {
        while (remaining >= amount) {
          canonical += symbol;
          remaining -= amount;
        }
      }
      return total > 0 && total <= 99 && canonical === token ? total : NaN;
    };

    const seasonWords = { one: 1, first: 1, two: 2, second: 2, three: 3, third: 3, four: 4, fourth: 4, five: 5, fifth: 5, six: 6, sixth: 6, seven: 7, seventh: 7, eight: 8, eighth: 8, nine: 9, ninth: 9, ten: 10, tenth: 10, eleven: 11, eleventh: 11, twelve: 12, twelfth: 12 };
    const wordPattern = Object.keys(seasonWords).join("|");
    const ordinalWords = "first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth";
    const chineseSeasonNumber = "[\\d零〇一二两兩三四五六七八九十百]+";
    const englishSeasonNumber = "(?:\\d{1,2}(?:st|nd|rd|th)?|" + wordPattern + "|[IVXLCDM]+)";
    const englishSeasonOrdinal = "(?:\\d{1,2}(?:st|nd|rd|th)|" + ordinalWords + "|[IVXLCDM]+)";
    const rangeSeparator = "(?:[-~～/、,+&]|至|到|和|与|及|\\bto\\b|\\band\\b)";
    const multiSeasonPatterns = [
      "(?:全|共)\\s*(?:第\\s*)?" + chineseSeasonNumber + "\\s*(?:季|期|シーズン)",
      "(?:第\\s*)?" + chineseSeasonNumber + "\\s*(?:季|期)?\\s*(?:" + rangeSeparator + "\\s*(?:第\\s*)?" + chineseSeasonNumber + "\\s*(?:季|期)?\\s*)+(?:季|期)",
      "(?<![a-z0-9])seasons?\\s*[:._]?\\s*" + englishSeasonNumber + "\\s*" + rangeSeparator + "\\s*(?:seasons?\\s*)?" + englishSeasonNumber + "(?![a-z0-9])",
      "(?<![a-z0-9])" + englishSeasonOrdinal + "\\s*" + rangeSeparator + "\\s*" + englishSeasonOrdinal + "\\s+seasons?\\b",
      "\\b(?:all|complete)\\s+" + englishSeasonNumber + "\\s+seasons?\\b",
    ];
    if (multiSeasonPatterns.some((pattern) => new RegExp(pattern, "i").test(text))) return null;

    // Explicit season markers must end before the episode token: S412 is never
    // split into season 41 / episode 2. Part/cour and 上下篇 are not season markers.
    const seasonMatches = [];
    const wordNumber = (token) => seasonWords[String(token || "").toLowerCase()];
    const markerPatterns = [
      { pattern: /(?:第\s*)?([\d零〇一二两兩三四五六七八九十百]+)\s*(?:季|期|シーズン)/g, parse: parseChineseNumber },
      { pattern: /(?<![a-z0-9])(?:SEASON|シーズン|S)\s*[:._-]?\s*0*(\d{1,2})(?!\d)/gi, parse: Number },
      { pattern: /(?<![a-z0-9])(\d{1,2})(?:st|nd|rd|th)\s+(?:SEASON\b|シーズン)/gi, parse: Number, reverse: true },
      { pattern: /(?<![a-z0-9])(?:SEASON|シーズン)\s*[:._-]?\s*([IVXLCDM]+)(?![a-z])/gi, parse: romanNumber },
      { pattern: /(?<![a-z0-9])([IVXLCDM]+)\s+(?:SEASON\b|シーズン)/gi, parse: romanNumber, reverse: true },
      { pattern: /(?:第\s*)?([IVXLCDM]+)\s*[季期]/gi, parse: romanNumber },
      { pattern: new RegExp("(?<![a-z0-9])(" + ordinalWords + ")\\s+(?:SEASON\\b|シーズン)", "gi"), parse: wordNumber, reverse: true },
      { pattern: new RegExp("(?<![a-z0-9])(?:SEASON|シーズン)\\s*[:._-]?\\s*(" + wordPattern + ")(?![a-z])", "gi"), parse: wordNumber },
    ];
    for (const entry of markerPatterns) {
      for (const match of text.matchAll(entry.pattern)) {
        if (entry.reverse && /(?<![a-z0-9])(?:part|cour|season|s|シーズン)\s*[:._-]?\s*$/iu.test(text.slice(0, match.index))) continue;
        seasonMatches.push({ seasonNo: entry.parse(match[1]), start: match.index, end: match.index + match[0].length });
      }
    }
    // Numeric season notation cannot override a contradictory season marker or
    // a second episode label elsewhere in the same title.
    const matchesNumericSeason = (seasonNo, prefix) => seasonMatches.every((marker) => (
      marker.seasonNo === seasonNo && marker.end <= prefix.length
      && /^[\s:._-]*$/.test(prefix.slice(marker.end))
    ));

    // A numeric season.episode.fragment label still needs list-level validation.
    // A clearly separated work title is allowed; version labels cannot qualify.
    const hierarchicalMatch = text.match(/^(?:(.+?)(?:\s+|[:：]\s*))?0*(\d{1,2})\s*\.\s*0*(\d{1,3})\s*\.\s*0*([1-8])((?:\s+|[:：]\s*).+)?$/);
    if (hierarchicalMatch) {
      const prefix = hierarchicalMatch[1] || "";
      if (/(?:^|\s)(?:v(?:er(?:sion)?)?\.?\s*\d*|version|date)(?:\s|$)|版本|日期|分辨率/i.test(prefix)) return null;
      if (!matchesNumericSeason(Number(hierarchicalMatch[2]), prefix)) return null;
      return makeResult(Number(hierarchicalMatch[2]), Number(hierarchicalMatch[3]), Number(hierarchicalMatch[4]), true);
    }

    // The widely used season x episode notation has an explicit separator,
    // unlike a bare two-number dotted label, whose meaning stays episode.fragment.
    const crossMatch = text.match(/^(?:(.+?)(?:\s+|[:：]\s*))?0*(\d{1,2})\s*[x×]\s*([\d零〇一二两兩三四五六七八九十百]+(?:\s*[话話集])?.*)$/i);
    if (crossMatch) {
      if (/版本|日期|分辨率|(?:^|\s)(?:version|resolution|date|v\d*)(?:\s|$)/i.test(crossMatch[1] || "")) return null;
      if (!matchesNumericSeason(Number(crossMatch[2]), crossMatch[1] || "")) return null;
      const episode = parseEpisodeTail(crossMatch[3]);
      return episode ? makeResult(Number(crossMatch[2]), episode.episodeNo, episode.fragmentIndex) : null;
    }

    if (seasonMatches.length) {
      seasonMatches.sort((left, right) => left.start - right.start);
      const marker = seasonMatches[seasonMatches.length - 1];
      if (seasonMatches.some((item) => item.seasonNo !== marker.seasonNo)) return null;
      const tail = text.slice(marker.end).replace(/^[\s:._-]+/, "");
      const episode = parseEpisodeTail(tail);
      return episode ? makeResult(marker.seasonNo, episode.episodeNo, episode.fragmentIndex) : null;
    }

    const episode = parseEpisodeTail(text);
    if (!episode || episode.fragmentIndex == null) return null;
    const result = makeResult(null, episode.episodeNo, episode.fragmentIndex);
    return result && episode.explicitFragment ? { ...result, explicitFragment: true } : result;
  }

  function parseBareCollectionEpisodeTitle(value) {
    const text = stripTrailingDurationText(String(value || "").replace(/\s+/g, " ").trim());
    const match = text.match(/^(?:0*(\d{1,3})|\(\s*0*(\d{1,3})\s*\)|（\s*0*(\d{1,3})\s*）)$/);
    if (!match) return null;
    const episodeNo = Number(match[1] || match[2] || match[3]);
    if (!Number.isFinite(episodeNo) || episodeNo < 0) return null;
    return {
      seasonKey: "default",
      seasonNo: null,
      episodeNo,
      fragmentIndex: 1,
      fragmentCount: 1,
      label: text,
    };
  }

  function parseChineseNumber(value) {
    const text = String(value || "").trim();
    if (/^\d+$/.test(text)) return Number(text);
    const digits = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
    if (!text || !/^[零〇一二两兩三四五六七八九十百]+$/.test(text)) return NaN;
    let total = 0;
    let current = 0;
    for (const char of text) {
      if (Object.prototype.hasOwnProperty.call(digits, char)) {
        current = digits[char];
      } else if (char === "十") {
        total += (current || 1) * 10;
        current = 0;
      } else if (char === "百") {
        total += (current || 1) * 100;
        current = 0;
      }
    }
    return total + current;
  }

  function parseCollectionFragment(value) {
    const token = String(value || "").trim().toUpperCase();
    if (!token) return { index: 1, count: 1 };
    if (["上", "前", "A", "1"].includes(token)) return { index: 1, count: 2 };
    if (["下", "后", "後", "B", "2"].includes(token)) return { index: 2, count: 2 };
    return { index: 1, count: 1 };
  }

  function getCollectionPartRows(nodes = getVideoPartListNodes()) {
    const now = Date.now();
    const bvid = String(getBvIdFromUrl() || "").toUpperCase();
    const cache = getCollectionPartRows.cache;
    if (cache
      && cache.bvid === bvid
      && cache.count === nodes.length
      && cache.firstNode === nodes[0]
      && cache.lastNode === nodes[nodes.length - 1]
      && now - cache.updatedAt < COLLECTION_PART_ROWS_CACHE_MS) {
      return cache.rows;
    }
    const rows = nodes.map((node, index) => {
      const title = getVideoPartNodeTitle(node);
      const structuredParsed = parseCollectionPartTitle(title);
      const bareNumericParsed = structuredParsed ? null : parseBareCollectionEpisodeTitle(title);
      return {
        partNo: index + 1,
        title,
        parsed: structuredParsed || bareNumericParsed,
        bareNumeric: Boolean(bareNumericParsed),
        longVideo: parseLongVideoPartTitle(title),
        active: isActiveVideoPartNode(node),
      };
    });
    getCollectionPartRows.cache = {
      bvid,
      count: nodes.length,
      firstNode: nodes[0],
      lastNode: nodes[nodes.length - 1],
      rows,
      updatedAt: now,
    };
    return rows;
  }

  function getQualifiedCollectionPartRows(rows) {
    const qualifiedBarePartNos = new Set();
    const qualifiedHierarchicalPartNos = new Set();
    const decimalPartNos = new Set();
    const qualifiedDecimalPartNos = new Set();
    let run = [];
    const finishRun = () => {
      if (run.length >= MIN_COLLECTION_PARSED_PARTS) {
        run.forEach((row) => qualifiedBarePartNos.add(row.partNo));
      }
      run = [];
    };
    rows.forEach((row) => {
      if (!row.parsed || !row.bareNumeric) {
        finishRun();
        return;
      }
      const previous = run[run.length - 1] || null;
      if (previous
        && row.partNo === previous.partNo + 1
        && row.parsed.episodeNo === previous.parsed.episodeNo + 1) {
        run.push(row);
        return;
      }
      finishRun();
      run.push(row);
    });
    finishRun();
    const hierarchicalGroups = new Map();
    const hierarchicalSeasons = new Set(rows.filter((row) => row.parsed && row.parsed.hierarchical)
      .map((row) => row.parsed.seasonKey));
    rows.forEach((row) => {
      // Explicit S4E12-style rows can establish continuity for 4.12.1 rows
      // in the same season when an uploader mixes equivalent notations.
      if (!row.parsed || !hierarchicalSeasons.has(row.parsed.seasonKey)) return;
      const key = row.parsed.seasonKey;
      if (!hierarchicalGroups.has(key)) hierarchicalGroups.set(key, []);
      hierarchicalGroups.get(key).push(row);
    });
    hierarchicalGroups.forEach((group) => {
      const ordered = group.slice().sort((left, right) => left.partNo - right.partNo);
      const fragmentsByEpisode = new Map();
      ordered.forEach((row) => {
        const episodeNo = row.parsed.episodeNo;
        if (!fragmentsByEpisode.has(episodeNo)) fragmentsByEpisode.set(episodeNo, new Set());
        fragmentsByEpisode.get(episodeNo).add(row.parsed.fragmentIndex);
      });
      const episodes = Array.from(fragmentsByEpisode.keys()).sort((left, right) => left - right);
      const consecutiveEpisodes = episodes.every((episodeNo, index) => index === 0 || episodeNo === episodes[index - 1] + 1);
      // Per-episode completeness: each episode may have its own segment count (e.g. ep1
      // has three parts, ep2 has two), but gaps such as .1+.3 without .2 fail closed.
      const completeFragments = episodes.every((episodeNo) => {
        const fragments = fragmentsByEpisode.get(episodeNo);
        if (!fragments || !fragments.size) return false;
        const maxFragment = Math.max(...fragments);
        if (maxFragment < 1 || fragments.size !== maxFragment) return false;
        for (let fragment = 1; fragment <= maxFragment; fragment += 1) {
          if (!fragments.has(fragment)) return false;
        }
        return true;
      });
      const hasSplitEpisode = episodes.some((episodeNo) => (fragmentsByEpisode.get(episodeNo) || new Set()).size >= 2);
      const orderedSequence = ordered.every((row, index) => {
        if (index === 0) return row.parsed.fragmentIndex === 1;
        const previous = ordered[index - 1];
        return row.parsed.episodeNo === previous.parsed.episodeNo
          ? row.parsed.fragmentIndex === previous.parsed.fragmentIndex + 1
          : row.parsed.episodeNo === previous.parsed.episodeNo + 1 && row.parsed.fragmentIndex === 1;
      });
      if (
        episodes.length < MIN_COLLECTION_PARSED_PARTS
        || !consecutiveEpisodes
        || !completeFragments
        || !hasSplitEpisode
        || !orderedSequence
      ) return;
      ordered.forEach((row) => qualifiedHierarchicalPartNos.add(row.partNo));
    });
    const decimalRows = rows.filter((row) => (
      row.parsed
      && !row.bareNumeric
      && !row.parsed.hierarchical
      && /^(?:(?:EPISODE|EP|E)\s*|第\s*)?[\d零〇一二两兩三四五六七八九十百]+\s*[.．]\s*0*[1-8](?:\s|[:：]|$)/i.test(String(row.parsed.label || row.title || ""))
    ));
    const decimalFragmentsByEpisode = new Map();
    decimalRows.forEach((row) => {
      decimalPartNos.add(row.partNo);
      const episodeNo = Number(row.parsed.episodeNo);
      if (!decimalFragmentsByEpisode.has(episodeNo)) decimalFragmentsByEpisode.set(episodeNo, new Set());
      decimalFragmentsByEpisode.get(episodeNo).add(Number(row.parsed.fragmentIndex));
    });
    const hasDecimalSplitEvidence = Array.from(decimalFragmentsByEpisode.values())
      .some((fragments) => fragments.size >= 2 && fragments.has(1));
    if (hasDecimalSplitEvidence) {
      decimalRows.forEach((row) => {
        const fragments = decimalFragmentsByEpisode.get(Number(row.parsed.episodeNo)) || new Set();
        // A lone ".1" can be an unsplit episode inside an otherwise split collection.
        // Higher fragments need evidence from their own episode; this keeps an isolated
        // Bangumi-style 2.5 special episode from becoming "episode 2, fragment 5".
        if (Number(row.parsed.fragmentIndex) === 1 || (fragments.has(1) && fragments.size >= 2)) {
          qualifiedDecimalPartNos.add(row.partNo);
        }
      });
    }
    return rows.filter((row) => row.parsed && (
      row.bareNumeric
        ? qualifiedBarePartNos.has(row.partNo)
        : row.parsed.hierarchical
          ? qualifiedHierarchicalPartNos.has(row.partNo)
          : !decimalPartNos.has(row.partNo) || qualifiedDecimalPartNos.has(row.partNo)
    ));
  }

  function getCurrentCollectionLayoutContext() {
    const nodes = getVideoPartListNodes();
    const part = getCurrentVideoPartContext(nodes);
    if (!part || part.partCount <= 1) return null;
    const rows = getCollectionPartRows(nodes);
    const parsedRows = getQualifiedCollectionPartRows(rows);
    const currentRow = rows.find((row) => row.partNo === part.partNo) || null;
    // Four recognizable parts is conservative enough to avoid treating an ordinary 2–3P upload as a collection.
    // A structured collection rejected for missing fragments must remain unmapped,
    // rather than falling through to the ordinary-video progress path.
    const rejectedStructuredList = currentRow && currentRow.parsed && !currentRow.bareNumeric
      && rows.filter((row) => row.parsed && !row.bareNumeric).length >= MIN_COLLECTION_PARSED_PARTS;
    if (parsedRows.length < MIN_COLLECTION_PARSED_PARTS && !rejectedStructuredList) return null;
    const qualifiedCurrentRow = parsedRows.find((row) => row.partNo === part.partNo) || null;
    const currentLongVideo = currentRow && currentRow.longVideo || parseLongVideoPartTitle(part.title);
    const isLongRange = currentLongVideo
      && currentLongVideo.episodeStart != null
      && currentLongVideo.episodeEnd != null
      && Number.isInteger(Number(currentLongVideo.episodeStart))
      && Number.isInteger(Number(currentLongVideo.episodeEnd))
      && Number(currentLongVideo.episodeEnd) >= Number(currentLongVideo.episodeStart);
    return {
      part,
      rows,
      parsedRows,
      currentRow,
      currentParsed: qualifiedCurrentRow && qualifiedCurrentRow.parsed || null,
      currentLongVideo: isLongRange ? currentLongVideo : null,
      currentKind: qualifiedCurrentRow ? "episode" : (isLongRange ? "long-range" : "unmapped"),
    };
  }

  function getCurrentCollectionPartContext() {
    const layout = getCurrentCollectionLayoutContext();
    if (!layout || layout.currentKind !== "episode" || !layout.currentParsed) return null;
    const { part, parsedRows } = layout;
    const parsed = layout.currentParsed;
    const groupRows = parsedRows.filter((row) => row.parsed.seasonKey === parsed.seasonKey);
    const logicalEpisodes = Array.from(new Set(groupRows.map((row) => row.parsed.episodeNo))).sort((a, b) => a - b);
    if (logicalEpisodes.length < 2) return null;
    // A lone "2.1" may be a whole episode. Explicit labels such as "第 2 集上"
    // always declare a split, even without a season number.
    const fragmentsByEpisode = new Map();
    groupRows.forEach((row) => {
      const key = row.parsed.episodeNo;
      if (!fragmentsByEpisode.has(key)) fragmentsByEpisode.set(key, new Set());
      fragmentsByEpisode.get(key).add(Math.max(1, Number(row.parsed.fragmentIndex) || 1));
    });
    const actualFragments = fragmentsByEpisode.get(parsed.episodeNo);
    const currentEpisodeRows = groupRows.filter((row) => row.parsed.episodeNo === parsed.episodeNo);
    const fragmentSequenceValid = currentEpisodeRows.every((row, index) => (
      Number(row.parsed.fragmentIndex || 1) === index + 1
      && (!index || row.partNo === currentEpisodeRows[index - 1].partNo + 1)
    ));
    const groupEnd = logicalEpisodes[logicalEpisodes.length - 1];
    const knownFragmentCount = groupRows.reduce((count, row) => Math.max(count, Number(row.parsed.fragmentCount) || 1), 1);
    // A tail episode is still being uploaded. Do not lower an established split
    // count until a following episode establishes its end; explicit whole episodes
    // (without a fragment suffix) are unaffected.
    const fragmentMinimum = (row) => row.parsed.seasonKey !== "default"
      && row.parsed.episodeNo === groupEnd && Number(row.parsed.fragmentCount) > 1
      ? Math.max(knownFragmentCount, Number(row.parsed.fragmentCount)) : Number(row.parsed.fragmentCount) || 1;
    const declaredFragments = currentEpisodeRows.reduce((count, row) => (
      row.parsed.seasonKey === "default" && !row.parsed.explicitFragment
        ? count : Math.max(count, fragmentMinimum(row))
    ), 1);
    const hasSplitEpisodes = Array.from(fragmentsByEpisode.values()).some((fragments) => fragments.size > 1);
    return {
      ...part,
      ...parsed,
      title: layout.currentRow && layout.currentRow.title || part.title,
      groupStart: logicalEpisodes[0],
      groupEnd,
      groupLogicalEpisodeCount: logicalEpisodes.length,
      collectionTitle: getPageTitle(),
      sourceEpisodes: groupRows.map((row) => ({
        episodeNo: row.parsed.episodeNo,
        fragmentIndex: row.parsed.fragmentIndex || 1,
        fragmentCount: fragmentMinimum(row),
        partNo: row.partNo,
        title: row.title,
      })),
      parsedPartCount: parsedRows.length,
      hasSplitEpisodes,
      fragmentSequenceValid,
      segmentCount: Math.max(declaredFragments, actualFragments ? actualFragments.size : 1),
    };
  }

  function getCollectionLogicalEpisodeCount(context) {
    const explicitCount = Number(context && context.groupLogicalEpisodeCount);
    if (Number.isInteger(explicitCount) && explicitCount > 0) return explicitCount;
    const start = Number(context && context.groupStart);
    const end = Number(context && context.groupEnd);
    return Number.isInteger(start) && Number.isInteger(end) && end >= start ? end - start + 1 : 0;
  }

  function isCollectionRangeMappingEligible(context, declaredTotalEpisodes) {
    const total = Number(declaredTotalEpisodes);
    if (!context || !Number.isInteger(total) || total <= 0) return false;
    const logicalCount = getCollectionLogicalEpisodeCount(context);
    if (!logicalCount || logicalCount < total) return false;
    return Boolean(
      context.hasSplitEpisodes
      || Number(context.segmentCount) > 1
      || context.seasonKey !== "default"
      || Number(context.groupStart) === 0
      || logicalCount > total
    );
  }

  function isOrdinaryEpisodeCollectionForTotal(context, declaredTotalEpisodes) {
    if (!context || context.seasonKey !== "default" || Number(context.groupStart) !== 1) return false;
    if (context.hasSplitEpisodes || Number(context.segmentCount) > 1) return false;
    const logicalCount = getCollectionLogicalEpisodeCount(context);
    if (!logicalCount) return false;
    const total = Number(declaredTotalEpisodes);
    return Number.isInteger(total) && (total <= 0 || logicalCount <= total);
  }

  function getStoredSubjectDeclaredTotalEpisodeCount(subjectId) {
    const safeSubjectId = Number(subjectId);
    if (!safeSubjectId) return null;
    if (state.subject && Number(state.subject.id) === safeSubjectId) {
      const loadedTotal = getDeclaredTotalEpisodeCount(state.subject);
      if (loadedTotal != null) return loadedTotal;
    }
    const evidence = state.bindingSubjects && state.bindingSubjects[String(safeSubjectId)];
    if (!evidence || !Object.prototype.hasOwnProperty.call(evidence, "totalEpisodes")) return null;
    const total = Number(evidence.totalEpisodes);
    return Number.isFinite(total) && total > 0 ? Math.round(total) : 0;
  }

  function getCollectionPartBindingKey(context = getCurrentCollectionPartContext()) {
    const bvid = String(context && context.bvid || "").toUpperCase();
    const partNo = Number(context && context.partNo);
    return bvid && Number.isInteger(partNo) && partNo > 0 ? `bili:${bvid}:p${partNo}` : "";
  }

  function getCollectionPartDirectBindingSubjectId(context = getCurrentCollectionPartContext()) {
    const key = getCollectionPartBindingKey(context);
    const subjectId = Number(key && state.bindings && state.bindings[key]);
    return subjectId > 0 ? subjectId : null;
  }

  function getCurrentDirectBindingSubjectId() {
    const bindings = state.bindings && typeof state.bindings === "object" ? state.bindings : {};
    for (const key of getDirectBindingKeysForCurrentPage()) {
      const subjectId = Number(bindings[key]);
      if (subjectId > 0) return subjectId;
    }
    return null;
  }

  function isCurrentOrdinaryEpisodeCollection(context = getCurrentCollectionPartContext()) {
    if (!context) return false;
    const subjectId = Number(state.subjectId) || getCurrentDirectBindingSubjectId();
    const declaredTotalEpisodes = getStoredSubjectDeclaredTotalEpisodeCount(subjectId);
    return declaredTotalEpisodes != null
      && isOrdinaryEpisodeCollectionForTotal(context, declaredTotalEpisodes);
  }

  function getCollectionMappingRules(bvid) {
    const key = String(bvid || "").toUpperCase();
    const mappings = state.collectionMappings && typeof state.collectionMappings === "object" ? state.collectionMappings : {};
    return Array.isArray(mappings[key]) ? mappings[key] : [];
  }

  function getCollectionMappingResolution(context = getCurrentCollectionPartContext()) {
    if (!context) return { rule: null, ambiguous: false };
    const matches = getCollectionMappingRules(context.bvid).filter((rule) => (
      rule.seasonKey === context.seasonKey
      && context.episodeNo >= rule.sourceStart
      && context.episodeNo <= rule.sourceEnd
    ));
    return { rule: matches.length === 1 ? matches[0] : null, ambiguous: matches.length > 1 };
  }

  function getCollectionMappingRule(context = getCurrentCollectionPartContext()) {
    return getCollectionMappingResolution(context).rule;
  }

  function getCollectionMappedEpisodeNo(context, rule = getCollectionMappingRule(context)) {
    if (!context || !rule || rule.targetStart == null) return null;
    const target = Number(rule.targetStart) + Number(context.episodeNo) - Number(rule.sourceStart);
    return Number.isFinite(target) && target > 0 ? target : null;
  }

  function putCollectionMappingRule(mappings, rule) {
    const normalized = normalizeCollectionMappingRule(rule);
    if (!normalized) throw new Error("合集映射范围无效");
    const bvid = String(rule.bvid || getBvIdFromUrl() || "").toUpperCase();
    if (!bvid) throw new Error("无法读取当前 BV 号");
    const existing = Array.isArray(mappings[bvid]) ? mappings[bvid] : [];
    mappings[bvid] = existing
      .filter((item) => item.id !== normalized.id && !(
        item.seasonKey === normalized.seasonKey
        && item.sourceStart <= normalized.sourceEnd
        && item.sourceEnd >= normalized.sourceStart
      ))
      .concat(normalized)
      .sort((left, right) => left.seasonKey.localeCompare(right.seasonKey) || left.sourceStart - right.sourceStart);
    return normalized;
  }

  function removeCollectionMappingRule(mappings, bvid, ruleId) {
    const key = String(bvid || "").toUpperCase();
    const rules = Array.isArray(mappings[key]) ? mappings[key] : [];
    const next = rules.filter((rule) => rule.id !== ruleId);
    if (next.length === rules.length) return false;
    if (next.length) mappings[key] = next;
    else delete mappings[key];
    return true;
  }

  function getCollectionInferenceSeasonInfo(value) {
    const text = String(value || "").normalize("NFKC").toLowerCase();
    const words = { one: 1, first: 1, two: 2, second: 2, three: 3, third: 3, four: 4, fourth: 4, five: 5, fifth: 5, six: 6, sixth: 6, seven: 7, seventh: 7, eight: 8, eighth: 8, nine: 9, ninth: 9, ten: 10, tenth: 10, eleven: 11, eleventh: 11, twelve: 12, twelfth: 12 };
    const cn = "(?:\\d{1,2}|[零〇一二两兩三四五六七八九十]{1,3})";
    const en = "(?:\\d{1,2}(?:st|nd|rd|th)?|" + Object.keys(words).join("|") + "|[ivxlcdm]+)";
    const ordinal = "(?:\\d{1,2}(?:st|nd|rd|th)|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|eleventh|twelfth|[ivxlcdm]+)";
    const number = (token) => {
      const raw = String(token || "").replace(/^(\d+)(?:st|nd|rd|th)$/, "$1");
      if (/^\d+$/.test(raw)) return Number(raw);
      if (words[raw]) return words[raw];
      if (/^(?=.+)(?:xc|xl|l?x{0,3})(?:ix|iv|v?i{0,3})$/.test(raw)) {
        const values = { i: 1, v: 5, x: 10, l: 50, c: 100 };
        return [...raw].reduce((total, char, index) => total + (values[char] < (values[raw[index + 1]] || 0) ? -values[char] : values[char]), 0);
      }
      const digits = { 一: 1, 二: 2, 两: 2, 兩: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
      if (raw === "十") return 10;
      const parts = raw.split("十");
      return parts.length === 2 ? (digits[parts[0]] || 1) * 10 + (digits[parts[1]] || 0) : digits[raw] || 0;
    };
    const separator = "(?:[-~～–—/、,+&]|至|到|和|与|及|\\bto\\b|\\band\\b)";
    const rangePatterns = [
      "(?:全|共)\\s*(?:第\\s*)?" + cn + "\\s*(?:季|期)",
      "(?:第\\s*)?" + cn + "\\s*(?:季|期)?\\s*(?:" + separator + "\\s*(?:第\\s*)?" + cn + "\\s*(?:季|期)?\\s*)+(?:季|期)",
      "\\b(?:seasons?|s)\\s*" + en + "\\s*(?:" + separator + "\\s*(?:(?:seasons?|s)\\s*)?" + en + "\\b)",
      "\\b" + ordinal + "\\s*(?:" + separator + "\\s*" + ordinal + "\\s*)+seasons?\\b",
      "\\b(?:all|complete)\\s+" + en + "\\s+seasons?\\b",
    ];
    if (rangePatterns.some((pattern) => new RegExp(pattern, "iu").test(text))) return null;
    const patterns = [
      new RegExp("第\\s*(" + cn + ")\\s*(?:季|期|シーズン)", "gu"),
      new RegExp("(?:^|[^\\p{L}\\p{N}])(" + cn + ")\\s*(?:季|期)(?=$|[\\s\\p{P}\\p{S}])", "gu"),
      /(?<!\d)(\d{1,2})\s*(?:季|期)(?=$|[\s\p{P}\p{S}])/gu,
      new RegExp("(?<![a-z0-9])(" + ordinal + ")\\s*(?:season\\b|シーズン)", "gu"),
      new RegExp("(?<![a-z0-9])(?:season|シーズン)\\s*[:._-]?\\s*(" + en + ")(?=$|[^a-z0-9])", "gu"),
      /(?<![a-z0-9])s\s*[:._-]?\s*(\d{1,2})(?=$|[^a-z0-9]|e(?:p(?:isode)?)?\.?\s*\d)/gu,
    ];
    const matches = patterns.flatMap((pattern, index) => Array.from(text.matchAll(pattern))
      .filter((match) => index !== 3 || !/(?<![a-z0-9])(?:part|cour|season|s|シーズン)\s*[:._-]?\s*$/iu.test(text.slice(0, match.index)))
      .map((match) => ({ seasonNo: number(match[1]), index: match.index, length: match[0].length }))).filter((match) => match.seasonNo > 0 && match.seasonNo < 100);
    const seasons = [...new Set(matches.map((match) => match.seasonNo))];
    if (seasons.length !== 1) return null;
    const first = matches.reduce((earliest, match) => match.index < earliest.index ? match : earliest);
    const before = text.slice(0, first.index).replace(/[^\p{L}\p{N}]+/gu, "");
    // A leading "[Season IV]" is metadata too, but a short work prefix must
    // not be replaced by an episode label or another subdivision after it.
    const after = text.slice(first.index + first.length).replace(/[^\p{L}\p{N}]+/gu, "");
    const metadataOnly = /^(?:(?:ep(?:isode)?|e|part|cour|pt)\d+|(?:第)?[\d零〇一二两兩三四五六七八九十百]+(?:集|话|話|章|回|篇|段|部分|部)?|[上中下前后後](?:半)?(?:部分|篇|部|段|集)?)+$/.test(after)
      || new RegExp("^(?:(?:episode|ep|part|cour)" + en + ")+$", "u").test(after);
    const base = before.length >= 3 ? before : !before && !metadataOnly ? after : "";
    return base.length >= 3 ? { seasonNo: seasons[0], base } : null;
  }

  function getCollectionInferenceSubjectTitles(subject) {
    const aliases = (Array.isArray(subject && subject.infobox) ? subject.infobox : [])
      .filter((entry) => entry && entry.key === "别名")
      .flatMap((entry) => Array.isArray(entry.value) ? entry.value.map((item) => item && item.v) : [entry.value]);
    return [subject && subject.name, subject && subject.name_cn, ...aliases].filter((title) => typeof title === "string" && title.trim());
  }

  function getCollectionInferenceSubjectIdentity(subject) {
    if (!subject || Number(subject.type) !== 2) return null;
    const titles = getCollectionInferenceSubjectTitles(subject);
    if (titles.some((title) => /总集|總集|総集|recap|summary|剧场|劇場|movie|特别篇|特別篇|特別編|番外|スピンオフ|spin[\s-]*off/i.test(title))) return null;
    const identities = titles.map(getCollectionInferenceSeasonInfo).filter(Boolean);
    const seasons = [...new Set(identities.map((identity) => identity.seasonNo))];
    if (seasons.length !== 1) return null;
    // Upload titles may omit the stylized Re: prefix. These source-only aliases
    // must not relax the identity checks between API prequel/sequel subjects.
    const sourceBases = titles.map((title) => title.normalize("NFKC").trim())
      .filter((title) => /^re\s*:\s*(?=[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}])/iu.test(title))
      .map((title) => getCollectionInferenceSeasonInfo(title.replace(/^re\s*:\s*/iu, "")))
      .filter((identity) => identity?.seasonNo === seasons[0] && Array.from(identity.base).length >= 6)
      .map((identity) => identity.base);
    return {
      seasonNo: seasons[0],
      bases: [...new Set(identities.map((identity) => identity.base))],
      sourceBases: [...new Set(sourceBases)],
    };
  }

  function collectionInferenceTitlesMatch(left, right) {
    return Boolean(left && right && left.seasonNo === right.seasonNo && left.bases.some((base) => right.bases.includes(base)));
  }

  function collectionInferenceSourceMatches(context, identity) {
    if (!context || !identity) return false;
    const seasonNo = Number(context.seasonNo || String(context.seasonKey || "").replace(/^season:/, ""));
    if (seasonNo !== identity.seasonNo) return false;
    const title = String(context.collectionTitle || context.videoTitle || "").normalize("NFKC").toLowerCase();
    const compact = title.replace(/[^\p{L}\p{N}]+/gu, "");
    if (identity.bases.some((base) => {
      if (base.length >= 5) return compact.includes(base);
      // Short aliases such as "re0" require a whole token, not an arbitrary substring.
      return /^[a-z0-9]+$/.test(base) && title.split(/[^\p{L}\p{N}]+/u).includes(base);
    })) return true;
    if (!identity.sourceBases?.length) return false;
    const source = getCollectionInferenceSeasonInfo(title);
    return Boolean(source && source.seasonNo === seasonNo && identity.sourceBases.includes(source.base));
  }

  function getCollectionInferenceSourceCount(context) {
    const rows = context && context.sourceEpisodes;
    if (!Array.isArray(rows) || !rows.length || Number(context.groupStart) !== 1) return 0;
    let lastPart = 0;
    let episodeNo = 0;
    let fragmentIndex = 0;
    let declaredFragments = 1;
    let hasSplitEpisodes = false;
    for (const row of rows) {
      const partNo = Number(row && row.partNo);
      const nextEpisode = Number(row && row.episodeNo);
      const nextFragment = Number(row?.fragmentIndex ?? 1);
      const declared = Number(row?.fragmentCount ?? 1);
      if (!row || !Number.isInteger(partNo) || partNo <= lastPart
        || !Number.isInteger(nextEpisode) || !Number.isInteger(nextFragment)
        || nextFragment < 1 || nextFragment > 8
        || !Number.isInteger(declared) || declared < 1 || declared > 8) return 0;
      if (lastPart && partNo !== lastPart + 1) return 0;
      if (nextEpisode === episodeNo + 1 && nextFragment === 1) {
        if (episodeNo && fragmentIndex < declaredFragments) return 0;
        episodeNo = nextEpisode;
        fragmentIndex = 1;
        declaredFragments = declared;
      } else if (episodeNo > 0 && nextEpisode === episodeNo && nextFragment === fragmentIndex + 1) {
        fragmentIndex = nextFragment;
        declaredFragments = Math.max(declaredFragments, declared);
        hasSplitEpisodes = true;
      } else {
        return 0;
      }
      lastPart = partNo;
    }
    if (fragmentIndex < declaredFragments || (context.hasSplitEpisodes && !hasSplitEpisodes)) return 0;
    if (Number(context.groupLogicalEpisodeCount) > 0 && Number(context.groupLogicalEpisodeCount) !== episodeNo) return 0;
    return Number(context.groupEnd) === episodeNo ? episodeNo : 0;
  }

  function getCollectionInferenceAirDay(value) {
    const text = String(value || "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return null;
    const millis = Date.parse(text + "T00:00:00Z");
    return Number.isFinite(millis) && new Date(millis).toISOString().slice(0, 10) === text ? millis : null;
  }

  function getCollectionInferenceEpisodeEvidence(subject, response) {
    const identity = getCollectionInferenceSubjectIdentity(subject);
    const count = Number(subject && subject.total_episodes);
    const listedCount = Number(response && response.total);
    const data = response && response.data;
    if (!identity || !Number.isInteger(count) || count < 1 || listedCount !== count || !Array.isArray(data) || data.length !== count || data.some((episode) => !episode || typeof episode !== "object")) return null;
    const eps = Number(subject.eps);
    if (Number.isFinite(eps) && eps > 0 && eps !== count) return null;
    const infoboxCount = (Array.isArray(subject.infobox) ? subject.infobox : []).find((entry) => entry && entry.key === "话数");
    if (infoboxCount && /^\d+$/.test(String(infoboxCount.value)) && Number(infoboxCount.value) !== count) return null;
    const episodes = [...data].sort((left, right) => Number(left.sort) - Number(right.sort));
    const ids = new Set();
    for (let index = 0; index < episodes.length; index += 1) {
      const episode = episodes[index];
      const sort = Number(episode && episode.sort);
      const id = Number(episode && episode.id);
      const airDay = getCollectionInferenceAirDay(episode && episode.airdate);
      if (!episode || Number(episode.type) !== 0 || !Number.isInteger(sort) || sort < 1 || !Number.isInteger(id) || id <= 0 || ids.has(id) || airDay == null) return null;
      if (index > 0 && (sort !== Number(episodes[index - 1].sort) + 1 || airDay < getCollectionInferenceAirDay(episodes[index - 1].airdate))) return null;
      ids.add(id);
    }
    const episodeNumbers = episodes.map((episode) => Number(episode.ep));
    const hasContinuousEp = episodeNumbers.every((number, index) => Number.isInteger(number) && number > 0 && (index === 0 || number === episodeNumbers[index - 1] + 1));
    return {
      subjectId: Number(subject.id),
      identity,
      count,
      episodes,
      firstSort: Number(episodes[0].sort),
      lastSort: Number(episodes.at(-1).sort),
      firstEp: hasContinuousEp ? episodeNumbers[0] : null,
      lastEp: hasContinuousEp ? episodeNumbers.at(-1) : null,
    };
  }

  function inferCollectionRangeBindingStartFromEvidence(context, chain, options = {}) {
    const sourceCount = getCollectionInferenceSourceCount(context);
    if (!sourceCount || !Array.isArray(chain) || chain.length < 1 || chain.length > 5) return null;
    const selectedIndex = options.targetSubjectId == null
      ? chain.length - 1
      : chain.findIndex((entry) => entry && entry.subjectId === Number(options.targetSubjectId));
    const current = chain[selectedIndex];
    if (!current || !collectionInferenceSourceMatches(context, current.identity)) return null;
    const seen = new Set();
    for (let index = 0; index < chain.length; index += 1) {
      const entry = chain[index];
      if (!entry || !Number.isInteger(entry.subjectId) || entry.subjectId <= 0 || seen.has(entry.subjectId) || !collectionInferenceTitlesMatch(entry.identity, current.identity)) return null;
      seen.add(entry.subjectId);
      if (index > 0) {
        const previous = chain[index - 1];
        const orderedSort = entry.firstSort === previous.lastSort + 1;
        const orderedEp = entry.firstEp != null && previous.lastEp != null && entry.firstEp === previous.lastEp + 1;
        if ((!orderedSort && !orderedEp) || getCollectionInferenceAirDay(entry.episodes[0].airdate) < getCollectionInferenceAirDay(previous.episodes.at(-1).airdate)) return null;
      }
    }
    const previousCount = chain.slice(0, selectedIndex).reduce((total, entry) => total + entry.count, 0);
    const sourceStart = previousCount + 1;
    const expectedEnd = previousCount + current.count;
    const seasonTotal = chain.reduce((total, entry) => total + entry.count, 0);
    const currentEpisodeNo = Number(context.episodeNo);
    if (sourceCount < sourceStart || sourceCount > seasonTotal || !Number.isInteger(currentEpisodeNo)
      || currentEpisodeNo < sourceStart || currentEpisodeNo > Math.min(sourceCount, expectedEnd)) return null;
    const now = options.now == null ? new Date() : new Date(options.now);
    if (!Number.isFinite(now.getTime())) return null;
    const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    const tomorrow = today + 86400000;
    const days = chain.flatMap((entry) => entry.episodes.map((episode) => getCollectionInferenceAirDay(episode.airdate)));
    if (days.some((day) => day == null)) return null;
    const airedCount = days.filter((day) => day < today).length;
    const onairCount = days.filter((day) => day >= today && day <= tomorrow).length;
    const completed = airedCount === seasonTotal;
    // Today's/tomorrow's green episodes are a release window, not confirmed uploads.
    // Once the season has ended, a missing upload must use the manual start selector.
    if (completed ? sourceCount !== seasonTotal : (sourceCount < Math.max(0, airedCount - 1) || sourceCount > airedCount + onairCount)) return null;
    const broadcastNote = completed
      ? "全季正片数量与合集一致"
      : "合集已上传" + sourceCount + "集，已播" + airedCount + "集、今明两天放送窗口" + onairCount + "集（最多允许落后1集）";
    return {
      sourceStart,
      expectedEnd,
      reason: "已核对同作品第" + current.identity.seasonNo + "季" + (chain.length > 1 ? "前后篇关系" : "正片列表")
        + "：前篇共" + previousCount + "集，本篇" + current.count + "集，全季共" + seasonTotal
        + "集；建议从合集第" + sourceStart + "集对应本篇第1集。" + broadcastNote + "。",
    };
  }

  async function loadCollectionInferenceChain(context, subjectId, options = {}) {
    const safeSubjectId = Number(subjectId);
    const isCurrent = typeof options.isCurrent === "function" ? options.isCurrent : () => true;
    if (!Number.isInteger(safeSubjectId) || safeSubjectId <= 0 || !isCurrent()) return null;
    try {
      const readEvidence = async (id) => {
        const [subject, episodes] = await Promise.all([
          bgmRequest("/v0/subjects/" + id),
          bgmRequestPagedData("/v0/episodes?subject_id=" + id + "&type=0", { pageSize: 200 }),
        ]);
        if (!isCurrent() || Number(subject && subject.id) !== id) return null;
        return getCollectionInferenceEpisodeEvidence(subject, episodes);
      };
      const selected = options.selectedEvidence || await readEvidence(safeSubjectId);
      if (!isCurrent() || !selected || selected.subjectId !== safeSubjectId || !collectionInferenceSourceMatches(context, selected.identity)) return null;
      const chain = [selected];
      const seen = new Set([safeSubjectId]);
      const relationCache = new Map();
      const readRelations = async (id) => {
        if (relationCache.has(id)) return relationCache.get(id);
        const relations = await bgmRequest("/v0/subjects/" + id + "/subjects");
        if (!isCurrent() || !Array.isArray(relations)) return null;
        relationCache.set(id, relations);
        return relations;
      };
      const directRelations = (relations, direction) => relations.filter((relation) => (
        relation && relation.relation === direction && Number(relation.type) === 2
      ));
      // Inspect only a single direct path in each direction, with five subjects total.
      // Distinct season numbers mark a boundary; unknown seasons/branches/cycles do not.
      for (const direction of (options.includeSuccessors === false ? ["前传"] : ["前传", "续集"])) {
        for (;;) {
          const edge = direction === "前传" ? chain[0] : chain.at(-1);
          const relations = await readRelations(edge.subjectId);
          if (!isCurrent() || !relations) return null;
          const related = directRelations(relations, direction);
          if (!related.length) break;
          if (related.length !== 1) return null;
          const relation = related[0];
          const relationIdentity = getCollectionInferenceSubjectIdentity(relation);
          if (!relationIdentity) return null;
          if (relationIdentity.seasonNo !== selected.identity.seasonNo) break;
          if (!collectionInferenceTitlesMatch(relationIdentity, selected.identity) || chain.length >= 5) return null;
          const relatedId = Number(relation.id);
          if (!Number.isInteger(relatedId) || relatedId <= 0 || seen.has(relatedId)) return null;
          const evidence = await readEvidence(relatedId);
          if (!isCurrent() || !evidence || !collectionInferenceTitlesMatch(evidence.identity, selected.identity)) return null;
          seen.add(relatedId);
          if (direction === "前传") chain.unshift(evidence);
          else chain.push(evidence);
        }
      }
      // Relations are normally reciprocal. Disagreeing or missing links cannot
      // establish a complete season, even if one direction looked plausible.
      for (let index = 1; index < chain.length; index += 1) {
        const previous = chain[index - 1];
        const next = chain[index];
        const forward = directRelations(relationCache.get(previous.subjectId) || [], "续集");
        const backward = directRelations(relationCache.get(next.subjectId) || [], "前传");
        if (forward.length !== 1 || backward.length !== 1
          || Number(forward[0].id) !== next.subjectId || Number(backward[0].id) !== previous.subjectId) return null;
        const orderedSort = next.firstSort === previous.lastSort + 1;
        const orderedEp = next.firstEp != null && previous.lastEp != null && next.firstEp === previous.lastEp + 1;
        if ((!orderedSort && !orderedEp)
          || getCollectionInferenceAirDay(next.episodes[0].airdate) < getCollectionInferenceAirDay(previous.episodes.at(-1).airdate)) return null;
      }
      return isCurrent() ? chain : null;
    } catch (_) {
      return null;
    }
  }

  async function inferCollectionRangeBindingStart(context, subjectId, options = {}) {
    if (!getCollectionInferenceSourceCount(context)) return null;
    const chain = await loadCollectionInferenceChain(context, subjectId, options);
    if (!chain || (typeof options.isCurrent === "function" && !options.isCurrent())) return null;
    return inferCollectionRangeBindingStartFromEvidence(context, chain, { ...options, targetSubjectId: Number(subjectId) });
  }

  async function inferStandaloneEpisodeFromPrequels(context, subjectId, options = {}) {
    const sourceEpisodeNo = Number(context && context.episodeNo);
    if (!Number.isInteger(sourceEpisodeNo) || sourceEpisodeNo < 1) return null;
    const chain = await loadCollectionInferenceChain(context, subjectId, { ...options, includeSuccessors: false });
    if (!chain || chain.length < 2 || (typeof options.isCurrent === "function" && !options.isCurrent())) return null;
    const selected = chain.at(-1);
    // Preserve labels that already identify an episode, including local/global
    // numbering. A standalone upload provides no evidence about missing uploads.
    if (getEpisodeLabelLocalNo(sourceEpisodeNo, selected.episodes) != null) return null;
    const previousCount = chain.slice(0, -1).reduce((total, entry) => total + entry.count, 0);
    const episodeNo = sourceEpisodeNo - previousCount;
    const episode = selected.episodes[episodeNo - 1];
    if (!episode) return null;
    const now = options.now == null ? new Date() : new Date(options.now);
    if (!Number.isFinite(now.getTime())) return null;
    const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
    if (chain.slice(0, -1).some((entry) => getCollectionInferenceAirDay(entry.episodes.at(-1).airdate) >= today)
      || getCollectionInferenceAirDay(episode.airdate) > today + 86400000) return null;
    return { sourceEpisodeNo, episodeNo, episodeId: Number(episode.id), previousCount };
  }

  function getStandaloneEpisodeInferenceContext(rawTitle = getPageTitle()) {
    const bvid = getBvIdFromUrl();
    const subjectId = Number(state.subjectId);
    if (!bvid || !subjectId || Number(state.subject?.id) !== subjectId
      || isOfficialBangumiPage() || isCurrentVideoAutoProgressDisabled()
      || getLongVideoEpisodeModeDecision() === true || state.longVideoEpisodeGuess?.active
      || hasEpisodeRangeMarker(rawTitle) || isNonMainEpisodeTitle(rawTitle)
      || getVideoPartListNodes().length > 1 || getCurrentCollectionLayoutContext()) return null;
    const part = getCurrentVideoPartContext();
    const videoData = getPageInitialState().videoData || {};
    if (Number(part?.partNo) > 1 || Number(part?.partCount) > 1
      || (String(videoData.bvid || "").toUpperCase() === String(bvid).toUpperCase()
        && Math.max(Number(videoData.videos) || 0, Array.isArray(videoData.pages) ? videoData.pages.length : 0) > 1)) return null;
    const episodeNo = detectEpisodeNo(rawTitle, { allowZero: true });
    if (!Number.isInteger(episodeNo) || episodeNo < 1 || !state.episodes.length
      || getEpisodeLabelLocalNo(episodeNo) != null) return null;
    const season = getCollectionInferenceSeasonInfo(rawTitle);
    const identity = getCollectionInferenceSubjectIdentity(state.subject);
    const context = { episodeNo, seasonNo: season?.seasonNo, videoTitle: rawTitle };
    if (!season || !collectionInferenceSourceMatches(context, identity)) return null;
    return {
      ...context,
      key: JSON.stringify([bvid, state.pageKey, routeRefreshSeq, subjectId, rawTitle]),
      subjectId, subject: state.subject, episodes: state.episodes,
      tokenSnapshot: state.token || "",
    };
  }

  function isStandaloneEpisodeInferenceContextCurrent(context, current = getStandaloneEpisodeInferenceContext()) {
    return Boolean(context && current && context.key === current.key
      && context.subject === current.subject && context.episodes === current.episodes
      && context.tokenSnapshot === current.tokenSnapshot);
  }

  function getStandaloneEpisodeInferenceResult() {
    const cached = state.standaloneEpisodeInference;
    if (!cached?.result || state.currentEpisodeNumberSource !== "label"
      || Number(state.currentEpisodeNo) !== cached.result.sourceEpisodeNo
      || !isStandaloneEpisodeInferenceContextCurrent(cached.context)) return null;
    return cached.result;
  }

  async function refreshStandaloneEpisodeInference() {
    const context = getStandaloneEpisodeInferenceContext();
    if (!context) {
      state.standaloneEpisodeInference = null;
      return null;
    }
    const cached = state.standaloneEpisodeInference;
    if (cached && isStandaloneEpisodeInferenceContextCurrent(cached.context, context)) return cached.promise || cached.result;
    const record = { context, result: null, promise: null };
    state.standaloneEpisodeInference = record;
    const selectedEvidence = getCollectionInferenceEpisodeEvidence(context.subject, { total: context.episodes.length, data: context.episodes });
    if (!selectedEvidence) return null;
    const isCurrent = () => state.standaloneEpisodeInference === record && isStandaloneEpisodeInferenceContextCurrent(context);
    // Cache both success and failure for this loaded subject. Refreshing its
    // data, changing the title, or leaving the route allows a fresh attempt.
    record.promise = inferStandaloneEpisodeFromPrequels(context, context.subjectId, { selectedEvidence, isCurrent })
      .then((result) => {
        if (!isCurrent()) return null;
        record.result = result;
        record.promise = null;
        if (result) render();
        return result;
      }).catch(() => {
        if (isCurrent()) record.promise = null;
        return null;
      });
    return record.promise;
  }


  async function buildCollectionRangeBindingProposal(subjectId, options = {}) {
    const isCurrent = typeof options.isCurrent === 'function' ? options.isCurrent : () => true;
    const context = getCurrentCollectionPartContext();
    if (!context || !isCurrent()) return null;
    const existingResolution = getCollectionMappingResolution(context);
    if (existingResolution.ambiguous) throw new Error("当前分P命中多条合集规则，请先删除冲突规则");
    const declaredTotalEpisodes = await getSubjectDeclaredTotalEpisodeCountForMapping(subjectId);
    if (!isCurrent()) return null;
    if (!isCollectionRangeMappingEligible(context, declaredTotalEpisodes)
      && !(declaredTotalEpisodes > 0 && context.seasonKey !== 'default')) return null;
    const inspectEpisodeZero = context.groupStart === 0
      || Number(existingResolution.rule && existingResolution.rule.sourceStart) === 0;
    const episodeInfo = await getSubjectMainEpisodeInfoForMapping(subjectId, inspectEpisodeZero);
    if (!isCurrent()) return null;
    const availableEpisodeCount = Number(episodeInfo && episodeInfo.episodeCount);
    const episodeCount = Number(declaredTotalEpisodes);
    if (!Number.isFinite(availableEpisodeCount) || availableEpisodeCount < episodeCount) {
      throw new Error("无法读取该 Bangumi 条目的正片话数，未创建合集映射");
    }
    const coveringRule = existingResolution.rule || null;
    const siblingRules = getCollectionMappingRules(context.bvid)
      .filter((rule) => rule.seasonKey === context.seasonKey)
      .filter((rule) => !coveringRule || rule.id !== coveringRule.id)
      .sort((left, right) => left.sourceStart - right.sourceStart);
    const priorForStart = siblingRules.filter((rule) => rule.sourceEnd < context.episodeNo).at(-1) || null;
    const adjacentPrior = priorForStart && context.episodeNo <= priorForStart.sourceEnd + 1;
    let suggestion = null;
    if (!coveringRule) {
      suggestion = await inferCollectionRangeBindingStart(context, subjectId, { isCurrent });
      if (!isCurrent()) return null;
    }
    const sourceStart = coveringRule ? coveringRule.sourceStart
      : suggestion ? suggestion.sourceStart
        : adjacentPrior ? priorForStart.sourceEnd + 1 : context.episodeNo;
    const priorRule = siblingRules.filter((rule) => rule.sourceEnd < sourceStart).at(-1) || null;
    const continuesPriorSubject = Boolean(priorRule && priorRule.sourceEnd + 1 === sourceStart
      && Number(priorRule.subjectId) === Number(subjectId) && priorRule.targetStart != null);
    const targetStart = coveringRule && Number(coveringRule.subjectId) === Number(subjectId) && coveringRule.targetStart != null ? Number(coveringRule.targetStart)
      : continuesPriorSubject ? Number(priorRule.targetStart) + sourceStart - Number(priorRule.sourceStart) : 1;
    const targetEpisodeZero = coveringRule && Number(coveringRule.subjectId) === Number(subjectId) ? coveringRule.targetEpisodeZero === true
      : continuesPriorSubject ? priorRule.targetEpisodeZero === true : episodeInfo.hasEpisodeZero === true;
    const startConfirmed = Boolean(coveringRule || suggestion || adjacentPrior);
    const proposal = {
      context,
      episodeCount,
      hasEpisodeZero: targetEpisodeZero,
      replacesRule: coveringRule,
      siblingRules,
      initialSourceStart: sourceStart,
      initialTargetStart: targetStart,
      extendToExpectedEnd: context.seasonKey !== 'default',
      startConfirmed,
      reason: coveringRule ? '沿用已保存的起点；可在下方修改。'
        : suggestion ? suggestion.reason
          : adjacentPrior ? '已按相邻的已保存范围预填起点。'
            : '当前信息不足以确定起点，请选择本条目第一集对应的分P。',
      rule: {
        bvid: context.bvid,
        id: context.seasonKey + ':' + sourceStart,
        seasonKey: context.seasonKey,
        sourceStart,
        sourceEnd: sourceStart,
        targetStart,
        subjectId: Number(subjectId),
        targetEpisodeZero,
        segmentCount: context.segmentCount,
        autoProgress: true,
      },
    };
    // Missing/deleted first fragments must not prevent opening the manual editor.
    // No range can be saved until the user selects a currently available first P.
    if (!getCollectionBindingStartOptions(context).some((option) => option.sourceStart === sourceStart)) {
      return { ...proposal, startConfirmed: false, reason: '建议起点的首个分P不在当前列表中，请重新选择本条目第一集对应的分P。' };
    }
    const revised = reviseCollectionRangeBindingProposal(proposal, sourceStart);
    revised.startConfirmed = startConfirmed;
    return revised;
  }

  async function buildLongVideoRangeGroupBindingProposal(subjectId) {
    const context = getCurrentLongVideoRangeGroupContext();
    const safeSubjectId = Number(subjectId);
    if (!context || !Number.isFinite(safeSubjectId) || safeSubjectId <= 0) return null;
    const bindings = readJsonValue(STORAGE.bindings, {});
    const existingSubjectId = Number(bindings && bindings[context.key]) || null;
    if (existingSubjectId && existingSubjectId !== safeSubjectId) return null;
    let declaredTotalEpisodes = 0;
    try {
      declaredTotalEpisodes = await getSubjectDeclaredTotalEpisodeCountForMapping(safeSubjectId);
    } catch (_) {
      return null;
    }
    const coveredEpisodeCount = Number(context.groupEnd) - Number(context.groupStart) + 1;
    if (
      !Number.isInteger(declaredTotalEpisodes)
      || declaredTotalEpisodes <= 0
      || !Number.isInteger(coveredEpisodeCount)
      || coveredEpisodeCount < declaredTotalEpisodes
    ) return null;
    let episodeCount = 0;
    try {
      episodeCount = await getSubjectMainEpisodeCountForMapping(safeSubjectId);
    } catch (_) {
      return null;
    }
    if (!Number.isFinite(episodeCount) || episodeCount < Math.max(context.groupEnd, declaredTotalEpisodes)) return null;
    return {
      ...context,
      subjectId: safeSubjectId,
      episodeCount,
      declaredTotalEpisodes,
      alreadyBound: existingSubjectId === safeSubjectId,
    };
  }

  async function getSubjectMainEpisodeCountForMapping(subjectId) {
    const safeSubjectId = Number(subjectId);
    if (!Number.isFinite(safeSubjectId) || safeSubjectId <= 0) {
      throw new Error("无法读取该 Bangumi 条目的正片话数");
    }
    // Prefer already-loaded type=0 main episodes for the current subject.
    if (Number(state.subjectId) === safeSubjectId) {
      const localCount = getNormalEpisodes().length;
      if (localCount > 0) return localCount;
    }
    // Never trust search-result eps/total_episodes; they are often stale or include specials.
    const response = await bgmRequest(`/v0/episodes?subject_id=${safeSubjectId}&type=0&limit=1&offset=0`);
    const total = Number(response && response.total);
    if (Number.isFinite(total) && total > 0) return Math.round(total);
    // This request intentionally uses limit=1, so data.length is not a total.
    throw new Error("无法读取该 Bangumi 条目的正片话数");
  }

  async function getSubjectDeclaredTotalEpisodeCountForMapping(subjectId) {
    const safeSubjectId = Number(subjectId);
    if (!Number.isFinite(safeSubjectId) || safeSubjectId <= 0) return 0;
    let subject = state.subject && Number(state.subject.id) === safeSubjectId ? state.subject : null;
    if (!subject || getDeclaredTotalEpisodeCount(subject) == null) {
      subject = await bgmRequest(`/v0/subjects/${safeSubjectId}`);
    }
    const total = getDeclaredTotalEpisodeCount(subject);
    // A full subject response without this field is authoritative unfinished
    // evidence. Persist zero so an ordinary ongoing collection can reload its
    // normal whole-BV binding without ever becoming range-eligible.
    await rememberBindingSubject(total == null ? { ...subject, total_episodes: 0 } : subject);
    return total == null ? 0 : total;
  }

  async function getSubjectMainEpisodeInfoForMapping(subjectId, inspectEpisodeZero = false) {
    const safeSubjectId = Number(subjectId);
    const localEpisodes = Number(state.subjectId) === safeSubjectId ? getNormalEpisodes() : [];
    if (localEpisodes.length) {
      return {
        episodeCount: localEpisodes.length,
        hasEpisodeZero: localEpisodes.some((episode) => Number(episode && episode.sort) === 0),
      };
    }
    if (!inspectEpisodeZero) {
      return {
        episodeCount: await getSubjectMainEpisodeCountForMapping(safeSubjectId),
        hasEpisodeZero: false,
      };
    }
    const response = await bgmRequestPagedData(`/v0/episodes?subject_id=${safeSubjectId}&type=0`, { pageSize: 200 });
    const episodes = Array.isArray(response && response.data) ? response.data : [];
    const total = Number(response && response.total);
    const episodeCount = Number.isFinite(total) && total > 0 ? Math.round(total) : episodes.length;
    if (!Number.isFinite(episodeCount) || episodeCount <= 0) {
      throw new Error("无法读取该 Bangumi 条目的正片话数");
    }
    return {
      episodeCount,
      hasEpisodeZero: episodes.some((episode) => Number(episode && episode.sort) === 0),
    };
  }

  function formatCollectionRangeBindingPrompt(proposal, subjectId) {
    const subject = resolveLongVideoBindingSubject(subjectId);
    const subjectName = subject ? displaySubjectName(subject) : 'Bangumi subject ' + subjectId;
    const replaceNote = proposal.replacesRule
      ? '\n保存将替换已有映射「' + formatCollectionSourceRange(proposal.replacesRule) + '」。' : '';
    const splitNote = proposal.rule.segmentCount > 1
      ? '\n当前集按 ' + proposal.rule.segmentCount + ' 段核对，全部分段看完后才自动标记。' : '';
    return '绑定到“' + subjectName + '”\n\n' + (proposal.reason || '请核对首集与当前播放集的对应关系。') + splitNote + replaceNote;
  }

  function formatLongVideoRangeGroupBindingPrompt(proposal, subjectId) {
    const subject = resolveLongVideoBindingSubject(subjectId);
    const subjectName = subject ? displaySubjectName(subject) : `Bangumi subject ${subjectId}`;
    return `检测到同一季度被连续拆成 ${proposal.partCount} 个长视频分P（第${proposal.seasonNo}季 ${proposal.groupStart}-${proposal.groupEnd}集）。\n\n“${subjectName}”有 ${proposal.episodeCount} 集正片，可以让这些分P共用一次绑定；各分P的长视频起点和自动识别决定仍单独保存。\n\n确定应用到这一整组吗？\n\n取消只会绑定当前分P。`;
  }

  function formatCollectionSourceRange(rule) {
    const season = rule.seasonKey === "default" ? "未标季" : `第${String(rule.seasonKey).replace(/^season:/, "")}季`;
    return `${season} 第${rule.sourceStart}-${rule.sourceEnd}集`;
  }

  function formatCollectionTargetEpisodeLabel(targetNo, rule) {
    const ordinal = Number(targetNo);
    if (!Number.isFinite(ordinal) || ordinal <= 0) return "Bangumi 未知集数";
    return rule && rule.targetEpisodeZero
      ? `Bangumi EP${formatEpisodeSort(ordinal - 1)}`
      : `Bangumi 第 ${formatEpisodeSort(ordinal)} 集`;
  }

  function formatCollectionTargetRange(rule) {
    const targetStart = Number(rule && rule.targetStart);
    const targetEnd = targetStart + Number(rule && rule.sourceEnd) - Number(rule && rule.sourceStart);
    if (rule && rule.targetEpisodeZero) {
      return `Bangumi EP${formatEpisodeSort(targetStart - 1)}-EP${formatEpisodeSort(targetEnd - 1)}`;
    }
    return `Bangumi 第${formatEpisodeSort(targetStart)}-${formatEpisodeSort(targetEnd)}集`;
  }

  function isCurrentCollectionPartAutoMarkEligible(longVideoGuess) {
    const collectionContext = getCurrentCollectionPartContext();
    if (collectionContext && isCurrentOrdinaryEpisodeCollection(collectionContext)) return true;
    const layout = getCurrentCollectionLayoutContext();
    if (layout && layout.currentKind === "unmapped") return false;
    if (layout && layout.currentKind === "long-range") {
      // Hybrid long-range parts must not auto-mark as a single episode unless
      // long-video mode is on and the current guess is safe.
      if (getLongVideoEpisodeModeDecision() !== true) return false;
      const guess = longVideoGuess === undefined ? state.longVideoEpisodeGuess : longVideoGuess;
      if (!guess || !guess.active || !guess.episode || !guess.autoMarkSafe) return false;
      return true;
    }
    const context = collectionContext;
    if (!context) return !layout;
    const resolution = getCollectionMappingResolution(context);
    if (resolution.ambiguous) return false;
    const rule = resolution.rule;
    if (!rule) return false;
    if (!rule.autoProgress || getCollectionMappedEpisodeNo(context, rule) == null) return false;
    return true;
  }

  async function clearCollectionSegmentProgressForRule(bvid, ruleId) {
    const safeBvid = String(bvid || "").toUpperCase();
    const safeRuleId = String(ruleId || "");
    if (!safeBvid || !safeRuleId) return;
    await updateStoredCollectionSegmentProgress((progress) => {
      let changed = false;
      for (const key of Object.keys(progress)) {
        const parts = String(key).split("|");
        if (parts[0] === safeBvid && parts[1] === safeRuleId) {
          delete progress[key];
          changed = true;
        }
      }
      return changed;
    });
  }

  function getCollectionSegmentProgressKey(context, rule) {
    // Legacy records have no owner. Only combine fragments for a verified account.
    if (!context || !rule || !Number.isSafeInteger(state.accountId) || state.accountId <= 0) return "";
    const targetEpisodeNo = getCollectionMappedEpisodeNo(context, rule);
    if (targetEpisodeNo == null) return "";
    return [
      String(context.bvid || "").toUpperCase(),
      String(rule.id || ""),
      Number(rule.subjectId),
      Number(targetEpisodeNo),
      state.accountId,
    ].join("|");
  }

  async function recordCurrentCollectionSegmentProgressIfNeeded() {
    const context = getCurrentCollectionPartContext();
    if (!context) {
      const layout = getCurrentCollectionLayoutContext();
      return !layout || layout.currentKind === "long-range";
    }
    // Invalid numbering cannot contribute watched fragments: after an uploader
    // repairs the labels, old indexes could otherwise stand for different parts.
    if (context.fragmentSequenceValid === false) return false;
    if (isCurrentOrdinaryEpisodeCollection(context)) return true;
    const rule = getCollectionMappingRule(context);
    if (!rule) return false;
    if (!rule.autoProgress) return false;
    const segmentCount = Math.max(1, Number(context.segmentCount) || Number(rule.segmentCount) || 1);
    if (segmentCount <= 1) return context.fragmentSequenceValid !== false;
    const fragmentIndex = Math.max(1, Number(context.fragmentIndex) || 1);
    const key = getCollectionSegmentProgressKey(context, rule);
    if (!key) return false;
    let complete = false;
    await updateStoredCollectionSegmentProgress((progress) => {
      const previous = progress[key] && Array.isArray(progress[key].completed) ? progress[key].completed : [];
      const completed = Array.from(new Set(previous.concat(fragmentIndex))).sort((left, right) => left - right);
      progress[key] = { completed, updatedAt: Date.now() };
      complete = true;
      for (let part = 1; part <= segmentCount; part += 1) {
        if (!completed.includes(part)) {
          complete = false;
          break;
        }
      }
      return completed.length !== previous.length;
    });
    return complete && context.fragmentSequenceValid !== false;
  }

  async function clearCurrentCollectionSegmentProgress() {
    const context = getCurrentCollectionPartContext();
    const rule = context && getCollectionMappingRule(context);
    const key = getCollectionSegmentProgressKey(context, rule);
    if (!key || Math.max(1, Number(context && context.segmentCount) || Number(rule && rule.segmentCount) || 1) <= 1) return;
    await updateStoredCollectionSegmentProgress((progress) => {
      if (!Object.prototype.hasOwnProperty.call(progress, key)) return false;
      delete progress[key];
      return true;
    });
  }

  function parseLongVideoPartTitle(value) {
    const text = String(value || "").replace(/\s+/g, " ").trim();
    if (!text) return null;
    const chineseSeasonMatch = text.match(/(?:^|[^\d一二两兩三四五六七八九十百~～–—至到-])(?:第\s*)?([一二两兩三四五六七八九十百\d]{1,4})\s*季(.*)$/i);
    const englishSeasonMatch = chineseSeasonMatch
      ? null
      : text.match(/(?:^|[^A-Z0-9])(?:S|SEASON)\s*0*(\d{1,2})(?=$|[^0-9])(.*)$/i);
    const seasonToken = chineseSeasonMatch ? chineseSeasonMatch[1] : (englishSeasonMatch && englishSeasonMatch[1]);
    const seasonNo = seasonToken ? parseChineseNumber(seasonToken) : 0;
    if (!Number.isFinite(seasonNo) || seasonNo <= 0) return null;

    const chineseStyle = Boolean(chineseSeasonMatch);
    const rangeLabelPrefix = chineseStyle ? `第${seasonNo}季` : `S${seasonNo}`;
    const remainder = String((chineseSeasonMatch || englishSeasonMatch)[2] || "").trim();
    const episodeToken = "([零〇一二两兩三四五六七八九十百\\d]{1,4})";
    const quantifiedRange = remainder.match(new RegExp(
      `^(?:第\\s*)?${episodeToken}\\s*(?:话|話|集)\\s*[-~～–—至到]\\s*(?:第\\s*)?${episodeToken}\\s*(?:话|話|集)`,
      "i",
    ));
    const compactRange = quantifiedRange ? null : remainder.match(new RegExp(
      `^(?:(?:EPISODE|E|EP)\\.?\\s*|第\\s*)?${episodeToken}\\s*[-~～–—至到]\\s*(?:(?:EPISODE|E|EP)\\.?\\s*|第\\s*)?${episodeToken}(?:\\s*(?:话|話|集))?`,
      "i",
    ));
    const rangeMatch = quantifiedRange || compactRange;
    if (rangeMatch) {
      const episodeStart = parseChineseNumber(rangeMatch[1]);
      const episodeEnd = parseChineseNumber(rangeMatch[2]);
      if (episodeStart >= 0 && episodeEnd >= episodeStart && episodeEnd <= 9999) {
        return { seasonNo, episodeStart, episodeEnd, rangeLabel: `${rangeLabelPrefix} ${episodeStart}-${episodeEnd}` };
      }
    }

    const explicitSingle = remainder.match(new RegExp(`^(?:第\\s*)?${episodeToken}\\s*(?:话|話|集)`, "i"))
      || remainder.match(new RegExp(`^(?:EPISODE|E|EP)\\.?\\s*${episodeToken}(?!\\d)`, "i"));
    if (explicitSingle) {
      const episodeNo = parseChineseNumber(explicitSingle[1]);
      if (episodeNo >= 0 && episodeNo <= 9999) {
        return { seasonNo, episodeStart: episodeNo, episodeEnd: episodeNo, rangeLabel: `${rangeLabelPrefix} ${episodeNo}-${episodeNo}` };
      }
    }
    return { seasonNo, episodeStart: null, episodeEnd: null, rangeLabel: rangeLabelPrefix };
  }

  function getVideoPartListNodes() {
    if (!document || typeof document.querySelectorAll !== "function") return [];
    const bvid = String(getBvIdFromUrl() || "").toUpperCase();
    const videoData = getPageInitialState().videoData || {};
    // An UGC collection contains separate BV archives, each with its own P list.
    // Trust page counts only when the snapshot still belongs to the current route.
    const pageCount = String(videoData.bvid || "").toUpperCase() === bvid
      ? Math.max(Array.isArray(videoData.pages) ? videoData.pages.length : 0, Number(videoData.videos) || 0)
      : 0;
    if (pageCount === 1) return [];
    const nodeBvid = (node) => {
      if (!node || typeof node.getAttribute !== "function") return "";
      for (const name of ["data-key", "data-bvid", "href"]) {
        const value = String(node.getAttribute(name) || "");
        const match = value.match(/^BV[\w]+$/i) || value.match(/\/video\/(BV[\w]+)(?:[/?#]|$)/i);
        if (match) return String(match[1] || match[0]).toUpperCase();
      }
      return "";
    };
    const ownerBvid = (node) => {
      for (let current = node; current; current = current.parentElement) {
        const owner = nodeBvid(current);
        if (owner) return owner;
      }
      return "";
    };
    const validList = (nodes, containerSelector) => {
      if (nodes.length <= 1 || nodes.length > 500 || (pageCount && nodes.length > pageCount)) return false;
      if (containerSelector === ".video-pod__list" && nodes.some((node) => (
        typeof node.querySelector === "function" && node.querySelector(".single-p, .multi-p")
      ))) return false;
      // The player also keeps hidden menus for other UGC archives. Without an
      // owner, those menus cannot be attributed to the currently playing BV.
      const playerRequiresOwner = containerSelector === ".bpx-player-ctrl-eplist-episodes-content"
        && Array.from(document.querySelectorAll(".video-pod__list .video-pod__item")).some((node) => {
          const owner = nodeBvid(node);
          return (owner && owner !== bvid)
            || (typeof node.querySelector === "function" && node.querySelector(".single-p, .multi-p"));
        });
      return nodes.every((node) => {
        const owner = ownerBvid(node);
        return owner ? owner === bvid : !playerRequiresOwner;
      });
    };
    const activeSelectors = [
      [".multi-p .page-list .page-item.active, .multi-p .page-list .page-item.on", ".page-list"],
      [".video-pod__list .video-pod__item.active, .video-pod__list [class*='base-item'].active", ".video-pod__list"],
      [".bpx-player-ctrl-eplist-episodes-content > .bpx-state-multi-active-item", ".bpx-player-ctrl-eplist-episodes-content"],
    ];
    if (typeof document.querySelector === "function") {
      for (const [selector, containerSelector] of activeSelectors) {
        const active = document.querySelector(selector);
        if (!active) continue;
        const container = typeof active.closest === "function" ? active.closest(containerSelector) : active.parentElement;
        const nodes = container && container.children ? Array.from(container.children) : [];
        if (validList(nodes, containerSelector)) return nodes;
      }
    }
    const fallbackSelectors = [
      [".multi-p .page-list .page-item", ".page-list"],
      [".video-pod__list .video-pod__item", ".video-pod__list"],
      [".bpx-player-ctrl-eplist-episodes-content > .bpx-player-ctrl-eplist-multi-menu-item", ".bpx-player-ctrl-eplist-episodes-content"],
    ];
    for (const [selector, containerSelector] of fallbackSelectors) {
      const groups = new Map();
      for (const node of document.querySelectorAll(selector)) {
        const container = typeof node.closest === "function" ? node.closest(containerSelector) : node.parentElement;
        if (!groups.has(container)) groups.set(container, []);
        groups.get(container).push(node);
      }
      const lists = Array.from(groups.values()).filter((nodes) => validList(nodes, containerSelector));
      const activeList = lists.find((nodes) => nodes.some(isActiveVideoPartNode));
      if (activeList) return activeList;
      if (lists.length === 1) return lists[0];
    }
    return [];
  }

  function isActiveVideoPartNode(node) {
    const className = String(node && node.className || "");
    return /(?:^|\s)(?:active|on|bpx-state-multi-active-item)(?:\s|$)/i.test(className)
      || Boolean(node && typeof node.querySelector === "function"
        && node.querySelector("[class*='base-item'].active, [class*='base-item'].on, .page-item.active, .page-item.on"));
  }

  function getVideoPartNodeTitle(node) {
    if (!node) return "";
    const candidates = [node.getAttribute && node.getAttribute("title"), node.getAttribute && node.getAttribute("aria-label")];
    if (typeof node.querySelectorAll === "function") {
      Array.from(node.querySelectorAll("[title], [class*='title'], [class*='Title']")).slice(0, 6).forEach((child) => {
        candidates.push(child.getAttribute("title"), child.getAttribute("aria-label"), child.textContent);
      });
    }
    candidates.push(node.textContent);
    return candidates
      .map((text) => stripTrailingDurationText(String(text || "").replace(/\s+/g, " ").trim()))
      .find(Boolean) || "";
  }

  function getCurrentVideoPartContext(nodes = getVideoPartListNodes()) {
    const bvid = String(getBvIdFromUrl() || "").toUpperCase();
    if (!bvid) return null;
    const activeNode = nodes.find(isActiveVideoPartNode) || null;
    const activeIndex = activeNode ? nodes.indexOf(activeNode) : -1;
    const urlPartNo = getCurrentPartNoFromUrl();
    const partNo = urlPartNo || (activeIndex >= 0 ? activeIndex + 1 : 1);
    const urlNode = urlPartNo > 0 && urlPartNo <= nodes.length ? nodes[urlPartNo - 1] : null;
    const selectedNode = urlNode || activeNode || (partNo > 0 && partNo <= nodes.length ? nodes[partNo - 1] : null);
    const title = getVideoPartNodeTitle(selectedNode);
    const parsed = parseLongVideoPartTitle(title) || {};
    return {
      bvid,
      partNo,
      partCount: Math.max(nodes.length, urlPartNo || 1),
      title,
      seasonNo: Number(parsed.seasonNo) || null,
      episodeStart: parsed.episodeStart == null ? null : Number(parsed.episodeStart),
      episodeEnd: parsed.episodeEnd == null ? null : Number(parsed.episodeEnd),
      rangeLabel: parsed.rangeLabel || "",
    };
  }

  function getCurrentLongVideoPartBindingKey() {
    const part = getCurrentVideoPartContext();
    if (!part || part.partCount <= 1 || !part.seasonNo) return "";
    const key = `bili:${part.bvid}:p${part.partNo}`;
    if (getLongVideoEpisodeModeDecision() === true || isExplicitLongVideoPartRange(part)) return key;
    // Unbinding a sibling resets mode choices for the BV, but leaves this part's own binding intact.
    const savedSubjectId = Number(state.bindings && state.bindings[key]);
    return Number.isSafeInteger(savedSubjectId) && savedSubjectId > 0 ? key : "";
  }

  function getCurrentLongVideoRangeGroupContext(part = getCurrentVideoPartContext(), nodes = getVideoPartListNodes()) {
    if (!part || !isExplicitLongVideoPartRange(part) || !Array.isArray(nodes) || nodes.length < 2) return null;
    const ranges = nodes
      .map((node, index) => {
        const parsed = parseLongVideoPartTitle(getVideoPartNodeTitle(node));
        return {
          partNo: index + 1,
          seasonNo: Number(parsed && parsed.seasonNo),
          episodeStart: Number(parsed && parsed.episodeStart),
          episodeEnd: Number(parsed && parsed.episodeEnd),
        };
      })
      .filter((range) => range.seasonNo === Number(part.seasonNo) && isExplicitLongVideoPartRange(range))
      .sort((left, right) => left.partNo - right.partNo);
    const runs = [];
    ranges.forEach((range) => {
      const run = runs[runs.length - 1];
      const previous = run && run[run.length - 1];
      if (
        previous
        && range.partNo === previous.partNo + 1
        && range.episodeStart === previous.episodeEnd + 1
      ) {
        run.push(range);
      } else {
        runs.push([range]);
      }
    });
    const currentRun = runs.find((run) => run.some((range) => range.partNo === Number(part.partNo))) || null;
    if (!currentRun || currentRun.length < 2) return null;
    const groupStart = currentRun[0].episodeStart;
    const groupEnd = currentRun[currentRun.length - 1].episodeEnd;
    return {
      key: `bili:${part.bvid}:range:s${part.seasonNo}:${groupStart}-${groupEnd}`,
      bvid: part.bvid,
      seasonNo: Number(part.seasonNo),
      groupStart,
      groupEnd,
      partCount: currentRun.length,
    };
  }

  function getCurrentLongVideoRangeGroupKey() {
    return getCurrentLongVideoRangeGroupContext()?.key || "";
  }

  function isExplicitLongVideoPartRange(part = getCurrentVideoPartContext()) {
    const start = Number(part && part.episodeStart);
    const end = Number(part && part.episodeEnd);
    return Boolean(part && part.seasonNo && part.episodeStart != null && part.episodeEnd != null
      && Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end > start);
  }

  function getEpisodeLabelLocalNo(label, episodes = getNormalEpisodes(), absoluteSort = false) {
    const number = Number(label);
    if (!Number.isFinite(number) || number < 0 || !episodes.length) return null;
    const firstSort = Number(episodes[0].sort);
    // A later season may retain global Bangumi numbering (13..24) while its
    // videos use season-local labels (1..12). EP0 and fractional labels keep
    // their explicit sort instead of shifting following episodes by position.
    const targetSort = !absoluteSort && firstSort > 1 && number > 0 && number <= episodes.length
      ? firstSort + number - 1
      : number;
    let localNo = null;
    for (let index = 0; index < episodes.length; index += 1) {
      const sort = episodes[index].sort;
      if (sort == null || Number(sort) !== targetSort) continue;
      if (localNo != null) return null; // A duplicate label is ambiguous.
      localNo = index + 1;
    }
    return localNo;
  }

  function selectLongVideoEpisodeSegment(episodes, part) {
    const allEpisodes = Array.isArray(episodes) ? episodes : [];
    const start = Number(part && part.episodeStart);
    const end = Number(part && part.episodeEnd);
    const base = {
      episodes: allEpisodes,
      firstEpisodeNo: 1,
      part: part || null,
      rangeApplied: false,
      rangeFallback: false,
      rangeLabel: String(part && part.rangeLabel || ""),
    };
    if (!part || part.episodeStart == null || part.episodeEnd == null
      || !Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start) return base;
    const absoluteSort = allEpisodes.length > 0 && start >= Number(allEpisodes[0].sort) && end > allEpisodes.length;
    const localStart = getEpisodeLabelLocalNo(start, allEpisodes, absoluteSort);
    const localEnd = getEpisodeLabelLocalNo(end, allEpisodes, absoluteSort);
    if (localStart == null || localEnd == null || localEnd < localStart) {
      return { ...base, rangeFallback: true };
    }
    const selected = allEpisodes.slice(localStart - 1, localEnd);
    return selected.length
      ? { ...base, episodes: selected, firstEpisodeNo: localStart, rangeApplied: true }
      : { ...base, rangeFallback: true };
  }

  function getLongVideoEpisodeSegment(episodes = getNormalEpisodes()) {
    return selectLongVideoEpisodeSegment(episodes, getCurrentVideoPartContext());
  }

  function getLongVideoPartCacheKey() {
    const part = getCurrentVideoPartContext();
    return part ? `${part.bvid}:p${part.partNo}:${part.title}` : "single";
  }

  function getLongVideoOwnerKey() {
    const owner = getLongVideoOwnerInfo();
    const mid = String(owner && (owner.mid || owner.uid) || "").trim();
    return /^\d+$/.test(mid) ? `mid:${mid}` : "";
  }

  function getLongVideoOwnerLabel() {
    const owner = getLongVideoOwnerInfo();
    const mid = String(owner && (owner.mid || owner.uid) || "").trim();
    const name = String(owner && owner.name || "").trim();
    return name ? `${name}${mid ? `（UID ${mid}）` : ""}` : (mid ? `UID ${mid}` : "当前 UP");
  }

  function getLongVideoOwnerInfo() {
    const domOwner = getPrimaryDomOwnerInfo();
    if (domOwner && (domOwner.mid || domOwner.uid)) return domOwner;
    const initial = getPageInitialState();
    const videoData = initial.videoData || initial.videoInfo || {};
    const currentBvidMatch = location.pathname.match(/\/video\/(BV[\w]+)/i);
    const currentBvid = currentBvidMatch ? currentBvidMatch[1].toUpperCase() : "";
    const initialBvid = String(videoData.bvid || initial.bvid || "").toUpperCase();
    if (currentBvid && initialBvid && currentBvid !== initialBvid) return {};
    return getInitialOwnerInfo(initial, videoData);
  }

  function getLongVideoOffsetSeconds(ownerKey = getLongVideoOwnerKey()) {
    const stored = ownerKey && state.longVideoEpisodeOffsets && state.longVideoEpisodeOffsets[ownerKey];
    return stored === undefined
      ? DEFAULT_LONG_VIDEO_EPISODE_OFFSET_SECONDS
      : normalizeLongVideoOffsetSeconds(stored);
  }

  function getCurrentVideoProgressKey() {
    if (isOfficialBangumiPage()) {
      const match = location.pathname.match(/\/bangumi\/play\/ep(\d+)/i);
      return match ? `bangumi:ep${match[1]}` : "";
    }
    return getLongVideoDecisionKey() || "";
  }

  function isCurrentVideoAutoProgressDisabled() {
    const map = state.disabledAutoProgressVideos;
    if (!map || typeof map !== "object") return false;
    const key = getCurrentVideoProgressKey();
    if (key && Object.prototype.hasOwnProperty.call(map, key)) return map[key] === true;
    const legacyKey = getLongVideoLegacyDecisionKey();
    if (legacyKey && legacyKey !== key && Object.prototype.hasOwnProperty.call(map, legacyKey)) return map[legacyKey] === true;
    return false;
  }

  function getLongVideoVideoOffsetSeconds() {
    if (!state.longVideoEpisodeVideoOffsets || typeof state.longVideoEpisodeVideoOffsets !== "object") return null;
    const key = getLongVideoDecisionKey();
    if (key && Object.prototype.hasOwnProperty.call(state.longVideoEpisodeVideoOffsets, key)) {
      return { key, seconds: normalizeLongVideoOffsetSeconds(state.longVideoEpisodeVideoOffsets[key]) };
    }
    const legacyKey = getLongVideoLegacyDecisionKey();
    if (legacyKey && legacyKey !== key && Object.prototype.hasOwnProperty.call(state.longVideoEpisodeVideoOffsets, legacyKey)) {
      return { key: legacyKey, seconds: normalizeLongVideoOffsetSeconds(state.longVideoEpisodeVideoOffsets[legacyKey]) };
    }
    return null;
  }

  function getEffectiveLongVideoOffsetSeconds(ownerKey = getLongVideoOwnerKey()) {
    const videoOffset = getLongVideoVideoOffsetSeconds();
    if (videoOffset) return videoOffset.seconds;
    return getLongVideoOffsetSeconds(ownerKey);
  }

  async function setLongVideoVideoOffsetSeconds(seconds) {
    const key = getCurrentVideoProgressKey() || getLongVideoDecisionKey();
    if (!key) return false;
    const normalized = normalizeLongVideoOffsetSeconds(seconds);
    state.longVideoEpisodeVideoOffsets = {
      ...(state.longVideoEpisodeVideoOffsets && typeof state.longVideoEpisodeVideoOffsets === "object" ? state.longVideoEpisodeVideoOffsets : {}),
      [key]: normalized,
    };
    await writeJsonValueAsync(STORAGE.longVideoEpisodeVideoOffsets, state.longVideoEpisodeVideoOffsets);
    state.longVideoDetectionCache = null;
    resetAutoWatchObservationState();
    return true;
  }

  async function clearLongVideoVideoOffset() {
    const key = getCurrentVideoProgressKey() || getLongVideoDecisionKey();
    if (!key || !state.longVideoEpisodeVideoOffsets || typeof state.longVideoEpisodeVideoOffsets !== "object") return false;
    const legacyKey = getLongVideoLegacyDecisionKey();
    const next = { ...state.longVideoEpisodeVideoOffsets };
    let changed = false;
    if (Object.prototype.hasOwnProperty.call(next, key)) { delete next[key]; changed = true; }
    if (legacyKey && legacyKey !== key && Object.prototype.hasOwnProperty.call(next, legacyKey)) { delete next[legacyKey]; changed = true; }
    if (!changed) return false;
    state.longVideoEpisodeVideoOffsets = next;
    await writeJsonValueAsync(STORAGE.longVideoEpisodeVideoOffsets, state.longVideoEpisodeVideoOffsets);
    state.longVideoDetectionCache = null;
    resetAutoWatchObservationState();
    return true;
  }

  async function captureLongVideoVideoOffsetFromPlayer() {
    const video = getActiveVideoElement();
    const currentTime = Number(video && video.currentTime);
    if (!video || !Number.isFinite(currentTime) || currentTime < 0) {
      state.error = "找不到播放器进度，请在视频播放页再试。";
      state.message = "";
      render();
      return;
    }
    const ok = await setLongVideoVideoOffsetSeconds(currentTime);
    if (!ok) {
      state.error = "当前页面无法保存本视频首集开始时间。";
      state.message = "";
      render();
      return;
    }
    state.error = "";
    state.message = `已把本视频首集开始时间设为 ${formatTimecode(currentTime)}。`;
    if (!isCurrentVideoAutoProgressDisabled()) {
      refreshLongVideoEpisodeGuess(video);
    }
    remountSettingsDialog();
    render();
  }

  function refreshCurrentEpisodeRecognitionState() {
    state.autoEpisodeSyncLastKey = "";
    resetAutoWatchObservationState();
    state.currentEpisodeNo = isCurrentVideoAutoProgressDisabled()
      ? null
      : detectCurrentEpisodeNo(state.rawTitle || getPageTitle());
    refreshStandaloneEpisodeInference().catch(() => {});
  }

  async function setCurrentVideoAutoProgressDisabled(disabled) {
    const key = getCurrentVideoProgressKey();
    if (!key) return;
    const legacyKey = getLongVideoLegacyDecisionKey();
    await withBindingsLock(async () => {
      const stored = await readJsonValueFresh(STORAGE.disabledAutoProgressVideos, {});
      const next = stored && typeof stored === "object" && !Array.isArray(stored) ? { ...stored } : {};
      if (disabled) next[key] = true;
      else {
        delete next[key];
        if (legacyKey && legacyKey !== key) delete next[legacyKey];
      }
      await writeJsonValueAsync(STORAGE.disabledAutoProgressVideos, next);
      state.disabledAutoProgressVideos = next;
    });
    if (key !== getCurrentVideoProgressKey()) return;
    state.longVideoDetectionCache = null;
    if (disabled) {
      if (state.longVideoEpisodeGuess) resetLongVideoEpisodeGuess(false);
    }
    refreshCurrentEpisodeRecognitionState();
    if (!disabled) {
      const video = getActiveVideoElement();
      if (video) refreshLongVideoEpisodeGuess(video);
    }
    render();
  }

  function getLongVideoSettingsContext() {
    const ownerKey = getLongVideoOwnerKey();
    const detection = getLongVideoDetection(getActiveVideoElement());
    const videoOffset = getLongVideoVideoOffsetSeconds();
    return {
      ownerKey,
      ownerLabel: getLongVideoOwnerLabel(),
      offsetSeconds: getLongVideoOffsetSeconds(ownerKey),
      videoKey: getCurrentVideoProgressKey() || getLongVideoDecisionKey() || "",
      videoOffsetSeconds: videoOffset ? videoOffset.seconds : null,
      statusText: ` 当前检测：${detection.reason}`,
    };
  }

  function getLongVideoLegacyDecisionKey() {
    const match = location.pathname.match(/\/video\/(BV[\w]+)/i);
    return match ? `bvid:${match[1].toUpperCase()}` : "";
  }

  function getLongVideoDecisionKey() {
    const legacyKey = getLongVideoLegacyDecisionKey();
    const part = getCurrentVideoPartContext();
    return legacyKey && part && part.partCount > 1 && part.seasonNo
      ? `${legacyKey}:p${part.partNo}`
      : legacyKey;
  }

  function getLongVideoEpisodeModeDecision() {
    const key = getLongVideoDecisionKey();
    if (!key || !state.longVideoEpisodeModes) return null;
    if (Object.prototype.hasOwnProperty.call(state.longVideoEpisodeModes, key)) return state.longVideoEpisodeModes[key] === true;
    if (isExplicitLongVideoPartRange(getCurrentVideoPartContext())) return null;
    const legacyKey = getLongVideoLegacyDecisionKey();
    if (legacyKey && legacyKey !== key && Object.prototype.hasOwnProperty.call(state.longVideoEpisodeModes, legacyKey)) {
      return state.longVideoEpisodeModes[legacyKey] === true;
    }
    return null;
  }

  function getLongVideoDurationSeconds(video) {
    const direct = Number(video && video.duration);
    if (Number.isFinite(direct) && direct > 0) return direct;
    const initial = getPageInitialState();
    const videoData = initial.videoData || initial.videoInfo || {};
    const currentBvidMatch = location.pathname.match(/\/video\/(BV[\w]+)/i);
    const currentBvid = currentBvidMatch ? currentBvidMatch[1].toUpperCase() : "";
    const initialBvid = String(videoData.bvid || initial.bvid || "").toUpperCase();
    const fallback = Number(videoData.duration || initial.duration);
    return (!currentBvid || !initialBvid || currentBvid === initialBvid) && Number.isFinite(fallback) && fallback > 0 ? fallback : 0;
  }

  function normalizeAnimeMovieClassifications(value) {
    if (!value || typeof value !== "object" || Array.isArray(value)) return {};
    const now = Date.now();
    return Object.fromEntries(Object.entries(value)
      .filter(([subjectId, entry]) => (
        /^\d+$/.test(subjectId)
        && entry
        && typeof entry === "object"
        && typeof entry.isMovie === "boolean"
        && Number.isFinite(Number(entry.checkedAt))
        && now - Number(entry.checkedAt) <= ANIME_MOVIE_CLASSIFICATION_CACHE_MAX_AGE_MS
      ))
      .sort((left, right) => Number(right[1].checkedAt) - Number(left[1].checkedAt))
      .slice(0, ANIME_MOVIE_CLASSIFICATION_CACHE_MAX_ENTRIES));
  }

  function getCachedAnimeMovieClassification(subjectId) {
    const key = String(Number(subjectId) || "");
    if (!key) return null;
    const normalized = normalizeAnimeMovieClassifications(state.animeMovieClassifications);
    state.animeMovieClassifications = normalized;
    const entry = normalized[key];
    return entry ? entry.isMovie === true : null;
  }

  async function cacheAnimeMovieClassification(subjectId, isMovie) {
    const key = String(Number(subjectId) || "");
    if (!key) return;
    state.animeMovieClassifications = normalizeAnimeMovieClassifications({
      ...state.animeMovieClassifications,
      [key]: { isMovie: Boolean(isMovie), checkedAt: Date.now() },
    });
    await writeJsonValueAsync(STORAGE.animeMovieClassifications, state.animeMovieClassifications);
    state.longVideoDetectionCache = null;
    state.longVideoDetectionKeyMemo = null;
  }

  function isSingleEpisodeAnimeMovie(episodes) {
    const normalEpisodes = Array.isArray(episodes) ? episodes : [];
    return normalEpisodes.length === 1
      && getEpisodeDisplayDurationSeconds(normalEpisodes[0]) > ANIME_MOVIE_MIN_EPISODE_DURATION_SECONDS;
  }

  function getLoadedAnimeMovieClassification(subjectId) {
    const safeSubjectId = Number(subjectId);
    if (!Number.isFinite(safeSubjectId) || safeSubjectId <= 0 || Number(state.subjectId) !== safeSubjectId) return null;
    const episodes = getNormalEpisodes();
    return episodes.length ? isSingleEpisodeAnimeMovie(episodes) : null;
  }

  function getAnimeMoviePlatformDecision(subject) {
    if (!subject || Number(subject.type) !== 2) return subject ? false : null;
    const platform = String(subject.platform || "").trim();
    if (!platform) return null;
    const normalized = platform.toUpperCase();
    if (platform === "剧场版" || normalized === "MOVIE") return true;
    if (["TV", "OVA"].includes(normalized)) return false;
    return null;
  }

  function classifyAnimeMovieSubject(subjectId) {
    const safeSubjectId = Number(subjectId);
    if (!Number.isFinite(safeSubjectId) || safeSubjectId <= 0) return Promise.resolve(false);
    const subject = resolveLongVideoBindingSubject(safeSubjectId);
    const platformDecision = getAnimeMoviePlatformDecision(subject);
    const cached = getCachedAnimeMovieClassification(safeSubjectId);
    if (platformDecision !== null) {
      if (cached === platformDecision) return Promise.resolve(platformDecision);
      return cacheAnimeMovieClassification(safeSubjectId, platformDecision).then(() => platformDecision);
    }
    const requestKey = String(safeSubjectId);
    if (animeMovieClassificationRequests.has(requestKey)) return animeMovieClassificationRequests.get(requestKey);
    const loaded = getLoadedAnimeMovieClassification(safeSubjectId);
    if (loaded !== null && loaded === cached) return Promise.resolve(loaded);
    if (loaded === null && cached !== null) return Promise.resolve(cached);
    const request = (async () => {
      let episodes = loaded === null ? [] : getNormalEpisodes();
      if (!episodes.length) {
        let response;
        try {
          response = await bgmRequest(`/v0/episodes?subject_id=${safeSubjectId}&type=0&limit=2&offset=0`);
        } catch (_) {
          return false;
        }
        const total = Number(response && response.total);
        const data = Array.isArray(response && response.data) ? response.data : [];
        if (!Number.isInteger(total) || total < 0 || (total === 1 && data.length !== 1)) return false;
        episodes = total === 1 ? data : [];
        const isMovie = total === 1 && isSingleEpisodeAnimeMovie(episodes);
        await cacheAnimeMovieClassification(safeSubjectId, isMovie);
        return isMovie;
      }
      const isMovie = isSingleEpisodeAnimeMovie(episodes);
      await cacheAnimeMovieClassification(safeSubjectId, isMovie);
      return isMovie;
    })().finally(() => animeMovieClassificationRequests.delete(requestKey));
    animeMovieClassificationRequests.set(requestKey, request);
    return request;
  }

  function classifyAnimeMovieSubjectWithTimeout(subjectId, timeoutMs) {
    const classification = classifyAnimeMovieSubject(subjectId);
    const waitMs = Number(timeoutMs);
    if (!Number.isFinite(waitMs)) return classification;
    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => resolve(null), Math.max(0, waitMs));
      classification.then((result) => {
        window.clearTimeout(timer);
        resolve(result);
      }, (error) => {
        window.clearTimeout(timer);
        reject(error);
      });
    });
  }

  async function getLongVideoBindReadinessForSubject(subjectId, video, options = {}) {
    const readiness = getLongVideoBindReadiness(video, subjectId);
    if (readiness.reason === "anime_movie") {
      classifyAnimeMovieSubject(subjectId).catch(() => {});
      return readiness;
    }
    if (!["prompt", "auto"].includes(readiness.action)) return readiness;
    const isMovie = await classifyAnimeMovieSubjectWithTimeout(subjectId, options.classificationTimeoutMs);
    if (isMovie !== true) return readiness;
    return { action: "bind", reason: "anime_movie", durationSeconds: readiness.durationSeconds };
  }

  function shouldOfferLongVideoBindingPrompt(video) {
    return getLongVideoBindReadiness(video).action === "prompt";
  }

  function getLongVideoBindReadiness(video, subjectId = state.subjectId) {
    if (isOfficialBangumiPage() || !/\/video\//i.test(location.pathname)) {
      return { action: "bind", reason: "not_applicable" };
    }
    const safeSubjectId = Number(subjectId);
    const subject = resolveLongVideoBindingSubject(safeSubjectId);
    const platformDecision = getAnimeMoviePlatformDecision(subject);
    const loadedMovieClassification = getLoadedAnimeMovieClassification(safeSubjectId);
    if (platformDecision === true
      || (platformDecision === null && (loadedMovieClassification === true
        || (loadedMovieClassification === null && getCachedAnimeMovieClassification(safeSubjectId) === true)))) {
      return { action: "bind", reason: "anime_movie" };
    }
    if (getLongVideoEpisodeModeDecision() !== null) {
      return { action: "bind", reason: "decision_known" };
    }
    const duration = getLongVideoDurationSeconds(video);
    if (!Number.isFinite(duration) || duration <= 0) {
      return {
        action: "wait",
        reason: "duration_unknown",
        waitingFor: "duration",
        statusText: "正在读取视频时长…",
        durationSeconds: 0,
      };
    }
    if (duration > LONG_VIDEO_MIN_DURATION_SECONDS) {
      if (state.longVideoEpisodeGuessEnabled) {
        return {
          action: "auto",
          reason: "auto_identify",
          durationSeconds: duration,
        };
      }
      return {
        action: "prompt",
        reason: "long_duration",
        durationSeconds: duration,
      };
    }
    return {
      action: "bind",
      reason: "short_duration",
      durationSeconds: duration,
    };
  }

  async function setLongVideoEpisodeModeDecision(enabled) {
    const key = getLongVideoDecisionKey();
    if (!key) return;
    state.longVideoEpisodeModes = { ...state.longVideoEpisodeModes, [key]: Boolean(enabled) };
    await writeJsonValueAsync(STORAGE.longVideoEpisodeModes, state.longVideoEpisodeModes);
    state.longVideoDetectionCache = null;
    resetAutoWatchObservationState();
  }

  async function clearLongVideoEpisodeModeDecision() {
    const key = getLongVideoDecisionKey();
    const legacyKey = getLongVideoLegacyDecisionKey();
    if (!key) return;
    const next = { ...state.longVideoEpisodeModes };
    delete next[key];
    if (legacyKey) {
      delete next[legacyKey];
      const partPrefix = `${legacyKey}:p`;
      for (const k of Object.keys(next)) {
        if (k.startsWith(partPrefix)) delete next[k];
      }
    }
    state.longVideoEpisodeModes = next;
    await writeJsonValueAsync(STORAGE.longVideoEpisodeModes, state.longVideoEpisodeModes);
    state.longVideoDetectionCache = null;
    resetAutoWatchObservationState();
  }

  function getLongVideoDetection(video) {
    if (isOfficialBangumiPage() || !/\/video\//i.test(location.pathname)) return { active: false, reason: "仅支持普通 B站视频页。" };
    const platformDecision = getAnimeMoviePlatformDecision(resolveLongVideoBindingSubject(state.subjectId));
    const loadedMovieClassification = getLoadedAnimeMovieClassification(state.subjectId);
    if (platformDecision === true
      || (platformDecision === null && (loadedMovieClassification === true
        || (loadedMovieClassification === null && getCachedAnimeMovieClassification(state.subjectId) === true)))) {
      return { active: false, reason: "当前 Bangumi 条目已识别为动画电影。", suppressHint: true };
    }
    const duration = getLongVideoDurationSeconds(video);
    if (!Number.isFinite(duration) || duration <= 0) return { active: false, reason: "正在等待播放器时长。" };
    if (duration <= LONG_VIDEO_MIN_DURATION_SECONDS) return { active: false, reason: `视频未超过 ${formatTimecode(LONG_VIDEO_MIN_DURATION_SECONDS)}。` };
    const decision = getLongVideoEpisodeModeDecision();
    if (decision === null) return { active: false, reason: "绑定时尚未确认此视频是否包含连续多集正片。" };
    if (!decision) return { active: false, reason: "当前视频已选择按普通视频处理。" };
    const ownerKey = getLongVideoOwnerKey();
    if (!ownerKey) return { active: false, reason: "尚未识别当前 UP 的 UID。" };
    if (!state.subjectId) return { active: false, reason: "当前视频尚未绑定 Bangumi 条目。" };
    const allEpisodes = getNormalEpisodes();
    let segment = getLongVideoEpisodeSegment(allEpisodes);
    let episodes = segment.episodes;
    const minimumEpisodes = segment.rangeApplied ? 1 : 4;
    if (episodes.length < minimumEpisodes) return { active: false, reason: `Bangumi 可用正片章节少于 ${minimumEpisodes} 集。` };
    const startOffset = getEffectiveLongVideoOffsetSeconds(ownerKey);
    let timeline = buildLongVideoEpisodeTimeline(episodes, startOffset, segment.firstEpisodeNo);
    let rangeTimingMismatch = segment.rangeApplied && duration - timeline.endTime > LONG_VIDEO_DISPLAY_OVERFLOW_TOLERANCE_SECONDS;
    if (rangeTimingMismatch && episodes.length < allEpisodes.length) {
      const fallbackTimeline = buildLongVideoEpisodeTimeline(allEpisodes, startOffset, 1);
      if (Math.max(0, fallbackTimeline.endTime - duration) <= LONG_VIDEO_DISPLAY_OVERFLOW_TOLERANCE_SECONDS) {
        segment = { ...segment, episodes: allEpisodes, firstEpisodeNo: 1, rangeApplied: false, rangeFallback: true };
        episodes = allEpisodes;
        timeline = fallbackTimeline;
        rangeTimingMismatch = false;
      }
    }
    const overflowSeconds = Math.max(0, timeline.endTime - duration);
    if (overflowSeconds > LONG_VIDEO_DISPLAY_OVERFLOW_TOLERANCE_SECONDS) {
      return {
        active: false,
        reason: "首集起点加全季时长已超过视频总长，请校准首集开始时间。",
        canCalibrateOffset: true,
      };
    }
    const trailingOverflowSeconds = Math.max(0, duration - timeline.endTime);
    const timelineCoverageMismatch = !segment.rangeApplied
      && trailingOverflowSeconds > LONG_VIDEO_DISPLAY_OVERFLOW_TOLERANCE_SECONDS;
    const autoMarkSafe = !segment.rangeFallback
      && !rangeTimingMismatch
      && !timelineCoverageMismatch
      && timeline.safeForAutoMark
      && overflowSeconds <= LONG_VIDEO_AUTO_MARK_OVERFLOW_TOLERANCE_SECONDS;
    return {
      active: true,
      reason: segment.rangeFallback
        ? `分P标注的 ${segment.rangeLabel || "章节范围"} 与当前 Bangumi 条目或视频时长不吻合，已按整季显示推测且不会自动标记。`
        : rangeTimingMismatch
        ? `分P标注的 ${segment.rangeLabel || "章节范围"} 对应正片时长明显短于视频，仅显示推测且不会自动标记。`
        : timelineCoverageMismatch
        ? "视频总长明显超过推测的整季时间线，仅显示推测且不会自动标记。"
        : autoMarkSafe
        ? "条件已满足，将按分集局部进度推测。"
        : "条件已满足，但分集时长不完整或时间线与视频不完全吻合，仅显示推测，不自动标记。",
      duration,
      timeline,
      autoMarkSafe,
      segment,
      rangeTimingMismatch,
      timelineCoverageMismatch,
    };
  }

  function buildLongVideoEpisodeTimeline(episodes, offsetSeconds, firstEpisodeNo = 1) {
    const normalized = episodes.map((episode) => getEpisodeDurationSeconds(episode));
    const knownDurations = normalized.filter((value) => Number.isFinite(value) && value > 0);
    const fallbackDuration = knownDurations.length ? median(knownDurations) : DEFAULT_EPISODE_DURATION_SECONDS;
    const startOffset = normalizeLongVideoOffsetSeconds(offsetSeconds);
    let cursor = startOffset;
    const items = episodes.map((episode, index) => {
      const knownDuration = normalized[index];
      const duration = knownDuration || fallbackDuration;
      const item = { episode, localNo: firstEpisodeNo + index, startTime: cursor, endTime: cursor + duration, duration, durationEstimated: !knownDuration };
      cursor = item.endTime;
      return item;
    });
    return {
      items,
      startTime: startOffset,
      endTime: cursor,
      knownDurationCount: knownDurations.length,
      safeForAutoMark: knownDurations.length === episodes.length,
    };
  }

  function getEpisodeDurationSeconds(episode) {
    const parsed = Number(episode && episode.duration_seconds);
    if (Number.isFinite(parsed) && parsed >= 60 && parsed <= 3 * 60 * 60) return Math.round(parsed);
    return parseEpisodeDurationText(episode && episode.duration);
  }

  // Display-only duration: same formats as the long-video parser, but without
  // the [60s, 3h] safety window so short specials / long films still show.
  function getEpisodeDisplayDurationSeconds(episode) {
    const parsed = Number(episode && episode.duration_seconds);
    if (Number.isFinite(parsed) && parsed > 0 && parsed <= 24 * 60 * 60) return Math.round(parsed);
    return parseEpisodeDurationText(episode && episode.duration, { minSeconds: 1, maxSeconds: 24 * 60 * 60 });
  }

  function parseEpisodeDurationText(value, options) {
    const minSeconds = options && Number.isFinite(options.minSeconds) ? options.minSeconds : 60;
    const maxSeconds = options && Number.isFinite(options.maxSeconds) ? options.maxSeconds : 3 * 60 * 60;
    const text = String(value || "").trim().toLowerCase();
    if (!text) return 0;
    if (/^\d{1,3}:\d{2}(?::\d{2})?$/.test(text)) {
      const parts = text.split(":").map(Number);
      if (parts[parts.length - 1] >= 60 || (parts.length === 3 && parts[1] >= 60)) return 0;
      const seconds = parts.length === 3 ? parts[0] * 3600 + parts[1] * 60 + parts[2] : parts[0] * 60 + parts[1];
      return Number.isFinite(seconds) && seconds >= minSeconds && seconds <= maxSeconds ? Math.round(seconds) : 0;
    }
    const compact = text.replace(/\s+/g, "");
    const unitPattern = /(\d+(?:\.\d+)?)(hours?|hrs?|hr|h|小时|小時|minutes?|mins?|min|m|分钟|分鐘|分|seconds?|secs?|sec|s|秒)/gi;
    let seconds = 0;
    let cursor = 0;
    let matched = false;
    const seenUnits = new Set();
    for (const match of compact.matchAll(unitPattern)) {
      if (match.index !== cursor) return 0;
      const amount = Number(match[1]);
      const unit = String(match[2] || "").toLowerCase();
      const kind = /^(?:h|小)/i.test(unit) ? "hours" : (/^(?:m|分)/i.test(unit) ? "minutes" : "seconds");
      if (!Number.isFinite(amount) || seenUnits.has(kind)) return 0;
      seenUnits.add(kind);
      seconds += amount * (kind === "hours" ? 3600 : kind === "minutes" ? 60 : 1);
      cursor = match.index + match[0].length;
      matched = true;
    }
    if (!matched || cursor !== compact.length) return 0;
    return Number.isFinite(seconds) && seconds >= minSeconds && seconds <= maxSeconds ? Math.round(seconds) : 0;
  }

  function inferLongVideoEpisode(video, detection) {
    if (!detection || !detection.active || !detection.timeline) return null;
    const currentTime = Number(video && video.currentTime);
    if (!Number.isFinite(currentTime) || currentTime < 0) return null;
    const timeline = detection.timeline;
    if (currentTime < timeline.startTime) {
      return { active: true, stage: "prelude", episode: null, currentTime, ...detection };
    }
    const item = timeline.items.find((entry) => currentTime < entry.endTime);
    if (!item) return { active: true, stage: "outro", episode: null, currentTime, ...detection };
    const episodeElapsed = Math.max(0, currentTime - item.startTime);
    return {
      active: true,
      stage: "episode",
      episode: item.episode,
      episodeNo: item.localNo,
      episodeElapsed,
      episodeDuration: item.duration,
      episodePercent: Math.max(0, Math.min(100, Math.floor((episodeElapsed / item.duration) * 100))),
      currentTime,
      ...detection,
    };
  }

  function getLongVideoDetectionCacheKey(video) {
    const now = Date.now();
    const cheapKey = [
      state.pageKey,
      String(location.search || ""),
      String(state.subjectId || 0),
      String(state.episodes.length),
      String(Math.round(getLongVideoDurationSeconds(video))),
    ].join("|");
    const memo = state.longVideoDetectionKeyMemo;
    if (memo && memo.cheapKey === cheapKey && now - memo.stamp < LONG_VIDEO_DETECTION_KEY_MEMO_MS) {
      return memo.fullKey;
    }
    const fullKey = [
      state.pageKey,
      getLongVideoPartCacheKey(),
      String(state.subjectId || 0),
      String(state.episodes.length),
      String(Math.round(getLongVideoDurationSeconds(video))),
      String(getLongVideoEpisodeModeDecision()),
      String(getEffectiveLongVideoOffsetSeconds()),
    ].join("|");
    state.longVideoDetectionKeyMemo = { cheapKey, fullKey, stamp: now };
    return fullKey;
  }

  function refreshLongVideoEpisodeGuess(video) {
    if (isCurrentVideoAutoProgressDisabled()) {
      if (state.longVideoEpisodeGuess) resetLongVideoEpisodeGuess(true);
      return null;
    }
    const detectionCacheKey = getLongVideoDetectionCacheKey(video);
    const cachedDetection = state.longVideoDetectionCache;
    const detection = cachedDetection && cachedDetection.key === detectionCacheKey
      ? cachedDetection.value
      : getLongVideoDetection(video);
    if (detection.active && (!cachedDetection || cachedDetection.key !== detectionCacheKey)) {
      state.longVideoDetectionCache = { key: detectionCacheKey, value: detection };
    }
    if (!detection.active) {
      if (state.longVideoEpisodeGuess) resetLongVideoEpisodeGuess(true);
      return null;
    }
    const guess = inferLongVideoEpisode(video, detection);
    if (!guess) return null;
    const nextEpisodeNo = guess.episode ? Number(guess.episodeNo) : null;
    const renderKey = `${guess.stage}:${nextEpisodeNo || 0}:${guess.stage === "episode" ? Math.floor(guess.episodePercent / 10) : 0}`;
    const changed = renderKey !== state.longVideoEpisodeRenderKey || Number(state.currentEpisodeNo) !== Number(nextEpisodeNo);
    state.longVideoEpisodeGuess = guess;
    state.longVideoEpisodeRenderKey = renderKey;
    state.currentEpisodeNo = nextEpisodeNo;
    state.currentEpisodeNumberSource = "ordinal";
    if (changed) render();
    return guess;
  }

  function resetLongVideoEpisodeGuess(shouldRender = false) {
    const hadGuess = Boolean(state.longVideoEpisodeGuess);
    state.longVideoEpisodeGuess = null;
    state.longVideoEpisodeRenderKey = "";
    state.longVideoDetectionCache = null;
    state.longVideoDetectionKeyMemo = null;
    resetAutoWatchObservationState();
    state.currentEpisodeNo = isCurrentVideoAutoProgressDisabled()
      ? null
      : detectCurrentEpisodeNo(state.rawTitle || getPageTitle());
    if (shouldRender && hadGuess) render();
  }

  function renderLongVideoOffsetActions() {
    const videoOffset = getLongVideoVideoOffsetSeconds();
    const canCapture = Boolean(getCurrentVideoProgressKey() || getLongVideoDecisionKey());
    const captureButton = `<button type="button" class="biligumi-button" data-action="capture-long-video-video-offset" ${canCapture ? "" : "disabled"} title="把当前播放进度设为本视频首集起点">取当前进度为首集起点</button>`;
    const meta = videoOffset
      ? `<span class="biligumi-long-video-hint-meta">本视频起点 ${escapeHtml(formatTimecode(videoOffset.seconds))}</span>
         <button type="button" class="biligumi-button" data-action="clear-long-video-video-offset" title="清除本视频专属首集起点">清除</button>`
      : "";
    return `<div class="biligumi-long-video-hint-actions">${captureButton}${meta}</div>`;
  }

  function renderLongVideoEpisodeHint() {
    const longVideoModeEnabled = getLongVideoEpisodeModeDecision() === true;
    const video = getActiveVideoElement();
    const detection = longVideoModeEnabled ? getLongVideoDetection(video) : null;
    if (detection?.suppressHint) return "";
    const guess = state.longVideoEpisodeGuess;
    if (!guess || !guess.active || !detection?.active) {
      if (isCurrentVideoAutoProgressDisabled() || !longVideoModeEnabled) return "";
      const duration = getLongVideoDurationSeconds(video);
      if (!Number.isFinite(duration) || duration <= LONG_VIDEO_MIN_DURATION_SECONDS) return "";
      if (detection.active) return "";
      const reason = String(detection.reason || "当前参数无法推测分集。");
      const canCalibrateOffset = detection.canCalibrateOffset === true;
      const calibrationHelp = canCalibrateOffset ? " 请把播放进度移到第一集正片真正开始的位置，再设置起点。" : "";
      const actions = canCalibrateOffset ? renderLongVideoOffsetActions() : "";
      return `<div class="biligumi-long-video-hint"><div class="biligumi-long-video-hint-text">实验推测暂不可用：${escapeHtml(reason)}${calibrationHelp}</div>${actions}</div>`;
    }
    const actions = renderLongVideoOffsetActions();
    let text = "";
    if (guess.stage === "prelude") {
      text = `实验推测：正片尚未开始；当前起点为 ${escapeHtml(formatTimecode(guess.timeline.startTime))}。`;
    } else if (guess.stage === "outro") {
      text = "实验推测：全季正片已播放完，当前可能是结尾防审核片段。";
    } else {
      const name = String(guess.episode && (guess.episode.name_cn || guess.episode.name) || "").trim();
      const segment = guess.segment || {};
      const partNote = segment.rangeApplied
        ? ` · 分P ${escapeHtml(segment.rangeLabel || segment.part?.title || "")}`
        : (segment.rangeFallback ? ` · ${escapeHtml(segment.rangeLabel || "分P范围")} 无法与条目对应，已按整季估算` : "");
      const safety = guess.autoMarkSafe ? "" : " · 仅显示推测，不会自动标记";
      const autoMark = guess.autoMarkSafe ? ` · 达到设置的 ${getAutoWatchThreshold()}% 后自动标记` : "";
      text = `实验推测：第 ${getEpisodeDisplayNo(guess.episode, guess.episodeNo)} 集 · 本集约 ${guess.episodePercent}%${name ? ` · ${escapeHtml(name)}` : ""}${partNote}${autoMark}${safety}`;
    }
    return `<div class="biligumi-long-video-hint"><div class="biligumi-long-video-hint-text">${text}</div>${actions}</div>`;
  }

  function parseTimecode(value) {
    const text = String(value || "").trim();
    if (!text) return null;
    if (/^\d+(?:\.\d+)?\s*(?:分钟|分鐘|分|min|mins|minute|minutes)$/i.test(text)) {
      return normalizeLongVideoOffsetSeconds(Number.parseFloat(text) * 60);
    }
    if (/^\d+(?:\.\d+)?$/.test(text)) return normalizeLongVideoOffsetSeconds(Number(text) * 60);
    if (!/^\d{1,3}:\d{2}(?::\d{2})?$/.test(text)) return null;
    const parts = text.split(":").map(Number);
    if (parts.some((part) => !Number.isFinite(part)) || parts.slice(1).some((part) => part >= 60)) return null;
    return normalizeLongVideoOffsetSeconds(parts.length === 3
      ? parts[0] * 3600 + parts[1] * 60 + parts[2]
      : parts[0] * 60 + parts[1]);
  }

  function normalizeLongVideoOffsetSeconds(value) {
    const seconds = Number(value);
    return Number.isFinite(seconds) ? Math.max(0, Math.min(24 * 60 * 60, Math.round(seconds))) : DEFAULT_LONG_VIDEO_EPISODE_OFFSET_SECONDS;
  }

  function formatTimecode(value) {
    const seconds = normalizeLongVideoOffsetSeconds(value);
    const hours = Math.floor(seconds / 3600);
    const minutes = Math.floor((seconds % 3600) / 60);
    const rest = seconds % 60;
    return `${pad2(hours)}:${pad2(minutes)}:${pad2(rest)}`;
  }

  function median(values) {
    const sorted = values.slice().sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2);
  }

  function getActiveEpisodeText() {
    const selectors = [
      ".video-pod__item.active",
      ".video-pod [class*='video-pod__item'][class*='active']",
      ".video-pod [class*='base-item'][class*='active']",
      ".multi-p .page-item.active",
      ".multi-p .page-item.on",
      ".multi-p [class*='page-item'][class*='active']",
      ".multi-p [class*='simple-base-item'][class*='active']",
      ".multi-p [class*='simple-base-item'][class*='on']",
      ".video-episode-card__info-playing",
      ".video-episode-card__info-title--active",
      ".cur-list .on",
      ".episode-list .active",
      ".ep-list .active",
      ".list-box .on",
      "[class*='eplist'][class*='active']",
      "[class*='episode'][class*='active']",
      "[class*='Episode'][class*='active']",
      "[class*='playing']",
    ];
    for (const selector of selectors) {
      const el = document.querySelector(selector);
      const text = getActiveEpisodeNodeText(el);
      if (text) return text;
    }
    const officialProgressNo = getOfficialBangumiProgressEpisodeNo();
    if (officialProgressNo) return `第${officialProgressNo}话`;

    const hiddenPlayerSelectors = [
      ".bpx-player-ctrl-eplist-menu-item.bpx-state-active",
      "[class*='bpx-player-ctrl-eplist-menu-item'][class*='bpx-state-active']",
      "[class*='eplist'][class*='active']",
    ];
    for (const selector of hiddenPlayerSelectors) {
      const el = document.querySelector(selector);
      const text = getActiveEpisodeNodeText(el, false);
      if (text) return text;
    }
    const initial = getPageInitialState();
    const epInfo = initial.epInfo || initial.ep_info || initial.epInfoV2 || {};
    return epInfo.long_title || epInfo.title || epInfo.share_copy || "";
  }

  function getOfficialBangumiProgressEpisodeNo() {
    if (!isOfficialBangumiPage()) return null;
    const selectors = [
      "#eplist_module [class*='eplist_ep_list_progress']",
      "[class*='eplist_ep_list_progress']",
      "#eplist_module [class*='eplist_list_title']",
      "[class*='eplist_list_title']",
    ];
    for (const selector of selectors) {
      const nodes = Array.from(document.querySelectorAll(selector)).filter(isVisible).slice(0, 6);
      for (const node of nodes) {
        const value = parseOfficialBangumiProgressEpisodeNo(node.textContent);
        if (value) return value;
      }
    }
    return null;
  }

  function parseOfficialBangumiProgressEpisodeNo(text) {
    const match = String(text || "").match(/[（(]\s*0*([0-9]{1,3}(?:\.[0-9]+)?)\s*\/\s*0*([0-9]{1,3}(?:\.[0-9]+)?)\s*[）)]/);
    if (!match) return null;
    const current = Number(match[1]);
    const total = Number(match[2]);
    if (!Number.isFinite(current) || !Number.isFinite(total)) return null;
    if (current <= 0 || total <= 0 || current > total) return null;
    return current;
  }

  function getCurrentPartNoFromUrl() {
    try {
      const value = Number(new URL(location.href).searchParams.get("p"));
      return Number.isFinite(value) && value > 0 ? value : null;
    } catch (_) {
      return null;
    }
  }

  function getCurrentVideoPartEpisodeNo() {
    const collectionContext = getCurrentCollectionPartContext();
    if (collectionContext && !isCurrentOrdinaryEpisodeCollection(collectionContext)) {
      const collectionRule = getCollectionMappingRule(collectionContext);
      if (collectionRule) return getCollectionMappedEpisodeNo(collectionContext, collectionRule);
      return null;
    }
    const part = getCurrentVideoPartContext();
    if (part && part.seasonNo) return null;
    if (!part || part.partCount <= 1 || isNonMainEpisodeTitle(part.title)) return null;
    return detectEpisodeNo(part.title, { allowZero: true });
  }

  function getActiveEpisodeNodeText(el, requireVisible = true) {
    if (!el || (requireVisible && !isVisible(el))) return "";
    const candidates = [
      el.getAttribute("title"),
      el.getAttribute("aria-label"),
    ];
    const titleSelectors = [
      ".title",
      "[class*='title']",
      "[class*='Title']",
      "[class*='name']",
      "[class*='Name']",
    ];
    for (const selector of titleSelectors) {
      const nodes = Array.from(el.querySelectorAll(selector)).filter((node) => !requireVisible || isVisible(node)).slice(0, 4);
      for (const node of nodes) {
        candidates.push(node.getAttribute("title"), node.getAttribute("aria-label"), node.textContent);
      }
    }
    const rawText = el.textContent || "";
    candidates.push(rawText, stripTrailingDurationText(rawText));
    return candidates
      .map((text) => String(text || "").replace(/\s+/g, " ").trim())
      .find((text) => text && detectEpisodeNo(text, { allowBare: true, allowZero: true }) != null) || "";
  }

  function stripTrailingDurationText(text) {
    return String(text || "")
      .replace(/\s+\d{1,3}:\d{2}(?::\d{2})?\s*$/i, "")
      .replace(/\s+/g, " ")
      .trim();
  }

  function displaySubjectName(subject) {
    return subject.name_cn || subject.name || `subject ${subject.id}`;
  }

  function getCollectionType() {
    return hasCollection() ? Number(state.collection.type) : 3;
  }

  function hasCollection() {
    return Boolean(state.collection && Number(state.collection.type));
  }

  function ensureCollectionForEpisodeSync() {
    if (!hasCollection()) {
      throw new Error("请先在收藏盒选择想看、看过、在看、搁置或抛弃，再同步章节进度。");
    }
  }

  function getCollectionSentence() {
    const label = SUBJECT_TYPES[getCollectionType()] || "在看";
    const verb = label === "看过" ? "看过" : label === "想看" ? "想看" : label === "搁置" ? "搁置" : label === "抛弃" ? "抛弃" : "在看";
    return `我${verb}这部动画`;
  }

  function getRate() {
    return state.collection && Number(state.collection.rate) ? Number(state.collection.rate) : 0;
  }

  function getRateLabel() {
    return getRateLevel(getRate());
  }

  function formatRatePreview(score) {
    const safeScore = Math.max(0, Math.min(10, Number(score) || 0));
    return safeScore ? `${safeScore} ${getRateLevel(safeScore)}` : "未评价";
  }

  function getRateLevel(score, showCaution = true) {
    const labels = {
      1: "不忍直视",
      2: "很差",
      3: "差",
      4: "较差",
      5: "不过不失",
      6: "还行",
      7: "推荐",
      8: "力荐",
      9: "神作",
      10: "超神作",
    };
    const value = Math.max(1, Math.min(10, Math.round(Number(score) || 0)));
    const suffix = showCaution && (value === 1 || value === 10) ? "（请谨慎评价）" : "";
    return labels[value] ? `${labels[value]}${suffix}` : "未评价";
  }

  function getCollectionUpdatedText() {
    const raw = state.collection && state.collection.updated_at;
    if (!raw) return "尚未同步记录时间";
    const date = new Date(raw);
    if (Number.isNaN(date.getTime())) return String(raw);
    return `${date.getFullYear()}-${date.getMonth() + 1}-${date.getDate()} ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  }

  function getNormalEpisodes() {
    return state.episodes
      .filter((ep) => Number(ep.type) === 0)
      .sort((a, b) => Number(a.sort) - Number(b.sort));
  }

  function getLocalDateString(offsetDays) {
    const date = new Date();
    date.setDate(date.getDate() + offsetDays);
    return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
  }

  function getTodayDateString() {
    return getLocalDateString(0);
  }

  function getTomorrowDateString() {
    return getLocalDateString(1);
  }

  // Air status from the Bangumi episode airdate ("YYYY-MM-DD"). Japanese
  // late-night anime airs past midnight, so like Bangumi the on-air window
  // covers both today and tomorrow: dates inside the window are "onair",
  // later dates "unaired", earlier dates "aired". Missing or malformed dates
  // stay "unknown" so cells keep the default light blue.
  function getEpisodeAirState(episode) {
    const airdate = String(episode && episode.airdate || "").trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(airdate)) return "unknown";
    if (airdate < getTodayDateString()) return "aired";
    if (airdate <= getTomorrowDateString()) return "onair";
    return "unaired";
  }

  function getEpisodeLocalNo(episode, episodes = getNormalEpisodes()) {
    const index = episodes.findIndex((ep) => Number(ep.id) === Number(episode && episode.id));
    return index >= 0 ? index + 1 : Number(episode && episode.sort) || 0;
  }

  function getEpisodeDisplayNo(episode, localNo = getEpisodeLocalNo(episode), episodes = getNormalEpisodes()) {
    const rawSort = episode && episode.sort;
    const bangumiSort = rawSort == null || rawSort === "" ? NaN : Number(rawSort);
    if (!Number.isFinite(bangumiSort) || bangumiSort < 0) return localNo;
    // Invert the season offset used by getEpisodeLabelLocalNo. A fractional
    // chapter changes array positions without changing subsequent labels.
    const firstSort = Number(episodes[0]?.sort);
    return firstSort > 1 && bangumiSort >= firstSort ? bangumiSort - firstSort + 1 : bangumiSort;
  }

  function isCurrentEpisodeNumber(episode, localNo, total) {
    const currentNo = Number(state.currentEpisodeNo);
    if (!Number.isFinite(currentNo) || currentNo <= 0) return false;
    if (!Number.isInteger(currentNo)) return Number(episode && episode.sort) === currentNo;
    if (currentNo <= Number(total || 0)) return Number(localNo) === currentNo;
    return Number(episode && episode.sort) === currentNo;
  }

  function renderEpisodeTooltipContent(episode, localNo, done) {
    const name = String(episode && episode.name || "").trim();
    const nameCn = String(episode && episode.name_cn || "").trim();
    const airdate = String(episode && episode.airdate || "").trim();
    const durationSeconds = getEpisodeDisplayDurationSeconds(episode);
    const bangumiSort = Number(episode && episode.sort);
    const rows = [];
    if (nameCn && nameCn !== name) rows.push(`<div class="biligumi-episode-tip-row">中文标题: ${escapeHtml(nameCn)}</div>`);
    if (Number.isFinite(bangumiSort) && bangumiSort !== Number(localNo)) {
      rows.push(`<div class="biligumi-episode-tip-row">Bangumi ep.${escapeHtml(formatEpisodeSort(bangumiSort))}</div>`);
    }
    rows.push(`<div class="biligumi-episode-tip-row">首播: ${escapeHtml(airdate || "未知")}</div>`);
    rows.push(`<div class="biligumi-episode-tip-row">时长: ${durationSeconds ? escapeHtml(formatTimecode(durationSeconds)) : "未知"}</div>`);
    return `
      <div class="biligumi-episode-tip-head">ep.${escapeHtml(formatEpisodeSort(localNo))}${name ? ` ${escapeHtml(name)}` : ""}</div>
      <div class="biligumi-episode-tip-body">${rows.join("")}</div>
      <div class="biligumi-episode-tip-foot">左键${done ? "取消看过" : "标记看过"} · 右键打开本集讨论</div>
    `;
  }

  function ensureEpisodeTooltip() {
    let tip = document.getElementById(EPISODE_TOOLTIP_ID);
    if (!tip) {
      tip = document.createElement("div");
      tip.id = EPISODE_TOOLTIP_ID;
      tip.className = "biligumi-episode-tip";
      document.body.appendChild(tip);
    }
    if (!episodeTooltipViewportBound) {
      episodeTooltipViewportBound = true;
      window.addEventListener("scroll", hideEpisodeTooltip, true);
      window.addEventListener("resize", hideEpisodeTooltip);
    }
    return tip;
  }

  function hideEpisodeTooltip() {
    const tip = document.getElementById(EPISODE_TOOLTIP_ID);
    if (tip) tip.style.display = "none";
  }

  function showEpisodeTooltip(button) {
    const episodeId = Number(button && button.dataset && button.dataset.episodeId) || 0;
    const episode = state.episodes.find((ep) => Number(ep.id) === episodeId);
    if (!episode) return;
    const tip = ensureEpisodeTooltip();
    tip.innerHTML = renderEpisodeTooltipContent(episode, getEpisodeDisplayNo(episode), getEpisodeCollectionType(episode.id) === 2);
    tip.style.display = "block";
    const rect = button.getBoundingClientRect();
    const width = tip.offsetWidth;
    const height = tip.offsetHeight;
    const left = Math.max(4, Math.min(rect.left, window.innerWidth - width - 4));
    const below = rect.bottom + 6;
    const top = below + height <= window.innerHeight - 4 ? below : Math.max(4, rect.top - height - 6);
    tip.style.left = `${Math.round(left)}px`;
    tip.style.top = `${Math.round(top)}px`;
  }

  function restoreEpisodeTooltipIfNeeded(episodeGrid) {
    if (!episodeGrid) return;
    const active = document.activeElement;
    if (active && episodeGrid.contains(active) && active.classList.contains("biligumi-episode")) {
      showEpisodeTooltip(active);
      return;
    }
    const under = typeof document.elementFromPoint === "function"
      ? document.elementFromPoint(episodeTooltipPointer.x, episodeTooltipPointer.y)
      : null;
    const fromPoint = under && under.closest ? under.closest(".biligumi-episode") : null;
    if (fromPoint && episodeGrid.contains(fromPoint)) {
      showEpisodeTooltip(fromPoint);
      return;
    }
    const hovered = episodeGrid.querySelector(".biligumi-episode:hover");
    if (hovered) showEpisodeTooltip(hovered);
  }

  function getEpisodeDiscussionUrl(episodeId) {
    const id = Number(episodeId);
    return Number.isFinite(id) && id > 0 ? `${BGM_WEB_BASE}/ep/${id}` : "";
  }

  function getEpisodeCollectionType(episodeId) {
    const item = state.episodeCollections.find((entry) => entry.episode && Number(entry.episode.id) === Number(episodeId));
    return item ? Number(item.type) : 0;
  }

  function getEpisodeCollectionTypes() {
    // Rebuild per render because local progress changes entries in place. Match
    // getEpisodeCollectionType's first-entry behavior for duplicate IDs.
    const types = new Map();
    for (const entry of state.episodeCollections) {
      if (!entry.episode) continue;
      const id = Number(entry.episode.id);
      if (Number.isFinite(id) && !types.has(id)) types.set(id, Number(entry.type));
    }
    return types;
  }

  function getWatchedCount(episodes = getNormalEpisodes(), collectionTypes = getEpisodeCollectionTypes()) {
    let watched = 0;
    for (const ep of episodes) {
      if (collectionTypes.get(Number(ep.id)) === 2) watched += 1;
    }
    return watched;
  }

  function getProgressInfo(episodes = getNormalEpisodes(), collectionTypes = getEpisodeCollectionTypes()) {
    const total = episodes.length;
    const watched = getWatchedCount(episodes, collectionTypes);
    const percent = total ? Math.min(100, Math.round((watched / total) * 100)) : 0;
    return {
      total,
      watched,
      percent,
      summary: total ? `${watched}/${total} 已看` : "未读取章节",
    };
  }

  function formatEpisodeSort(sort) {
    if (!Number.isFinite(sort)) return "?";
    if (sort === 0) return "0";
    return sort < 10 ? `0${sort}` : String(sort);
  }

  function formatScore(score) {
    return Number(score) ? Number(score).toFixed(2) : "暂无";
  }

  function formatRank(rank) {
    return Number(rank) ? `#${rank}` : "暂无";
  }

  function formatNumber(value) {
    return Number(value) ? String(value) : "0";
  }

  function pad2(value) {
    return String(value).padStart(2, "0");
  }

  function sleep(ms) {
    return new Promise((resolve) => window.setTimeout(resolve, ms));
  }

  function escapeHtml(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#039;");
  }

  function tryParseJson(value) {
    try {
      return value ? JSON.parse(value) : null;
    } catch (_) {
      return null;
    }
  }

  function readValueFresh(key, fallback) {
    return readValue(key, fallback);
  }

  function readValue(key, fallback) {
    try {
      return GM_getValue(key, fallback);
    } catch (_error) {
      // Never fall back to page localStorage: it is readable by any script on
      // the host page and could leak the Access Token. Fail closed instead.
      return fallback;
    }
  }

  function writeValue(key, value) {
    try {
      GM_setValue(key, value);
    } catch (_error) {
      // Never fall back to page localStorage (token/binding leakage). Fail
      // closed so the caller surfaces broken storage instead of silently
      // persisting secrets to origin-readable storage.
      throw new Error("油猴存储不可用，无法保存设置。请确认脚本管理器（Tampermonkey/Violentmonkey）已启用。");
    }
  }

  function readJsonValue(key, fallback) {
    const value = readValue(key, "");
    if (!value) return fallback;
    return tryParseJson(value) || fallback;
  }

  function readJsonValueFresh(key, fallback) {
    // A failed read must not turn into a successful overwrite of another tab's data.
    const value = GM_getValue(key, "");
    return value ? tryParseJson(value) || fallback : fallback;
  }

  function writeJsonValue(key, value) {
    writeValue(key, JSON.stringify(value));
  }

  function writeJsonValueAsync(key, value) {
    writeJsonValue(key, value);
    return Promise.resolve();
  }

  function readListValue(key, fallback) {
    const value = readValue(key, "");
    if (!value) return fallback;
    const parsed = tryParseJson(value);
    if (Array.isArray(parsed)) return parseList(parsed.join("\n"));
    return parseList(value);
  }

  function writeListValue(key, value) {
    writeValue(key, JSON.stringify(parseList(value.join("\n"))));
  }

  function parseList(value) {
    return String(value || "")
      .split(/[\n,，;；]+/)
      .map(stripWhitelistComment)
      .map(sanitizeWhitelistToken)
      .filter(Boolean)
      .filter((item, index, list) => list.indexOf(item) === index);
  }

  function parseWhitelistInput(value) {
    const labels = {};
    const items = String(value || "")
      .split(/[\n,，;；]+/)
      .map((rawItem) => {
        const raw = String(rawItem || "").trim();
        const item = sanitizeWhitelistToken(stripWhitelistComment(raw));
        const label = getWhitelistComment(raw);
        if (item && label) labels[item] = label;
        return item;
      })
      .filter(Boolean)
      .filter((item, index, list) => list.indexOf(item) === index);
    return { items, labels };
  }

  function stripWhitelistComment(value) {
    return String(value || "").replace(/\s*#.*$/, "").trim();
  }

  function sanitizeWhitelistToken(value) {
    const token = String(value || "").trim();
    if (!token || isSuspiciousWhitelistToken(token)) return "";
    return token;
  }

  function isSuspiciousWhitelistToken(value) {
    const token = String(value || "").trim();
    return token.length > 120
      || /[{};]/.test(token)
      || /\b(?:window|document|function|var|let|const|performance|playerInfo|embedPlayer)\b/i.test(token);
  }

  function normalizeStoredWhitelist() {
    const rawWhitelist = readValue(STORAGE.whitelist, "");
    const parsedRaw = tryParseJson(rawWhitelist);
    const rawWhitelistText = Array.isArray(parsedRaw) ? parsedRaw.join("\n") : rawWhitelist;
    const migrated = parseWhitelistInput(rawWhitelistText);
    const cleanedWhitelist = parseList([...state.whitelist, ...migrated.items].join("\n"));
    const changedWhitelist = cleanedWhitelist.join("\n") !== state.whitelist.join("\n");
    state.whitelist = cleanedWhitelist;
    state.whitelistLabels = pruneWhitelistLabels({ ...state.whitelistLabels, ...migrated.labels }, state.whitelist);
    if (changedWhitelist || Object.keys(migrated.labels).length) writeListValue(STORAGE.whitelist, state.whitelist);
    writeJsonValue(STORAGE.whitelistLabels, state.whitelistLabels);
  }

  function getWhitelistComment(value) {
    const match = String(value || "").match(/#\s*(.+)$/);
    return match ? cleanOwnerName(match[1]) : "";
  }

  function parseTags(value) {
    return String(value || "")
      .split(/[\s,，;；]+/)
      .map((item) => item.trim())
      .filter(Boolean)
      .filter((item, index, list) => list.indexOf(item) === index)
      .slice(0, 10);
  }
})();
