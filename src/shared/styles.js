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
    #${PANEL_ID} .biligumi-episode:focus { outline: 2px solid var(--bgm-blue); outline-offset: 1px; }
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
    .biligumi-lite-bind:not(:disabled):hover {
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
    #${PANEL_ID} .biligumi-foot:has(.biligumi-foot-issue) {
      container: biligumi-footer / inline-size;
      column-gap: 6px;
    }
    @container biligumi-footer (max-width: 345px) {
      #${PANEL_ID} .biligumi-foot > span {
        font-size: 11px;
        column-gap: 6px;
      }
    }
    #${PANEL_ID} .biligumi-foot-issue {
      white-space: nowrap;
      color: #ab415b;
    }
    #${PANEL_ID} .biligumi-foot-issue button {
      padding: 0;
      border: 0;
      background: none;
      color: inherit;
      font: inherit;
      cursor: pointer;
    }
    #${PANEL_ID} .biligumi-foot-issue button:is(:hover, :focus-visible) {
      text-decoration: underline;
      text-underline-offset: 2px;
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
      max-height: 42vh;
      overflow: auto;
      overflow-wrap: anywhere;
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
    #${PANEL_ID} .biligumi-lite-bind[data-action="bind"]:disabled,
    #${PANEL_ID} .biligumi-search-button[data-action="search"]:disabled {
      border-color: #dce0e5;
      background: #eceff2;
      color: #818995;
      cursor: wait;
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
    /* @shared settings.css */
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
