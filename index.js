// TT Cloud Sync (tt-cloud-sync)
// Single-source-of-truth cloud sync frontend extension for TauriTavern (powered by TT-Sync).

const STORAGE_CONFIG_KEY = 'tt_cloud_sync_config_v1';
const STORAGE_LOGS_KEY = 'tt_cloud_sync_logs_v1';
const MAX_LOGS = 5;
const FOCUS_PULL_COOLDOWN_MS = 15_000;

const PHASE_LABELS = {
    Scanning: '扫描文件',
    Diffing: '比对差异',
    Downloading: '正在下载',
    Uploading: '正在上传',
    Deleting: '清理文件',
};

const DATASET_LABELS = {
    'chat.character.history': '角色聊天记录',
    'chat.group.history': '群聊记录',
    'character.cards': '角色卡',
    'character.groups': '群组配置',
    'world_info': '世界书',
    'presets': '预设',
    'quick_replies': '快速回复',
    'personas': '用户人设',
    'themes': '界面主题',
    'backgrounds': '背景图片',
    'sprites': '角色立绘',
    'settings': '酒馆设置',
    'extensions': '扩展插件',
    'secrets': 'API 密钥',
};

const DEFAULT_CONFIG = {
    selectedServerId: '',
    autoSyncEnabled: false,
    autoPullOnStart: true,
    autoPullOnFocus: true,
    autoPushAfterChat: true,
    autoPushDebounceSec: 15,
    datasetIds: [],
    datasetPolicyVersion: 1,
    showFloatingPill: true,
    onboardingDismissed: false,
};

const state = {
    config: loadConfig(),
    logs: loadLogs(),
    tauriAvailable: false,
    servers: [],
    catalog: null,
    isSyncing: false,
    isGenerating: false,
    pendingAutoPush: false,
    pendingAutoPull: false,
    localDirtyCount: 0,
    localDirtyLabels: new Set(),
    lastFocusPullAt: 0,
    pushDebounceTimer: null,
    activeJobId: null,
    activeDirection: null,
    activePaths: new Set(),
    progress: null,
    panelOpen: false,
    showOnboarding: false,
    showDatasets: false,
    statusTone: 'unconfigured', // unconfigured | idle | syncing | pending | error
    statusText: '未绑定',
    lastError: '',
    unlistenSyncJob: null,
};

// -------------------- Tauri Bridge --------------------

function isPlainObject(value) {
    if (Object.prototype.toString.call(value) !== '[object Object]') return false;
    const proto = Object.getPrototypeOf(value);
    return proto === null || proto === Object.prototype;
}

function withTauriArgumentAliases(args) {
    if (!isPlainObject(args)) return args;
    const aliased = { ...args };
    for (const [key, value] of Object.entries(args)) {
        if (!key.includes('_')) continue;
        const camel = key.replace(/_+([a-zA-Z0-9])/g, (_, ch) => ch.toUpperCase());
        if (!Object.prototype.hasOwnProperty.call(aliased, camel)) {
            aliased[camel] = value;
        }
    }
    return aliased;
}

function getTauriCore() {
    return typeof window !== 'undefined' ? window.__TAURI__?.core : null;
}

function getTauriEvent() {
    return typeof window !== 'undefined' ? window.__TAURI__?.event : null;
}

async function tauriInvoke(command, args) {
    const core = getTauriCore();
    if (!core || typeof core.invoke !== 'function') {
        throw new Error('未检测到 Tauri 运行环境（本插件仅支持 TauriTavern）');
    }
    if (args !== undefined && isPlainObject(args)) {
        return core.invoke(command, withTauriArgumentAliases(args));
    }
    return args === undefined ? core.invoke(command) : core.invoke(command, args);
}

async function tauriListen(eventName, callback) {
    const ev = getTauriEvent();
    if (!ev || typeof ev.listen !== 'function') return null;
    return ev.listen(eventName, callback);
}

// -------------------- SillyTavern Context Helpers --------------------

function getSTContext() {
    try {
        return window.SillyTavern?.getContext?.() || null;
    } catch {
        return null;
    }
}

function getCurrentChatLabel() {
    const ctx = getSTContext();
    if (!ctx) return '';
    try {
        if (ctx.groupId && Array.isArray(ctx.groups)) {
            const grp = ctx.groups.find((g) => String(g.id) === String(ctx.groupId));
            if (grp?.name) return `群聊:${grp.name}`;
        }
        if (ctx.characterId !== undefined && ctx.characterId !== null && ctx.characters?.[ctx.characterId]) {
            const ch = ctx.characters[ctx.characterId];
            return ch?.name || '';
        }
    } catch {
        // ignore
    }
    return '';
}

function getCurrentChatFileHint() {
    const ctx = getSTContext();
    if (!ctx) return '';
    return String(ctx.chatId || '').trim();
}

