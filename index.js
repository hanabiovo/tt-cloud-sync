// TT Cloud Sync (tt-cloud-sync) v0.10.0
// Single-source-of-truth cloud sync frontend extension for TauriTavern (powered by TT-Sync).

const STORAGE_CONFIG_KEY = 'tt_cloud_sync_config_v1';
const STORAGE_LOGS_KEY = 'tt_cloud_sync_logs_v1';
const STORAGE_DIRTY_KEY = 'tt_cloud_sync_dirty_v1';
const STORAGE_TOMBSTONE_KEY = 'tt_cloud_sync_tombstones_v1';
const STORAGE_DEVICE_KEY = 'tt_cloud_sync_device_v1';
const POST_RELOAD_GUARD_KEY = 'tt_cloud_sync_post_reload_ts';
const POST_RELOAD_GUARD_TTL_MS = 15_000;
const MAX_LOGS = 10;
const FOCUS_PULL_COOLDOWN_MS = 20_000;
const FOCUS_NETWORK_WAKE_DELAY_MS = 1_800;
const AUTO_RETRY_DELAY_MS = 4_000;

const PHASE_LABELS = {
    Scanning: '扫描文件',
    Diffing: '比对差异',
    Downloading: '正在下载',
    Uploading: '正在上传',
    Deleting: '清理文件',
};

// Matches TauriTavern's native dataset categorization & Chinese labels
const DATASET_GROUPS = [
    {
        id: 'core',
        shortTitle: '核心',
        title: '核心',
        items: [
            { id: 'settings.core', label: '核心设置' },
            { id: 'settings.appearance', label: '当前外观与主题' },
            { id: 'settings.presets', label: '当前预设与提示词' },
            { id: 'settings.layout', label: '当前布局' },
            { id: 'chat.character.history', label: '角色聊天' },
            { id: 'chat.group.metadata', label: '群组元数据' },
            { id: 'chat.group.history', label: '群聊' },
            { id: 'character.cards', label: '角色卡' },
            { id: 'character.avatars', label: '用户设定' },
            { id: 'world.info', label: '世界信息' },
            { id: 'quick.replies', label: '快速回复' },
        ],
    },
    {
        id: 'presets',
        shortTitle: '预设',
        title: '预设与提示词',
        items: [
            { id: 'preset.openai', label: 'OpenAI 预设' },
            { id: 'preset.novelai', label: 'NovelAI 预设' },
            { id: 'preset.textgen', label: 'TextGen 预设' },
            { id: 'preset.kobold', label: 'KoboldAI 预设' },
            { id: 'prompt.instruct', label: '指令提示词' },
            { id: 'prompt.context', label: '上下文提示词' },
            { id: 'prompt.sysprompt', label: '系统提示词' },
            { id: 'prompt.reasoning', label: '推理提示词' },
        ],
    },
    {
        id: 'media',
        shortTitle: '媒体',
        title: '外观、媒体与文件',
        items: [
            { id: 'ui.themes', label: '界面主题' },
            { id: 'ui.moving', label: '自定义布局 (MovingUI)' },
            { id: 'media.backgrounds', label: '背景图片' },
            { id: 'media.assets', label: '角色素材与资源' },
            { id: 'media.thumbnails', label: '缩略图缓存' },
            { id: 'media.user_images', label: '用户图片' },
            { id: 'user.files', label: '用户文件' },
            { id: 'user.workflows', label: '用户工作流' },
        ],
    },
    {
        id: 'extensions',
        shortTitle: '扩展',
        title: '扩展与本地数据',
        items: [
            { id: 'extensions.local', label: '本地扩展' },
            { id: 'extensions.third_party', label: '第三方扩展' },
            { id: 'extensions.sources', label: '扩展源配置' },
            { id: 'extensions.store', label: '扩展存储数据' },
            { id: 'database', label: '数据库' },
            { id: 'vectors', label: '向量知识库' },
            { id: 'backups', label: '本地备份' },
        ],
    },
    {
        id: 'agent',
        shortTitle: 'Agent',
        title: 'Agent 工作区',
        items: [
            { id: 'agent.profiles', label: 'Agent 配置档' },
            { id: 'agent.llm_connections', label: 'Agent 模型连接' },
            { id: 'agent.skills', label: 'Agent 技能' },
            { id: 'agent.persistent_state', label: 'Agent 持久状态' },
            { id: 'agent.run_journal', label: 'Agent 运行日志' },
            { id: 'agent.run_context', label: 'Agent 运行上下文' },
            { id: 'agent.run_workspace_projection', label: 'Agent 工作区摘要' },
            { id: 'agent.run_tool_io', label: 'Agent 工具输入输出' },
            { id: 'agent.workspace_outputs', label: 'Agent 产出文件' },
            { id: 'agent.workspace_scratch', label: 'Agent 临时草稿' },
            { id: 'agent.tasks', label: 'Agent 任务清单' },
            { id: 'agent.model_responses', label: 'Agent 模型原始响应' },
            { id: 'agent.checkpoints', label: 'Agent 检查点' },
        ],
    },
    {
        id: 'sensitive',
        shortTitle: '敏感',
        title: '敏感配置',
        items: [
            { id: 'secrets.api_keys', label: 'API 密钥' },
        ],
    },
];

// Scenario-based presets: Daily / Full Migration / Chat Only
const DAILY_PRESET_IDS = [
    'chat.character.history',
    'chat.group.metadata',
    'chat.group.history',
    'character.cards',
    'character.avatars',
    'world.info',
    'quick.replies',
];

const CHAT_ONLY_PRESET_IDS = [
    'chat.character.history',
    'chat.group.metadata',
    'chat.group.history',
];

const FULL_MIGRATION_EXCLUDE_PREFIXES = ['extensions.', 'agent.', 'secrets.'];
const FULL_MIGRATION_EXCLUDE_IDS = new Set(['media.thumbnails', 'backups', 'vectors']);

const SETUP_GUIDE_URL = 'https://github.com/hanabiovo/tt-cloud-sync/blob/main/docs/tt-sync-server-setup.md';

const DEFAULT_CONFIG = {
    selectedServerId: '',
    autoSyncEnabled: false,
    autoPullOnStart: true,
    autoPullOnFocus: true,
    autoPushAfterChat: true,
    autoPushDebounceSec: 15,
    datasetIds: null,
    datasetPolicyVersion: 1,
    showFloatingPill: true,
    historyApiUrl: '',
    historyApiToken: '',
};

const initialDirty = loadDirtyState();
const initialServerBuckets = loadServerBuckets();
const localDevice = loadOrCreateDeviceIdentity();

const state = {
    config: loadConfig(),
    logs: loadLogs(),
    deviceId: localDevice.deviceId,
    deviceName: localDevice.deviceName,
    tauriAvailable: false,
    servers: [],
    catalog: null,
    activeTab: 'sync', // sync | scope | logs | server
    isSyncing: false,
    isGenerating: false,
    isApplyingRemoteDelete: false,
    deleteJobs: new Map(),
    pendingAutoPush: false,
    review: null,
    pendingAutoPull: false,
    needsReloadAfterPull: false,
    dirtyDatasets: initialDirty.dirtyDatasets, // { [datasetId]: { seq, uploadedSeq } }
    dirtyChatPaths: new Set(initialDirty.dirtyChatPaths), // exact relative chat paths with unpushed local edits
    localDirtyLabels: new Set(initialDirty.localDirtyLabels),
    offlineDirtyGuard: initialDirty.offlineDirtyGuard,
    serverBuckets: initialServerBuckets, // Server-specific queues, cursors and verified file revisions.
    tombstoneConflictNote: '',
    remoteTombstoneConflicts: [],
    unverifiedChatPaths: [],
    activeSpecialPanel: '', // '' | 'mirror' | 'rollback'
    rollbackSubTab: 'trash', // 'trash' | 'history'
    mirrorScopeMode: 'chat', // 'chat' | 'selected'
    confirmMirrorDirection: '', // '' | 'push' | 'pull'
    confirmUnpairServerId: '',
    historyLoading: false,
    historyError: '',
    historyCommits: [],
    trashLoading: false,
    trashError: '',
    trashItems: [],
    confirmTrashRestoreId: '',
    restoringTrashId: '',
    expandedCommits: new Set(),
    confirmRestoreKey: '', // `${hash}::${path}`
    restoringKey: '',
    lastFocusPullAt: 0,
    pushDebounceTimer: null,
    scheduledPushServerId: '',
    scheduledPushDatasetIds: null,
    retryTimer: null,
    activeDirection: null,
    activePaths: new Set(),
    progress: null,
    panelOpen: false,
    statusTone: 'unconfigured',
    statusText: '未绑定',
    lastError: '',
    lastSyncBanner: null,
    scopeSearch: '',
    scopeCategoryTab: 'all', // 'all' or group.id
    collapsedGroups: new Set(),
    nativeAutoSyncEnabled: false,
    focusPullTimer: null,
    nativePopupObserver: null,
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
            return ctx.characters[ctx.characterId]?.name || '';
        }
    } catch {
        // ignore
    }
    return '';
}

function getCurrentChatFileHint() {
    const ctx = getSTContext();
    return ctx ? String(ctx.chatId || '').trim() : '';
}

// -------------------- Storage & Formatting --------------------

function loadConfig() {
    try {
        const raw = localStorage.getItem(STORAGE_CONFIG_KEY);
        if (!raw) return { ...DEFAULT_CONFIG };
        return { ...DEFAULT_CONFIG, ...JSON.parse(raw) };
    } catch {
        return { ...DEFAULT_CONFIG };
    }
}

function loadDirtyState() {
    try {
        const raw = localStorage.getItem(STORAGE_DIRTY_KEY);
        if (!raw) {
            return { dirtyDatasets: {}, dirtyChatPaths: [], localDirtyLabels: [], offlineDirtyGuard: false };
        }
        const p = JSON.parse(raw);
        const dirtyDatasets = isPlainObject(p.dirtyDatasets) ? p.dirtyDatasets : {};
        // Backward-compat migration from v0.8.0 scalar localEditSeq
        if (Object.keys(dirtyDatasets).length === 0 && Number(p.localEditSeq || 0) > Number(p.uploadedEditSeq || 0)) {
            dirtyDatasets['chat.character.history'] = {
                seq: Number(p.localEditSeq),
                uploadedSeq: Number(p.uploadedEditSeq || 0),
            };
        }
        return {
            dirtyDatasets,
            dirtyChatPaths: Array.isArray(p.dirtyChatPaths) ? p.dirtyChatPaths : [],
            localDirtyLabels: Array.isArray(p.localDirtyLabels) ? p.localDirtyLabels.slice(0, 10) : [],
            offlineDirtyGuard: Boolean(p.offlineDirtyGuard),
        };
    } catch {
        return { dirtyDatasets: {}, dirtyChatPaths: [], localDirtyLabels: [], offlineDirtyGuard: false };
    }
}

function saveDirtyState() {
    try {
        localStorage.setItem(STORAGE_DIRTY_KEY, JSON.stringify({
            dirtyDatasets: state.dirtyDatasets,
            dirtyChatPaths: Array.from(state.dirtyChatPaths),
            localDirtyLabels: Array.from(state.localDirtyLabels).slice(0, 10),
            offlineDirtyGuard: state.offlineDirtyGuard,
        }));
    } catch {
        // ignore
    }
}

function getPendingDirtyCount(datasetIds = null) {
    let total = 0;
    for (const [dsId, entry] of Object.entries(state.dirtyDatasets)) {
        if (Array.isArray(datasetIds) && !datasetIds.includes(dsId)) continue;
        total += Math.max(0, Number(entry?.seq || 0) - Number(entry?.uploadedSeq || 0));
    }
    return total;
}

function hasUnpushedEdits(datasetIds = null) {
    return getPendingDirtyCount(datasetIds) > 0;
}

function getDirtyDatasetIds() {
    return Object.entries(state.dirtyDatasets)
        .filter(([, entry]) => Number(entry?.seq || 0) > Number(entry?.uploadedSeq || 0))
        .map(([dsId]) => dsId);
}

function snapshotDirtySeqs(datasetIds) {
    const snap = {};
    for (const dsId of datasetIds) {
        if (state.dirtyDatasets[dsId]) {
            snap[dsId] = Number(state.dirtyDatasets[dsId].seq || 0);
        }
    }
    return snap;
}

function acknowledgeUploadedSeqs(snap, syncedDatasetIds) {
    for (const dsId of syncedDatasetIds) {
        const entry = state.dirtyDatasets[dsId];
        if (!entry) continue;
        const ackSeq = Number(snap[dsId] || 0);
        if (ackSeq > Number(entry.uploadedSeq || 0)) {
            entry.uploadedSeq = ackSeq;
        }
    }
    if (!hasUnpushedEdits(['chat.character.history'])) {
        for (const p of Array.from(state.dirtyChatPaths)) {
            if (p.startsWith('default-user/chats/')) state.dirtyChatPaths.delete(p);
        }
    }
    if (!hasUnpushedEdits(['chat.group.history'])) {
        for (const p of Array.from(state.dirtyChatPaths)) {
            if (p.startsWith('default-user/group chats/')) state.dirtyChatPaths.delete(p);
        }
    }
    if (!hasUnpushedEdits()) {
        state.localDirtyLabels.clear();
        state.offlineDirtyGuard = false;
    }
    saveDirtyState();
}

function detectDeviceName() {
    const ua = navigator.userAgent || '';
    if (/Android/i.test(ua)) return 'Android 手机';
    if (/iPhone|iPad|iPod/i.test(ua)) return 'iOS 设备';
    if (/Windows/i.test(ua)) return 'Windows 桌面';
    if (/Macintosh|Mac OS/i.test(ua)) return 'Mac 桌面';
    return 'TauriTavern 设备';
}

function loadOrCreateDeviceIdentity() {
    try {
        const raw = localStorage.getItem(STORAGE_DEVICE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw);
            if (parsed?.deviceId) {
                return {
                    deviceId: String(parsed.deviceId),
                    deviceName: String(parsed.deviceName || detectDeviceName()),
                };
            }
        }
    } catch {
        // ignore
    }
    const created = {
        deviceId: `dev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
        deviceName: detectDeviceName(),
    };
    try {
        localStorage.setItem(STORAGE_DEVICE_KEY, JSON.stringify(created));
    } catch {
        // ignore
    }
    return created;
}

function emptyServerBucket() {
    return {
        pendingDeletes: [],
        appliedTombstoneIds: [],
        cursors: {},
        verified: true,
        fileRevisions: {},
        deleteConflicts: [],
    };
}

function loadServerBuckets() {
    try {
        const raw = localStorage.getItem(STORAGE_TOMBSTONE_KEY);
        if (!raw) return {};
        const p = JSON.parse(raw);
        if (isPlainObject(p.buckets)) {
            for (const b of Object.values(p.buckets)) {
                if (b.verified === true) continue;
                // 0.9.1 cached the entire remote list, including versions never seen locally.
                b.fileRevisions = {};
                b.cursors = {};
                b.deleteConflicts = [...(b.deleteConflicts || []), ...(b.pendingDeletes || []).map(item => ({
                    item, opId: item.opId, path: item.path, error: '旧版删除队列缺少可信基线，请重新确认。'
                }))];
                b.pendingDeletes = [];
                b.verified = true;
            }
            return p.buckets;
        }
        return {};
    } catch {
        return {};
    }
}

function getServerBucket(serverId) {
    if (!serverId) return emptyServerBucket();
    if (!state.serverBuckets[serverId]) {
        state.serverBuckets[serverId] = emptyServerBucket();
    }
    const b = state.serverBuckets[serverId];
    if (!Array.isArray(b.pendingDeletes)) b.pendingDeletes = [];
    if (!Array.isArray(b.appliedTombstoneIds)) b.appliedTombstoneIds = [];
    if (!isPlainObject(b.fileRevisions)) b.fileRevisions = {};
    if (!isPlainObject(b.cursors)) b.cursors = {};
    if (!Array.isArray(b.deleteConflicts)) b.deleteConflicts = [];
    return b;
}

function saveServerBuckets() {
    try {
        const trimmed = {};
        for (const [sid, b] of Object.entries(state.serverBuckets)) {
            trimmed[sid] = {
                pendingDeletes: b.pendingDeletes || [],
                appliedTombstoneIds: (b.appliedTombstoneIds || []).slice(-500),
                cursors: b.cursors || {},
                verified: true,
                fileRevisions: b.fileRevisions || {},
                deleteConflicts: b.deleteConflicts || [],
            };
        }
        localStorage.setItem(STORAGE_TOMBSTONE_KEY, JSON.stringify({ buckets: trimmed }));
    } catch (err) {
        state.tombstoneConflictNote = '本机无法保存删除队列，请检查存储空间。';
        console.warn('[tt-cloud-sync] failed to persist sync metadata', err);
    }
}

function getCurrentCharacterDir() {
    const ctx = getSTContext();
    if (!ctx) return '';
    try {
        if (ctx.characterId === undefined || ctx.characterId === null) return '';
        const ch = ctx.characters?.[ctx.characterId];
        if (!ch) return '';
        if (ch.avatar) return String(ch.avatar).replace(/\.[^/.]+$/, '');
        return String(ch.name || '').trim();
    } catch {
        return '';
    }
}

function getCurrentChatRelPath() {
    const ctx = getSTContext();
    if (!ctx) return '';
    const rawChat = String(ctx.chatId || '').trim();
    if (!rawChat) return '';
    const fname = rawChat.endsWith('.jsonl') ? rawChat : `${rawChat}.jsonl`;
    if (ctx.groupId) {
        return `default-user/group chats/${fname}`;
    }
    const cdir = getCurrentCharacterDir();
    if (!cdir) return '';
    return `default-user/chats/${cdir}/${fname}`;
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

function saveLogs() {
    try {
        localStorage.setItem(STORAGE_LOGS_KEY, JSON.stringify(state.logs));
    } catch {
        // ignore
    }
}

function appendLog(entry) {
    state.logs = [entry, ...state.logs].slice(0, MAX_LOGS);
    saveLogs();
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

function formatRelativeTime(ts) {
    if (!ts) return '从未';
    const d = new Date(ts);
    if (Number.isNaN(d.getTime())) return '未知';
    const diffSec = Math.floor((Date.now() - d.getTime()) / 1000);
    if (diffSec < 10) return '刚刚';
    if (diffSec < 60) return `${diffSec} 秒前`;
    const diffMin = Math.floor(diffSec / 60);
    if (diffMin < 60) return `${diffMin} 分钟前`;
    const diffHour = Math.floor(diffMin / 60);
    if (diffHour < 24) return `${diffHour} 小时前`;
    const diffDay = Math.floor(diffHour / 24);
    if (diffDay === 1) {
        const pad = (v) => String(v).padStart(2, '0');
        return `昨天 ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    }
    if (diffDay < 7) return `${diffDay} 天前`;
    return formatTime(ts);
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

// -------------------- Dataset Catalog Helpers --------------------

function getSupportedDatasetIds() {
    if (Array.isArray(state.catalog?.supported_dataset_ids) && state.catalog.supported_dataset_ids.length > 0) {
        return state.catalog.supported_dataset_ids;
    }
    return DATASET_GROUPS.flatMap((g) => g.items.map((item) => item.id));
}

function getGroupedDatasets() {
    const supportedSet = new Set(getSupportedDatasetIds());
    const seen = new Set();
    const groups = [];

    for (const group of DATASET_GROUPS) {
        const items = group.items.filter((item) => {
            if (!supportedSet.has(item.id)) return false;
            seen.add(item.id);
            return true;
        });
        if (items.length > 0) {
            groups.push({ id: group.id, shortTitle: group.shortTitle || group.title, title: group.title, items });
        }
    }

    const extra = Array.from(supportedSet)
        .filter((id) => !seen.has(id))
        .map((id) => ({ id, label: id }));
    if (extra.length > 0) {
        groups.push({ id: 'other', shortTitle: '其他', title: '其他数据集', items: extra });
    }

    return groups;
}

function getFullMigrationDatasetIds() {
    return getSupportedDatasetIds().filter((id) =>
        !FULL_MIGRATION_EXCLUDE_IDS.has(id)
        && !FULL_MIGRATION_EXCLUDE_PREFIXES.some((prefix) => id.startsWith(prefix)),
    );
}

function getEffectiveDatasetIds() {
    const supportedSet = new Set(getSupportedDatasetIds());
    if (Array.isArray(state.config.datasetIds)) {
        return state.config.datasetIds.filter((id) => supportedSet.has(id));
    }
    const daily = DAILY_PRESET_IDS.filter((id) => supportedSet.has(id));
    if (daily.length > 0) return daily;
    return state.catalog?.default_dataset_ids || ['chat.character.history'];
}

function applyDatasetPreset(presetKey) {
    const supported = getSupportedDatasetIds();
    const supportedSet = new Set(supported);
    let next = [];

    if (presetKey === 'daily') {
        next = DAILY_PRESET_IDS.filter((id) => supportedSet.has(id));
    } else if (presetKey === 'migrate') {
        next = getFullMigrationDatasetIds();
    } else if (presetKey === 'chat') {
        next = CHAT_ONLY_PRESET_IDS.filter((id) => supportedSet.has(id));
    } else if (presetKey === 'all') {
        next = [...supported];
    }

    if (next.length === 0) {
        showToast('当前环境没有匹配该预设的数据集');
        return;
    }

    state.config.datasetIds = next;
    saveConfig();
    renderAll();
}

function detectActivePreset(selectedSet) {
    const supported = getSupportedDatasetIds();
    const supportedSet = new Set(supported);
    const sameSet = (arr) => {
        const valid = arr.filter((id) => supportedSet.has(id));
        return valid.length > 0 && valid.length === selectedSet.size && valid.every((id) => selectedSet.has(id));
    };

    if (sameSet(supported)) return 'all';
    if (sameSet(DAILY_PRESET_IDS)) return 'daily';
    if (sameSet(getFullMigrationDatasetIds())) return 'migrate';
    if (sameSet(CHAT_ONLY_PRESET_IDS)) return 'chat';
    return '';
}

function getSelectedServer() {
    if (!state.servers.length) return null;
    if (state.config.selectedServerId) {
        return state.servers.find((s) => s.server_device_id === state.config.selectedServerId) || null;
    }
    return !state.config.requireServerChoice && state.servers.length === 1 ? state.servers[0] : null;
}

function buildSyncOptions(overrideDatasetIds = null) {
    const datasetIds = Array.isArray(overrideDatasetIds) && overrideDatasetIds.length > 0
        ? overrideDatasetIds
        : getEffectiveDatasetIds();
    return {
        selection: {
            policy_version: state.catalog?.policy_version || state.config.datasetPolicyVersion || 1,
            dataset_ids: datasetIds,
        },
        overwrite_policy: 'prefer-newer',
        require_bundle_zstd: false,
    };
}

function inferDatasetIdFromPath(relPath) {
    const p = String(relPath || '');
    if (p.startsWith('default-user/chats/')) return 'chat.character.history';
    if (p.startsWith('default-user/group chats/')) return 'chat.group.history';
    if (p.startsWith('default-user/groups/')) return 'chat.group.metadata';
    if (p.startsWith('default-user/characters/')) return 'character.cards';
    if (p.startsWith('default-user/User Avatars/') || p === 'default-user/settings/persona-state.json') return 'character.avatars';
    if (p.startsWith('default-user/worlds/')) return 'world.info';
    if (p.startsWith('default-user/OpenAI Settings/')) return 'preset.openai';
    if (p.startsWith('default-user/NovelAI Settings/')) return 'preset.novelai';
    if (p.startsWith('default-user/TextGen Settings/')) return 'preset.textgen';
    if (p.startsWith('default-user/KoboldAI Settings/')) return 'preset.kobold';
    if (p.startsWith('default-user/instruct/')) return 'prompt.instruct';
    if (p.startsWith('default-user/context/')) return 'prompt.context';
    if (p.startsWith('default-user/sysprompt/')) return 'prompt.sysprompt';
    if (p.startsWith('default-user/reasoning/')) return 'prompt.reasoning';
    if (p.startsWith('default-user/QuickReplies/')) return 'quick.replies';
    if (p.startsWith('default-user/themes/')) return 'ui.themes';
    if (p.startsWith('default-user/movingUI/')) return 'ui.moving';
    if (p === 'default-user/settings/appearance.json' || p === 'default-user/settings/dynamic-theme.json') return 'settings.appearance';
    if (p === 'default-user/settings/presets.json') return 'settings.presets';
    if (p === 'default-user/settings/layout.json') return 'settings.layout';
    if (p === 'default-user/settings.json' || p === 'default-user/tauritavern-settings.json' || p === 'default-user/image-metadata.json') return 'settings.core';
    if (p.startsWith('default-user/user/files/')) return 'user.files';
    if (p.startsWith('default-user/user/workflows/')) return 'user.workflows';
    return null;
}

// -------------------- Server & Catalog Loading --------------------

async function refreshServerAndCatalog() {
    state.tauriAvailable = Boolean(getTauriCore()?.invoke);
    if (!state.tauriAvailable) {
        state.statusTone = 'error';
        state.statusText = '仅支持 TT';
        renderAll();
        return;
    }

    try {
        const [servers, catalog, nativeAuto] = await Promise.all([
            tauriInvoke('tt_sync_list_servers'),
            tauriInvoke('sync_get_dataset_catalog').catch(() => null),
            tauriInvoke('sync_automation_get_config').catch(() => null),
        ]);
        state.nativeAutoSyncEnabled = Boolean(nativeAuto?.enabled);
        state.servers = Array.isArray(servers) ? servers : [];
        if (catalog) {
            state.catalog = catalog;
            state.config.datasetPolicyVersion = catalog.policy_version || 1;
            if (!Array.isArray(state.config.datasetIds)) {
                const supportedSet = new Set(catalog.supported_dataset_ids || []);
                const daily = DAILY_PRESET_IDS.filter((id) => supportedSet.has(id));
                state.config.datasetIds = daily.length > 0 ? daily : (catalog.default_dataset_ids || ['chat.character.history']);
                saveConfig();
            }
        }

        if (state.servers.length > 0) {
            const exists = state.servers.some((s) => s.server_device_id === state.config.selectedServerId);
            if (!exists) {
                if (state.config.selectedServerId) {
                    clearAutoTimers();
                    state.config.requireServerChoice = true;
                    state.config.selectedServerId = '';
                    state.config.autoSyncEnabled = false;
                    saveConfig();
                } else if (!state.config.requireServerChoice && state.servers.length === 1) {
                    state.config.selectedServerId = state.servers[0].server_device_id;
                    saveConfig();
                }
            }
            const activeIds = getEffectiveDatasetIds();
            if (!activeIds.includes('settings.core') && state.dirtyDatasets['settings.core']) {
                delete state.dirtyDatasets['settings.core'];
                state.localDirtyLabels.delete('设置');
                saveDirtyState();
            }
            if (!state.isSyncing) {
                if (!getSelectedServer()) {
                    state.statusTone = 'pending';
                    state.statusText = '待选服';
                } else if (onlyCardPending(activeIds) && autoPullScope(activeIds).length) {
                    state.statusTone = 'pending';
                    state.statusText = '角色卡待核对';
                } else if (state.offlineDirtyGuard) {
                    state.statusTone = 'pending';
                    state.statusText = '待确认';
                } else if (hasUnpushedEdits(activeIds)) {
                    state.statusTone = 'pending';
                    state.statusText = '待确认';
                } else {
                    state.statusTone = 'idle';
                    state.statusText = '已连接';
                }
            }
        } else {
            state.activeTab = 'server';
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

// -------------------- Suppress Native TT-Sync Progress Modal --------------------

function isNativeSyncProgressElement(el) {
    if (!(el instanceof Element)) return false;
    if (el.closest('.ttcs-backdrop') || el.classList.contains('ttcs-backdrop')) return false;
    if (el.id === 'sheld' || el.id === 'form_sheld' || el.id === 'top-bar' || el.id === 'chat') return false;
    const text = el.textContent || '';
    if (text.length > 400) return false;
    return text.includes('TT-Sync progress')
        || (text.includes('Phase:') && text.includes('Bytes:'));
}

function findModalRoot(el) {
    const dialog = el.closest('dialog');
    if (dialog && !dialog.closest('.ttcs-backdrop')) return dialog;

    let cur = el;
    for (let i = 0; i < 4 && cur.parentElement && cur.parentElement !== document.body; i++) {
        const parent = cur.parentElement;
        if ((parent.textContent || '').length > 500) break;
        const pos = window.getComputedStyle(parent).position;
        if (pos === 'fixed' || parent.classList.contains('popup_outer') || parent.id === 'shadow_popup') {
            return parent;
        }
        cur = parent;
    }
    return cur;
}

function suppressMatchingNativePopups() {
    const candidates = document.querySelectorAll('dialog, [role="dialog"], .popup, .popup_outer, #shadow_popup, body > div');
    candidates.forEach((el) => {
        if (isNativeSyncProgressElement(el)) {
            const root = findModalRoot(el);
            root.classList.add('ttcs-suppressed-popup');
            if (typeof root.close === 'function' && root.open) {
                try { root.close(); } catch { /* ignore */ }
            }
        }
    });
}

function startSuppressingNativeProgressPopup() {
    document.body.classList.add('ttcs-syncing-active');
    suppressMatchingNativePopups();
    if (state.nativePopupObserver) return;
    state.nativePopupObserver = new MutationObserver(() => {
        suppressMatchingNativePopups();
    });
    state.nativePopupObserver.observe(document.body, {
        childList: true,
        subtree: true,
        characterData: true,
    });
}

function stopSuppressingNativeProgressPopup() {
    setTimeout(() => {
        if (state.isSyncing) return;
        suppressMatchingNativePopups();
        if (state.nativePopupObserver) {
            state.nativePopupObserver.disconnect();
            state.nativePopupObserver = null;
        }
        document.body.classList.remove('ttcs-syncing-active');
    }, 650);
}

// -------------------- Core Sync Engine --------------------

async function runSingleOperation(direction, server, mode = 'Incremental', overrideDatasetIds = null) {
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
        mode,
        options: buildSyncOptions(overrideDatasetIds),
    });

    return { report, files: Array.from(state.activePaths) };
}

function summarizeReport(direction, report, files, triggerLabel, mode = 'Incremental') {
    const result = report?.result || {};
    const status = result.status || 'unknown';
    const now = Date.now();
    const isMirror = mode === 'Mirror';
    const dirLabel = isMirror
        ? (direction === 'pull' ? '镜像拉取' : '镜像上传')
        : (direction === 'pull' ? '拉取' : '上传');

    if (status === 'completed' && Number.isSafeInteger(result.summary?.files_total) && result.summary.files_total >= 0) {
        const summary = result.summary;
        if (summary.files_total > 0 || summary.files_deleted > 0) {
            appendLog({
                time: now,
                ok: true,
                direction: dirLabel,
                trigger: triggerLabel,
                filesTotal: summary.files_total || 0,
                filesDeleted: summary.files_deleted || 0,
                bytesTotal: summary.bytes_total || 0,
                files: files.slice(0, 40),
                safetyNote: '',
            });
        }
        return {
            ok: true,
            filesTotal: summary.files_total || 0,
            filesDeleted: summary.files_deleted || 0,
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
            filesDeleted: 0,
            bytesTotal: 0,
            files: files.slice(0, 20),
            error: friendly,
            safetyNote,
        });
        return { ok: false, error: friendly, rawError: result.message, safetyNote, files };
    }



    const unexpectedMsg = `同步返回异常状态（${status}）`;
    appendLog({
        time: now,
        ok: false,
        direction: dirLabel,
        trigger: triggerLabel,
        filesTotal: 0,
        filesDeleted: 0,
        bytesTotal: 0,
        files: [],
        error: unexpectedMsg,
        safetyNote: '',
    });
    return { ok: false, error: unexpectedMsg, safetyNote: '', files };
}

function isUserActivelyEditing() {
    try {
        const sendBox = typeof document.getElementById === 'function' ? document.getElementById('send_textarea') : null;
        if (sendBox && typeof sendBox.value === 'string' && sendBox.value.trim().length > 0) {
            return true;
        }
        const active = document.activeElement;
        if (!active || active === document.body || active === document.documentElement) return false;
        if (typeof active.closest === 'function' && active.closest('#ttcs-panel-backdrop')) return false;
        const tag = String(active.tagName || '').toUpperCase();
        if (tag === 'TEXTAREA') return !active.readOnly && !active.disabled;
        if (tag === 'INPUT') {
            const type = String(active.type || 'text').toLowerCase();
            const nonTextTypes = new Set(['button', 'submit', 'reset', 'checkbox', 'radio', 'range', 'color', 'file', 'hidden', 'image']);
            return !nonTextTypes.has(type) && !active.readOnly && !active.disabled;
        }
        return Boolean(active.isContentEditable);
    } catch {
        return false;
    }
}

function triggerSafePageReload() {
    try {
        if (typeof sessionStorage !== 'undefined' && sessionStorage?.setItem) {
            sessionStorage.setItem(POST_RELOAD_GUARD_KEY, String(Date.now()));
        }
    } catch {
        // ignore
    }
    if (typeof window.location?.reload === 'function') {
        window.location.reload();
    }
}

function consumePostReloadGuard() {
    try {
        if (typeof sessionStorage === 'undefined' || !sessionStorage?.getItem) return false;
        const raw = sessionStorage.getItem(POST_RELOAD_GUARD_KEY);
        if (!raw) return false;
        if (typeof sessionStorage.removeItem === 'function') {
            sessionStorage.removeItem(POST_RELOAD_GUARD_KEY);
        }
        const ts = Number(raw);
        return Number.isFinite(ts) && ts > 0 && (Date.now() - ts) < POST_RELOAD_GUARD_TTL_MS;
    } catch {
        return false;
    }
}

async function handlePostPullRefresh(pulledCount, pulledPaths, silent = false, pulledDatasetIds = []) {
    if (pulledCount <= 0) return;

    const ctx = getSTContext();
    const uniquePaths = Array.from(new Set((pulledPaths || []).filter(Boolean)));
    const scopeIds = Array.isArray(pulledDatasetIds) && pulledDatasetIds.length
        ? pulledDatasetIds
        : getEffectiveDatasetIds();
    const scopeAllChat = scopeIds.length > 0 && scopeIds.every((id) => CHAT_DATASETS.includes(id));
    const pathsComplete = uniquePaths.length >= pulledCount;
    const pathsAllChat = uniquePaths.length > 0
        && uniquePaths.every((p) => CHAT_DATASETS.includes(inferDatasetIdFromPath(p)));
    const confirmedChatOnly = scopeAllChat || (pathsComplete && pathsAllChat);

    if (confirmedChatOnly) {
        const currentChatRel = getCurrentChatRelPath();
        const chatHint = getCurrentChatFileHint();
        const lowerPaths = uniquePaths.map((p) => String(p).toLowerCase());
        const touchedCurrentChat = !pathsComplete
            || (currentChatRel && lowerPaths.includes(currentChatRel.toLowerCase()))
            || (chatHint && lowerPaths.some((p) => p.includes(chatHint.toLowerCase())));

        if (touchedCurrentChat && !state.isGenerating && !hasUnpushedEdits(CHAT_DATASETS) && typeof ctx?.reloadCurrentChat === 'function') {
            try {
                await ctx.reloadCurrentChat();
                if (!silent) {
                    showToast(`已从云端拉取 ${pulledCount} 个聊天更新并刷新当前会话`);
                }
                return;
            } catch (err) {
                console.warn('[tt-cloud-sync] reloadCurrentChat failed:', err);
            }
        }
        if (!silent) {
            showToast(`已从云端静默同步 ${pulledCount} 个聊天文件`);
        }
        return;
    }

    // Non-chat updates OR incomplete path report with non-chat datasets in scope:
    // Full page reload is required so stale JS memory cannot overwrite freshly pulled disk files.
    const safeToReload = !state.isGenerating
        && !isUserActivelyEditing()
        && !hasUnpushedEdits(getEffectiveDatasetIds());
    if (safeToReload) {
        triggerSafePageReload();
        return;
    }

    state.needsReloadAfterPull = true;
    clearAutoTimers();
    state.statusTone = 'pending';
    state.statusText = '待刷新';
    renderAll();
    showToast(`已拉取 ${pulledCount} 个更新（含角色卡/世界书/设置），已暂停自动上传，请刷新页面生效`, true);
}

function isTransientSyncError(rawMessage) {
    const lower = String(rawMessage || '').toLowerCase();
    return lower.includes('busy')
        || lower.includes('timed out')
        || lower.includes('error sending request')
        || lower.includes('connection')
        || lower.includes('network');
}

function getMirrorTargetDatasetIds() {
    const supportedSet = new Set(getSupportedDatasetIds());
    if (state.mirrorScopeMode === 'chat') {
        return CHAT_ONLY_PRESET_IDS.filter((id) => supportedSet.has(id));
    }
    return getEffectiveDatasetIds();
}