// -------------------- Storage & Formatting --------------------

function loadConfig() {
    try {
        const raw = localStorage.getItem(STORAGE_CONFIG_KEY);
        if (!raw) return { ...DEFAULT_CONFIG };
        const parsed = JSON.parse(raw);
        return { ...DEFAULT_CONFIG, ...parsed };
    } catch {
        return { ...DEFAULT_CONFIG };
    }
}

function saveConfig() {
    try {
        localStorage.setItem(STORAGE_CONFIG_KEY, JSON.stringify(state.config));
    } catch (err) {
        console.warn('[tt-cloud-sync] saveConfig failed:', err);
    }
}

function loadLogs() {
    try {
        const raw = localStorage.getItem(STORAGE_LOGS_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        return Array.isArray(parsed) ? parsed.slice(0, MAX_LOGS) : [];
    } catch {
        return [];
    }
}

function appendLog(entry) {
    state.logs = [entry, ...state.logs].slice(0, MAX_LOGS);
    try {
        localStorage.setItem(STORAGE_LOGS_KEY, JSON.stringify(state.logs));
    } catch {
        // ignore
    }
}

function escapeHtml(str) {
    return String(str ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function formatBytes(bytes) {
    const n = Number(bytes || 0);
    if (n < 1024) return `${n} B`;
    if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
    return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}

function formatTime(ts) {
    if (!ts) return '从未';
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return '未知';
    const pad = (v) => String(v).padStart(2, '0');
    return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function getDatasetLabel(id) {
    if (DATASET_LABELS[id]) return DATASET_LABELS[id];
    if (id.startsWith('chat.')) return `聊天 (${id})`;
    return id;
}

function translateSyncError(rawMessage) {
    const msg = String(rawMessage || '未知错误');
    const lower = msg.toLowerCase();
    if (lower.includes('error sending request') || lower.includes('timed out') || lower.includes('connect')) {
        return '无法连接到云端服务器，请检查网络、服务器端口或服务是否在线。';
    }
    if (lower.includes('spki') || lower.includes('certificate') || lower.includes('tls')) {
        return '服务器 TLS 证书指纹不匹配，请确认服务器证书未变更或重新配对。';
    }
    if (lower.includes('401') || lower.includes('unauthorized') || lower.includes('revoked')) {
        return '设备认证未通过，可能已在服务端撤销配对，请重新绑定。';
    }
    if (lower.includes('busy')) {
        return '后台已有其他同步任务正在运行，请稍后重试。';
    }
    return msg;
}

// -------------------- Server & Catalog Loading --------------------

function getSelectedServer() {
    if (!state.servers.length) return null;
    const found = state.servers.find((s) => s.server_device_id === state.config.selectedServerId);
    return found || state.servers[0];
}

function getEffectiveDatasetIds() {
    if (Array.isArray(state.config.datasetIds) && state.config.datasetIds.length > 0) {
        return state.config.datasetIds;
    }
    const supported = state.catalog?.supported_dataset_ids || [];
    const chatIds = supported.filter((id) => id.startsWith('chat.'));
    if (chatIds.length > 0) return chatIds;
    return state.catalog?.default_dataset_ids || ['chat.character.history'];
}

function buildSyncOptions() {
    return {
        selection: {
            policy_version: state.catalog?.policy_version || state.config.datasetPolicyVersion || 1,
            dataset_ids: getEffectiveDatasetIds(),
        },
        overwrite_policy: 'prefer-newer',
        require_bundle_zstd: false,
    };
}

async function refreshServerAndCatalog() {
    state.tauriAvailable = Boolean(getTauriCore()?.invoke);
    if (!state.tauriAvailable) {
        state.statusTone = 'error';
        state.statusText = '仅支持 TT';
        renderAll();
        return;
    }

    try {
        const [servers, catalog] = await Promise.all([
            tauriInvoke('tt_sync_list_servers'),
            tauriInvoke('sync_get_dataset_catalog').catch(() => null),
        ]);
        state.servers = Array.isArray(servers) ? servers : [];
        if (catalog) {
            state.catalog = catalog;
            state.config.datasetPolicyVersion = catalog.policy_version || 1;
            if (!state.config.datasetIds || state.config.datasetIds.length === 0) {
                const supported = catalog.supported_dataset_ids || [];
                const chatOnly = supported.filter((id) => id.startsWith('chat.'));
                state.config.datasetIds = chatOnly.length > 0 ? chatOnly : (catalog.default_dataset_ids || ['chat.character.history']);
                saveConfig();
            }
        }

        if (state.servers.length > 0) {
            if (!state.servers.some((s) => s.server_device_id === state.config.selectedServerId)) {
                state.config.selectedServerId = state.servers[0].server_device_id;
                saveConfig();
            }
            state.showOnboarding = false;
            if (!state.isSyncing) {
                state.statusTone = state.localDirtyCount > 0 ? 'pending' : 'idle';
                state.statusText = state.localDirtyCount > 0 ? '待同步' : '已连接';
            }
        } else {
            state.showOnboarding = true;
            state.statusTone = 'unconfigured';
            state.statusText = '未绑定';
        }
    } catch (err) {
        console.error('[tt-cloud-sync] refreshServerAndCatalog failed:', err);
        state.statusTone = 'error';
        state.statusText = '读取失败';
        state.lastError = String(err?.message || err);
    }

    renderAll();
}

// -------------------- Core Sync Engine --------------------

async function runSingleOperation(direction, server) {
    state.activeDirection = direction;
    state.activePaths = new Set();
    state.progress = {
        direction: direction === 'pull' ? 'Pull' : 'Push',
        phase: 'Scanning',
        files_done: 0,
        files_total: 0,
        bytes_done: 0,
        bytes_total: 0,
        current_path: null,
    };
    renderAll();

    const command = direction === 'pull' ? 'tt_sync_pull' : 'tt_sync_push';
    const report = await tauriInvoke(command, {
        server_device_id: server.server_device_id,
        mode: 'Incremental',
        options: buildSyncOptions(),
    });

    const files = Array.from(state.activePaths);
    return { report, files };
}

function summarizeReport(direction, report, files, triggerLabel) {
    const result = report?.result || {};
    const status = result.status || 'unknown';
    const now = Date.now();
    const dirLabel = direction === 'pull' ? '拉取' : '上传';

    if (status === 'completed') {
        const summary = result.summary || { files_total: 0, bytes_total: 0, files_deleted: 0 };
        if (summary.files_total > 0) {
            appendLog({
                time: now,
                ok: true,
                direction: dirLabel,
                trigger: triggerLabel,
                filesTotal: summary.files_total,
                bytesTotal: summary.bytes_total,
                files: files.slice(0, 30),
                safetyNote: '',
            });
        }
        return {
            ok: true,
            filesTotal: summary.files_total || 0,
            bytesTotal: summary.bytes_total || 0,
            files,
        };
    }

    if (status === 'failed') {
        const failureKind = result.failure_kind;
        const safetyNote = failureKind === 'without_local_mutation'
            ? '本地原档未受任何改动（安全）'
            : failureKind === 'after_partial_local_mutation'
                ? `已部分写入 ${result.local_applied?.files_written || 0} 个文件，建议重试同步`
                : '';
        const friendly = translateSyncError(result.message);
        appendLog({
            time: now,
            ok: false,
            direction: dirLabel,
            trigger: triggerLabel,
            filesTotal: 0,
            bytesTotal: 0,
            files: files.slice(0, 20),
            error: friendly,
            safetyNote,
        });
        return {
            ok: false,
            error: friendly,
            safetyNote,
            files,
        };
    }

    return { ok: true, filesTotal: 0, bytesTotal: 0, files };
}

async function handlePostPullRefresh(pulledCount, pulledPaths) {
    if (pulledCount <= 0) return;

    const ctx = getSTContext();
    const chatHint = getCurrentChatFileHint();
    const charName = getCurrentChatLabel();
    const selectedIds = getEffectiveDatasetIds();
    const hasNonChat = selectedIds.some((id) => !id.startsWith('chat.'));

    const lowerPaths = pulledPaths.map((p) => String(p || '').toLowerCase());
    const touchedCurrentChat = (chatHint && lowerPaths.some((p) => p.includes(chatHint.toLowerCase())))
        || (charName && lowerPaths.some((p) => p.includes(charName.toLowerCase())))
        || (lowerPaths.length === 0 && !hasNonChat);

    if (touchedCurrentChat && typeof ctx?.reloadCurrentChat === 'function') {
        try {
            await ctx.reloadCurrentChat();
            showToast(`已从云端拉取 ${pulledCount} 个更新并刷新当前聊天`);
            return;
        } catch (err) {
            console.warn('[tt-cloud-sync] reloadCurrentChat failed:', err);
        }
    }

    if (hasNonChat) {
        showToast(`已拉取 ${pulledCount} 个文件，如有角色卡/设置变更可手动刷新界面`, true);
    } else {
        showToast(`已从云端静默同步 ${pulledCount} 个聊天文件`);
    }
}

async function runSync(action = 'both', triggerLabel = '手动') {
    if (!state.tauriAvailable) {
        showToast('当前不在 TauriTavern 环境中');
        return;
    }
    const server = getSelectedServer();
    if (!server) {
        state.showOnboarding = true;
        state.panelOpen = true;
        renderAll();
        return;
    }
    if (state.isSyncing) {
        showToast('同步正在进行中，请稍候');
        return;
    }

    state.isSyncing = true;
    state.lastError = '';
    state.statusTone = 'syncing';
    state.statusText = action === 'pull' ? '拉取中' : action === 'push' ? '上传中' : '对齐中';
    renderAll();

    try {
        let pulledFilesTotal = 0;
        let pulledPaths = [];
        let pushedFilesTotal = 0;

        if (action === 'pull' || action === 'both') {
            const { report, files } = await runSingleOperation('pull', server);
            const res = summarizeReport('pull', report, files, triggerLabel);
            if (!res.ok) {
                throw new Error(res.safetyNote ? `${res.error}（${res.safetyNote}）` : res.error);
            }
            pulledFilesTotal = res.filesTotal;
            pulledPaths = res.files;
        }

        if (action === 'push' || action === 'both') {
            const { report, files } = await runSingleOperation('push', server);
            const res = summarizeReport('push', report, files, triggerLabel);
            if (!res.ok) {
                throw new Error(res.safetyNote ? `${res.error}（${res.safetyNote}）` : res.error);
            }
            pushedFilesTotal = res.filesTotal;
            state.localDirtyCount = 0;
            state.localDirtyLabels.clear();
        }

        state.statusTone = 'idle';
        state.statusText = '已同步';
        await refreshServerAndCatalog();

        if (pulledFilesTotal > 0) {
            await handlePostPullRefresh(pulledFilesTotal, pulledPaths);
        } else if (triggerLabel === '手动') {
            if (pushedFilesTotal > 0) {
                showToast(`已上传 ${pushedFilesTotal} 个更新到云端`);
            } else {
                showToast('两端已是最新状态');
            }
        }
    } catch (err) {
        const msg = translateSyncError(err?.message || err);
        state.statusTone = 'error';
        state.statusText = '同步失败';
        state.lastError = msg;
        if (triggerLabel === '手动') {
            showToast(`同步失败：${msg}`);
        }
    } finally {
        state.isSyncing = false;
        state.activeDirection = null;
        state.progress = null;
        renderAll();
    }
}

// -------------------- Auto-Sync Triggers --------------------

function scheduleAutoPush() {
    state.localDirtyCount += 1;
    const label = getCurrentChatLabel();
    if (label) state.localDirtyLabels.add(label);

    if (!state.isSyncing && state.servers.length > 0) {
        state.statusTone = 'pending';
        state.statusText = '待上传';
        renderPillOnly();
    }

    if (!state.config.autoSyncEnabled || !state.config.autoPushAfterChat) return;
    if (!getSelectedServer()) return;

    if (state.pushDebounceTimer) clearTimeout(state.pushDebounceTimer);
    const delayMs = Math.max(5, Number(state.config.autoPushDebounceSec || 15)) * 1000;
    state.pushDebounceTimer = setTimeout(() => {
        state.pushDebounceTimer = null;
        if (state.isGenerating) {
            state.pendingAutoPush = true;
            return;
        }
        if (state.isSyncing) {
            state.pendingAutoPush = true;
            return;
        }
        runSync('push', '自动');
    }, delayMs);
}

function triggerAutoPull(reason) {
    if (!state.config.autoSyncEnabled) return;
    if (!getSelectedServer()) return;
    if (state.isGenerating) {
        state.pendingAutoPull = true;
        return;
    }
    if (state.isSyncing) return;
    runSync('pull', reason);
}

function bindSillyTavernEvents() {
    const ctx = getSTContext();
    const eventSource = ctx?.eventSource;
    const eventTypes = ctx?.eventTypes;

    if (eventSource && eventTypes) {
        const onGenStart = () => {
            state.isGenerating = true;
        };
        const onGenEnd = () => {
            state.isGenerating = false;
            if (state.pendingAutoPull) {
                state.pendingAutoPull = false;
                triggerAutoPull('自动');
            } else if (state.pendingAutoPush) {
                state.pendingAutoPush = false;
                runSync('push', '自动');
            }
        };

        if (eventTypes.GENERATION_STARTED) eventSource.on(eventTypes.GENERATION_STARTED, onGenStart);
        if (eventTypes.GENERATION_ENDED) eventSource.on(eventTypes.GENERATION_ENDED, onGenEnd);
        if (eventTypes.GENERATION_STOPPED) eventSource.on(eventTypes.GENERATION_STOPPED, onGenEnd);

        const dirtyEvents = [
            eventTypes.MESSAGE_RECEIVED,
            eventTypes.MESSAGE_SENT,
            eventTypes.MESSAGE_EDITED,
            eventTypes.MESSAGE_DELETED,
            eventTypes.MESSAGE_SWIPED,
        ].filter(Boolean);

        for (const ev of dirtyEvents) {
            eventSource.on(ev, () => scheduleAutoPush());
        }
    }

    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && state.config.autoSyncEnabled && state.config.autoPullOnFocus) {
            const now = Date.now();
            if (now - state.lastFocusPullAt >= FOCUS_PULL_COOLDOWN_MS) {
                state.lastFocusPullAt = now;
                triggerAutoPull('切回前台');
            }
        }
    });

    window.addEventListener('online', () => {
        if (state.config.autoSyncEnabled && state.localDirtyCount > 0 && !state.isSyncing) {
            runSync('both', '恢复联网');
        }
    });
}

async function bindTauriSyncEvents() {
    if (!getTauriEvent()?.listen) return;
    try {
        state.unlistenSyncJob = await tauriListen('sync:job', (event) => {
            const payload = event?.payload;
            if (!payload) return;
            if (payload.status === 'progress' && payload.progress) {
                state.progress = payload.progress;
                if (payload.progress.current_path) {
                    state.activePaths.add(payload.progress.current_path);
                }
                renderProgressOnly();
            }
        });
    } catch (err) {
        console.warn('[tt-cloud-sync] failed to listen sync:job:', err);
    }
}

// -------------------- Pairing (Onboarding) --------------------

async function handlePairSubmit(pairUri) {
    const cleaned = String(pairUri || '').trim();
    if (!cleaned.startsWith('tauritavern://tt-sync/pair')) {
        showToast('请输入以 tauritavern://tt-sync/pair 开头的配对链接');
        return;
    }

    try {
        const locale = navigator.language || 'zh-CN';
        const paired = await tauriInvoke('tt_sync_pair', {
            pair_uri: cleaned,
            locale,
        });
        if (paired?.server_device_id) {
            state.config.selectedServerId = paired.server_device_id;
            saveConfig();
        }
        showToast('云端中心绑定成功！');
        await refreshServerAndCatalog();
    } catch (err) {
        const msg = translateSyncError(err?.message || err);
        showToast(`绑定失败：${msg}`);
    }
}

// -------------------- UI Rendering --------------------

let pillEl = null;
let backdropEl = null;
let panelEl = null;
let toastEl = null;
let toastTimer = null;

function ensureUIElements() {
    if (!pillEl) {
        pillEl = document.createElement('button');
        pillEl.type = 'button';
        pillEl.className = 'ttcs-pill';
        pillEl.title = '打开 TT 云端同步面板';
        pillEl.addEventListener('click', () => {
            state.panelOpen = true;
            refreshServerAndCatalog();
            renderAll();
        });
        document.body.appendChild(pillEl);
    }

    if (!backdropEl) {
        backdropEl = document.createElement('div');
        backdropEl.className = 'ttcs-backdrop ttcs-hidden';
        backdropEl.addEventListener('click', (e) => {
            if (e.target === backdropEl) {
                state.panelOpen = false;
                renderAll();
            }
        });
        panelEl = document.createElement('div');
        panelEl.className = 'ttcs-panel';
        backdropEl.appendChild(panelEl);
        document.body.appendChild(backdropEl);
    }

    if (!toastEl) {
        toastEl = document.createElement('div');
        toastEl.className = 'ttcs-toast ttcs-hidden';
        document.body.appendChild(toastEl);
    }

    mountExtensionDrawerEntry();
}

function mountExtensionDrawerEntry() {
    if (document.getElementById('ttcs-extension-drawer')) return;
    const container = document.getElementById('extensions_settings2') || document.getElementById('extensions_settings');
    if (!container) return;

    const wrapper = document.createElement('div');
    wrapper.id = 'ttcs-extension-drawer';
    wrapper.className = 'inline-drawer';
    wrapper.innerHTML = `
        <div class="inline-drawer-toggle inline-drawer-header">
            <b>TT 云端同步</b>
            <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
        </div>
        <div class="inline-drawer-content">
            <div class="ttcs-drawer-box">
                <div class="ttcs-muted">基于 TT-Sync 的单一数据源云端同步助手。</div>
                <div class="ttcs-actions">
                    <button type="button" class="ttcs-btn ttcs-btn-primary" id="ttcs-drawer-open">打开同步面板</button>
                    <button type="button" class="ttcs-btn" id="ttcs-drawer-sync">立即双向对齐</button>
                </div>
            </div>
        </div>
    `;
    container.appendChild(wrapper);

    wrapper.querySelector('#ttcs-drawer-open')?.addEventListener('click', () => {
        state.panelOpen = true;
        refreshServerAndCatalog();
        renderAll();
    });
    wrapper.querySelector('#ttcs-drawer-sync')?.addEventListener('click', () => {
        runSync('both', '手动');
    });
}

function showToast(message, showReloadAction = false) {
    ensureUIElements();
    if (toastTimer) clearTimeout(toastTimer);
    toastEl.innerHTML = `
        <span>${escapeHtml(message)}</span>
        ${showReloadAction ? '<button type="button" class="ttcs-btn" id="ttcs-toast-reload" style="padding:3px 8px;font-size:11px;">刷新</button>' : ''}
    `;
    toastEl.classList.remove('ttcs-hidden');
    toastEl.querySelector('#ttcs-toast-reload')?.addEventListener('click', () => {
        window.location.reload();
    });
    toastTimer = setTimeout(() => {
        toastEl.classList.add('ttcs-hidden');
    }, showReloadAction ? 7000 : 3800);
}

function renderPillOnly() {
    if (!pillEl) return;
    pillEl.classList.toggle('ttcs-hidden', !state.config.showFloatingPill);
    pillEl.innerHTML = `
        <span class="ttcs-dot is-${escapeHtml(state.statusTone)}"></span>
        <span>${escapeHtml(state.statusText)}</span>
    `;
}

function renderProgressOnly() {
    const box = panelEl?.querySelector('#ttcs-live-progress');
    if (!box) return;
    if (!state.isSyncing || !state.progress) {
        box.innerHTML = '';
        return;
    }
    const p = state.progress;
    const phaseText = PHASE_LABELS[p.phase] || p.phase || '同步中';
    const pct = p.files_total > 0
        ? Math.min(100, Math.round((p.files_done / p.files_total) * 100))
        : (p.phase === 'Scanning' ? 12 : 25);
    const dirText = p.direction === 'Pull' ? '拉取' : '上传';
    box.innerHTML = `
        <div class="ttcs-card ttcs-progress-box">
            <div class="ttcs-row">
                <span><strong>${dirText}</strong> · ${escapeHtml(phaseText)}</span>
                <span class="ttcs-muted">${p.files_done}/${p.files_total} 文件 · ${formatBytes(p.bytes_done)} / ${formatBytes(p.bytes_total)}</span>
            </div>
            <div class="ttcs-progress-track">
                <div class="ttcs-progress-fill" style="width:${pct}%"></div>
            </div>
            ${p.current_path ? `<div class="ttcs-path-preview" title="${escapeHtml(p.current_path)}">${escapeHtml(p.current_path)}</div>` : ''}
        </div>
    `;
}

function renderOnboardingHtml() {
    return `
        <div class="ttcs-card">
            <div class="ttcs-section-title">首次配置引导（3 步启用云端中心）</div>
            <div class="ttcs-muted">
                <div><span class="ttcs-step-num">1</span>在服务端运行 <code>tt-sync pair open --rw</code> 获取一次性配对链接。</div>
                <div style="margin-top:4px;"><span class="ttcs-step-num">2</span>把链接粘贴到下方完成绑定（自动开启安全策略：仅增量、优先保留较新文件）。</div>
                <div style="margin-top:4px;"><span class="ttcs-step-num">3</span>绑定成功后点一次「立即双向对齐」确认连通，即可按需开启无感同步。</div>
            </div>
            <input type="text" class="ttcs-input" id="ttcs-pair-input" placeholder="粘贴 tauritavern://tt-sync/pair?v=2&..." />
            <div class="ttcs-actions">
                <button type="button" class="ttcs-btn ttcs-btn-primary" id="ttcs-pair-submit">绑定云端中心</button>
                ${state.servers.length > 0 ? '<button type="button" class="ttcs-btn" id="ttcs-pair-cancel">返回</button>' : ''}
            </div>
        </div>
    `;
}

function renderAll() {
    ensureUIElements();
    renderPillOnly();

    backdropEl.classList.toggle('ttcs-hidden', !state.panelOpen);
    if (!state.panelOpen) return;

    const server = getSelectedServer();
    const badgeClass = state.statusTone === 'error' ? 'is-err' : state.statusTone === 'idle' ? '' : 'is-warn';
    const supportedIds = state.catalog?.supported_dataset_ids || getEffectiveDatasetIds();
    const activeIds = new Set(getEffectiveDatasetIds());

    const dirtyLabels = Array.from(state.localDirtyLabels);
    const dirtyHint = state.localDirtyCount > 0
        ? `本机自上次同步后有 ${state.localDirtyCount} 次聊天变动${dirtyLabels.length ? `（${dirtyLabels.slice(0, 3).join('、')}）` : ''}`
        : '本机暂无未同步的新改动';

    panelEl.innerHTML = `
        <div class="ttcs-header">
            <div class="ttcs-title-group">
                <span>TT 云端同步</span>
                <span class="ttcs-badge ${badgeClass}">${escapeHtml(state.statusText)}</span>
            </div>
            <button type="button" class="ttcs-close-btn" id="ttcs-close" aria-label="关闭">×</button>
        </div>

        ${!state.tauriAvailable ? `
            <div class="ttcs-card">
                <div class="ttcs-muted">未检测到 TauriTavern 运行环境。本扩展直接调用 TT 内置同步引擎，请在 TauriTavern 桌面端或移动端中使用。</div>
            </div>
        ` : (state.showOnboarding || !server) ? renderOnboardingHtml() : `
            <div class="ttcs-card">
                <div class="ttcs-section-title">
                    <span>云端中心</span>
                    <button type="button" class="ttcs-btn" id="ttcs-add-server" style="padding:2px 8px;font-size:11px;">绑定新服务器</button>
                </div>
                ${state.servers.length > 1 ? `
                    <select class="ttcs-select" id="ttcs-server-select">
                        ${state.servers.map((s) => `
                            <option value="${escapeHtml(s.server_device_id)}" ${s.server_device_id === server.server_device_id ? 'selected' : ''}>
                                ${escapeHtml(s.server_device_name)} (${escapeHtml(s.base_url)})
                            </option>
                        `).join('')}
                    </select>
                ` : `
                    <div class="ttcs-row">
                        <strong>${escapeHtml(server.server_device_name || 'TT-Sync')}</strong>
                        <span class="ttcs-muted">${escapeHtml(server.base_url)}</span>
                    </div>
                `}
                <div class="ttcs-row ttcs-muted">
                    <span>上次同步：${escapeHtml(formatTime(server.last_sync_ms))}</span>
                    <span>策略：保留较新 · 不删档</span>
                </div>
                <div class="ttcs-muted">${escapeHtml(dirtyHint)}</div>
            </div>

            <div class="ttcs-actions">
                <button type="button" class="ttcs-btn ttcs-btn-primary" id="ttcs-btn-both" ${state.isSyncing ? 'disabled' : ''}>
                    ${state.isSyncing ? '同步进行中...' : '立即双向对齐'}
                </button>
                <button type="button" class="ttcs-btn" id="ttcs-btn-pull" ${state.isSyncing ? 'disabled' : ''}>仅拉取</button>
                <button type="button" class="ttcs-btn" id="ttcs-btn-push" ${state.isSyncing ? 'disabled' : ''}>仅上传</button>
            </div>

            <div id="ttcs-live-progress"></div>

            ${state.lastError ? `
                <div class="ttcs-card" style="border-color: rgba(255,77,79,0.4);">
                    <div class="ttcs-section-title" style="color:#ff7875;">最近一次报错</div>
                    <div class="ttcs-muted">${escapeHtml(state.lastError)}</div>
                </div>
            ` : ''}

            <div class="ttcs-card">
                <label class="ttcs-toggle-row">
                    <span><strong>无感自动同步</strong>（打开/切回自动拉，聊完静置自动推）</span>
                    <input type="checkbox" id="ttcs-auto-master" ${state.config.autoSyncEnabled ? 'checked' : ''} />
                </label>
                ${state.config.autoSyncEnabled ? `
                    <div class="ttcs-muted" style="display:flex;flex-direction:column;gap:6px;padding-top:4px;border-top:1px solid rgba(255,255,255,0.08);">
                        <label class="ttcs-toggle-row">
                            <span>启动时自动拉取最新</span>
                            <input type="checkbox" id="ttcs-auto-start" ${state.config.autoPullOnStart ? 'checked' : ''} />
                        </label>
                        <label class="ttcs-toggle-row">
                            <span>切回前台自动检查拉取</span>
                            <input type="checkbox" id="ttcs-auto-focus" ${state.config.autoPullOnFocus ? 'checked' : ''} />
                        </label>
                        <label class="ttcs-toggle-row">
                            <span>对话结束后静置 ${state.config.autoPushDebounceSec} 秒自动上传（生成期间暂停）</span>
                            <input type="checkbox" id="ttcs-auto-push" ${state.config.autoPushAfterChat ? 'checked' : ''} />
                        </label>
                    </div>
                ` : `
                    <div class="ttcs-muted">当前为纯手动模式，建议先手动点击「立即双向对齐」跑通两次后再开启。</div>
                `}
            </div>

            <div class="ttcs-card">
                <div class="ttcs-section-title" id="ttcs-toggle-datasets" style="cursor:pointer;">
                    <span>同步范围（已选 ${activeIds.size} 项）</span>
                    <span>${state.showDatasets ? '收起 ▲' : '展开 ▼'}</span>
                </div>
                ${state.showDatasets ? `
                    <div class="ttcs-dataset-grid">
                        ${supportedIds.map((id) => `
                            <label class="ttcs-dataset-item">
                                <input type="checkbox" data-dataset-id="${escapeHtml(id)}" ${activeIds.has(id) ? 'checked' : ''} />
                                <span>${escapeHtml(getDatasetLabel(id))}</span>
                            </label>
                        `).join('')}
                    </div>
                ` : ''}
            </div>

            <div class="ttcs-card">
                <div class="ttcs-section-title">最近同步记录（最多 5 条）</div>
                ${state.logs.length === 0 ? `
                    <div class="ttcs-muted">暂无有文件变动的同步记录。</div>
                ` : `
                    <div class="ttcs-log-list">
                        ${state.logs.map((log, idx) => `
                            <div class="ttcs-log-item">
                                <div class="ttcs-log-head" data-log-toggle="${idx}">
                                    <span>${log.ok ? '✅' : '❌'} ${escapeHtml(log.direction)} · ${escapeHtml(log.trigger)} · ${log.ok ? `${log.filesTotal} 文件 (${formatBytes(log.bytesTotal)})` : escapeHtml(log.error || '失败')}</span>
                                    <span class="ttcs-muted">${escapeHtml(formatTime(log.time))}</span>
                                </div>
                                ${log.safetyNote ? `<div class="ttcs-muted" style="margin-top:4px;color:#5ee384;">${escapeHtml(log.safetyNote)}</div>` : ''}
                                ${log.files && log.files.length > 0 ? `
                                    <div class="ttcs-log-files ttcs-hidden" id="ttcs-log-files-${idx}">
                                        ${log.files.map((f) => `<div>${escapeHtml(f)}</div>`).join('')}
                                    </div>
                                ` : ''}
                            </div>
                        `).join('')}
                    </div>
                `}
            </div>
        `}
    `;

    bindPanelInteractions();
    renderProgressOnly();
}

function bindPanelInteractions() {
    panelEl.querySelector('#ttcs-close')?.addEventListener('click', () => {
        state.panelOpen = false;
        renderAll();
    });

    panelEl.querySelector('#ttcs-add-server')?.addEventListener('click', () => {
        state.showOnboarding = true;
        renderAll();
    });

    panelEl.querySelector('#ttcs-pair-cancel')?.addEventListener('click', () => {
        state.showOnboarding = false;
        renderAll();
    });

    panelEl.querySelector('#ttcs-pair-submit')?.addEventListener('click', () => {
        const input = panelEl.querySelector('#ttcs-pair-input');
        handlePairSubmit(input?.value || '');
    });

    panelEl.querySelector('#ttcs-server-select')?.addEventListener('change', (e) => {
        state.config.selectedServerId = e.target.value;
        saveConfig();
        renderAll();
    });

    panelEl.querySelector('#ttcs-btn-both')?.addEventListener('click', () => runSync('both', '手动'));
    panelEl.querySelector('#ttcs-btn-pull')?.addEventListener('click', () => runSync('pull', '手动'));
    panelEl.querySelector('#ttcs-btn-push')?.addEventListener('click', () => runSync('push', '手动'));

    panelEl.querySelector('#ttcs-auto-master')?.addEventListener('change', (e) => {
        state.config.autoSyncEnabled = Boolean(e.target.checked);
        saveConfig();
        renderAll();
    });

    panelEl.querySelector('#ttcs-auto-start')?.addEventListener('change', (e) => {
        state.config.autoPullOnStart = Boolean(e.target.checked);
        saveConfig();
    });

    panelEl.querySelector('#ttcs-auto-focus')?.addEventListener('change', (e) => {
        state.config.autoPullOnFocus = Boolean(e.target.checked);
        saveConfig();
    });

    panelEl.querySelector('#ttcs-auto-push')?.addEventListener('change', (e) => {
        state.config.autoPushAfterChat = Boolean(e.target.checked);
        saveConfig();
    });

    panelEl.querySelector('#ttcs-toggle-datasets')?.addEventListener('click', () => {
        state.showDatasets = !state.showDatasets;
        renderAll();
    });

    panelEl.querySelectorAll('input[data-dataset-id]').forEach((cb) => {
        cb.addEventListener('change', () => {
            const checked = Array.from(panelEl.querySelectorAll('input[data-dataset-id]:checked'))
                .map((el) => el.getAttribute('data-dataset-id'))
                .filter(Boolean);
            if (checked.length === 0) {
                cb.checked = true;
                showToast('至少需要保留一个同步范围');
                return;
            }
            state.config.datasetIds = checked;
            saveConfig();
            renderAll();
        });
    });

    panelEl.querySelectorAll('[data-log-toggle]').forEach((head) => {
        head.addEventListener('click', () => {
            const idx = head.getAttribute('data-log-toggle');
            panelEl.querySelector(`#ttcs-log-files-${idx}`)?.classList.toggle('ttcs-hidden');
        });
    });
}

// -------------------- Bootstrap --------------------

async function init() {
    ensureUIElements();
    bindSillyTavernEvents();
    await bindTauriSyncEvents();
    await refreshServerAndCatalog();

    if (state.tauriAvailable && state.config.autoSyncEnabled && state.config.autoPullOnStart && getSelectedServer()) {
        setTimeout(() => {
            triggerAutoPull('启动自动');
        }, 2500);
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => init());
} else {
    init();
}