async function runMirrorSync(direction) {
    if (!state.tauriAvailable) {
        showToast('当前不在 TauriTavern 环境中');
        return;
    }
    const server = getSelectedServer();
    if (!server) return;
    if (!server.permissions?.mirror_delete) {
        showToast('当前服务器未开启镜像删除权限');
        return;
    }
    const bucket = getServerBucket(server.server_device_id);
    if (bucket.pendingDeletes.length || bucket.deleteConflicts.length || state.deleteJobs.size || hasUnpushedEdits()) {
        return showToast('请先处理未完成的删除和本地修改，再执行镜像清理');
    }
    if (direction === 'push' && !server.last_sync_ms) {
        showToast('新设备尚未完成过首次同步，已禁止以本机为准清理云端');
        return;
    }
    if (state.isGenerating) {
        showToast('AI 正在生成回复，请等生成结束后再执行清理');
        return;
    }
    if (state.isSyncing) {
        showToast('同步正在进行中，请稍候');
        return;
    }
    const targetIds = getMirrorTargetDatasetIds();
    if (targetIds.length === 0) {
        showToast('请先在「范围」中至少勾选一项要清理的数据');
        return;
    }

    const pushStartSnap = snapshotDirtySeqs(targetIds);
    state.activeSpecialPanel = '';
    state.confirmMirrorDirection = '';
    state.review = null;
    state.isSyncing = true;
    state.lastError = '';
    state.lastSyncBanner = null;
    state.statusTone = 'syncing';
    state.statusText = '清理中';
    startSuppressingNativeProgressPopup();
    renderAll();

    try {
        const { report, files } = await runSingleOperation(direction, server, 'Mirror', targetIds);
        const res = summarizeReport(direction, report, files, '手动清理', 'Mirror');
        if (!res.ok) {
            throw new Error(res.safetyNote ? `${res.error}（${res.safetyNote}）` : res.error);
        }

        const verified = await verifyChatRevisions(server.server_device_id, targetIds, res.files);
        if (direction === 'push') {
            confirmUpload(pushStartSnap, targetIds, res, verified);
        }

        state.statusTone = 'idle';
        state.statusText = '已同步';
        const delCount = res.filesDeleted || 0;
        const syncCount = res.filesTotal || 0;
        const dirText = direction === 'push' ? '已将本机删除同步到云端' : '已按云端清理本机已删文件';
        state.lastSyncBanner = {
            ok: true,
            text: delCount > 0 || syncCount > 0
                ? `${dirText} · 清理 ${delCount} 个 / 同步 ${syncCount} 个文件`
                : `${dirText} · 无需清理`,
            timeMs: Date.now(),
        };
        await refreshServerAndCatalog();

        if (direction === 'pull' && (syncCount > 0 || delCount > 0)) {
            await handlePostPullRefresh(syncCount + delCount, res.files, false);
        } else {
            showToast(state.lastSyncBanner.text);
        }
    } catch (err) {
        const msg = translateSyncError(err?.message || err);
        state.statusTone = 'error';
        state.statusText = '清理失败';
        state.lastError = msg;
        state.lastSyncBanner = {
            ok: false,
            text: `清理失败 · ${msg}`,
            timeMs: Date.now(),
        };
        showToast(`清理失败：${msg}`);
    } finally {
        state.isSyncing = false;
        state.activeDirection = null;
        state.progress = null;
        stopSuppressingNativeProgressPopup();
        renderAll();
    }
}

async function handleRemoveServer(serverId) {
    try {
        await tauriInvoke('tt_sync_remove_server', { server_device_id: serverId });
        state.confirmUnpairServerId = '';
        if (state.config.selectedServerId === serverId) {
            state.config.selectedServerId = '';
            state.config.requireServerChoice = true;
            state.config.autoSyncEnabled = false;
            clearAutoTimers();
            saveConfig();
        }
        showToast('已解绑该服务器');
        await refreshServerAndCatalog();
    } catch (err) {
        showToast(`解绑失败：${translateSyncError(err?.message || err)}`);
    }
}

// -------------------- Cloud History Rollback API --------------------

function getHistoryApiBase() {
    return String(state.config.historyApiUrl || '').trim().replace(/\/+$/, '');
}

function isHistoryApiConfigured() {
    const sid = getSelectedServer()?.server_device_id;
    return Boolean(sid && (!state.config.historyServerId || state.config.historyServerId === sid)
        && getHistoryApiBase() && String(state.config.historyApiToken || '').trim());
}

function formatHistoryFileName(relPath) {
    const clean = String(relPath || '');
    const parts = clean.split('/');
    const file = parts[parts.length - 1] || clean;
    if (clean.startsWith('default-user/worlds/')) return `世界书 · ${file}`;
    if (clean.startsWith('default-user/chats/')) return `聊天 · ${parts[2] || ''} / ${file}`;
    if (clean.startsWith('default-user/group chats/')) return `群聊 · ${file}`;
    if (clean.startsWith('default-user/OpenAI Settings/')) return `预设 · ${file}`;
    if (clean.startsWith('default-user/QuickReplies/')) return `快速回复 · ${file}`;
    if (clean.startsWith('default-user/settings')) return `设置 · ${file}`;
    return file;
}

async function fetchCloudHistory() {
    if (!isHistoryApiConfigured()) return;
    state.historyLoading = true;
    state.historyError = '';
    renderAll();

    try {
        const res = await fetch(`${getHistoryApiBase()}/history?limit=15`, {
            method: 'GET',
            headers: {
                Authorization: `Bearer ${state.config.historyApiToken.trim()}`,
            },
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            throw new Error(data.error || `HTTP ${res.status}`);
        }
        state.historyCommits = Array.isArray(data.commits) ? data.commits : [];
        if (state.historyCommits.length > 0 && state.expandedCommits.size === 0) {
            state.expandedCommits.add(state.historyCommits[0].hash);
        }
    } catch (err) {
        state.historyError = String(err?.message || err);
    } finally {
        state.historyLoading = false;
        renderAll();
    }
}

async function restoreCloudHistoryFile(commitHash, relPath) {
    if (!isHistoryApiConfigured()) return;
    const key = `${commitHash}::${relPath}`;
    state.restoringKey = key;
    state.confirmRestoreKey = '';
    renderAll();

    try {
        const res = await fetch(`${getHistoryApiBase()}/restore`, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${state.config.historyApiToken.trim()}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ commit: commitHash, path: relPath }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) {
            throw new Error(data.error || `HTTP ${res.status}`);
        }
        showToast('云端已还原该文件，正在拉回本机...');
        state.restoringKey = '';
        const inferredDataset = inferDatasetIdFromPath(relPath);
        await runSync('pull', '手动', 0, inferredDataset ? [inferredDataset] : null);
        await fetchCloudHistory();
    } catch (err) {
        state.restoringKey = '';
        showToast(`还原失败：${err?.message || err}`);
        renderAll();
    }
}

// -------------------- Tombstone Delete Sync & Cloud Trash --------------------

function buildChatRelPath(kind, characterDir, fileName) {
    const clean = String(fileName || '').replace(/\.jsonl$/i, '').trim();
    if (!clean) return '';
    if (kind === 'group_chat') return `default-user/group chats/${clean}.jsonl`;
    if (!characterDir) return '';
    return `default-user/chats/${characterDir}/${clean}.jsonl`;
}

function isFileNotFoundError(err) {
    const msg = String(err?.message || err || '').toLowerCase();
    return msg.includes('not found')
        || msg.includes('no such file')
        || msg.includes('enoent')
        || msg.includes('does not exist')
        || msg.includes('cannot find');
}

const CHAT_DATASETS = ['chat.character.history', 'chat.group.history'];

function chatTarget(path) {
    const parts = String(path).split('/');
    if (parts[0] !== 'default-user' || parts.some(s => !s || s === '..' || s === '.' || /[\\\x00]/.test(s))) return null;
    if (!parts.at(-1).endsWith('.jsonl')) return null;
    const name = parts.at(-1).slice(0, -6);
    if (!name) return null;
    if (parts.length === 4 && parts[1] === 'chats') return {kind:'character', characterId:parts[2], fileName:name};
    if (parts.length === 3 && parts[1] === 'group chats') return {kind:'group', chatId:name};
    return null;
}

// Hash native JSONL bytes, never a JSON reserialization. Limit WebView memory.
async function localDigest(path, probeOnly = false) {
    const target = chatTarget(path);
    if (!target) throw new Error('聊天路径无效');
    const rid = await tauriInvoke('open_chat_payload_jsonl', { target, allowNotFound: true });
    if (rid === null) return null;
    try {
        if (probeOnly) return 'exists';
        const chunks = [];
        let size = 0;
        for (;;) {
            const raw = await tauriInvoke('read_bytes', { rid });
            if (!(raw instanceof ArrayBuffer || raw instanceof Uint8Array)) throw new Error('无法读取聊天原始数据');
            const part = new Uint8Array(raw);
            if (!part.length) break;
            size += part.length;
            if (size > 16 * 1024 * 1024) throw new Error('聊天过大，请手动核对删除');
            chunks.push(part);
        }
        const bytes = new Uint8Array(size);
        let offset = 0;
        for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
        const digest = await crypto.subtle.digest('SHA-256', bytes);
        return Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, '0')).join('');
    } finally {
        await tauriInvoke('plugin:resources|close', { rid });
    }
}

function hashOf(value) {
    const hash = String(value || '').replace(/^sha256:/i, '').toLowerCase();
    return /^[0-9a-f]{64}$/.test(hash) ? hash : '';
}

function clearDirtyChatPath(path, ackIfEmpty = true) {
    if (!path) return false;
    const dsId = inferDatasetIdFromPath(path);
    const removed = state.dirtyChatPaths.delete(path);
    state.unverifiedChatPaths = state.unverifiedChatPaths.filter((item) => item.path !== path);
    if (ackIfEmpty && dsId && CHAT_DATASETS.includes(dsId) && hasUnpushedEdits([dsId])) {
        const others = [...state.dirtyChatPaths].some((p) => inferDatasetIdFromPath(p) === dsId);
        if (!others) {
            acknowledgeUploadedSeqs(snapshotDirtySeqs([dsId]), [dsId]);
            return true;
        }
    }
    if (removed) saveDirtyState();
    return removed;
}

async function verifyChatRevisions(serverId, ids, paths, recordUnverified = false) {
    const verified = new Set();
    if (!ids.some(id => CHAT_DATASETS.includes(id)) || !isHistoryApiConfigured()) return verified;
    const bucket = getServerBucket(serverId);
    const candidates = new Set([...state.dirtyChatPaths, getCurrentChatRelPath(), ...paths]);
    const unverified = [];
    const recordApiError = (detail) => {
        if (!recordUnverified) return;
        for (const path of state.dirtyChatPaths) {
            const dsId = inferDatasetIdFromPath(path);
            if (!ids.includes(dsId)) continue;
            unverified.push({
                path,
                datasetId: dsId,
                code: 'api_error',
                reason: `历史备份接口 /revisions 核验失败（${detail}）`,
            });
        }
    };
    try {
        const res = await fetch(getHistoryApiBase() + '/revisions?scope=chats', {
            headers: { Authorization: 'Bearer ' + state.config.historyApiToken.trim() },
        });
        if (!res.ok) {
            recordApiError(`HTTP ${res.status}`);
        } else {
            const data = await res.json().catch(() => null);
            const revisions = data?.revisions;
            if (!isPlainObject(revisions)) {
                recordApiError('返回格式异常');
            } else {
                const nfcRevisions = new Map();
                for (const [k, v] of Object.entries(revisions)) {
                    nfcRevisions.set(String(k).normalize('NFC'), v);
                }
                for (const path of candidates) {
                    const dsId = inferDatasetIdFromPath(path);
                    if (!ids.includes(dsId) || !chatTarget(path)) continue;
                    const isDirty = state.dirtyChatPaths.has(path);
                    const rawRev = revisions[path] ?? nfcRevisions.get(String(path).normalize('NFC'));
                    const expected = hashOf(rawRev);
                    let local;
                    try {
                        local = await localDigest(path);
                    } catch (err) {
                        if (recordUnverified && isDirty) {
                            unverified.push({
                                path,
                                datasetId: dsId,
                                code: 'local_read_error',
                                reason: String(err?.message || '本机无法读取该聊天文件'),
                            });
                        }
                        continue;
                    }
                    if (local === null) {
                        const hasDeleteRecord = bucket.pendingDeletes.some(d => d.path === path)
                            || bucket.deleteConflicts.some(c => c.path === path);
                        if (!expected && !hasDeleteRecord) {
                            // Absent on both local and cloud: clear stale dirty path without writing fileRevisions.
                            verified.add(path);
                        } else if (recordUnverified && isDirty) {
                            unverified.push({
                                path,
                                datasetId: dsId,
                                code: 'missing_locally',
                                reason: expected
                                    ? '本机已不存在此文件（可能已删除或改名），但云端仍有副本'
                                    : '本机已不存在此文件，且存在待处理的删除记录',
                            });
                        }
                        continue;
                    }
                    if (!expected) {
                        if (recordUnverified && isDirty) {
                            unverified.push({
                                path,
                                datasetId: dsId,
                                code: 'missing_on_cloud',
                                reason: '云端暂未查到该文件（可能未上传成功、路径名不一致或备份服务尚未索引）',
                            });
                        }
                        continue;
                    }
                    if (local !== expected) {
                        if (recordUnverified && isDirty) {
                            unverified.push({
                                path,
                                datasetId: dsId,
                                code: 'hash_mismatch',
                                reason: '本机与云端内容不一致（常见原因：云端已有更新版本，增量上传不会覆盖云端新版）',
                            });
                        }
                        continue;
                    }
                    if (getSelectedServer()?.server_device_id !== serverId || bucket.pendingDeletes.some(d => d.path === path)) continue;
                    bucket.fileRevisions[path] = rawRev;
                    verified.add(path);
                }
                saveServerBuckets();
            }
        }
    } catch {
        recordApiError('网络异常或接口不可达');
    }
    if (recordUnverified) {
        state.unverifiedChatPaths = [
            ...state.unverifiedChatPaths.filter((item) => !ids.includes(item.datasetId)),
            ...unverified,
        ];
    }
    return verified;
}

function pendingSummary(ids, snapshot = null, pushed = null, verified = new Set()) {
    const labels = DATASET_GROUPS.flatMap(group => group.items);
    return getDirtyDatasetIds().filter(id => ids.includes(id)).map(id => {
        const label = labels.find(item => item.id === id)?.label || id;
        const count = getPendingDirtyCount([id]);
        const paths = [...state.dirtyChatPaths].filter(p => inferDatasetIdFromPath(p) === id);
        let reason = '';
        if (snapshot) {
            if (!pushed) reason = '本轮仅拉取';
            else if (state.dirtyDatasets[id].seq > (snapshot[id] || 0)) reason = '上传开始后又有事件';
            else if (CHAT_DATASETS.includes(id) && !paths.length) reason = '缺少聊天路径';
            else if (CHAT_DATASETS.includes(id) && isHistoryApiConfigured()) {
                reason = `${paths.filter(p => !verified.has(p)).length}/${paths.length} 个路径未通过哈希核验`;
            } else if (!pushed.filesTotal) reason = '本轮上传 0 个文件';
            else reason = '上传清单未覆盖待确认项';
        }
        return label + ' ' + count + ' 次' + (reason ? '（' + reason + '）' : '');
    }).join('、');
}

function confirmUpload(snapshot, ids, result, verified) {
    const confirmed = ids.filter(id => {
        const dirty = [...state.dirtyChatPaths].filter(path => inferDatasetIdFromPath(path) === id);
        if (CHAT_DATASETS.includes(id) && isHistoryApiConfigured()) {
            return dirty.length > 0 && dirty.every(p => verified.has(p));
        }
        if (!result.filesTotal) {
            // TT fires SETTINGS_UPDATED for UI/runtime tweaks that may not change synced files on disk.
            return Boolean(result.ok) && id.startsWith('settings.');
        }
        if (dirty.length) return dirty.every(p => result.files.includes(p));
        if (CHAT_DATASETS.includes(id)) return false;
        return ids.length === 1 || result.files.some(p => inferDatasetIdFromPath(p) === id);
    });
    acknowledgeUploadedSeqs(snapshot, confirmed);
    let pruned = false;
    for (const id of ids) {
        if (confirmed.includes(id) || !CHAT_DATASETS.includes(id) || !isHistoryApiConfigured()) continue;
        for (const p of Array.from(state.dirtyChatPaths)) {
            if (inferDatasetIdFromPath(p) === id && verified.has(p)) {
                state.dirtyChatPaths.delete(p);
                pruned = true;
            }
        }
    }
    if (pruned) saveDirtyState();
}

async function resolveUnverifiedChatPath(path, action) {
    if (state.isSyncing || state.isGenerating) return showToast('请等待当前操作结束');
    const dsId = inferDatasetIdFromPath(path);
    clearDirtyChatPath(path, true);
    state.lastSyncBanner = null;
    if (!hasUnpushedEdits(getEffectiveDatasetIds())) {
        state.statusTone = 'idle';
        state.statusText = '已解锁';
    }
    renderAll();
    if (action === 'pull_cloud') {
        if (dsId && !hasUnpushedEdits([dsId])) {
            showToast('已解除拦截，正在从云端拉取最新聊天...');
            await runSync('pull', '手动', 0, [dsId]);
        } else {
            showToast('已忽略该路径，同类别还有其他待核验路径，请继续处理后再拉取');
        }
        return;
    }
    showToast('已忽略此路径的哈希核验拦截');
}

// Only offer review for events included in this server's completed push.
function reviewableIds() {
    const r = state.review;
    if (!r || state.isSyncing || state.isGenerating || r.serverId !== getSelectedServer()?.server_device_id) return [];
    return Object.keys(r.snapshot).filter(id => getEffectiveDatasetIds().includes(id)
        && hasUnpushedEdits([id]) && state.dirtyDatasets[id]?.seq === r.snapshot[id]
        && !(CHAT_DATASETS.includes(id) && isHistoryApiConfigured()
            && [...state.dirtyChatPaths].some(path => inferDatasetIdFromPath(path) === id)));
}

function reviewPending(id) {
    if (!reviewableIds().includes(id)) return showToast('状态已变化，请重新同步');
    const r = state.review;
    if (!window.confirm(`已自行核对两端内容一致？\n${pendingSummary([id])}\n这会解除该类别的防覆盖保护，之后允许拉取。不会上传文件。未核对请取消。`)) return;
    if (r !== state.review || !reviewableIds().includes(id)) return;
    acknowledgeUploadedSeqs(r.snapshot, [id]);
    state.lastSyncBanner = null;
    state.statusTone = hasUnpushedEdits(getEffectiveDatasetIds()) ? 'pending' : 'idle';
    state.statusText = state.statusTone === 'pending' ? '待确认' : '已核对';
    renderAll();
}

function selectServer(id) {
    state.review = null;
    state.unverifiedChatPaths = [];
    if (id !== state.config.selectedServerId) {
        clearAutoTimers();
        state.config.autoSyncEnabled = false;
        state.historyCommits = [];
        state.trashItems = [];
        state.confirmMirrorDirection = '';
        if (state.config.historyServerId !== id) {
            state.config.historyApiUrl = '';
            state.config.historyApiToken = '';
        }
    }
    state.config.selectedServerId = id;
    state.config.requireServerChoice = !id;
    saveConfig();
}

function enqueueLocalDelete(entry) {
    if (!entry?.fileName) return;
    const server = getSelectedServer();
    if (!server || !isHistoryApiConfigured()) return;

    const requiredDataset = entry.type === 'group_chat' ? 'chat.group.history' : 'chat.character.history';
    const activeIds = getEffectiveDatasetIds();
    if (!activeIds.includes(requiredDataset)) return; // Respect dataset scope strictly

    const relPath = buildChatRelPath(entry.type, entry.characterDir, entry.fileName);
    if (!relPath) return;

    const bucket = getServerBucket(server.server_device_id);
    if (bucket.pendingDeletes.some(d => d.path === relPath) || bucket.deleteConflicts.some(d => d.path === relPath)) return;

    const opId = `op-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
    const baseRevision = bucket.fileRevisions[relPath] || '';
    const item = {
        opId,
        type: entry.type,
        characterDir: entry.characterDir || '',
        fileName: entry.fileName,
        path: relPath,
        baseRevision,
        deletedAtMs: Date.now(),
    };
    const needsReview = !hashOf(baseRevision) || !state.config.autoSyncEnabled || !state.config.autoPushAfterChat;
    if (needsReview) {
        bucket.deleteConflicts.push({ opId, path:relPath, item, error:'缺少已核对的版本或自动上传已关闭，未发送删除请求。' });
    } else {
        bucket.pendingDeletes.push(item);
    }
    if (!needsReview && state.dirtyChatPaths.delete(relPath)) {
        const others = [...state.dirtyChatPaths].some(p => inferDatasetIdFromPath(p) === requiredDataset);
        if (!others) acknowledgeUploadedSeqs(snapshotDirtySeqs([requiredDataset]), [requiredDataset]);
    }
    saveDirtyState();
    saveServerBuckets();

    // Only auto-send cloud delete when auto-sync is explicitly enabled
    if (needsReview) {
        state.statusText = '删除待确认';
        state.statusTone = 'pending';
        renderAll();
    } else if (!state.isSyncing) {
        flushPendingDeletes(server.server_device_id).catch(() => {});
    }
}

function flushPendingDeletes(serverId, forceOpId = '', ids = getEffectiveDatasetIds()) {
    // Serialize with pending requests, including any already in flight when a pull starts.
    const previous = state.deleteJobs.get(serverId) || Promise.resolve();
    const job = previous.then(() => sendDeletes(serverId, forceOpId, ids));
    state.deleteJobs.set(serverId, job);
    return job.finally(() => {
        if (state.deleteJobs.get(serverId) === job) state.deleteJobs.delete(serverId);
    });
}

async function sendDeletes(serverId, forceOpId, ids) {
    const bucket = getServerBucket(serverId);
    let flushed = 0, conflicts = 0;
    const queueSnapshot = bucket.pendingDeletes.filter(item =>
        forceOpId ? item.opId === forceOpId : ids.includes(inferDatasetIdFromPath(item.path)));
    const remaining = [];
    for (const item of queueSnapshot) {
        if (!isHistoryApiConfigured() || getSelectedServer()?.server_device_id !== serverId) return {flushed, conflicts};
        if (!forceOpId) {
            let absent = false;
            try { absent = await localDigest(item.path, true) === null; } catch { /* require confirmation */ }
            if (!absent || !hashOf(item.baseRevision) || !state.config.autoSyncEnabled || !state.config.autoPushAfterChat) {
                bucket.deleteConflicts.push({opId:item.opId,path:item.path,item,error:'无法确认本地已删除或自动同步已关闭，未发送。'});
                continue;
            }
        }
        if (getSelectedServer()?.server_device_id !== serverId || !isHistoryApiConfigured()) return {flushed,conflicts};
        if (!forceOpId && !getEffectiveDatasetIds().includes(inferDatasetIdFromPath(item.path))) {
            remaining.push(item);
            continue;
        }
        try {
            const res = await fetch(`${getHistoryApiBase()}/trash`, {
                method: 'POST',
                headers: {
                    Authorization: `Bearer ${state.config.historyApiToken.trim()}`,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    opId: item.opId,
                    type: item.type,
                    characterDir: item.characterDir,
                    fileName: item.fileName,
                    path: item.path,
                    baseRevision: item.baseRevision || '',
                    deletedAtMs: item.deletedAtMs || Date.now(),
                    deviceId: state.deviceId,
                    deviceName: state.deviceName,
                    force: Boolean(forceOpId && item.opId === forceOpId),
                }),
            });
            const data = await res.json().catch(() => ({}));
            if (res.ok && data.ok) {
                if (data.record?.id && !bucket.appliedTombstoneIds.includes(data.record.id)) {
                    bucket.appliedTombstoneIds.push(data.record.id);
                }
                delete bucket.fileRevisions[item.path];
                flushed += 1;
            } else if (res.status === 409 && data.conflict) {
                conflicts += 1;
                if (!bucket.deleteConflicts.some((c) => c.opId === item.opId)) {
                    bucket.deleteConflicts.push({
                        opId: item.opId,
                        path: item.path,
                        reason: data.reason || 'revision_mismatch',
                        error: data.error || '云端版本与本地删除基线不一致',
                        item,
                    });
                }
            } else {
                remaining.push(item);
            }
        } catch {
            remaining.push(item);
        }
    }
    // Preserve any items appended while flush was in-flight
    const snapshotOpIds = new Set(queueSnapshot.map((i) => i.opId));
    const newlyAdded = bucket.pendingDeletes.filter((i) => !snapshotOpIds.has(i.opId));
    bucket.pendingDeletes = [...remaining, ...newlyAdded];
    if (forceOpId && remaining.length) {
        bucket.pendingDeletes = bucket.pendingDeletes.filter(i => i.opId !== forceOpId);
        const item = remaining[0];
        bucket.deleteConflicts.push({opId:item.opId, path:item.path, item, error:'未收到删除确认，请核对回收站后重试。'});
    }
    saveServerBuckets();
    if (!state.isSyncing && (bucket.pendingDeletes.length || bucket.deleteConflicts.length)) {
        state.statusTone = 'pending';
        state.statusText = '删除待处理';
        renderAll();
    }

    return { flushed, conflicts };
}

async function resolveDeleteConflict(serverId, opId, action) {
    if (!isHistoryApiConfigured() || serverId !== getSelectedServer()?.server_device_id) return showToast('请先核对当前服务器的回收站接口');
    if (state.isSyncing || state.isGenerating || state.deleteJobs.has(serverId)) return showToast('请等待当前操作结束');
    const bucket = getServerBucket(serverId);
    const idx = bucket.deleteConflicts.findIndex((c) => c.opId === opId);
    if (idx < 0) return;
    const conflict = bucket.deleteConflicts[idx];
    if (action === 'force_trash' && !window.confirm('确认把云端当前版本移入回收站？\n' + conflict.path)) return;
    bucket.deleteConflicts.splice(idx, 1);

    if (action === 'keep_cloud') {
        clearDirtyChatPath(conflict.path, true);
        saveServerBuckets();
        showToast('已保留云端新版，正在拉回本机...');
        const ds = inferDatasetIdFromPath(conflict.path);
        await runSync('pull', '手动', 0, ds ? [ds] : null);
        return;
    }

    if (action === 'force_trash' && conflict.item) {
        const forcedItem = {
            ...conflict.item,
            opId: `op-force-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        };
        bucket.pendingDeletes.push(forcedItem);
        saveServerBuckets();
        const res = await flushPendingDeletes(serverId, forcedItem.opId);
        if (res.flushed > 0) {
            clearDirtyChatPath(conflict.path, true);
            showToast('已强制移入云端回收站');
        } else {
            showToast('强制移入回收站失败，请稍后重试');
        }
        renderAll();
    }
}

async function resolveRemoteTombstoneConflict(tombstoneId, action) {
    if (state.isSyncing || state.isGenerating) return showToast('请等待当前操作结束');
    const idx = state.remoteTombstoneConflicts.findIndex((c) => c.id === tombstoneId);
    if (idx < 0) return;
    const item = state.remoteTombstoneConflicts[idx];
    const bucket = getServerBucket(item.serverId);

    if (action === 'delete_local') {
        state.isApplyingRemoteDelete = true;
        try {
            let deleteOk = false;
            try {
                if (item.type === 'chat' && item.characterDir && item.fileName) {
                    await tauriInvoke('delete_chat', {
                        character_name: item.characterDir,
                        file_name: item.fileName,
                    });
                    deleteOk = true;
                } else if (item.type === 'group_chat' && item.fileName) {
                    await tauriInvoke('delete_group_chat', {
                        dto: { id: item.fileName },
                    });
                    deleteOk = true;
                }
            } catch (delErr) {
                if (isFileNotFoundError(delErr)) {
                    deleteOk = true;
                } else {
                    console.warn('[tt-cloud-sync] manual remote delete failed:', item.path, delErr);
                    showToast(`删除本机副本失败：${String(delErr?.message || delErr)}`);
                    return;
                }
            }
            if (!deleteOk) return;
            delete bucket.fileRevisions[item.path];
            clearDirtyChatPath(item.path, true);
        } finally {
            state.isApplyingRemoteDelete = false;
        }
    }

    bucket.appliedTombstoneIds = [...new Set([...bucket.appliedTombstoneIds, item.id])];
    saveServerBuckets();
    state.remoteTombstoneConflicts.splice(idx, 1);
    if (state.remoteTombstoneConflicts.length === 0) {
        state.tombstoneConflictNote = '';
        if (state.statusText === '同步受阻') {
            state.statusTone = 'idle';
            state.statusText = '已解锁';
        }
    }
    renderAll();
    showToast(action === 'delete_local'
        ? '已同步删除本机副本，现在可以点击「立即同步」继续了'
        : '已保留本机副本并忽略此次删除记录，现在可以点击「立即同步」继续了');
}

async function syncRemoteTombstones(serverId, targetDatasetIds) {
    const result = {
        applied: 0,
        blockedPushDatasets: new Set(),
        conflictPaths: [],
        conflicts: [],
        failedPaths: [],
    };
    if (!serverId || !isHistoryApiConfigured()) return result;

    const wantCharChat = targetDatasetIds.includes('chat.character.history');
    const wantGroupChat = targetDatasetIds.includes('chat.group.history');
    if (!wantCharChat && !wantGroupChat) return result;

    const bucket = getServerBucket(serverId);
    const appliedSet = new Set(bucket.appliedTombstoneIds);

    const requested = CHAT_DATASETS.filter(id => targetDatasetIds.includes(id));
    const since = Math.min(...requested.map(id => bucket.cursors[id] || 0));
    const advance = {...bucket.cursors};
    try {
        const res = await fetch(getHistoryApiBase() + '/changes?since=' + since, {
            method: 'GET',
            headers: {
                Authorization: `Bearer ${state.config.historyApiToken.trim()}`,
            },
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !Array.isArray(data.changes)) {
            if (wantCharChat) result.blockedPushDatasets.add('chat.character.history');
            if (wantGroupChat) result.blockedPushDatasets.add('chat.group.history');
            return result;
        }

        if (serverId !== getSelectedServer()?.server_device_id) throw new Error('服务器已切换');
        for (const t of data.changes) {
            const ts = Number(t.updatedAtMs || t.deletedAtMs || 0);
            if (!t.id || !Number.isSafeInteger(ts) || ts <= 0) throw new Error('删除记录无效');
            const dsId = t.type === 'group_chat' ? 'chat.group.history' : 'chat.character.history';
            if (!requested.includes(dsId) || ts <= (bucket.cursors[dsId] || 0)) continue;
            advance[dsId] = Math.max(advance[dsId] || 0, ts);
            if (t.status !== 'deleted') continue;
            if (!chatTarget(t.path) || t.path !== buildChatRelPath(t.type, t.characterDir, t.fileName)
                || inferDatasetIdFromPath(t.path) !== dsId || !['chat','group_chat'].includes(t.type)) {
                throw new Error('删除路径与聊天标识不符');
            }

            if (t.deviceId === state.deviceId || appliedSet.has(t.id)) {
                appliedSet.add(t.id);

                continue;
            }

            // Per-file conflict check: only skip if THIS specific chat has unpushed local edits
            if (state.isGenerating || state.dirtyChatPaths.has(t.path) || (state.offlineDirtyGuard && hasUnpushedEdits([dsId]))) {
                result.blockedPushDatasets.add(dsId);
                result.conflictPaths.push(t.path);
                result.conflicts.push({
                    id: t.id,
                    serverId,
                    type: t.type,
                    characterDir: t.characterDir || '',
                    fileName: t.fileName || '',
                    path: t.path,
                    dsId,
                    reason: '本机该聊天存在未上传改动',
                });

                continue;
            }

            state.isApplyingRemoteDelete = true;
            try {
                let deleteOk = false;
                try {
                    const local = await localDigest(t.path);
                    if (local !== null && (local !== hashOf(bucket.fileRevisions[t.path]) ||
                        state.dirtyChatPaths.has(t.path) || state.isGenerating)) {
                        result.blockedPushDatasets.add(dsId);
                        result.conflictPaths.push(t.path);
                        result.conflicts.push({
                            id: t.id,
                            serverId,
                            type: t.type,
                            characterDir: t.characterDir || '',
                            fileName: t.fileName || '',
                            path: t.path,
                            dsId,
                            reason: hashOf(bucket.fileRevisions[t.path])
                                ? '本机内容与上次同步版本不一致'
                                : '本机尚无该聊天的历史同步基线（另一端已删除）',
                        });
                        continue;
                    }
                    if (local === null) {
                        deleteOk = true;
                    } else if (t.type === 'chat' && t.characterDir && t.fileName) {
                        await tauriInvoke('delete_chat', {
                            character_name: t.characterDir,
                            file_name: t.fileName,
                        });
                        deleteOk = true;
                    } else if (t.type === 'group_chat' && t.fileName) {
                        await tauriInvoke('delete_group_chat', {
                            dto: { id: t.fileName },
                        });
                        deleteOk = true;
                    }
                } catch (delErr) {
                    if (isFileNotFoundError(delErr)) {
                        deleteOk = true; // Already absent locally
                    } else {
                        console.warn('[tt-cloud-sync] remote delete failed:', t.path, delErr);
                        result.blockedPushDatasets.add(dsId);
                        result.failedPaths.push(t.path);

                    }
                }

                if (deleteOk) {
                    appliedSet.add(t.id);
                    delete bucket.fileRevisions[t.path];
                    result.applied += 1;

                }
            } finally {
                state.isApplyingRemoteDelete = false;
            }
        }

        bucket.appliedTombstoneIds = [...new Set([...bucket.appliedTombstoneIds, ...appliedSet])];
        for (const id of requested) {
            if (!result.blockedPushDatasets.has(id)) bucket.cursors[id] = advance[id] || 0;
        }
        saveServerBuckets();
    } catch (err) {
        console.warn('[tt-cloud-sync] syncRemoteTombstones failed:', err);
        if (wantCharChat) result.blockedPushDatasets.add('chat.character.history');
        if (wantGroupChat) result.blockedPushDatasets.add('chat.group.history');
    }
    return result;
}

async function fetchCloudTrash() {
    if (!isHistoryApiConfigured()) return;
    state.trashLoading = true;
    state.trashError = '';
    renderAll();

    try {
        const res = await fetch(`${getHistoryApiBase()}/trash`, {
            method: 'GET',
            headers: {
                Authorization: `Bearer ${state.config.historyApiToken.trim()}`,
            },
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
        state.trashItems = Array.isArray(data.items) ? data.items : [];
    } catch (err) {
        state.trashError = String(err?.message || err);
    } finally {
        state.trashLoading = false;
        renderAll();
    }
}

async function restoreFromCloudTrash(trashId, relPath) {
    if (!isHistoryApiConfigured()) return;
    state.restoringTrashId = trashId;
    state.confirmTrashRestoreId = '';
    renderAll();

    try {
        const res = await fetch(`${getHistoryApiBase()}/trash/restore`, {
            method: 'POST',
            headers: {
                Authorization: `Bearer ${state.config.historyApiToken.trim()}`,
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({ id: trashId }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data.ok) throw new Error(data.error || `HTTP ${res.status}`);
        showToast('已从云端回收站恢复，正在拉回本机...');
        state.restoringTrashId = '';
        const inferredDataset = inferDatasetIdFromPath(relPath);
        await runSync('pull', '手动', 0, inferredDataset ? [inferredDataset] : null);
        await fetchCloudTrash();
    } catch (err) {
        state.restoringTrashId = '';
        showToast(`恢复失败：${err?.message || err}`);
        renderAll();
    }
}

async function runSync(action = 'both', triggerLabel = '手动', retryAttempt = 0, overrideDatasetIds = null) {
    const isManual = triggerLabel === '手动';
    if (!state.tauriAvailable) {
        if (isManual) showToast('当前不在 TauriTavern 环境中');
        return;
    }
    const server = getSelectedServer();
    if (!server) {
        if (isManual) {
            state.activeTab = 'server';
            state.panelOpen = true;
            showToast(state.servers.length > 1 ? '请先在「服务器」页选择目标服务器' : '请先绑定云端服务器');
            renderAll();
        }
        return;
    }
    if (state.isGenerating) {
        if (isManual) showToast('AI 正在生成回复，请等生成完成后再同步');
        return;
    }
    if (state.isSyncing) {
        if (isManual) showToast('同步正在进行中，请稍候');
        return;
    }
    const effectiveIds = Array.isArray(overrideDatasetIds) && overrideDatasetIds.length > 0
        ? overrideDatasetIds
        : getEffectiveDatasetIds();
    if (effectiveIds.length === 0) {
        if (isManual) {
            showToast('请先在「范围」中至少勾选一项要同步的数据');
            state.activeTab = 'scope';
            state.panelOpen = true;
            renderAll();
        }
        return;
    }

    if (!isManual && state.needsReloadAfterPull) return;
    if (action !== 'pull' || isManual) state.review = null;
    state.isSyncing = true;
    state.lastError = '';
    state.tombstoneConflictNote = '';
    state.remoteTombstoneConflicts = [];
    if (action !== 'pull' || isManual) state.unverifiedChatPaths = [];
    if (isManual) state.lastSyncBanner = null;
    state.statusTone = 'syncing';
    state.statusText = action === 'pull' ? '拉取中' : action === 'push' ? '上传中' : '同步中';
    startSuppressingNativeProgressPopup();
    renderAll();

    const serverId = server.server_device_id;
    const startSeq = snapshotDirtySeqs(effectiveIds);
    const jobPaths = new Set(state.dirtyChatPaths);
    let syncSucceeded = false;
    let followScope = [];
    let pulledFilesTotal = 0;
    let pulledPaths = [];
    const pulledDatasetIds = new Set();
    let partial = false;
    const ensureTarget = () => {
        if (getSelectedServer()?.server_device_id !== serverId) throw new Error('目标服务器发生变化，请重新同步');
        if (state.isGenerating) throw new Error('同步期间开始生成，本轮后续操作已暂停');
        if (!isManual && (!state.config.autoSyncEnabled || effectiveIds.some(id => !getEffectiveDatasetIds().includes(id)))) {
            throw new Error('自动同步设置已改变，本轮已取消');
        }
    };

    try {
        const manualPushOnly = action === 'push' && isManual;
        let pushedFilesTotal = 0;
        const blocked = new Set();
        const hasChat = effectiveIds.some(id => CHAT_DATASETS.includes(id));
        const bucket = getServerBucket(serverId);
        const pending = () => {
            if (manualPushOnly) return;
            for (const item of [...bucket.pendingDeletes, ...bucket.deleteConflicts]) {
                const id = inferDatasetIdFromPath(item.path);
                if (effectiveIds.includes(id)) blocked.add(id);
            }
        };
        if (!manualPushOnly && hasChat && isHistoryApiConfigured()) {
            await flushPendingDeletes(serverId, '', effectiveIds);
            ensureTarget();
            pending();
            const available = effectiveIds.filter(id => !blocked.has(id));
            const tomb = await syncRemoteTombstones(serverId, available);
            for (const id of tomb.blockedPushDatasets) blocked.add(id);
            state.remoteTombstoneConflicts = tomb.conflicts || [];
            if (tomb.conflictPaths.length) {
                state.tombstoneConflictNote = '本机版本与删除记录无法核对，请选择按云端删除本机副本，或保留本机副本以解除阻塞：';
            }
            pending();
        } else if (!manualPushOnly && hasChat) {
            pending();
        }
        const currentScope = () => {
            ensureTarget();
            pending();
            return effectiveIds.filter(id => !blocked.has(id));
        };
        const checked = async (direction, ids) => {
            const {report, files} = await runSingleOperation(direction, server, 'Incremental', ids);
            const res = summarizeReport(direction, report, files, triggerLabel);
            if (!res.ok) {
                const error = new Error(res.safetyNote ? res.error + '（' + res.safetyNote + '）' : res.error);
                error.rawError = res.rawError;
                throw error;
            }
            ensureTarget();
            files.forEach(path => jobPaths.add(path));
            return res;
        };
        // Do not pull over local edits. A two-way operation may still push them first.
        const deferred = currentScope().filter(id => hasUnpushedEdits([id]));
        if (action !== 'push') {
            const pullIds = currentScope().filter(id => !deferred.includes(id));
            if (pullIds.length) {
                const res = await checked('pull', pullIds);
                pulledFilesTotal = res.filesTotal;
                pulledPaths = res.files;
                if (res.filesTotal > 0) pullIds.forEach((id) => pulledDatasetIds.add(id));
            }
        }
        const pushIds = action === 'pull' ? [] : currentScope();
        const pushStartSnap = snapshotDirtySeqs(pushIds);
        const pushed = pushIds.length ? await checked('push', pushIds) : null;
        const verified = await verifyChatRevisions(serverId, currentScope(), jobPaths, Boolean(pushed) && !manualPushOnly);
        ensureTarget();
        if (pushed) {
            pushedFilesTotal = pushed.filesTotal;
            if (manualPushOnly) {
                // Manual push is an explicit user-triggered upload: clear pending dirty state for pushed datasets
                // without turning red or blocking; fileRevisions was still updated only for hash-verified files.
                acknowledgeUploadedSeqs(pushStartSnap, pushIds);
                state.unverifiedChatPaths = state.unverifiedChatPaths.filter((item) => !pushIds.includes(item.datasetId));
            } else {
                confirmUpload(pushStartSnap, pushIds, pushed, verified);
            }
        }
        // Finish a deferred pull only after upload confirmation.
        if (action === 'both' && deferred.length) {
            const safe = currentScope().filter(id => deferred.includes(id) && !hasUnpushedEdits([id]));
            if (safe.length) {
                const res = await checked('pull', safe);
                pulledFilesTotal += res.filesTotal;
                pulledPaths.push(...res.files);
                if (res.filesTotal > 0) safe.forEach((id) => pulledDatasetIds.add(id));
                if (res.filesTotal) await verifyChatRevisions(serverId, safe, res.files);
            }
        }
        const active = currentScope();
        followScope = active.filter(id => (state.dirtyDatasets[id]?.seq || 0) > (startSeq[id] || 0));
        syncSucceeded = active.length > 0;
        const pendingEdits = manualPushOnly ? false : hasUnpushedEdits(active);
        partial = blocked.size > 0 || pendingEdits;
        state.statusTone = partial ? 'pending' : 'idle';
        state.statusText = blocked.size ? '同步受阻' : pendingEdits ? '待确认' : '已同步';
        const nowMs = Date.now();
        if (action === 'pull') {
            state.lastSyncBanner = {
                ok: true,
                text: pulledFilesTotal > 0 ? `拉取完成 · 已更新 ${pulledFilesTotal} 个文件` : '拉取完成 · 本地已是最新',
                timeMs: nowMs,
            };
        } else if (action === 'push') {
            state.lastSyncBanner = {
                ok: true,
                text: pushedFilesTotal > 0 ? `上传完成 · 已同步 ${pushedFilesTotal} 个文件到云端` : '上传完成 · 云端已是最新',
                timeMs: nowMs,
            };
        } else {
            const totalMoved = pulledFilesTotal + pushedFilesTotal;
            state.lastSyncBanner = {
                ok: true,
                text: totalMoved > 0
                    ? `同步完成 · 拉取 ${pulledFilesTotal} / 上传 ${pushedFilesTotal} 个文件`
                    : '同步完成 · 两端已是最新状态',
                timeMs: nowMs,
            };
        }
        if (partial) {
            if (pushed && !blocked.size) state.review = {serverId, snapshot: pushStartSnap};
            const message = blocked.size
                ? '聊天同步已暂停，请检查删除冲突、未送达的删除请求或回收站接口。'
                : `本轮拉取 ${pulledFilesTotal} / 上传 ${pushedFilesTotal} 个文件 · 待确认 · ${pendingSummary(active, pushStartSnap, pushed, verified)}`;
            if (blocked.size && !state.tombstoneConflictNote) state.tombstoneConflictNote = message;
            const cardOnly = !blocked.size && onlyCardPending(active) && deferred.includes('character.cards');
            const detail = cardOnly
                ? `拉取 ${pulledFilesTotal} / 上传 ${pushedFilesTotal} 个文件 · 角色卡保存事件未核实，暂缓角色卡拉取`
                : message;
            state.lastSyncBanner = {ok:false, notice:cardOnly, text:detail, timeMs:nowMs};
            if (isManual) showToast(detail);
        }
        await refreshServerAndCatalog();

        if (pulledFilesTotal === 0 && isManual && !partial) {
            if (pushedFilesTotal > 0) {
                showToast(`已上传 ${pushedFilesTotal} 个更新到云端`);
            } else {
                showToast('两端已是最新状态');
            }
        }
    } catch (err) {
        const rawMsg = String(err?.message || err);
        const msg = translateSyncError(rawMsg);
        const transient = isTransientSyncError(err?.rawError || rawMsg);

        // Silent single retry ONLY for transient background errors (re-checking guards before retry)
        if (!isManual && retryAttempt < 1 && transient && state.config.autoSyncEnabled && !state.needsReloadAfterPull && pulledFilesTotal === 0) {
            state.isSyncing = false;
            state.activeDirection = null;
            state.progress = null;
            state.statusTone = 'pending';
            state.statusText = '重连中';
            renderAll();
            if (state.retryTimer) clearTimeout(state.retryTimer);
            const expectedServerId = server.server_device_id;
            state.retryTimer = setTimeout(() => {
                state.retryTimer = null;
                if (!state.config.autoSyncEnabled || state.isGenerating || state.isSyncing || state.needsReloadAfterPull) return;
                if (getSelectedServer()?.server_device_id !== expectedServerId) return;
                const enabled = effectiveIds.filter(id => getEffectiveDatasetIds().includes(id));
                const remaining = action === 'pull' ? autoPullScope(enabled) : enabled;
                if (remaining.length && (action !== 'push' || state.config.autoPushAfterChat)) {
                    runSync(action, triggerLabel, retryAttempt + 1, remaining);
                }
            }, AUTO_RETRY_DELAY_MS);
            return;
        }

        if (!isManual && transient) {
            state.statusTone = 'pending';
            state.statusText = hasUnpushedEdits() ? '待确认' : '待重连';
            if (hasUnpushedEdits()) {
                state.offlineDirtyGuard = true;
                saveDirtyState();
            }
        } else {
            state.statusTone = 'error';
            state.statusText = '同步失败';
        }
        state.lastError = msg;
        state.lastSyncBanner = {
            ok: false,
            text: `同步失败 · ${msg}`,
            timeMs: Date.now(),
        };
        if (isManual) {
            showToast(`同步失败：${msg}`);
        }
    } finally {
        state.isSyncing = false;
        state.activeDirection = null;
        state.progress = null;
        stopSuppressingNativeProgressPopup();

        if (pulledFilesTotal > 0) {
            await handlePostPullRefresh(pulledFilesTotal, pulledPaths, !isManual || partial || !syncSucceeded, Array.from(pulledDatasetIds));
        }
        renderAll();

        // Only edits newer than this run can schedule a follow-up. A skipped or
        // unchanged file must never create a self-sustaining retry timer.
        if (syncSucceeded && state.config.autoSyncEnabled && state.config.autoPushAfterChat
            && !state.offlineDirtyGuard && !state.needsReloadAfterPull && !state.isGenerating && !state.pushDebounceTimer) {
            const newer = followScope.filter(id => hasUnpushedEdits([id]));
            if (newer.length) {
                state.pushDebounceTimer = setTimeout(() => {
                    state.pushDebounceTimer = null;
                    if (state.isGenerating || state.isSyncing || state.needsReloadAfterPull || !state.config.autoSyncEnabled
                        || !state.config.autoPushAfterChat || getSelectedServer()?.server_device_id !== serverId) return;
                    const ids = newer.filter(id => getEffectiveDatasetIds().includes(id) && hasUnpushedEdits([id]));
                    if (ids.length) runSync('push', '自动', 0, ids);
                }, 2000);
            }
        }
        if (!state.isGenerating) state.pendingAutoPush = false;
    }
}

// -------------------- Auto-Sync Triggers --------------------

function clearAutoTimers() {
    if (state.pushDebounceTimer) {
        clearTimeout(state.pushDebounceTimer);
        state.pushDebounceTimer = null;
    }
    if (state.focusPullTimer) {
        clearTimeout(state.focusPullTimer);
        state.focusPullTimer = null;
    }
    if (state.retryTimer) {
        clearTimeout(state.retryTimer);
        state.retryTimer = null;
    }
    state.pendingAutoPush = false;
    state.pendingAutoPull = false;
    state.scheduledPushServerId = '';
    state.scheduledPushDatasetIds = null;
}

function scheduleAutoPush(customLabel = '', datasetId = '') {
    const ctx = getSTContext();
    const inferredDs = datasetId || (ctx?.groupId ? 'chat.group.history' : 'chat.character.history');
    const activeIds = getEffectiveDatasetIds();
    if (!activeIds.includes(inferredDs)) return; // Do not mark unchecked datasets dirty

    if (!state.dirtyDatasets[inferredDs]) {
        state.dirtyDatasets[inferredDs] = { seq: 0, uploadedSeq: 0 };
    }
    state.dirtyDatasets[inferredDs].seq += 1;

    if (inferredDs === 'chat.character.history' || inferredDs === 'chat.group.history') {
        const relChat = getCurrentChatRelPath();
        if (relChat) state.dirtyChatPaths.add(relChat);
    }


    saveDirtyState();

    const server = getSelectedServer();
    if (!state.isSyncing && server) {
        state.statusTone = 'pending';
        state.statusText = state.offlineDirtyGuard ? '待确认' : '待检查';
        renderPillOnly();
    }

    if (!state.config.autoSyncEnabled || !state.config.autoPushAfterChat) return;
    if (state.needsReloadAfterPull) return;
    if (!server) return;

    state.scheduledPushServerId = server.server_device_id;
    state.scheduledPushDatasetIds = [...activeIds];

    if (state.pushDebounceTimer) clearTimeout(state.pushDebounceTimer);
    const delayMs = Math.max(5, Number(state.config.autoPushDebounceSec || 15)) * 1000;
    state.pushDebounceTimer = setTimeout(() => {
        state.pushDebounceTimer = null;
        if (!state.config.autoSyncEnabled || !state.config.autoPushAfterChat || state.needsReloadAfterPull) return;
        const curServer = getSelectedServer();
        if (!curServer || curServer.server_device_id !== state.scheduledPushServerId) return; // Abort if user switched servers while queued
        if (state.isGenerating || state.isSyncing) {
            state.pendingAutoPush = true;
            return;
        }
        // Only push datasets that were BOTH scheduled and still enabled (never unexpectedly include newly toggled secrets)
        const currentEnabled = new Set(getEffectiveDatasetIds());
        const safePushIds = (state.scheduledPushDatasetIds || []).filter((id) => currentEnabled.has(id));
        if (safePushIds.length > 0) {
            runSync('push', '自动', 0, safePushIds);
        }
    }, delayMs);
}

// TT saves a character on new-chat and export too. An unverified save
// must protect cards, but should not stall unrelated chat pulls.
function onlyCardPending(ids) {
    return ids.includes('character.cards') && hasUnpushedEdits(['character.cards'])
        && !hasUnpushedEdits(ids.filter(id => id !== 'character.cards'));
}

function autoPullScope(ids) {
    if (state.offlineDirtyGuard && !onlyCardPending(getDirtyDatasetIds())) return [];
    if (onlyCardPending(ids)) return ids.filter(id => id !== 'character.cards');
    return hasUnpushedEdits(ids) ? [] : ids;
}

function triggerAutoPull(reason) {
    if (!state.config.autoSyncEnabled || !getSelectedServer()) return;
    if (state.needsReloadAfterPull) return;
    // Never silently pull over unpushed offline/dirty local edits
    const ids = autoPullScope(getEffectiveDatasetIds());
    if (!ids.length) return;
    if (state.isGenerating || isUserActivelyEditing()) {
        state.pendingAutoPull = true;
        return;
    }
    if (state.isSyncing) return;
    runSync('pull', reason, 0, ids);
}

function bindSillyTavernEvents() {
    const ctx = getSTContext();
    const eventSource = ctx?.eventSource;
    const eventTypes = ctx?.eventTypes;

    if (eventSource && eventTypes) {
        // TT emits STARTED even for prompt previews and early returns. ENDED
        // is tied to hiding the stop button, not the lifetime of Generate().
        const host = import(new URL('./script.js', document.baseURI).href)
            .catch(error => {
                console.warn('[TT Cloud Sync] Using generation events only', error);
                return null;
            });
        let epoch = 0;
        const finish = (ticket) => {
            if (ticket !== epoch || !state.isGenerating) return;
            state.isGenerating = false;
            if (state.pendingAutoPull) {
                state.pendingAutoPull = false;
                triggerAutoPull('自动');
            }
            if (state.pendingAutoPush && !state.isSyncing) {
                state.pendingAutoPush = false;
                if (state.config.autoSyncEnabled && state.config.autoPushAfterChat && !state.offlineDirtyGuard && !state.needsReloadAfterPull) {
                    const ids = (state.scheduledPushDatasetIds || []).filter(id => getEffectiveDatasetIds().includes(id));
                    if (ids.length && state.scheduledPushServerId === getSelectedServer()?.server_device_id) runSync('push', '自动', 0, ids);
                }
            }
        };

        const onGenStart = (_type, _options, dryRun) => {
            if (dryRun === true) return;
            const ticket = ++epoch;
            state.isGenerating = true;
            // Never return this promise to the emitter: Generate awaits STARTED.
            void host.then(async api => {
                if (ticket !== epoch || typeof api?.waitForGenerationIdle !== 'function') return;
                await api.waitForGenerationIdle();
                finish(ticket);
            }).catch(error => console.warn('[TT Cloud Sync] Idle wait failed', error));
        };
        const onGenEnd = () => {
            const ticket = epoch;
            void host.then(api => {
                if (typeof api?.waitForGenerationIdle !== 'function') finish(ticket);
            });
        };

        if (eventTypes.GENERATION_STARTED) eventSource.on(eventTypes.GENERATION_STARTED, onGenStart);
        if (eventTypes.GENERATION_ENDED) eventSource.on(eventTypes.GENERATION_ENDED, onGenEnd);
        if (eventTypes.GENERATION_STOPPED) eventSource.on(eventTypes.GENERATION_STOPPED, onGenEnd);

        const chatDirtyEvents = [
            eventTypes.MESSAGE_RECEIVED,
            eventTypes.MESSAGE_SENT,
            eventTypes.MESSAGE_EDITED,
            eventTypes.MESSAGE_DELETED,
            eventTypes.MESSAGE_SWIPED,
        ].filter(Boolean);

        for (const ev of chatDirtyEvents) {
            eventSource.on(ev, () => scheduleAutoPush());
        }

        if (eventTypes.WORLDINFO_UPDATED) {
            eventSource.on(eventTypes.WORLDINFO_UPDATED, () => scheduleAutoPush('世界书', 'world.info'));
        }
        if (eventTypes.CHARACTER_EDITED) {
            eventSource.on(eventTypes.CHARACTER_EDITED, () => scheduleAutoPush('角色卡', 'character.cards'));
        }
        if (eventTypes.SETTINGS_UPDATED) {
            eventSource.on(eventTypes.SETTINGS_UPDATED, () => scheduleAutoPush('设置', 'settings.core'));
        }
        if (eventTypes.CHAT_DELETED) {
            eventSource.on(eventTypes.CHAT_DELETED, (fileName) => {
                if (state.isApplyingRemoteDelete) return;
                const cleanFile = String(fileName || '').replace(/\.jsonl$/i, '').trim();
                const curCtx = getSTContext();
                // Conservative guard: only record when an active non-group character is clearly selected
                if (!cleanFile || !curCtx || curCtx.groupId) return;
                const characterDir = getCurrentCharacterDir();
                if (!characterDir) return;
                enqueueLocalDelete({ type: 'chat', characterDir, fileName: cleanFile });
            });
        }
        if (eventTypes.GROUP_CHAT_DELETED) {
            eventSource.on(eventTypes.GROUP_CHAT_DELETED, (chatId) => {
                if (state.isApplyingRemoteDelete) return;
                const cleanId = String(chatId || '').replace(/\.jsonl$/i, '').trim();
                if (cleanId) {
                    enqueueLocalDelete({ type: 'group_chat', characterDir: '', fileName: cleanId });
                }
            });
        }
    }

    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && state.config.autoSyncEnabled && state.config.autoPullOnFocus) {
            const now = Date.now();
            if (now - state.lastFocusPullAt >= FOCUS_PULL_COOLDOWN_MS) {
                state.lastFocusPullAt = now;
                if (state.focusPullTimer) clearTimeout(state.focusPullTimer);
                state.focusPullTimer = setTimeout(() => {
                    state.focusPullTimer = null;
                    if (document.visibilityState === 'visible' && state.config.autoSyncEnabled && state.config.autoPullOnFocus) {
                        triggerAutoPull('切回前台');
                    }
                }, FOCUS_NETWORK_WAKE_DELAY_MS);
            }
        }
    });

    document.addEventListener('focusout', () => {
        if (!state.pendingAutoPull || state.isGenerating || state.isSyncing || state.needsReloadAfterPull) return;
        setTimeout(() => {
            if (state.pendingAutoPull && !state.isGenerating && !state.isSyncing && !isUserActivelyEditing()) {
                state.pendingAutoPull = false;
                triggerAutoPull('编辑后自动');
            }
        }, 300);
    });

    window.addEventListener('online', () => {
        if (!state.config.autoSyncEnabled || state.isSyncing) return;
        if (hasUnpushedEdits(getEffectiveDatasetIds())) {
            // Pause silent pull so offline edits are never unexpectedly overwritten
            state.offlineDirtyGuard = true;
            saveDirtyState();
            state.statusTone = 'pending';
            state.statusText = '待确认';
            renderAll();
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

// -------------------- Pairing --------------------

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
            selectServer(paired.server_device_id);
        }
        state.activeTab = 'sync';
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

function mountPillToAnchor() {
    if (!pillEl) return;
    const inlineHost = document.getElementById('leftSendForm')
        || document.getElementById('rightSendForm')
        || document.getElementById('send_form');
    if (inlineHost) {
        if (pillEl.parentElement !== inlineHost) {
            if (inlineHost.id === 'rightSendForm') {
                inlineHost.insertBefore(pillEl, inlineHost.firstChild);
            } else {
                inlineHost.appendChild(pillEl);
            }
        }
        pillEl.classList.add('is-inline');
    } else {
        if (pillEl.parentElement !== document.body) {
            document.body.appendChild(pillEl);
        }
        pillEl.classList.remove('is-inline');
    }
}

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
    }
    mountPillToAnchor();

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
                    <button type="button" class="ttcs-btn" id="ttcs-drawer-sync">立即同步</button>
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
    mountPillToAnchor();
    pillEl.classList.toggle('ttcs-hidden', !state.config.showFloatingPill);
    pillEl.title = `TT 云端同步：${state.statusText}`;
    if (pillEl.classList.contains('is-inline')) {
        pillEl.innerHTML = `
            <svg class="ttcs-pill-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"></path>
            </svg>
            <span class="ttcs-dot is-${escapeHtml(state.statusTone)}"></span>
        `;
    } else {
        pillEl.innerHTML = `
            <span class="ttcs-dot is-${escapeHtml(state.statusTone)}"></span>
            <span>${escapeHtml(state.statusText)}</span>
        `;
    }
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

// -------------------- Tab Templates --------------------

function renderSyncTab(server) {
    if (!server) {
        const multiNeedSelect = state.servers.length > 0;
        return `
            <div class="ttcs-card">
                <div class="ttcs-section-title">${multiNeedSelect ? '请重新选择目标服务器' : '尚未绑定云端中心'}</div>
                <div class="ttcs-muted">${multiNeedSelect ? '之前选中的服务器已不在列表中，为避免同步到错误目标，请前往「服务器」页手动重新选择。' : '先切换到「服务器」标签页粘贴 TT-Sync 邀请链接完成绑定，即可开启单一数据源同步。'}</div>
                <div class="ttcs-actions">
                    <button type="button" class="ttcs-btn ttcs-btn-primary" id="ttcs-go-server-tab">${multiNeedSelect ? '去选择服务器' : '去绑定服务器'}</button>
                </div>
            </div>
        `;
    }

    const activeIds = getEffectiveDatasetIds();
    const activeCount = activeIds.length;
    const totalCount = getSupportedDatasetIds().length;
    const hasExtensionDatasets = activeIds.some((id) => id.startsWith('extensions.'));
    const isFirstTimeSync = !server.last_sync_ms;
    const pendingDirty = getPendingDirtyCount(activeIds);
    const dirtyHint = onlyCardPending(activeIds) && autoPullScope(activeIds).some(id => CHAT_DATASETS.includes(id))
        ? '角色卡有保存记录，尚未确认文件差异。聊天可独立同步。'
        : pendingDirty > 0
        ? '待确认的本地事件 · ' + pendingSummary(activeIds)
        : '所选范围暂无待确认的本地事件';

    return `
        <div class="ttcs-card">
            <div class="ttcs-row">
                <strong>${escapeHtml(server.server_device_name || 'TT-Sync')}</strong>
                <span class="ttcs-muted">${escapeHtml(server.base_url)}</span>
            </div>
            <div class="ttcs-row ttcs-muted">
                <span title="${escapeHtml(formatTime(server.last_sync_ms))}">上次同步：${escapeHtml(formatRelativeTime(server.last_sync_ms))}</span>
                <span>范围：${activeCount} / ${totalCount} 项</span>
            </div>
            <div class="ttcs-row ttcs-muted">
                <span>${escapeHtml(dirtyHint)}</span>
                <span class="ttcs-tag">保留较新 · 不删档</span>
            </div>
            ${reviewableIds().map(id => `<button type="button" class="ttcs-btn" data-ttcs-review="${escapeHtml(id)}">已核对一致 · ${escapeHtml(pendingSummary([id]))}</button>`).join('')}
        </div>

        ${state.needsReloadAfterPull ? `
            <div class="ttcs-card" style="border-color: rgba(245,166,35,0.45); background: rgba(245,166,35,0.09);">
                <div class="ttcs-section-title" style="color:#f7bc54;">已拉取新数据，请刷新页面生效</div>
                <div class="ttcs-muted">本轮拉取包含角色卡、世界书或设置更新（或未能完整核对路径）。为防旧内存写回覆盖新文件，已暂停自动上传。</div>
                <div class="ttcs-actions" style="margin-top:8px;">
                    <button type="button" class="ttcs-btn ttcs-btn-primary" id="ttcs-btn-reload-now">立即刷新页面</button>
                </div>
            </div>
        ` : ''}

        ${state.offlineDirtyGuard && !autoPullScope(activeIds).length ? `
            <div class="ttcs-card" style="border-color: rgba(245,166,35,0.45); background: rgba(245,166,35,0.09);">
                <div class="ttcs-section-title" style="color:#f7bc54;">已暂停自动拉取（防离线覆盖）</div>
                <div class="ttcs-muted">检测到断网/网络波动期间本机有未上传的改动，为避免恢复联网时被另一端自动覆盖，已暂停自动拉取。确认后点击「上传到云端」或「双向同步」即可恢复。</div>
            </div>
        ` : ''}

        ${(state.tombstoneConflictNote || state.remoteTombstoneConflicts.length > 0) ? `
            <div class="ttcs-card" style="border-color: rgba(245,166,35,0.45); background: rgba(245,166,35,0.09);">
                <div class="ttcs-section-title" style="color:#f7bc54;">删除冲突保护已触发${state.remoteTombstoneConflicts.length ? `（${state.remoteTombstoneConflicts.length} 项）` : ''}</div>
                ${state.tombstoneConflictNote ? `<div class="ttcs-muted">${escapeHtml(state.tombstoneConflictNote)}</div>` : ''}
                ${state.remoteTombstoneConflicts.map((c) => `
                    <div class="ttcs-hist-item" style="margin-top:6px;">
                        <div style="font-size:12px;"><strong>${escapeHtml(formatHistoryFileName(c.path))}</strong></div>
                        <div class="ttcs-muted" style="font-size:11px;">${escapeHtml(c.reason)}</div>
                        <div class="ttcs-actions" style="margin-top:5px;">
                            <button type="button" class="ttcs-btn" data-remote-tombstone-delete="${escapeHtml(c.id)}" style="font-size:11px;padding:3px 8px;border-color:rgba(255,77,79,0.45);color:#fca5a5;">同步删除本机这份</button>
                            <button type="button" class="ttcs-btn" data-remote-tombstone-keep="${escapeHtml(c.id)}" style="font-size:11px;padding:3px 8px;">保留本机（忽略删除）</button>
                        </div>
                    </div>
                `).join('')}
            </div>
        ` : ''}

        ${(() => {
            const bucket = getServerBucket(server.server_device_id);
            if (!bucket.deleteConflicts || bucket.deleteConflicts.length === 0) return '';
            return `
                <div class="ttcs-card" style="border-color: rgba(255,77,79,0.45); background: rgba(255,77,79,0.08);">
                    <div class="ttcs-section-title" style="color:#fca5a5;">待确认的云端删除冲突（${bucket.deleteConflicts.length} 项）</div>
                    <div class="ttcs-muted">以下文件在删除前可能已在云端被其他设备更新（或缺少同步基线），云端已保留文件等待你决定：</div>
                    ${bucket.deleteConflicts.map((c) => `
                        <div class="ttcs-hist-item">
                            <div style="font-size:12px;"><strong>${escapeHtml(formatHistoryFileName(c.path))}</strong></div>
                            <div class="ttcs-muted" style="font-size:11px;">${escapeHtml(c.error)}</div>
                            <div class="ttcs-actions" style="margin-top:4px;">
                                <button type="button" class="ttcs-btn" data-conflict-keep="${escapeHtml(c.opId)}" style="font-size:11px;padding:3px 8px;">保留云端新版并拉回</button>
                                <button type="button" class="ttcs-btn" data-conflict-force="${escapeHtml(c.opId)}" style="font-size:11px;padding:3px 8px;border-color:rgba(255,77,79,0.45);color:#fca5a5;">仍要移入回收站</button>
                            </div>
                        </div>
                    `).join('')}
                </div>
            `;
        })()}

        ${state.unverifiedChatPaths.length > 0 ? `
            <div class="ttcs-card" style="border-color: rgba(245,166,35,0.45); background: rgba(245,166,35,0.09);">
                <div class="ttcs-section-title" style="color:#f7bc54;">聊天哈希核验未通过（${state.unverifiedChatPaths.length} 项）</div>
                <div class="ttcs-muted">为防止旧版本覆盖新内容，检测到本机与云端不一致时已暂缓拉取。可按文件原因一键解除拦截：</div>
                ${state.unverifiedChatPaths.map((item) => `
                    <div class="ttcs-hist-item" style="margin-top:6px;">
                        <div style="font-size:12px;"><strong>${escapeHtml(formatHistoryFileName(item.path))}</strong></div>
                        <div class="ttcs-muted" style="font-size:11px;">${escapeHtml(item.reason)}</div>
                        <div class="ttcs-actions" style="margin-top:5px;">
                            <button type="button" class="ttcs-btn" data-unverified-pull="${escapeHtml(item.path)}" style="font-size:11px;padding:3px 8px;">解除拦截并拉取云端</button>
                            <button type="button" class="ttcs-btn" data-unverified-dismiss="${escapeHtml(item.path)}" style="font-size:11px;padding:3px 8px;">仅忽略此拦截</button>
                        </div>
                    </div>
                `).join('')}
            </div>
        ` : ''}

        ${isFirstTimeSync ? `
            <div class="ttcs-card" style="border-color: rgba(96,165,250,0.35); background: rgba(59,130,246,0.08);">
                <div class="ttcs-section-title" style="color:#bfdbfe;">首次同步两步建议</div>
                <div class="ttcs-muted">
                    <div>1. 在「范围」选 <strong>全量搬家</strong>，先在数据最全的设备上点 <strong>上传到云端</strong>，再到新设备点 <strong>从云端拉取</strong> 完成配平。</div>
                    <div style="margin-top:3px;">2. 配平后切回 <strong>日常同步</strong> 或 <strong>仅聊天</strong>，按需开启下方无感自动同步。</div>
                </div>
            </div>
        ` : ''}

        <div class="ttcs-actions">
            <button type="button" class="ttcs-btn ttcs-btn-primary" id="ttcs-btn-push" title="直接将本机所选范围上传到云端（不拉取、不删除云端文件）" ${state.isSyncing ? 'disabled' : ''}>
                ${state.isSyncing && state.activeDirection === 'push' ? '上传中...' : '上传到云端'}
            </button>
            <button type="button" class="ttcs-btn" id="ttcs-btn-pull" title="从云端拉取最新数据到本机" ${state.isSyncing ? 'disabled' : ''}>从云端拉取</button>
            <button type="button" class="ttcs-btn" id="ttcs-btn-both" title="先拉取云端更新，再上传本机改动" ${state.isSyncing ? 'disabled' : ''}>双向同步</button>
        </div>

        <div id="ttcs-live-progress"></div>

        ${state.lastSyncBanner?.notice ? `
            <div class="ttcs-card ttcs-muted" style="color:#f7bc54">${escapeHtml(state.lastSyncBanner.text)}</div>
        ` : state.lastSyncBanner ? `
            <div class="ttcs-result-banner ${state.lastSyncBanner.ok ? '' : 'is-err'}">
                <span class="ttcs-result-left">
                    <span class="ttcs-result-icon" aria-hidden="true">
                        ${state.lastSyncBanner.ok
                            ? '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"></polyline></svg>'
                            : '<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>'}
                    </span>
                    <span>${escapeHtml(state.lastSyncBanner.text)}</span>
                </span>
                <span class="ttcs-result-time" title="${escapeHtml(formatTime(state.lastSyncBanner.timeMs))}">${escapeHtml(formatRelativeTime(state.lastSyncBanner.timeMs))}</span>
            </div>
        ` : ''}

        ${state.lastError && !state.lastSyncBanner ? `
            <div class="ttcs-card" style="border-color: rgba(255,77,79,0.4);">
                <div class="ttcs-section-title" style="color:#ff7875;">最近一次报错</div>
                <div class="ttcs-muted">${escapeHtml(state.lastError)}</div>
            </div>
        ` : ''}

        <div class="ttcs-card">
            <label class="ttcs-switch-row">
                <span class="ttcs-switch-text">
                    <span class="ttcs-switch-title">无感自动同步</span>
                    <span class="ttcs-switch-sub">打开或切回前台自动拉取，聊完静置自动上传</span>
                </span>
                <span class="ttcs-switch">
                    <input type="checkbox" id="ttcs-auto-master" ${state.config.autoSyncEnabled ? 'checked' : ''} />
                    <span class="ttcs-switch-track"></span>
                </span>
            </label>
            ${state.nativeAutoSyncEnabled && state.config.autoSyncEnabled ? `
                <div class="ttcs-muted" style="color:#f7bc54;">检测到 TT 原生自动同步也处于开启状态，建议关闭原生定时同步，避免两端同时触发冲突。</div>
            ` : ''}
            ${hasExtensionDatasets && state.config.autoSyncEnabled ? `
                <div class="ttcs-muted" style="color:#f7bc54;">提示：当前勾选了扩展目录，运行中自动同步易覆盖正在执行的扩展脚本，日常建议在「范围」中取消勾选扩展项。</div>
            ` : ''}
            ${state.config.autoSyncEnabled ? `
                <div class="ttcs-auto-sublist">
                    <label class="ttcs-sub-row">
                        <span>启动时自动拉取最新</span>
                        <span class="ttcs-switch is-sm">
                            <input type="checkbox" id="ttcs-auto-start" ${state.config.autoPullOnStart ? 'checked' : ''} />
                            <span class="ttcs-switch-track"></span>
                        </span>
                    </label>
                    <label class="ttcs-sub-row">
                        <span>切回前台自动检查拉取</span>
                        <span class="ttcs-switch is-sm">
                            <input type="checkbox" id="ttcs-auto-focus" ${state.config.autoPullOnFocus ? 'checked' : ''} />
                            <span class="ttcs-switch-track"></span>
                        </span>
                    </label>
                    <div class="ttcs-sub-row" style="cursor:default;">
                        <span style="display:inline-flex;align-items:center;flex-wrap:wrap;gap:4px;">
                            <span>聊完静置自动上传</span>
                            <span class="ttcs-debounce-group">
                                ${[5, 15, 30].map((sec) => `
                                    <button type="button" class="ttcs-mini-chip ${Number(state.config.autoPushDebounceSec) === sec ? 'is-active' : ''}" data-debounce-sec="${sec}">${sec}s</button>
                                `).join('')}
                            </span>
                        </span>
                        <label class="ttcs-switch is-sm">
                            <input type="checkbox" id="ttcs-auto-push" ${state.config.autoPushAfterChat ? 'checked' : ''} />
                            <span class="ttcs-switch-track"></span>
                        </label>
                    </div>
                </div>
            ` : `
                <div class="ttcs-muted" style="font-size:11.5px;">当前为纯手动模式，可随时点击「上传到云端」或「从云端拉取」按需同步。</div>
            `}
        </div>

        <div class="ttcs-card">
            <div class="ttcs-section-title">特殊操作</div>
            <div class="ttcs-special-grid">
                <button type="button" class="ttcs-special-btn ${state.activeSpecialPanel === 'mirror' ? 'is-active' : ''}" id="ttcs-btn-mirror-toggle" ${state.isSyncing ? 'disabled' : ''}>
                    <span class="ttcs-special-btn-title">清理已删文件</span>
                    <span class="ttcs-special-btn-sub">同步删除整份会话或角色卡</span>
                </button>
                <button type="button" class="ttcs-special-btn ${state.activeSpecialPanel === 'rollback' ? 'is-active' : ''}" id="ttcs-btn-rollback-toggle">
                    <span class="ttcs-special-btn-title">通过备份回退</span>
                    <span class="ttcs-special-btn-sub">找回误删的文件或历史版本</span>
                </button>
            </div>

            ${state.activeSpecialPanel === 'mirror' ? (() => {
                const labelMap = new Map(DATASET_GROUPS.flatMap((g) => g.items.map((i) => [i.id, i.label])));
                const targetIds = getMirrorTargetDatasetIds();
                const scopeNames = targetIds.map((id) => labelMap.get(id) || id);
                const scopePreview = scopeNames.length <= 6
                    ? scopeNames.join('、')
                    : `${scopeNames.slice(0, 6).join('、')} 等 ${scopeNames.length} 项`;
                const hasPerm = Boolean(server.permissions?.mirror_delete);
                const isNeverSynced = !server.last_sync_ms;
                return `
                    <div class="ttcs-card" style="margin-top:2px;border-color: rgba(255,77,79,0.38); background: rgba(255,77,79,0.06);">
                        <div class="ttcs-section-title" style="color:#fca5a5;">
                            <span>彻底清理已删文件</span>
                            <button type="button" class="ttcs-btn" id="ttcs-special-close" style="padding:2px 8px;font-size:11px;">收起</button>
                        </div>
                        <div class="ttcs-preset-bar">
                            <button type="button" class="ttcs-preset-pill ${state.mirrorScopeMode === 'chat' ? 'is-active' : ''}" data-mirror-scope="chat">仅清理聊天（推荐）</button>
                            <button type="button" class="ttcs-preset-pill ${state.mirrorScopeMode === 'selected' ? 'is-active' : ''}" data-mirror-scope="selected">按当前勾选范围 (${activeIds.length})</button>
                        </div>
                        <div class="ttcs-muted">
                            <div>本次清理范围（${targetIds.length} 项）：<strong>${escapeHtml(scopePreview || '未勾选')}</strong></div>
                            ${state.mirrorScopeMode === 'selected' ? `
                                <div style="margin-top:4px;color:#fca5a5;">高风险提示：当前包含非聊天数据（如角色卡/图片），请确认本机数据完整无缺失，切勿用未对齐设备覆盖云端。</div>
                            ` : `
                                <div style="margin-top:4px;">默认仅作用于聊天记录（云端版本库已留痕，不触碰角色卡与图片）。</div>
                            `}
                        </div>
                        ${hasPerm ? (state.confirmMirrorDirection ? `
                            <div class="ttcs-card" style="border-color:rgba(255,77,79,0.6);background:rgba(255,77,79,0.12);padding:9px 10px;">
                                <div style="font-size:12px;color:#fecaca;font-weight:600;">
                                    ${state.confirmMirrorDirection === 'push'
                                        ? `二次确认：将以本机为准，永久删除云端中「${escapeHtml(scopePreview)}」里本机不存在的文件。`
                                        : `二次确认：将以云端为准，永久删除本机中「${escapeHtml(scopePreview)}」里云端不存在的文件。`}
                                </div>
                                <div class="ttcs-actions" style="margin-top:4px;">
                                    <button type="button" class="ttcs-btn" id="ttcs-mirror-back" style="font-size:11.5px;">返回</button>
                                    <button type="button" class="ttcs-btn" id="ttcs-mirror-do" style="flex:1;background:#dc2626;border-color:#dc2626;color:#fff;font-weight:600;font-size:12px;" ${state.isSyncing ? 'disabled' : ''}>确认执行清理</button>
                                </div>
                            </div>
                        ` : `
                            <div style="display:flex;flex-direction:column;gap:7px;">
                                <button type="button" class="ttcs-btn" id="ttcs-mirror-push" style="justify-content:space-between;border-color:rgba(255,77,79,0.45);color:#fca5a5;" ${state.isSyncing || isNeverSynced ? 'disabled' : ''} title="${isNeverSynced ? '新设备需先完成一次常规同步后才能清理云端' : ''}">
                                    <span><strong>以本机为准 · 清理云端</strong></span>
                                    <span style="font-size:11px;opacity:0.8;">${isNeverSynced ? '新设备首次同步前已禁用' : '我刚在这台设备删了东西'}</span>
                                </button>
                                <button type="button" class="ttcs-btn" id="ttcs-mirror-pull" style="justify-content:space-between;border-color:rgba(245,166,35,0.45);color:#fde68a;" ${state.isSyncing ? 'disabled' : ''}>
                                    <span><strong>以云端为准 · 清理本机</strong></span>
                                    <span style="font-size:11px;opacity:0.8;">我在另一台设备删了东西</span>
                                </button>
                            </div>
                        `) : `
                            <div class="ttcs-muted" style="color:#f7bc54;">当前配对未开启删除权限（mirror_delete）。如需使用，请在服务端执行 <code>tt-sync pair open --rw --mirror</code>，并在「服务器」页解绑后重新绑定。</div>
                        `}
                    </div>
                `;
            })() : ''}

            ${state.activeSpecialPanel === 'rollback' ? (() => {
                if (!isHistoryApiConfigured()) {
                    return `
                        <div class="ttcs-card" style="margin-top:2px;border-color: rgba(96,165,250,0.35); background: rgba(59,130,246,0.06);">
                            <div class="ttcs-section-title" style="color:#bfdbfe;">
                                <span>云端历史版本回退</span>
                                <button type="button" class="ttcs-btn" id="ttcs-special-close" style="padding:2px 8px;font-size:11px;">收起</button>
                            </div>
                            <div class="ttcs-muted">
                                配置服务端「历史回退接口」后，可直接在此浏览云端历史版本并一键回退单个文件。
                            </div>
                            <div class="ttcs-actions">
                                <button type="button" class="ttcs-btn ttcs-btn-primary" id="ttcs-go-history-cfg">去「服务器」页配置回退接口</button>
                            </div>
                            <div class="ttcs-muted" style="font-size:11px;margin-top:2px;">未配置接口时，也可在服务器命令行还原：</div>
                            <div class="ttcs-cmd-box">git --git-dir=~/tt-sync-history.git log -n 10 --stat --oneline</div>
                            <div class="ttcs-actions">
                                <button type="button" class="ttcs-btn" id="ttcs-copy-log-cmd" style="font-size:11.5px;">复制查看历史命令</button>
                                <button type="button" class="ttcs-btn" id="ttcs-copy-restore-cmd" style="font-size:11.5px;">复制还原命令模板</button>
                            </div>
                        </div>
                    `;
                }

                const isTrashTab = state.rollbackSubTab === 'trash';
                const isBusy = isTrashTab ? state.trashLoading : state.historyLoading;

                return `
                    <div class="ttcs-card" style="margin-top:2px;border-color: rgba(96,165,250,0.35); background: rgba(59,130,246,0.06);">
                        <div class="ttcs-section-title" style="color:#bfdbfe;">
                            <span class="ttcs-preset-bar">
                                <button type="button" class="ttcs-preset-pill ${isTrashTab ? 'is-active' : ''}" data-rollback-sub="trash">云端回收站${state.trashItems.length ? ` (${state.trashItems.length})` : ''}</button>
                                <button type="button" class="ttcs-preset-pill ${!isTrashTab ? 'is-active' : ''}" data-rollback-sub="history">历史版本</button>
                            </span>
                            <span style="display:inline-flex;gap:6px;">
                                <button type="button" class="ttcs-btn" id="ttcs-hist-refresh" style="padding:2px 8px;font-size:11px;" ${isBusy ? 'disabled' : ''}>${isBusy ? '加载中...' : '刷新'}</button>
                                <button type="button" class="ttcs-btn" id="ttcs-special-close" style="padding:2px 8px;font-size:11px;">收起</button>
                            </span>
                        </div>
                        ${isTrashTab ? `
                            <div class="ttcs-muted" style="font-size:11.5px;">删除聊天会自动同步移入云端回收站（默认保留 30 天），其他设备同步时自动清除，误删随时一键捞回。</div>
                            ${state.trashError ? `
                                <div class="ttcs-muted" style="color:#fca5a5;">读取回收站失败：${escapeHtml(state.trashError)}</div>
                            ` : state.trashLoading && state.trashItems.length === 0 ? `
                                <div class="ttcs-muted">正在读取云端回收站...</div>
                            ` : state.trashItems.length === 0 ? `
                                <div class="ttcs-muted">云端回收站为空。</div>
                            ` : `
                                <div class="ttcs-hist-list">
                                    ${state.trashItems.map((item) => {
                                        const isConfirm = state.confirmTrashRestoreId === item.id;
                                        const isRestoring = state.restoringTrashId === item.id;
                                        return `
                                            <div class="ttcs-hist-item">
                                                <div class="ttcs-hist-file-row">
                                                    <span class="ttcs-hist-file-info" title="${escapeHtml(item.path)}">
                                                        <span class="ttcs-hist-status is-D">已删</span>
                                                        <span class="ttcs-hist-file-name"><strong>${escapeHtml(formatHistoryFileName(item.path))}</strong></span>
                                                    </span>
                                                    ${item.fileBackedUp ? (isConfirm ? `
                                                        <span style="display:inline-flex;gap:4px;flex-shrink:0;">
                                                            <button type="button" class="ttcs-btn" data-trash-cancel="1" style="padding:2px 6px;font-size:10.5px;">取消</button>
                                                            <button type="button" class="ttcs-btn" data-trash-do="${escapeHtml(item.id)}" data-trash-path="${escapeHtml(item.path)}" style="padding:2px 7px;font-size:10.5px;border-color:rgba(52,199,89,0.6);color:#86efac;">确认恢复</button>
                                                        </span>
                                                    ` : `
                                                        <button type="button" class="ttcs-btn" data-trash-ask="${escapeHtml(item.id)}" style="padding:2px 7px;font-size:10.5px;flex-shrink:0;" ${isRestoring || state.isSyncing ? 'disabled' : ''}>${isRestoring ? '恢复中...' : '恢复'}</button>
                                                    `) : '<span class="ttcs-muted" style="font-size:10.5px;">仅记录</span>'}
                                                </div>
                                                <div class="ttcs-muted" style="font-size:11px;display:flex;justify-content:space-between;">
                                                    <span>来源：${escapeHtml(item.deviceName || '未知设备')}</span>
                                                    <span title="${escapeHtml(formatTime(item.deletedAtMs))}">${escapeHtml(formatRelativeTime(item.deletedAtMs))}</span>
                                                </div>
                                            </div>
                                        `;
                                    }).join('')}
                                </div>
                            `}
                        ` : `
                            ${state.historyError ? `
                                <div class="ttcs-muted" style="color:#fca5a5;">读取历史失败：${escapeHtml(state.historyError)}</div>
                            ` : state.historyLoading && state.historyCommits.length === 0 ? `
                                <div class="ttcs-muted">正在读取云端历史版本...</div>
                            ` : state.historyCommits.length === 0 ? `
                                <div class="ttcs-muted">暂无历史版本记录。</div>
                            ` : `
                                <div class="ttcs-hist-list">
                                    ${state.historyCommits.map((c) => {
                                        const expanded = state.expandedCommits.has(c.hash);
                                        const shownFiles = (c.files || []).slice(0, 25);
                                        return `
                                            <div class="ttcs-hist-item">
                                                <div class="ttcs-hist-head" data-hist-toggle="${escapeHtml(c.hash)}">
                                                    <span>
                                                        <span style="opacity:0.7;margin-right:4px;">${expanded ? '▾' : '▸'}</span>
                                                        <strong title="${escapeHtml(formatTime(c.timestampMs))}">${escapeHtml(formatRelativeTime(c.timestampMs))}</strong>
                                                        <span class="ttcs-muted" style="margin-left:6px;">${c.files?.length || 0} 个文件</span>
                                                    </span>
                                                    <span class="ttcs-muted" style="font-family:monospace;font-size:11px;">${escapeHtml(c.shortHash)}</span>
                                                </div>
                                                ${expanded ? `
                                                    <div class="ttcs-hist-files">
                                                        ${shownFiles.length === 0 ? '<div class="ttcs-muted">无文本文件变动</div>' : shownFiles.map((f) => {
                                                            const key = `${c.hash}::${f.path}`;
                                                            const isConfirm = state.confirmRestoreKey === key;
                                                            const isRestoring = state.restoringKey === key;
                                                            const statusLabel = f.status === 'A' ? '新增' : f.status === 'D' ? '删除' : '修改';
                                                            return `
                                                                <div class="ttcs-hist-file-row">
                                                                    <span class="ttcs-hist-file-info" title="${escapeHtml(f.path)}">
                                                                        <span class="ttcs-hist-status is-${escapeHtml(f.status)}">${statusLabel}</span>
                                                                        <span class="ttcs-hist-file-name">${escapeHtml(formatHistoryFileName(f.path))}</span>
                                                                    </span>
                                                                    ${isConfirm ? `
                                                                        <span style="display:inline-flex;gap:4px;flex-shrink:0;">
                                                                            <button type="button" class="ttcs-btn" data-restore-cancel="1" style="padding:2px 6px;font-size:10.5px;">取消</button>
                                                                            <button type="button" class="ttcs-btn" data-restore-do="${escapeHtml(key)}" style="padding:2px 7px;font-size:10.5px;border-color:rgba(96,165,250,0.6);color:#bfdbfe;">确认回退</button>
                                                                        </span>
                                                                    ` : `
                                                                        <button type="button" class="ttcs-btn" data-restore-ask="${escapeHtml(key)}" style="padding:2px 7px;font-size:10.5px;flex-shrink:0;" ${isRestoring || state.isSyncing ? 'disabled' : ''}>${isRestoring ? '回退中...' : '回退'}</button>
                                                                    `}
                                                                </div>
                                                            `;
                                                        }).join('')}
                                                        ${(c.files?.length || 0) > 25 ? `<div class="ttcs-muted" style="font-size:10.5px;">仅展示前 25 个文件（共 ${c.files.length} 个）</div>` : ''}
                                                    </div>
                                                ` : ''}
                                            </div>
                                        `;
                                    }).join('')}
                                </div>
                            `}
                        `}
                    </div>
                `;
            })() : ''}
        </div>
    `;
}

function renderScopeTab() {
    const groups = getGroupedDatasets();
    const activeIds = new Set(getEffectiveDatasetIds());
    const totalCount = getSupportedDatasetIds().length;
    const activePreset = detectActivePreset(activeIds);
    const keyword = String(state.scopeSearch || '').trim().toLowerCase();

    const scopedGroups = (state.scopeCategoryTab === 'all' || keyword)
        ? groups
        : groups.filter((g) => g.id === state.scopeCategoryTab);

    const filteredGroups = keyword
        ? scopedGroups
            .map((g) => ({
                ...g,
                items: g.items.filter((item) =>
                    item.label.toLowerCase().includes(keyword)
                    || item.id.toLowerCase().includes(keyword)
                    || g.title.toLowerCase().includes(keyword),
                ),
            }))
            .filter((g) => g.items.length > 0)
        : scopedGroups;

    return `
        <div class="ttcs-scope-toolbar">
            <div class="ttcs-preset-bar">
                <button type="button" class="ttcs-preset-pill ${activePreset === 'daily' ? 'is-active' : ''}" data-preset="daily" title="聊天 + 角色卡 + 人设 + 世界书 + 快速回复">★ 日常同步</button>
                <button type="button" class="ttcs-preset-pill ${activePreset === 'migrate' ? 'is-active' : ''}" data-preset="migrate" title="标准全量搬家（含设置、预设与媒体，不含扩展与密钥）">全量搬家</button>
                <button type="button" class="ttcs-preset-pill ${activePreset === 'chat' ? 'is-active' : ''}" data-preset="chat" title="仅角色聊天与群聊（极致轻量）">仅聊天</button>
                <button type="button" class="ttcs-preset-pill ${activePreset === 'all' ? 'is-active' : ''}" data-preset="all">全部</button>
                <button type="button" class="ttcs-preset-pill is-danger" id="ttcs-scope-clear">清空</button>
            </div>
            <input type="text" class="ttcs-search-mini" id="ttcs-scope-search" value="${escapeHtml(state.scopeSearch)}" placeholder="搜索..." />
        </div>

        <div class="ttcs-cat-tabs">
            <button type="button" class="ttcs-cat-tab ${state.scopeCategoryTab === 'all' ? 'is-active' : ''}" data-cat-tab="all">
                <span>全部</span>
                <span class="ttcs-cat-count">${activeIds.size}/${totalCount}</span>
            </button>
            ${groups.map((g) => {
                const sel = g.items.filter((i) => activeIds.has(i.id)).length;
                return `
                    <button type="button" class="ttcs-cat-tab ${sel > 0 ? 'has-selected' : ''} ${state.scopeCategoryTab === g.id ? 'is-active' : ''}" data-cat-tab="${escapeHtml(g.id)}">
                        <span>${escapeHtml(g.shortTitle)}</span>
                        <span class="ttcs-cat-count">${sel}/${g.items.length}</span>
                    </button>
                `;
            }).join('')}
        </div>

        ${filteredGroups.length === 0 ? `
            <div class="ttcs-card"><div class="ttcs-muted">没有匹配“${escapeHtml(state.scopeSearch)}”的数据集。</div></div>
        ` : filteredGroups.map((group) => {
            const selectedInGroup = group.items.filter((i) => activeIds.has(i.id)).length;
            const allChecked = selectedInGroup === group.items.length;
            const isCollapsed = !keyword && state.collapsedGroups.has(group.id);
            return `
                <div class="ttcs-ds-group">
                    <div class="ttcs-ds-group-header ${selectedInGroup > 0 ? 'has-selected' : ''}" data-group-collapse="${escapeHtml(group.id)}">
                        <span class="ttcs-ds-group-left">
                            <span class="ttcs-ds-chevron">${isCollapsed ? '▸' : '▾'}</span>
                            <span>${escapeHtml(group.title)}</span>
                        </span>
                        <label class="ttcs-ds-group-right" data-stop-collapse="1">
                            <span>${selectedInGroup} / ${group.items.length}</span>
                            <input type="checkbox" class="ttcs-ds-checkbox" data-group-toggle="${escapeHtml(group.id)}" ${allChecked ? 'checked' : ''} />
                        </label>
                    </div>
                    <div class="ttcs-ds-list ${isCollapsed ? 'ttcs-hidden' : ''}">
                        ${group.items.map((item) => {
                            const checked = activeIds.has(item.id);
                            return `
                                <label class="ttcs-ds-row ${checked ? 'is-selected' : ''}">
                                    <input type="checkbox" class="ttcs-ds-checkbox" data-dataset-id="${escapeHtml(item.id)}" ${checked ? 'checked' : ''} />
                                    <span class="ttcs-ds-text">
                                        <span class="ttcs-ds-name">${escapeHtml(item.label)}</span>
                                        <span class="ttcs-ds-id">${escapeHtml(item.id)}</span>
                                    </span>
                                </label>
                            `;
                        }).join('')}
                    </div>
                </div>
            `;
        }).join('')}
        ${activeIds.has('secrets.api_keys') ? `
            <div class="ttcs-muted" style="color:#f7bc54;font-size:11.5px;">提示：API 密钥在 TT-Sync 服务端硬盘上为明文存放，仅建议在个人独享 VPS 上勾选，请勿与他人共用同一实例的配对链接。</div>
        ` : ''}
    `;
}

function renderLogsTab() {
    return `
        <div class="ttcs-row">
            <span class="ttcs-muted">仅记录有实际文件变动或出错的同步（最多保留 ${MAX_LOGS} 条）</span>
            ${state.logs.length > 0 ? '<button type="button" class="ttcs-btn" id="ttcs-clear-logs" style="padding:3px 9px;font-size:11.5px;">清空</button>' : ''}
        </div>
        ${state.logs.length === 0 ? `
            <div class="ttcs-card">
                <div class="ttcs-muted">暂无同步变动记录。点击「立即同步」后，如果有文件拉取或上传，这里会列出具体文件名。</div>
            </div>
        ` : `
            <div class="ttcs-log-list">
                ${state.logs.map((log, idx) => `
                    <div class="ttcs-log-item">
                        <div class="ttcs-log-head" data-log-toggle="${idx}">
                            <span>${log.ok ? '✅' : '❌'} ${escapeHtml(log.direction)} · ${escapeHtml(log.trigger)} · ${log.ok ? `${log.filesTotal} 文件${log.filesDeleted ? ` / 删 ${log.filesDeleted}` : ''} (${formatBytes(log.bytesTotal)})` : escapeHtml(log.error || '失败')}</span>
                            <span class="ttcs-muted" title="${escapeHtml(formatTime(log.time))}">${escapeHtml(formatRelativeTime(log.time))}</span>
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
    `;
}

function renderServerTab(server) {
    return `
        ${state.servers.length > 0 ? `
            <div class="ttcs-card">
                <div class="ttcs-section-title">已绑定的云端服务器</div>
                ${state.servers.length > 1 || !server ? `
                    <select class="ttcs-select" id="ttcs-server-select" ${state.isSyncing || state.deleteJobs.size ? 'disabled' : ''}>
                        ${!server ? '<option value="" selected>-- 请选择目标服务器 --</option>' : ''}
                        ${state.servers.map((s) => `
                            <option value="${escapeHtml(s.server_device_id)}" ${s.server_device_id === server?.server_device_id ? 'selected' : ''}>
                                ${escapeHtml(s.server_device_name)} (${escapeHtml(s.base_url)})
                            </option>
                        `).join('')}
                    </select>
                ` : server ? `
                    <div class="ttcs-row">
                        <strong>${escapeHtml(server.server_device_name || 'TT-Sync')}</strong>
                        <span class="ttcs-muted">${escapeHtml(server.base_url)}</span>
                    </div>
                ` : ''}
                ${server ? `
                    <div class="ttcs-row ttcs-muted">
                        <span>权限：${server.permissions?.read ? '可读' : ''}${server.permissions?.write ? ' / 可写' : ''}${server.permissions?.mirror_delete ? ' / 可镜像删' : ' / 禁删'}</span>
                        <span title="${escapeHtml(formatTime(server.last_sync_ms))}">上次同步：${escapeHtml(formatRelativeTime(server.last_sync_ms))}</span>
                    </div>
                    <div class="ttcs-actions" style="justify-content:flex-end;">
                        ${state.confirmUnpairServerId === server.server_device_id ? `
                            <button type="button" class="ttcs-btn" id="ttcs-unpair-cancel" style="padding:3px 9px;font-size:11.5px;">取消</button>
                            <button type="button" class="ttcs-btn" id="ttcs-unpair-confirm" style="padding:3px 9px;font-size:11.5px;border-color:rgba(255,77,79,0.5);color:#fca5a5;">确认解绑</button>
                        ` : `
                            <button type="button" class="ttcs-btn" id="ttcs-unpair-ask" style="padding:3px 9px;font-size:11.5px;opacity:0.8;">解绑此服务器</button>
                        `}
                    </div>
                ` : ''}
            </div>
        ` : ''}

        <div class="ttcs-card">
            <div class="ttcs-section-title">
                <span>绑定新的 TT-Sync 服务器（3 步引导）</span>
                <a href="${SETUP_GUIDE_URL}" target="_blank" rel="noopener noreferrer" style="font-size:11.5px;color:#93c5fd;text-decoration:none;">查看部署教程 ↗</a>
            </div>
            <div class="ttcs-muted">
                <div><span class="ttcs-step-num">1</span>在服务端运行 <code>tt-sync pair open --rw</code> 获取一次性配对链接。</div>
                <div style="margin-top:4px;"><span class="ttcs-step-num">2</span>将链接粘贴到下方输入框并点击绑定。</div>
                <div style="margin-top:4px;"><span class="ttcs-step-num">3</span>首次建议先在「范围」选「全量搬家」配平设备，之后切回「日常同步」或「仅聊天」开启无感同步。</div>
            </div>
            <input type="text" class="ttcs-input" id="ttcs-pair-input" placeholder="粘贴 tauritavern://tt-sync/pair?v=2&..." />
            <div class="ttcs-actions">
                <button type="button" class="ttcs-btn ttcs-btn-primary" id="ttcs-pair-submit">绑定云端中心</button>
            </div>
        </div>

        <div class="ttcs-card">
            <div class="ttcs-section-title">云端历史回退接口（可选）</div>
            <div class="ttcs-muted">配置后可在「同步 → 特殊操作 → 通过备份回退」中直接浏览云端版本并一键回退单个文件。</div>
            <input type="text" class="ttcs-input" id="ttcs-hist-url" value="${escapeHtml(state.config.historyApiUrl)}" placeholder="接口地址，如 https://trip.hanabi-ovo.top/_tt-sync-history" />
            <input type="password" class="ttcs-input" id="ttcs-hist-token" value="${escapeHtml(state.config.historyApiToken)}" placeholder="访问令牌 (Bearer Token)" />
            <div class="ttcs-actions">
                <button type="button" class="ttcs-btn ttcs-btn-primary" id="ttcs-hist-save">保存并测试连接</button>
            </div>
        </div>

        <div class="ttcs-card">
            <div class="ttcs-section-title">界面偏好</div>
            <label class="ttcs-toggle-row">
                <span>在输入框底栏显示云端同步图标</span>
                <input type="checkbox" id="ttcs-show-pill" ${state.config.showFloatingPill ? 'checked' : ''} />
            </label>
        </div>
    `;
}

function renderAll(options = {}) {
    ensureUIElements();
    renderPillOnly();

    backdropEl.classList.toggle('ttcs-hidden', !state.panelOpen);
    if (!state.panelOpen) return;

    const prevBodyScrollTop = options.resetScroll ? 0 : (panelEl.querySelector('.ttcs-body')?.scrollTop || 0);
    const activeEl = document.activeElement;
    const restoreSearchFocus = activeEl?.id === 'ttcs-scope-search';
    const searchCursor = restoreSearchFocus ? (activeEl.selectionStart ?? state.scopeSearch.length) : null;

    const server = getSelectedServer();
    const badgeClass = state.statusTone === 'error' ? 'is-err' : state.statusTone === 'idle' ? '' : 'is-warn';
    const selectedCount = getEffectiveDatasetIds().length;

    let bodyHtml = '';
    if (!state.tauriAvailable) {
        bodyHtml = `
            <div class="ttcs-card">
                <div class="ttcs-muted">未检测到 TauriTavern 运行环境。本扩展直接调用 TT 内置同步引擎，请在 TauriTavern 桌面端或移动端中使用。</div>
            </div>
        `;
    } else if (state.activeTab === 'sync') {
        bodyHtml = renderSyncTab(server);
    } else if (state.activeTab === 'scope') {
        bodyHtml = renderScopeTab();
    } else if (state.activeTab === 'logs') {
        bodyHtml = renderLogsTab();
    } else {
        bodyHtml = renderServerTab(server);
    }

    panelEl.innerHTML = `
        <div class="ttcs-header">
            <div class="ttcs-title-group">
                <span>TT 云端同步</span>
                <span class="ttcs-badge ${badgeClass}">${escapeHtml(state.statusText)}</span>
            </div>
            <button type="button" class="ttcs-close-btn" id="ttcs-close" aria-label="关闭">×</button>
        </div>

        <div class="ttcs-tabs">
            <button type="button" class="ttcs-tab-btn ${state.activeTab === 'sync' ? 'is-active' : ''}" data-tab="sync">同步</button>
            <button type="button" class="ttcs-tab-btn ${state.activeTab === 'scope' ? 'is-active' : ''}" data-tab="scope">范围 <span class="ttcs-tab-count">${selectedCount}</span></button>
            <button type="button" class="ttcs-tab-btn ${state.activeTab === 'logs' ? 'is-active' : ''}" data-tab="logs">记录${state.logs.length ? ` <span class="ttcs-tab-count">${state.logs.length}</span>` : ''}</button>
            <button type="button" class="ttcs-tab-btn ${state.activeTab === 'server' ? 'is-active' : ''}" data-tab="server">服务器</button>
        </div>

        <div class="ttcs-body">
            ${bodyHtml}
        </div>
    `;

    bindPanelInteractions();
    renderProgressOnly();

    const newBody = panelEl.querySelector('.ttcs-body');
    if (newBody && prevBodyScrollTop > 0) {
        newBody.scrollTop = prevBodyScrollTop;
    }
    if (restoreSearchFocus) {
        const searchEl = panelEl.querySelector('#ttcs-scope-search');
        if (searchEl) {
            searchEl.focus();
            if (searchCursor !== null) {
                searchEl.setSelectionRange(searchCursor, searchCursor);
            }
        }
    }
}

function bindPanelInteractions() {
    panelEl.querySelector('#ttcs-close')?.addEventListener('click', () => {
        state.panelOpen = false;
        renderAll();
    });

    panelEl.querySelectorAll('[data-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
            state.activeTab = btn.getAttribute('data-tab') || 'sync';
            renderAll({ resetScroll: true });
        });
    });

    panelEl.querySelector('#ttcs-scope-search')?.addEventListener('input', (e) => {
        state.scopeSearch = e.target.value || '';
        renderAll({ resetScroll: true });
    });

    panelEl.querySelector('#ttcs-go-server-tab')?.addEventListener('click', () => {
        state.activeTab = 'server';
        renderAll();
    });

    panelEl.querySelector('#ttcs-pair-submit')?.addEventListener('click', () => {
        const input = panelEl.querySelector('#ttcs-pair-input');
        handlePairSubmit(input?.value || '');
    });

    panelEl.querySelector('#ttcs-server-select')?.addEventListener('change', (e) => {
        selectServer(e.target.value);
        renderAll();
    });

    panelEl.querySelector('#ttcs-show-pill')?.addEventListener('change', (e) => {
        state.config.showFloatingPill = Boolean(e.target.checked);
        saveConfig();
        renderPillOnly();
    });

    panelEl.querySelector('#ttcs-btn-reload-now')?.addEventListener('click', () => triggerSafePageReload());
    panelEl.querySelector('#ttcs-btn-both')?.addEventListener('click', () => runSync('both', '手动'));
    panelEl.querySelector('#ttcs-btn-pull')?.addEventListener('click', () => runSync('pull', '手动'));
    panelEl.querySelectorAll('[data-ttcs-review]').forEach(btn =>
        btn.addEventListener('click', () => reviewPending(btn.dataset.ttcsReview)));
    panelEl.querySelector('#ttcs-btn-push')?.addEventListener('click', () => runSync('push', '手动'));
    panelEl.querySelector('#ttcs-btn-mirror-toggle')?.addEventListener('click', () => {
        state.activeSpecialPanel = state.activeSpecialPanel === 'mirror' ? '' : 'mirror';
        renderAll();
    });
    panelEl.querySelector('#ttcs-btn-rollback-toggle')?.addEventListener('click', () => {
        const opening = state.activeSpecialPanel !== 'rollback';
        state.activeSpecialPanel = opening ? 'rollback' : '';
        renderAll();
        if (opening && isHistoryApiConfigured()) {
            if (state.rollbackSubTab === 'trash') fetchCloudTrash();
            else fetchCloudHistory();
        }
    });
    panelEl.querySelectorAll('[data-rollback-sub]').forEach((btn) => {
        btn.addEventListener('click', () => {
            state.rollbackSubTab = btn.getAttribute('data-rollback-sub') || 'trash';
            renderAll();
            if (isHistoryApiConfigured()) {
                if (state.rollbackSubTab === 'trash') fetchCloudTrash();
                else fetchCloudHistory();
            }
        });
    });
    panelEl.querySelector('#ttcs-go-history-cfg')?.addEventListener('click', () => {
        state.activeTab = 'server';
        renderAll({ resetScroll: true });
    });
    panelEl.querySelector('#ttcs-hist-refresh')?.addEventListener('click', () => {
        if (state.rollbackSubTab === 'trash') fetchCloudTrash();
        else fetchCloudHistory();
    });
    panelEl.querySelectorAll('[data-trash-ask]').forEach((btn) => {
        btn.addEventListener('click', () => {
            state.confirmTrashRestoreId = btn.getAttribute('data-trash-ask') || '';
            renderAll();
        });
    });
    panelEl.querySelectorAll('[data-trash-cancel]').forEach((btn) => {
        btn.addEventListener('click', () => {
            state.confirmTrashRestoreId = '';
            renderAll();
        });
    });
    panelEl.querySelectorAll('[data-trash-do]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-trash-do') || '';
            const relPath = btn.getAttribute('data-trash-path') || '';
            if (id) restoreFromCloudTrash(id, relPath);
        });
    });
    panelEl.querySelectorAll('[data-remote-tombstone-delete]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-remote-tombstone-delete') || '';
            if (id) resolveRemoteTombstoneConflict(id, 'delete_local');
        });
    });
    panelEl.querySelectorAll('[data-remote-tombstone-keep]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const id = btn.getAttribute('data-remote-tombstone-keep') || '';
            if (id) resolveRemoteTombstoneConflict(id, 'keep_local');
        });
    });
    panelEl.querySelectorAll('[data-conflict-keep]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const srv = getSelectedServer();
            const opId = btn.getAttribute('data-conflict-keep') || '';
            if (srv && opId) resolveDeleteConflict(srv.server_device_id, opId, 'keep_cloud');
        });
    });
    panelEl.querySelectorAll('[data-conflict-force]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const srv = getSelectedServer();
            const opId = btn.getAttribute('data-conflict-force') || '';
            if (srv && opId) resolveDeleteConflict(srv.server_device_id, opId, 'force_trash');
        });
    });
    panelEl.querySelectorAll('[data-unverified-pull]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const relPath = btn.getAttribute('data-unverified-pull') || '';
            if (relPath) resolveUnverifiedChatPath(relPath, 'pull_cloud');
        });
    });
    panelEl.querySelectorAll('[data-unverified-dismiss]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const relPath = btn.getAttribute('data-unverified-dismiss') || '';
            if (relPath) resolveUnverifiedChatPath(relPath, 'dismiss');
        });
    });
    panelEl.querySelectorAll('[data-hist-toggle]').forEach((el) => {
        el.addEventListener('click', () => {
            const hash = el.getAttribute('data-hist-toggle');
            if (!hash) return;
            if (state.expandedCommits.has(hash)) state.expandedCommits.delete(hash);
            else state.expandedCommits.add(hash);
            renderAll();
        });
    });
    panelEl.querySelectorAll('[data-restore-ask]').forEach((btn) => {
        btn.addEventListener('click', () => {
            state.confirmRestoreKey = btn.getAttribute('data-restore-ask') || '';
            renderAll();
        });
    });
    panelEl.querySelectorAll('[data-restore-cancel]').forEach((btn) => {
        btn.addEventListener('click', () => {
            state.confirmRestoreKey = '';
            renderAll();
        });
    });
    panelEl.querySelectorAll('[data-restore-do]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const key = btn.getAttribute('data-restore-do') || '';
            const sep = key.indexOf('::');
            if (sep > 0) {
                restoreCloudHistoryFile(key.slice(0, sep), key.slice(sep + 2));
            }
        });
    });
    panelEl.querySelector('#ttcs-hist-save')?.addEventListener('click', async () => {
        const url = (panelEl.querySelector('#ttcs-hist-url')?.value || '').trim().replace(/\/+$/, '');
        const token = (panelEl.querySelector('#ttcs-hist-token')?.value || '').trim();
        if (state.isSyncing || state.deleteJobs.size) return showToast('请等待当前操作结束');
        const selected = getSelectedServer();
        if (!selected) return showToast('请先选择服务器');
        state.config.historyServerId = selected.server_device_id;
        state.config.historyApiUrl = url;
        state.config.historyApiToken = token;
        saveConfig();
        if (!url || !token) {
            showToast('已清空回退接口配置');
            renderAll();
            return;
        }
        await fetchCloudHistory();
        if (state.historyError) {
            showToast(`连接失败：${state.historyError}`);
        } else {
            showToast(`连接成功，已读取到 ${state.historyCommits.length} 条云端历史版本`);
        }
    });
    panelEl.querySelector('#ttcs-special-close')?.addEventListener('click', () => {
        state.activeSpecialPanel = '';
        state.confirmMirrorDirection = '';
        renderAll();
    });
    panelEl.querySelectorAll('[data-mirror-scope]').forEach((btn) => {
        btn.addEventListener('click', () => {
            state.mirrorScopeMode = btn.getAttribute('data-mirror-scope') || 'chat';
            state.confirmMirrorDirection = '';
            renderAll();
        });
    });
    panelEl.querySelector('#ttcs-mirror-push')?.addEventListener('click', () => {
        state.confirmMirrorDirection = 'push';
        renderAll();
    });
    panelEl.querySelector('#ttcs-mirror-pull')?.addEventListener('click', () => {
        state.confirmMirrorDirection = 'pull';
        renderAll();
    });
    panelEl.querySelector('#ttcs-mirror-back')?.addEventListener('click', () => {
        state.confirmMirrorDirection = '';
        renderAll();
    });
    panelEl.querySelector('#ttcs-mirror-do')?.addEventListener('click', () => {
        if (state.confirmMirrorDirection) {
            runMirrorSync(state.confirmMirrorDirection);
        }
    });

    const copyText = async (text, label) => {
        try {
            await navigator.clipboard.writeText(text);
            showToast(`已复制${label}`);
        } catch {
            showToast('复制失败，请手动选中命令复制');
        }
    };
    panelEl.querySelector('#ttcs-copy-log-cmd')?.addEventListener('click', () => {
        copyText('git --git-dir=~/tt-sync-history.git log -n 10 --stat --oneline', '查看历史命令');
    });
    panelEl.querySelector('#ttcs-copy-restore-cmd')?.addEventListener('click', () => {
        copyText('git --git-dir=~/tt-sync-history.git --work-tree=~/tt-sync/data checkout <提交号> -- "<文件路径>" && touch ~/tt-sync/data/"<文件路径>"', '还原命令模板');
    });

    panelEl.querySelectorAll('[data-debounce-sec]').forEach((btn) => {
        btn.addEventListener('click', () => {
            const sec = Number(btn.getAttribute('data-debounce-sec'));
            if (sec > 0) {
                state.config.autoPushDebounceSec = sec;
                saveConfig();
                renderAll();
            }
        });
    });

    panelEl.querySelector('#ttcs-unpair-ask')?.addEventListener('click', () => {
        const srv = getSelectedServer();
        if (srv) {
            state.confirmUnpairServerId = srv.server_device_id;
            renderAll();
        }
    });
    panelEl.querySelector('#ttcs-unpair-cancel')?.addEventListener('click', () => {
        state.confirmUnpairServerId = '';
        renderAll();
    });
    panelEl.querySelector('#ttcs-unpair-confirm')?.addEventListener('click', () => {
        if (state.confirmUnpairServerId) {
            handleRemoveServer(state.confirmUnpairServerId);
        }
    });

    panelEl.querySelector('#ttcs-auto-master')?.addEventListener('change', (e) => {
        state.config.autoSyncEnabled = Boolean(e.target.checked);
        if (!state.config.autoSyncEnabled) {
            clearAutoTimers();
        }
        saveConfig();
        renderAll();
    });
    panelEl.querySelector('#ttcs-auto-start')?.addEventListener('change', (e) => {
        state.config.autoPullOnStart = Boolean(e.target.checked);
        saveConfig();
    });
    panelEl.querySelector('#ttcs-auto-focus')?.addEventListener('change', (e) => {
        state.config.autoPullOnFocus = Boolean(e.target.checked);
        if (!state.config.autoPullOnFocus && state.focusPullTimer) {
            clearTimeout(state.focusPullTimer);
            state.focusPullTimer = null;
        }
        saveConfig();
    });
    panelEl.querySelector('#ttcs-auto-push')?.addEventListener('change', (e) => {
        state.config.autoPushAfterChat = Boolean(e.target.checked);
        if (!state.config.autoPushAfterChat) {
            if (state.pushDebounceTimer) {
                clearTimeout(state.pushDebounceTimer);
                state.pushDebounceTimer = null;
            }
            state.pendingAutoPush = false;
        }
        saveConfig();
    });

    // Preset pills
    panelEl.querySelectorAll('[data-preset]').forEach((btn) => {
        btn.addEventListener('click', () => {
            applyDatasetPreset(btn.getAttribute('data-preset'));
        });
    });

    // Clear all datasets
    panelEl.querySelector('#ttcs-scope-clear')?.addEventListener('click', () => {
        state.config.datasetIds = [];
        saveConfig();
        renderAll();
    });

    // Category sub-tabs inside Scope
    panelEl.querySelectorAll('[data-cat-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
            state.scopeCategoryTab = btn.getAttribute('data-cat-tab') || 'all';
            renderAll({ resetScroll: true });
        });
    });

    // Group collapse toggle
    panelEl.querySelectorAll('[data-group-collapse]').forEach((header) => {
        header.addEventListener('click', (e) => {
            if (e.target.closest('[data-stop-collapse]')) return;
            const gid = header.getAttribute('data-group-collapse');
            if (!gid) return;
            if (state.collapsedGroups.has(gid)) state.collapsedGroups.delete(gid);
            else state.collapsedGroups.add(gid);
            renderAll();
        });
    });

    // Group select-all checkboxes
    panelEl.querySelectorAll('[data-group-toggle]').forEach((cb) => {
        cb.addEventListener('change', () => {
            const groupId = cb.getAttribute('data-group-toggle');
            const groups = getGroupedDatasets();
            const group = groups.find((g) => g.id === groupId);
            if (!group) return;

            const current = new Set(getEffectiveDatasetIds());
            if (cb.checked) {
                group.items.forEach((item) => current.add(item.id));
            } else {
                group.items.forEach((item) => current.delete(item.id));
            }

            state.config.datasetIds = Array.from(current);
            saveConfig();
            renderAll();
        });
    });

    // Individual dataset checkboxes
    panelEl.querySelectorAll('input[data-dataset-id]').forEach((cb) => {
        cb.addEventListener('change', () => {
            const id = cb.getAttribute('data-dataset-id');
            if (!id) return;
            const current = new Set(getEffectiveDatasetIds());
            if (cb.checked) current.add(id);
            else current.delete(id);

            state.config.datasetIds = Array.from(current);
            saveConfig();
            renderAll();
        });
    });

    // Logs
    panelEl.querySelector('#ttcs-clear-logs')?.addEventListener('click', () => {
        state.logs = [];
        saveLogs();
        renderAll();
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

    const initialServer = getSelectedServer();
    if (initialServer && isHistoryApiConfigured() && !state.config.historyServerId) {
        state.config.historyServerId = initialServer.server_device_id;
        saveConfig();
    }

    const skippedStartupPullAfterReload = consumePostReloadGuard();
    if (!skippedStartupPullAfterReload && state.tauriAvailable && state.config.autoSyncEnabled && state.config.autoPullOnStart && initialServer) {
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
