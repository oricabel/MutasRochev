// AirTasks app logic. Version history: CHANGELOG.md
// Using rock-solid Firebase v10.14.1 to avoid missing CDN script issues (404 errors)
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, signInAnonymously, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore, initializeFirestore, persistentLocalCache, persistentMultipleTabManager, doc, setDoc, getDoc, getDocs, updateDoc, deleteDoc, onSnapshot, collection, query, where, arrayUnion, writeBatch } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { initializeAppCheck, ReCaptchaV3Provider } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app-check.js";

// ---------- Version ----------
// When you release: raise APP_VERSION, add an entry to CHANGELOG below and in CHANGELOG.md,
// and raise ?v= in index.html and CACHE_NAME in sw.js.
const APP_VERSION = '1.3.1';
const CHANGELOG = [
    { version: '1.3.1', date: '03/12/2026', items: [
        'מטלה שעוד לא נשלחה לענן נשמרת בטלפון ולא נעלמת כשסוגרים או מעדכנים את האפליקציה',
        'סימון "לא נשמר עדיין" על מטלה שממתינה לשליחה, והודעה כשאין חיבור',
        'אם הענן דוחה שמירה מופיע חלון ברור עם "נסה שוב"',
        'בכניסה ראשונה חייבים לבחור חדר (לא נכנסים בטעות ל-DEFAULT-TEAM)'
    ] },
    { version: '1.3.0', date: '03/12/2026', items: [
        'מצב כהה ובהיר תוקנו בכל המסכים והחלונות (כולל תתי-משימות)',
        'שמירת מטלה סוגרת את החלון מיד',
        'מטלה חדשה נפתחת מלמעלה, בלי תאריך ובלי קטגוריות ברירת מחדל',
        'חלון "האם את/ה בטוח/ה?" לפני מחיקה',
        'ניהול קטגוריות לחדר: הוספה, שינוי שם, צבע ומחיקה',
        'מטלות חוזרות: כל שבוע או כל חודש',
        'יומן פעילות לכל מטלה',
        'גיבוי Excel מלא ושחזור מקובץ',
        'גיבוי אוטומטי של כל חדר בכל יום חמישי ב-20:00',
        'רשימת הצעות ייעול עם עריכה וסטטוס',
        'סל מחזור למטלות ותתי-משימות שנמחקו',
        'מספר גרסה ומסך "מה חדש"'
    ] },
    { version: '1.2.0', date: '01/12/2026', items: [
        'סטטוס התרעות במסך הצוות ואפשרות לכבות אותן',
        'ערכת הנושא (בהיר/כהה) נשמרת',
        'טעינה מהירה ויציבה יותר',
        'ביטול (Undo) אחרי מחיקה ולקיחת מטלה'
    ] },
    { version: '1.1.0', date: '01/12/2026', items: [
        'זיהוי משתמש לפי שם וחדר, בלי פרופילים כפולים',
        'התרעות Push עובדות',
        'עריכת מטלה כבר לא מוחקת הערות ותתי-משימות',
        'שיפורי אבטחה'
    ] }
];

const appId = 'airtasks-mobile-collab';

// Firebase App Check: proves requests come from YOUR website, not a copied API key.
// Leave empty to keep it off. To turn on: paste your reCAPTCHA v3 SITE key here (see UPDATE-GUIDE.md, step 8).
const APP_CHECK_SITE_KEY = '';
const firebaseConfig = {
    apiKey: "AIzaSyAcaZrgel-6KehnBSk16AvQ42RIMpre9y0",
    authDomain: "mutasrochev.firebaseapp.com",
    projectId: "mutasrochev",
    storageBucket: "mutasrochev.firebasestorage.app",
    messagingSenderId: "853173568158",
    appId: "1:853173568158:web:1716ad293f2d7d2687318f",
    measurementId: "G-0H1QZ3DEP4"
};

const ONE_WEEK_MS = 7 * 24 * 3600 * 1000;
const XLSX_URL = 'https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs';
let app, db, auth, currentUser, unsubscribeTasks, unsubscribeMembers, unsubscribeRoom, unsubscribeFeedback;
const AVATAR_COLORS = ['#6366f1', '#10b981', '#f59e0b', '#f43f5e', '#0ea5e9', '#8b5cf6'];
const CATEGORY_COLORS = ['#6366f1', '#0ea5e9', '#10b981', '#f59e0b', '#f43f5e', '#8b5cf6', '#ec4899', '#64748b'];
const PRIORITY_META = {
    low: { label: 'נמוכה', rank: 1, badge: 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200', bar: 'bg-slate-400' },
    medium: { label: 'בינונית', rank: 2, badge: 'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300', bar: 'bg-sky-500' },
    high: { label: 'גבוהה', rank: 3, badge: 'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-200', bar: 'bg-amber-500' },
    critical: { label: 'קריטית', rank: 4, badge: 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300', bar: 'bg-rose-500' }
};
const STATUS_LABELS = { todo: 'טרם התחיל', 'in-progress': 'בתהליך', completed: 'הושלם' };
const RECURRENCE_LABELS = { none: 'ללא', weekly: 'כל שבוע', monthly: 'כל חודש' };
const ACTIVITY_META = {
    created: { icon: 'ph-plus-circle', text: 'המטלה נוצרה' },
    edited: { icon: 'ph-pencil-simple', text: 'עריכה' },
    completed: { icon: 'ph-check-circle', text: 'סומנה כהושלמה' },
    reopened: { icon: 'ph-arrow-counter-clockwise', text: 'נפתחה מחדש' },
    claimed: { icon: 'ph-hand-grabbing', text: 'שויכה' },
    postponed: { icon: 'ph-calendar-plus', text: 'נדחתה' },
    deleted: { icon: 'ph-trash', text: 'נמחקה' },
    restored: { icon: 'ph-arrow-u-up-left', text: 'שוחזרה' },
    subtask: { icon: 'ph-list-checks', text: 'תת-משימה' },
    recurring: { icon: 'ph-repeat', text: 'נוצרה אוטומטית (מטלה חוזרת)' },
    'backup-restored': { icon: 'ph-cloud-arrow-down', text: 'שוחזרה מגיבוי' }
};
const FEEDBACK_STATUS = {
    new: { label: 'חדשה', cls: 'bg-sky-50 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300' },
    'in-progress': { label: 'בטיפול', cls: 'bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-200' },
    done: { label: 'בוצעה', cls: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300' },
    rejected: { label: 'לא תבוצע', cls: 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200' }
};
const SAFE_ID = /^[A-Za-z0-9_\-]{1,200}$/;

// ---------- Identity: remembered on this device (localStorage) + in the cloud (per-device profile doc) ----------
// These keys never change between versions, so updating the app never forgets who you are.
const LS = { member: 'airtasks_member_id', name: 'airtasks_user_name', room: 'airtasks_room_code', color: 'airtasks_user_color' };
function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
function isValidName(n) { return Boolean(n) && n.length <= 24 && !n.startsWith('חבר צוות') && n !== 'אורח'; }
function normalizeName(n) { return String(n || '').trim().replace(/\s+/g, ' ').toLowerCase(); }
function normalizeRoom(r) { return String(r || '').trim().toUpperCase().replace(/[^A-Z0-9\-_א-ת]/g, '-'); }
function newMemberId() { return 'm_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }
function isHexColor(c) { return typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c); }

const savedName = lsGet(LS.name) || '';
const savedRoom = lsGet(LS.room) || '';
let currentRoom = savedRoom || 'DEFAULT-TEAM';
let userProfile = { uid: '', memberId: lsGet(LS.member) || '', name: isValidName(savedName) ? savedName : '', color: lsGet(LS.color) || AVATAR_COLORS[0] };
let hasIdentified = Boolean(userProfile.name && savedRoom);
let membersLoaded = false, identityModalOpen = false, memberLinkPromise = null;
let allRoomTasks = [], allRoomMembers = [], allMembersRaw = [], allAvailableRooms = ['DEFAULT-TEAM'];
let roomSettings = { categories: [] };
let pendingTaskIds = new Set(), pendingSince = 0, syncTimer = null;
let feedbackItems = [], feedbackError = '', editingFeedbackId = null, editingCategoryIndex = null, editingCategoryColor = null;

const membersCol = () => collection(db, 'artifacts', appId, 'public', 'data', 'workspace_members');
const memberDoc = (id) => doc(db, 'artifacts', appId, 'public', 'data', 'workspace_members', id);
const tasksCol = () => collection(db, 'artifacts', appId, 'public', 'data', 'assignments');
const taskDoc = (id) => doc(db, 'artifacts', appId, 'public', 'data', 'assignments', id);
const roomDoc = (room) => doc(db, 'artifacts', appId, 'public', 'data', 'rooms', room);
const feedbackCol = () => collection(db, 'artifacts', appId, 'public', 'data', 'feedback');
const backupsCol = () => collection(db, 'artifacts', appId, 'backups');
const myProfileDoc = () => doc(db, 'artifacts', appId, 'users', currentUser.uid, 'settings', 'profile');
const myPushDoc = () => doc(db, 'artifacts', appId, 'users', currentUser.uid, 'settings', 'push');

function findMember(room, name) { const k = normalizeName(name); return allMembersRaw.find(m => m.roomCode === room && normalizeName(m.name) === k); }
function myUids() { const me = allMembersRaw.find(m => m.memberId === userProfile.memberId); return me ? me.uids : (currentUser ? [currentUser.uid] : []); }
function isMine(t) {
    if (!hasIdentified || !currentUser) return false;
    if (t.assigneeMemberId) return t.assigneeMemberId === userProfile.memberId;
    return Boolean((t.assigneeUid && myUids().includes(t.assigneeUid)) || (t.assigneeName && normalizeName(t.assigneeName) === normalizeName(userProfile.name)));
}
function refreshRoomMembers() { allRoomMembers = allMembersRaw.filter(m => m.roomCode === currentRoom).sort((a, b) => (b.lastSeen || 0) - (a.lastSeen || 0)); }

// Dates in the user's LOCAL time zone (toISOString() is UTC and is wrong in Israel after midnight)
function localDateStr(d = new Date()) { const z = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`; }
function fmtDate(d) { return d ? new Date(`${d}T12:00:00`).toLocaleDateString('he-IL', { day: '2-digit', month: '2-digit', year: 'numeric' }) : ''; }
function fmtDateShort(d) { return d ? new Date(`${d}T12:00:00`).toLocaleDateString('he-IL', { day: 'numeric', month: 'short' }) : ''; }
function fmtDateTime(ms) { return ms ? new Date(ms).toLocaleString('he-IL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : ''; }
const $ = (id) => document.getElementById(id);
function isOpen(id) { const e = $(id); return Boolean(e && !e.classList.contains('hidden')); }

let activeTab = 'tasks', activeFilter = 'all', scopeFilter = 'all', searchQuery = '', sortBy = 'dueDate';
let expandedCards = new Set(), expandedActivity = new Set(), selectedScheduleDays = new Set();
let isScheduleMultiSelectMode = false, longPressTimer = null, longPressTriggered = false;
let modalPriority = 'medium', modalSubtasks = [], pendingPayloadWithoutDate = null, postponingTaskId = null;

function getDueTimestamp(t) { return !t.dueDate ? 8640000000000000 : new Date(`${t.dueDate}T23:59:59`).getTime(); }
function isTaskOverdue(t) { return t.status !== 'completed' && t.dueDate && getDueTimestamp(t) < Date.now(); }
function isTaskSoftDeleted(t) { return t.deletedAt && (Date.now() - t.deletedAt < ONE_WEEK_MS); }
function isTaskExpiredDeleted(t) { return t.deletedAt && (Date.now() - t.deletedAt >= ONE_WEEK_MS); }
function recentDeletedSubtasks(t) { return (t.subtasks || []).filter(st => st.deletedAt && (Date.now() - st.deletedAt < ONE_WEEK_MS)); }
function isCompletedArchived(t) { return t.status === 'completed' && t.completedAt && (Date.now() - t.completedAt >= ONE_WEEK_MS); }
function getVisibleActiveTasks() { return allRoomTasks.filter(t => !t.deletedAt && !isCompletedArchived(t)); }
function getActiveSubtasks(t) { return (t.subtasks || []).filter(st => !st.deletedAt); }
function calculateSubtaskPct(subs) { const a = (subs || []).filter(s => !s.deletedAt); return a.length === 0 ? 0 : Math.round((a.filter(s => s.done).length / a.length) * 100); }

function getRelativeDueBadge(t) {
    if (t.status === 'completed') return { text: 'הושלם', classes: 'text-emerald-700 bg-emerald-50 dark:bg-emerald-500/15 dark:text-emerald-300' };
    if (!t.dueDate) return { text: 'ללא תאריך', classes: 'text-slate-600 bg-slate-100 dark:bg-slate-700 dark:text-slate-300' };
    const today = localDateStr();
    const tomorrowDate = new Date(); tomorrowDate.setDate(tomorrowDate.getDate() + 1);
    const tomorrow = localDateStr(tomorrowDate);
    if (isTaskOverdue(t)) return { text: 'באיחור', classes: 'text-rose-700 bg-rose-50 dark:bg-rose-500/15 dark:text-rose-300' };
    if (t.dueDate === today) return { text: 'היום', classes: 'text-amber-800 bg-amber-50 dark:bg-amber-500/15 dark:text-amber-200' };
    if (t.dueDate === tomorrow) return { text: 'מחר', classes: 'text-brand-700 bg-brand-50 dark:bg-brand-500/15 dark:text-brand-300' };
    return { text: fmtDateShort(t.dueDate), classes: 'text-slate-600 bg-slate-100 dark:bg-slate-700 dark:text-slate-300' };
}

// ---------- Activity log ----------
function logEntry(action, detail = '') {
    return { at: Date.now(), by: userProfile.name || '', byMemberId: userProfile.memberId || '', action, detail: String(detail || '').slice(0, 300) };
}
// Writes fields + optional activity entries to a task. Shows a message if the cloud refuses.
async function updateTask(id, fields, entries = []) {
    const data = { ...fields, updatedAt: Date.now() };
    const list = Array.isArray(entries) ? entries : [entries];
    if (list.length) data.activity = arrayUnion(...list);
    try { await updateDoc(taskDoc(id), data); }
    catch (e) { console.error(e); showToast('השמירה נכשלה – בדוק/י חיבור'); throw e; }
}

// ---------- Push notifications ----------
function urlBase64ToUint8Array(b64) {
    const pad = '='.repeat((4 - b64.length % 4) % 4);
    const raw = window.atob((b64 + pad).replace(/\-/g, '+').replace(/_/g, '/'));
    const arr = new Uint8Array(raw.length);
    for (let i = 0; i < raw.length; ++i) arr[i] = raw.charCodeAt(i);
    return arr;
}

const VAPID_PUBLIC_KEY = 'BNv79RfD3EOzbbMv2f8S8sILoLqGBwkADcf4sX_Ec5RD77K5mU2s_BMiKb_PGiQmnD8YxkEAXqpa2TG-7ik6RBs';
const pushSupported = () => ('serviceWorker' in navigator) && ('PushManager' in window) && ('Notification' in window);

async function savePushSubscription(sub) {
    await setDoc(myPushDoc(), { subscription: JSON.stringify(sub), memberId: userProfile.memberId, name: userProfile.name, roomCode: currentRoom, updatedAt: Date.now() }, { merge: true });
}

async function subscribeUserToPush() {
    if (!pushSupported()) return showToast('הדפדפן לא תומך בהתרעות. באייפון: הוסף למסך הבית ופתח משם');
    if (!currentUser || !hasIdentified) return showToast('יש להזדהות קודם');
    try {
        const permission = await Notification.requestPermission();
        if (permission !== 'granted') return showToast('ההרשאה להתרעות נחסמה בהגדרות הדפדפן');
        await navigator.serviceWorker.register('./sw.js');
        const reg = await navigator.serviceWorker.ready;
        let sub = await reg.pushManager.getSubscription();
        if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) });
        await savePushSubscription(sub);
        showToast('התרעות Push הופעלו!');
    } catch (err) {
        console.error(err);
        showToast('שגיאה בהפעלת התרעות');
    }
    updatePushStatusUI();
}

async function unsubscribeUserFromPush() {
    try {
        const reg = await navigator.serviceWorker.getRegistration();
        const sub = reg ? await reg.pushManager.getSubscription() : null;
        if (sub) await sub.unsubscribe();
        if (currentUser) await deleteDoc(myPushDoc());
        showToast('ההתרעות כובו במכשיר הזה');
    } catch (err) {
        console.error(err);
        showToast('שגיאה בכיבוי ההתרעות');
    }
    updatePushStatusUI();
}

// Team tab card: shows whether THIS device gets notifications, and the matching button
async function updatePushStatusUI() {
    const badge = $('push-status-badge'), hint = $('push-status-hint'), enableBtn = $('push-enable-btn'), disableBtn = $('push-disable-btn');
    if (!badge) return;
    const BADGE = {
        on: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
        off: 'bg-slate-100 text-slate-600 dark:bg-slate-700 dark:text-slate-200',
        blocked: 'bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300'
    };
    const show = (label, tone, hintText, canEnable, canDisable) => {
        badge.textContent = label;
        badge.className = `px-2 py-0.5 rounded-lg text-[10px] font-extrabold shrink-0 ${BADGE[tone]}`;
        hint.textContent = hintText || '';
        hint.classList.toggle('hidden', !hintText);
        enableBtn.classList.toggle('hidden', !canEnable);
        disableBtn.classList.toggle('hidden', !canDisable);
    };
    if (!pushSupported()) {
        const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
        return show('לא נתמך', 'off', isIOS ? 'באייפון: לחץ/י "שתף" ← "הוסף למסך הבית", ופתח/י את האפליקציה מהאייקון.' : 'הדפדפן הזה לא תומך בהתרעות.', false, false);
    }
    if (Notification.permission === 'denied') {
        return show('חסום', 'blocked', 'ההתרעות חסומות לאתר הזה. אפשר/י אותן בהגדרות הדפדפן או הטלפון, ואז חזור/י לכאן.', false, false);
    }
    let sub = null;
    try { const reg = await navigator.serviceWorker.getRegistration(); sub = reg ? await reg.pushManager.getSubscription() : null; } catch (e) {}
    if (sub && Notification.permission === 'granted') show('פעיל', 'on', '', false, true);
    else show('כבוי', 'off', '', true, false);
}

// If notifications were already allowed on this device, make sure the cloud has the current subscription
async function refreshPushSubscriptionSilently() {
    try {
        if (!pushSupported() || Notification.permission !== 'granted' || !currentUser) return;
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.getSubscription();
        if (sub) await savePushSubscription(sub);
    } catch (e) { console.warn('Push refresh skipped', e); }
}

// ---------- Startup ----------
async function initApp() {
    $('app-version-label').textContent = APP_VERSION;
    $('confirm-ok').onclick = () => closeConfirm(true);
    $('confirm-cancel').onclick = () => closeConfirm(false);
    $('confirm-modal').addEventListener('click', (e) => { if (e.target.id === 'confirm-modal') closeConfirm(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && isOpen('confirm-modal')) closeConfirm(false); });
    renderAvatarColorPicker();
    updateProfileUI();
    switchTab('tasks'); setFilter('all');
    checkVersionChange();
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').then(updatePushStatusUI).catch(err => console.error('SW registration failed:', err));
    else updatePushStatusUI();
    // Permission may be changed in the phone settings while the app is in the background
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') updatePushStatusUI(); });
    window.addEventListener('online', updateSyncBanner);
    window.addEventListener('offline', updateSyncBanner);
    // Unsent changes survive a reload, but warn anyway when they haven't reached the cloud yet
    window.addEventListener('beforeunload', (e) => { if (pendingTaskIds.size) { e.preventDefault(); e.returnValue = ''; } });
    updateSyncBanner();
    try {
        app = initializeApp(firebaseConfig);
        if (APP_CHECK_SITE_KEY) {
            // On localhost, Firebase prints a debug token in the console; register it in the console to test locally
            if (['localhost', '127.0.0.1'].includes(location.hostname)) self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
            try { initializeAppCheck(app, { provider: new ReCaptchaV3Provider(APP_CHECK_SITE_KEY), isTokenAutoRefreshEnabled: true }); }
            catch (e) { console.error('App Check init failed:', e); }
        }
        auth = getAuth(app);
        // Unsent changes are kept in the phone's storage (IndexedDB), so closing or updating the app does not lose them.
        try { db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) }); }
        catch (e) { console.warn('Offline storage unavailable, using memory only', e); db = getFirestore(app); }
        onAuthStateChanged(auth, async (u) => {
            if (!u) return;
            currentUser = u;
            userProfile.uid = u.uid;
            if (!hasIdentified) await restoreProfileFromCloud();
            setupMembersListener();
            setupRoomListeners();
        });
        await signInAnonymously(auth);
    } catch (err) { console.error("Init err:", err); }
}

// Shows "updated to version X" once after the app was updated
function checkVersionChange() {
    const seen = lsGet('airtasks_seen_version');
    lsSet('airtasks_seen_version', APP_VERSION);
    if (seen && seen !== APP_VERSION) {
        setTimeout(() => showToast(`האפליקציה עודכנה לגרסה ${APP_VERSION}`, { actionLabel: 'מה חדש', duration: 8000, onAction: openWhatsNew, afterText: null }), 1500);
    }
}

// Device storage was cleared but Firebase still knows this device -> restore silently, no popup
async function restoreProfileFromCloud() {
    try {
        const snap = await getDoc(myProfileDoc());
        if (!snap.exists()) return;
        const d = snap.data();
        if (isValidName(d.name) && d.roomCode) applyIdentity({ memberId: d.memberId || '', name: d.name, color: d.color, roomCode: d.roomCode });
    } catch (e) { console.warn('Could not restore profile', e); }
}

function applyIdentity({ memberId, name, color, roomCode }) {
    userProfile.memberId = memberId || '';
    userProfile.name = name;
    userProfile.color = color || userProfile.color;
    currentRoom = roomCode;
    hasIdentified = true;
    lsSet(LS.member, userProfile.memberId); lsSet(LS.name, name); lsSet(LS.color, userProfile.color); lsSet(LS.room, roomCode);
    updateProfileUI();
}

// Attach this device to ONE shared profile per (room, name). Never creates a duplicate.
function ensureMemberLinked() {
    if (!currentUser || !hasIdentified || !membersLoaded) return Promise.resolve();
    if (!memberLinkPromise) memberLinkPromise = linkDeviceToMember().catch(e => { memberLinkPromise = null; console.error('Profile link failed:', e); });
    return memberLinkPromise;
}
async function linkDeviceToMember() {
    if (!currentUser || !hasIdentified || !membersLoaded) return;
    const m = allMembersRaw.find(x => x.memberId === userProfile.memberId && x.roomCode === currentRoom) || findMember(currentRoom, userProfile.name);
    const memberId = m ? m.memberId : newMemberId();
    const name = m ? m.name : userProfile.name;
    const color = m ? (m.color || userProfile.color) : userProfile.color;
    const now = Date.now();
    await setDoc(memberDoc(memberId), { memberId, name, color, roomCode: currentRoom, uids: arrayUnion(currentUser.uid), lastSeen: now, ...(m ? {} : { createdAt: now }) }, { merge: true });
    await setDoc(myProfileDoc(), { memberId, name, color, roomCode: currentRoom, updatedAt: now }, { merge: true });
    applyIdentity({ memberId, name, color, roomCode: currentRoom });
    refreshPushSubscriptionSilently();
    refreshRoomMembers(); renderAll();
}

async function saveMemberFields(fields) {
    if (!currentUser || !userProfile.memberId) return;
    await setDoc(memberDoc(userProfile.memberId), { ...fields, lastSeen: Date.now() }, { merge: true });
    await setDoc(myProfileDoc(), { ...fields, updatedAt: Date.now() }, { merge: true });
}

function setupMembersListener() {
    if (unsubscribeMembers) return; // one listener for all rooms (the popup needs every room's names)
    unsubscribeMembers = onSnapshot(membersCol(), (snap) => {
        const byKey = new Map();
        const rooms = new Set();
        snap.forEach(d => {
            const data = d.data();
            if (!data.roomCode || !isValidName(data.name)) return;
            rooms.add(data.roomCode);
            const m = { ...data, memberId: d.id, uids: Array.isArray(data.uids) ? data.uids : (data.uid ? [data.uid] : []), isLegacy: !data.memberId };
            const key = data.roomCode + '|' + normalizeName(data.name);
            const prev = byKey.get(key);
            if (!prev) { byKey.set(key, m); return; }
            // Older versions created one profile per device: merge them into a single person
            const keepNew = (prev.isLegacy && !m.isLegacy) || (prev.isLegacy === m.isLegacy && (m.lastSeen || 0) > (prev.lastSeen || 0));
            const keep = keepNew ? m : prev, other = keepNew ? prev : m;
            keep.uids = Array.from(new Set([...keep.uids, ...other.uids]));
            keep.lastSeen = Math.max(keep.lastSeen || 0, other.lastSeen || 0);
            byKey.set(key, keep);
        });
        allMembersRaw = Array.from(byKey.values());
        if (hasIdentified) rooms.add(currentRoom);
        allAvailableRooms = Array.from(rooms).sort();
        membersLoaded = true;
        refreshRoomMembers();
        if (hasIdentified) ensureMemberLinked();
        if (identityModalOpen) refreshIdentityModal();
        else if (!hasIdentified) showIdentityModal(false);
        renderAll();
    }, err => console.error('Members listener error:', err));
}

// Everything that belongs to the current room: its tasks and its settings (categories)
function setupRoomListeners() { setupTasksListener(); setupRoomSettingsListener(); }

function setupTasksListener() {
    if (!currentUser) return;
    if (unsubscribeTasks) unsubscribeTasks();
    allRoomTasks = []; renderAll();
    const room = currentRoom;
    // Only this room's tasks are downloaded. DEFAULT-TEAM also holds very old tasks saved without a roomCode,
    // which a where() query cannot match, so that one room still filters on the device.
    const q = room === 'DEFAULT-TEAM' ? tasksCol() : query(tasksCol(), where('roomCode', '==', room));
    // includeMetadataChanges: also tells which tasks are saved only on this phone so far (not yet in the cloud)
    unsubscribeTasks = onSnapshot(q, { includeMetadataChanges: true }, (snap) => {
        const raw = [], pending = new Set();
        snap.forEach(d => {
            const data = d.data();
            if (d.metadata && d.metadata.hasPendingWrites) pending.add(d.id);
            let subs = []; try { subs = Array.isArray(data.subtasks) ? data.subtasks : JSON.parse(data.subtasksJson || '[]'); } catch(e){}
            raw.push({ ...data, id: d.id, subtasks: subs });
        });
        allRoomTasks = raw.filter(t => (t.roomCode || 'DEFAULT-TEAM') === room && !isTaskExpiredDeleted(t));
        pendingTaskIds = pending;
        updateSyncBanner();
        renderAll();
        if (isOpen('categories-modal')) renderCategoriesList();
    }, err => console.error('Tasks listener error:', err));
}

// Amber banner while changes are waiting on this phone to reach the cloud, or while the phone is offline
function updateSyncBanner() {
    const n = pendingTaskIds.size, offline = navigator.onLine === false;
    if (n && !pendingSince) pendingSince = Date.now();
    if (!n) pendingSince = 0;
    const b = $('sync-banner'); if (!b) return;
    const show = n > 0 || offline;
    b.classList.toggle('hidden', !show); b.classList.toggle('flex', show);
    clearTimeout(syncTimer);
    if (!show) return;
    const slow = n > 0 && Date.now() - pendingSince > 20000;
    $('sync-banner-text').textContent = n
        ? `${n === 1 ? 'מטלה אחת עדיין לא נשמרה' : `${n} מטלות עדיין לא נשמרו`} בענן${offline ? ' – אין חיבור לאינטרנט' : slow ? ' – החיבור לענן איטי או חסום' : ''}. ${n === 1 ? 'היא שמורה בטלפון ותישלח' : 'הן שמורות בטלפון ויישלחו'} לבד כשיהיה חיבור.`
        : 'אין חיבור לאינטרנט. שינויים יישמרו בטלפון ויישלחו כשהחיבור יחזור.';
    if (n && !slow) syncTimer = setTimeout(updateSyncBanner, 21000);
}

function setupRoomSettingsListener() {
    if (!currentUser) return;
    if (unsubscribeRoom) unsubscribeRoom();
    roomSettings = { categories: [] };
    const room = currentRoom;
    unsubscribeRoom = onSnapshot(roomDoc(room), (snap) => {
        if (room !== currentRoom) return;
        const data = snap.exists() ? snap.data() : {};
        roomSettings = { ...data, categories: Array.isArray(data.categories) ? data.categories.filter(c => c && typeof c.name === 'string') : [] };
        renderAll();
        refreshCategorySelect();
        if (isOpen('categories-modal')) renderCategoriesList();
    }, err => console.error('Room settings listener error:', err));
}

// ---------- Categories (saved per room in rooms/{room}) ----------
// The room's saved categories first, then any category still used by a task but not saved yet.
function getCategoryList() {
    const list = [], seen = new Set();
    (roomSettings.categories || []).forEach(c => { if (c.name && !seen.has(c.name)) { seen.add(c.name); list.push({ name: c.name, color: isHexColor(c.color) ? c.color : '#64748b' }); } });
    allRoomTasks.forEach(t => { if (t.category && !seen.has(t.category)) { seen.add(t.category); list.push({ name: t.category, color: '#64748b' }); } });
    return list;
}
function categoryColor(name) { const c = getCategoryList().find(x => x.name === name); return c ? c.color : '#64748b'; }
async function saveRoomCategories(list) {
    roomSettings = { ...roomSettings, categories: list.map(c => ({ name: c.name, color: c.color })) }; // show immediately
    await setDoc(roomDoc(currentRoom), { roomCode: currentRoom, categories: roomSettings.categories, updatedAt: Date.now(), updatedBy: userProfile.name }, { merge: true });
}
function categoryChip(name) {
    if (!name) return '';
    return `<span class="chip bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200"><span class="w-2 h-2 rounded-full shrink-0" style="background-color:${escapeHtml(categoryColor(name))}"></span>${escapeHtml(name)}</span>`;
}
function validCategoryName(v) { return v.length >= 1 && v.length <= 30; }

// Rewrites the category of many tasks at once (rename / delete of a category)
async function batchUpdateTasks(tasks, fields) {
    for (let i = 0; i < tasks.length; i += 400) {
        const batch = writeBatch(db);
        tasks.slice(i, i + 400).forEach(t => batch.update(taskDoc(t.id), { ...fields, updatedAt: Date.now() }));
        await batch.commit();
    }
}

function openCategoriesModal() {
    closeDataMenu();
    editingCategoryIndex = null;
    $('new-category-input').value = '';
    $('categories-modal').classList.remove('hidden');
    renderCategoriesList();
}
function closeCategoriesModal() { $('categories-modal').classList.add('hidden'); editingCategoryIndex = null; refreshCategorySelect(); }

function renderCategoriesList() {
    const box = $('categories-list'); if (!box) return;
    const list = getCategoryList();
    const counts = {};
    allRoomTasks.filter(t => !t.deletedAt).forEach(t => { if (t.category) counts[t.category] = (counts[t.category] || 0) + 1; });
    if (!list.length) { box.innerHTML = `<p class="text-xs text-center text-slate-500 dark:text-slate-400 py-4">אין עדיין קטגוריות בחדר. הוסף/י את הראשונה למעלה.</p>`; return; }
    box.innerHTML = list.map((c, i) => {
        if (i === editingCategoryIndex) {
            return `<div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-brand-300 dark:border-brand-500/50 space-y-2.5">
                <input id="cat-edit-input" type="text" maxlength="30" value="${escapeHtml(c.name)}" onkeydown="if(event.key==='Enter'){event.preventDefault();saveCategoryEdit(${i});}" class="field w-full px-3 py-2 rounded-xl text-xs font-bold bg-white dark:bg-slate-900">
                <div class="flex flex-wrap gap-2">${CATEGORY_COLORS.map(col => `<button type="button" onclick="pickCategoryColor('${col}')" aria-label="צבע" style="background-color:${col}" class="w-7 h-7 rounded-full transition ${col === editingCategoryColor ? 'ring-2 ring-offset-2 ring-brand-500 ring-offset-white dark:ring-offset-slate-800 scale-110' : 'opacity-80'}"></button>`).join('')}</div>
                <div class="flex gap-2"><button onclick="cancelEditCategory()" class="btn-secondary flex-1 py-2">ביטול</button><button onclick="saveCategoryEdit(${i})" class="btn-primary flex-1 py-2">שמור</button></div>
            </div>`;
        }
        return `<div class="flex items-center gap-2.5 p-2.5 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
            <span class="w-4 h-4 rounded-full shrink-0" style="background-color:${escapeHtml(c.color)}"></span>
            <span class="flex-1 min-w-0 truncate text-xs font-bold text-slate-800 dark:text-slate-100">${escapeHtml(c.name)}</span>
            <span class="text-[10px] font-bold text-slate-500 dark:text-slate-400 shrink-0">${counts[c.name] || 0} מטלות</span>
            <button onclick="startEditCategory(${i})" aria-label="ערוך" class="w-7 h-7 rounded-lg flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"><i class="ph-bold ph-pencil-simple text-xs"></i></button>
            <button onclick="deleteCategory(${i})" aria-label="מחק" class="w-7 h-7 rounded-lg flex items-center justify-center text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15"><i class="ph-bold ph-trash text-xs"></i></button>
        </div>`;
    }).join('');
    if (editingCategoryIndex !== null) setTimeout(() => $('cat-edit-input')?.focus(), 0);
}
function startEditCategory(i) { const c = getCategoryList()[i]; if (!c) return; editingCategoryIndex = i; editingCategoryColor = c.color; renderCategoriesList(); }
function cancelEditCategory() { editingCategoryIndex = null; renderCategoriesList(); }
function pickCategoryColor(col) { editingCategoryColor = col; const v = $('cat-edit-input')?.value; renderCategoriesList(); if (v !== undefined && $('cat-edit-input')) $('cat-edit-input').value = v; }
async function saveCategoryEdit(i) {
    const list = getCategoryList(); const c = list[i]; if (!c) return;
    const newName = ($('cat-edit-input')?.value || '').trim().replace(/\s+/g, ' ');
    if (!validCategoryName(newName)) return showToast('שם קטגוריה לא תקין');
    if (newName !== c.name && list.some(x => x.name === newName)) return showToast('כבר קיימת קטגוריה בשם הזה');
    const oldName = c.name;
    list[i] = { name: newName, color: editingCategoryColor || c.color };
    editingCategoryIndex = null;
    try {
        await saveRoomCategories(list);
        if (newName !== oldName) await batchUpdateTasks(allRoomTasks.filter(t => t.category === oldName), { category: newName });
        showToast('הקטגוריה עודכנה');
    } catch (e) { console.error(e); showToast('העדכון נכשל'); }
    renderCategoriesList(); renderAll();
}
async function deleteCategory(i) {
    const list = getCategoryList(); const c = list[i]; if (!c) return;
    const using = allRoomTasks.filter(t => t.category === c.name);
    const active = using.filter(t => !t.deletedAt).length;
    const ok = await askConfirm({ title: `למחוק את הקטגוריה "${c.name}"?`, message: active ? `${active} מטלות משתמשות בה. הן יישארו בלי קטגוריה.` : 'אין מטלות בקטגוריה הזו.', confirmText: 'מחק קטגוריה' });
    if (!ok) return;
    try {
        await saveRoomCategories(list.filter((_, j) => j !== i));
        if (using.length) await batchUpdateTasks(using, { category: '' });
        showToast('הקטגוריה נמחקה');
    } catch (e) { console.error(e); showToast('המחיקה נכשלה'); }
    renderCategoriesList(); renderAll();
}
async function createCategory(rawName) {
    const name = String(rawName || '').trim().replace(/\s+/g, ' ');
    if (!validCategoryName(name)) { showToast('הזן/י שם קטגוריה (עד 30 תווים)'); return null; }
    const list = getCategoryList();
    const existing = list.find(x => normalizeName(x.name) === normalizeName(name));
    if (existing) return existing.name;
    list.push({ name, color: CATEGORY_COLORS[list.length % (CATEGORY_COLORS.length - 1)] });
    try { await saveRoomCategories(list); }
    catch (e) { console.error(e); showToast('שמירת הקטגוריה נכשלה'); return null; }
    showToast(`הקטגוריה "${name}" נוספה לחדר`);
    return name;
}
async function addCategoryFromManager() {
    const name = await createCategory($('new-category-input').value);
    if (name) { $('new-category-input').value = ''; renderCategoriesList(); }
}

// ---------- Profile ----------
function updateProfileUI() {
    const ini = (userProfile.name || 'א').charAt(0).toUpperCase();
    const setTxt = (id, v) => { const e = $(id); if (e) e.textContent = v; };
    setTxt('header-avatar', ini); setTxt('profile-preview-avatar', ini);
    $('header-avatar').style.backgroundColor = userProfile.color;
    $('profile-preview-avatar').style.backgroundColor = userProfile.color;
    setTxt('header-room-badge', currentRoom); setTxt('team-room-code-display', currentRoom);
    setTxt('members-room-title', currentRoom);
    setTxt('profile-uid-display', currentUser ? currentUser.uid : 'מתחבר...');
    const ni = $('profile-name-input'); if (ni && document.activeElement !== ni) ni.value = userProfile.name;
    renderAvatarColorPicker();
}
function renderAvatarColorPicker() { const c = $('avatar-color-picker'); if (c) c.innerHTML = AVATAR_COLORS.map(color => `<button onclick="selectAvatarColor('${color}')" aria-label="צבע" style="background-color:${color}" class="w-7 h-7 rounded-full transition ${color === userProfile.color ? 'ring-2 ring-offset-2 ring-brand-500 ring-offset-white dark:ring-offset-slate-800 scale-110' : 'opacity-75'}"></button>`).join(''); }

// Keeps the name/color shown on this member's task cards in sync after a profile change
async function updateMyTaskAssigneeFields(myTasks, fields) {
    await Promise.all(myTasks.map(t => updateDoc(taskDoc(t.id), { ...fields, assigneeMemberId: userProfile.memberId }).catch(e => console.warn(e))));
}

async function selectAvatarColor(c) {
    if (!hasIdentified) return;
    const myTasks = allRoomTasks.filter(isMine);
    userProfile.color = c;
    lsSet(LS.color, c);
    updateProfileUI();
    await saveMemberFields({ color: c });
    await updateMyTaskAssigneeFields(myTasks, { assigneeColor: c });
    showToast('צבע עודכן');
}

async function saveUserProfile() {
    const v = ($('profile-name-input')?.value || '').trim().replace(/\s+/g, ' ');
    if (!isValidName(v)) return showToast('שם לא תקין');
    if (!hasIdentified || !currentUser) return;
    if (v === userProfile.name) return showToast('לא בוצע שינוי');
    const clash = findMember(currentRoom, v);
    if (clash && clash.memberId !== userProfile.memberId) return showToast('השם כבר תפוס בחדר הזה');
    const myTasks = allRoomTasks.filter(isMine);
    userProfile.name = v;
    lsSet(LS.name, v);
    updateProfileUI();
    await saveMemberFields({ name: v });
    await updateMyTaskAssigneeFields(myTasks, { assigneeName: v });
    showToast('פרופיל עודכן ונשמר!');
}

function openSwitchUser() { showIdentityModal(true); }

function fallbackCopy(t, m){ const el=document.createElement('textarea'); el.value=t; document.body.appendChild(el); el.select(); document.execCommand('copy'); document.body.removeChild(el); showToast(m); }
function copyRoomCode(){ if(navigator.clipboard) navigator.clipboard.writeText(currentRoom).then(()=>showToast('קוד הועתק!')).catch(()=>fallbackCopy(currentRoom,'קוד הועתק!')); else fallbackCopy(currentRoom,'קוד הועתק!'); }
function copyUserUid(){ if(currentUser && navigator.clipboard) navigator.clipboard.writeText(currentUser.uid).then(()=>showToast('UID הועתק!')).catch(()=>fallbackCopy(currentUser.uid,'UID הועתק!')); }

// ---------- Rendering ----------
function renderAll() { renderDashboardSummary(); renderFilterCounts(); renderTasksList(); if(activeTab==='schedule')renderScheduleView(); if(activeTab==='analytics')renderAnalyticsView(); if(activeTab==='team')renderTeamView(); }
function renderDashboardSummary() {
    const a = getVisibleActiveTasks(), t = a.length;
    const pct = t===0 ? 0 : Math.round(a.reduce((s,x)=>s+(x.status==='completed'?100:Number(x.progress||0)),0)/t);
    const r = $('hero-progress-ring'); if(r) r.style.strokeDashoffset = 201.06 - (pct/100)*201.06;
    const p = $('hero-progress-pct'); if(p) p.textContent = pct+'%';
    const txt = $('header-online-text'); if(txt) txt.textContent = allRoomMembers.length > 1 ? `${allRoomMembers.length} חברים` : 'חבר 1';
}
function renderFilterCounts() {
    const v = getVisibleActiveTasks();
    const sc = scopeFilter==='mine' ? v.filter(isMine) : v;
    $('count-mine').textContent = v.filter(isMine).length;
    const c = { all: sc.length, todo: sc.filter(x=>x.status==='todo').length, 'in-progress': sc.filter(x=>x.status==='in-progress').length, 'due-soon': sc.filter(x=>x.status!=='completed'&&x.dueDate&&getDueTimestamp(x)-Date.now()>=0&&getDueTimestamp(x)-Date.now()<=172800000).length, overdue: sc.filter(x=>isTaskOverdue(x)).length, completed: sc.filter(x=>x.status==='completed').length };
    Object.keys(c).forEach(k => { const e=$(`count-${k}`); if(e) e.textContent=c[k]; });
    document.querySelectorAll('.filter-tab').forEach(b => b.classList.toggle('is-active', b.getAttribute('data-filter') === activeFilter));
    $('scope-btn-all').classList.toggle('is-active', scopeFilter === 'all');
    $('scope-btn-mine').classList.toggle('is-active', scopeFilter === 'mine');
    const banner = $('deleted-banner');
    banner.classList.toggle('hidden', activeFilter !== 'deleted');
    banner.classList.toggle('flex', activeFilter === 'deleted');
}

function renderDeletedCard(t) {
    const subs = recentDeletedSubtasks(t);
    const taskDeleted = isTaskSoftDeleted(t);
    return `<article class="card p-4 space-y-2.5 border-rose-200 dark:border-rose-500/30">
        <div class="flex items-start justify-between gap-2"><h3 class="text-sm font-bold text-slate-900 dark:text-white">${escapeHtml(t.title)}</h3>${taskDeleted ? `<span class="chip bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300 shrink-0">נמחקה ${fmtDateShort(localDateStr(new Date(t.deletedAt)))}</span>` : ''}</div>
        ${taskDeleted ? `<div class="flex justify-between gap-2"><button onclick="permanentDeleteAssignment('${t.id}')" class="px-3 py-1.5 rounded-xl text-xs font-bold text-rose-700 dark:text-rose-300 hover:bg-rose-50 dark:hover:bg-rose-500/15">מחק לצמיתות</button><button onclick="recoverAssignment('${t.id}')" class="px-3 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-bold">שחזר מטלה</button></div>` : ''}
        ${subs.length ? `<div class="space-y-1.5"><p class="text-[11px] font-bold text-slate-600 dark:text-slate-300">תתי-משימות שנמחקו:</p>${subs.map(s => `<div class="flex items-center justify-between gap-2 p-2 rounded-xl bg-slate-50 dark:bg-slate-900/60"><span class="text-xs text-slate-800 dark:text-slate-100">${escapeHtml(s.text)}</span><button onclick="restoreSubtask('${t.id}','${escapeHtml(s.id)}')" class="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 shrink-0">שחזר</button></div>`).join('')}</div>` : ''}
    </article>`;
}

function renderActivity(t) {
    const entries = Array.isArray(t.activity) ? [...t.activity] : [];
    if (!entries.length && t.createdAt) entries.push({ at: t.createdAt, by: t.createdBy || '', action: 'created' });
    if (!entries.length) return '';
    entries.sort((a, b) => (b.at || 0) - (a.at || 0));
    const showAll = expandedActivity.has(t.id);
    const list = showAll ? entries : entries.slice(0, 3);
    return `<div class="space-y-1.5 pt-1">
        <p class="text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center gap-1.5"><i class="ph-bold ph-clock-counter-clockwise"></i>יומן פעילות</p>
        ${list.map(e => { const m = ACTIVITY_META[e.action] || { icon: 'ph-dot-outline', text: e.action }; return `<div class="flex gap-2 text-[11px]"><i class="ph-bold ${m.icon} text-slate-500 dark:text-slate-400 mt-0.5 shrink-0"></i><div class="min-w-0"><span class="font-bold text-slate-800 dark:text-slate-100">${escapeHtml(m.text)}</span>${e.detail ? `<span class="text-slate-600 dark:text-slate-300"> · ${escapeHtml(e.detail)}</span>` : ''}<div class="text-[10px] text-slate-500 dark:text-slate-400">${escapeHtml(e.by || '')}${e.by ? ' · ' : ''}${fmtDateTime(e.at)}</div></div></div>`; }).join('')}
        ${entries.length > 3 ? `<button onclick="toggleActivity('${t.id}')" class="text-[11px] font-bold text-brand-700 dark:text-brand-300 hover:underline">${showAll ? 'הצג פחות' : `הצג הכל (${entries.length})`}</button>` : ''}
    </div>`;
}

function renderTasksList() {
    const c = $('tasks-list'); if(!c) return;
    const f = allRoomTasks.filter(t => {
        if(activeFilter==='deleted') return isTaskSoftDeleted(t) || (!t.deletedAt && recentDeletedSubtasks(t).length > 0);
        if(t.deletedAt || isCompletedArchived(t)) return false;
        if(scopeFilter==='mine' && !isMine(t)) return false;
        if(activeFilter==='todo'&&t.status!=='todo') return false; if(activeFilter==='in-progress'&&t.status!=='in-progress') return false; if(activeFilter==='completed'&&t.status!=='completed') return false; if(activeFilter==='overdue'&&!isTaskOverdue(t)) return false; if(activeFilter==='due-soon'&&(t.status==='completed'||!t.dueDate||getDueTimestamp(t)-Date.now()<0||getDueTimestamp(t)-Date.now()>172800000)) return false;
        if(searchQuery){ const q=searchQuery.toLowerCase(); return [t.title, t.category, t.assigneeName, t.notes, ...getActiveSubtasks(t).map(s => s.text)].some(x => (x||'').toLowerCase().includes(q)); }
        return true;
    }).sort((a,b)=>{
        if(a.status==='completed'&&b.status!=='completed')return 1; if(b.status==='completed'&&a.status!=='completed')return -1;
        if(sortBy==='dueDate')return getDueTimestamp(a)-getDueTimestamp(b); if(sortBy==='priority')return (PRIORITY_META[b.priority]?.rank||2)-(PRIORITY_META[a.priority]?.rank||2); if(sortBy==='progress')return (b.progress||0)-(a.progress||0); return (a.category||'').localeCompare(b.category||'','he');
    });
    if(f.length===0){
        c.innerHTML=`<div class="card p-8 text-center text-sm font-bold text-slate-600 dark:text-slate-300">${activeFilter==='deleted' ? 'סל המחזור ריק' : 'לא נמצאו מטלות'}</div>`;
        return;
    }
    c.innerHTML = f.map(t => {
        if(activeFilter==='deleted') return renderDeletedCard(t);
        const pr=PRIORITY_META[t.priority]||PRIORITY_META.medium, b=getRelativeDueBadge(t), done=t.status==='completed', ex=expandedCards.has(t.id), asg=t.assigneeName||'פתוח', sub=getActiveSubtasks(t);
        const rec = t.recurrence && t.recurrence !== 'none' ? `<span class="chip bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300"><i class="ph-bold ph-repeat"></i>${RECURRENCE_LABELS[t.recurrence] || ''}</span>` : '';
        return `
        <article class="card p-4 transition-all ${done?'opacity-80':''}">
            <div class="flex justify-between gap-2 mb-2">
                <div class="flex flex-wrap gap-1.5">${categoryChip(t.category)}<span class="chip ${pr.badge}">${pr.label}</span>${rec}${pendingTaskIds.has(t.id) ? '<span class="chip bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-200"><i class="ph-bold ph-cloud-slash"></i>לא נשמר עדיין</span>' : ''}</div>
                <div class="flex gap-1 shrink-0"><span class="chip ${b.classes}">${b.text}</span>${!done?`<button onclick="openPostponeModal('${t.id}')" class="chip bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-200 hover:bg-amber-100 dark:hover:bg-amber-500/25">דחה</button>`:''}</div>
            </div>
            <div class="flex gap-3 items-start"><button onclick="toggleTaskCompletion('${t.id}')" aria-label="${done?'בטל השלמה':'סמן כהושלם'}" class="w-6 h-6 rounded-xl border-2 flex items-center justify-center shrink-0 transition ${done?'bg-emerald-500 border-emerald-500 text-white':'border-slate-300 dark:border-slate-500 hover:border-emerald-500'}">${done?'<i class="ph-bold ph-check text-xs"></i>':''}</button><div class="flex-1 min-w-0 cursor-pointer" onclick="toggleExpandCard('${t.id}')"><h3 class="text-sm font-bold text-slate-900 dark:text-white ${done?'line-through':''}">${escapeHtml(t.title)}</h3>${sub.length?`<p class="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">${sub.filter(s=>s.done).length}/${sub.length} תתי-משימות</p>`:''}</div><button onclick="toggleExpandCard('${t.id}')" aria-label="פרטים" class="p-1 text-slate-500 dark:text-slate-400"><i class="ph-bold ${ex?'ph-caret-up':'ph-caret-down'}"></i></button></div>
            <div class="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-700 flex justify-between gap-2 items-center">
                <button onclick="claimOrAssignToMe('${t.id}')" class="px-2 py-1 rounded-xl bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 flex gap-1 items-center">
                    <span style="background-color:${escapeHtml(t.assigneeColor||'#64748b')}" class="w-4 h-4 rounded-full text-white text-[9px] flex items-center justify-center">${escapeHtml(asg.charAt(0))}</span>
                    <span class="text-[10px] font-bold">${escapeHtml(asg)}</span>
                </button>
                <div class="flex-1 flex items-center gap-1.5 px-1">
                    <div class="flex-1 h-1.5 bg-slate-100 dark:bg-slate-700 rounded-full"><div class="h-full rounded-full ${done?'bg-emerald-500':'bg-brand-500'}" style="width:${t.progress||0}%"></div></div>
                    <span class="text-[10px] font-bold w-7 text-slate-600 dark:text-slate-300">${t.progress||0}%</span>
                </div>
                <div class="flex gap-0.5"><button onclick="openAssignmentModal('${t.id}')" aria-label="ערוך" class="w-7 h-7 rounded-lg flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-700"><i class="ph-bold ph-pencil-simple text-xs"></i></button><button onclick="deleteAssignment('${t.id}')" aria-label="מחק" class="w-7 h-7 rounded-lg flex items-center justify-center text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15"><i class="ph-bold ph-trash text-xs"></i></button></div>
            </div>
            ${ex ? `<div class="mt-3 pt-3 border-t border-slate-100 dark:border-slate-700 space-y-2.5">
                ${t.notes?`<div class="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 text-slate-800 dark:text-slate-100 text-xs whitespace-pre-line">${escapeHtml(t.notes)}</div>`:''}
                ${sub.length>0?`<div class="space-y-1.5">${sub.map(s=>`<label class="flex items-center gap-2 p-2 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-700 cursor-pointer"><input type="checkbox" ${s.done?'checked':''} onchange="toggleCardSubtask('${t.id}','${escapeHtml(s.id)}')"><span class="text-xs text-slate-800 dark:text-slate-100 ${s.done?'line-through text-slate-500 dark:text-slate-400':''}">${escapeHtml(s.text)}</span></label>`).join('')}</div>`:'<p class="text-[11px] text-slate-500 dark:text-slate-400 text-center">אין תתי-משימות</p>'}
                ${renderActivity(t)}
            </div>` : ''}
        </article>`;
    }).join('');
}

function handleDayPointerDown(d) { longPressTriggered=false; clearTimeout(longPressTimer); longPressTimer=setTimeout(()=>{longPressTriggered=true; isScheduleMultiSelectMode=true; if(selectedScheduleDays.has(d))selectedScheduleDays.delete(d); else selectedScheduleDays.add(d); renderScheduleView();},420); }
function handleDayPointerUp() { clearTimeout(longPressTimer); }
function handleDayClick(d) { if(longPressTriggered){longPressTriggered=false;return;} if(isScheduleMultiSelectMode){if(selectedScheduleDays.has(d))selectedScheduleDays.delete(d);else selectedScheduleDays.add(d);if(selectedScheduleDays.size===0)isScheduleMultiSelectMode=false;}else{if(selectedScheduleDays.size===1&&selectedScheduleDays.has(d))selectedScheduleDays.clear();else{selectedScheduleDays.clear();selectedScheduleDays.add(d);}} renderScheduleView(); }
function clearScheduleDaySelection() { selectedScheduleDays.clear(); isScheduleMultiSelectMode=false; renderScheduleView(); }

function renderScheduleView() {
    const strip = $('week-strip'), bucketsEl = $('schedule-buckets');
    if(!strip || !bucketsEl) return;
    const today = new Date(), days = [];
    for (let i = 0; i < 14; i++) { const d = new Date(today); d.setDate(today.getDate() + i); days.push(localDateStr(d)); }
    const visibleTasks = getVisibleActiveTasks().filter(t => t.dueDate);
    const perDay = {}; visibleTasks.forEach(t => { if (t.status !== 'completed') perDay[t.dueDate] = (perDay[t.dueDate] || 0) + 1; });

    strip.innerHTML = days.map((d, i) => {
        const dateObj = new Date(`${d}T12:00:00`);
        const isSelected = selectedScheduleDays.has(d), isToday = i === 0;
        let cls = 'flex flex-col items-center justify-center py-2 rounded-2xl border transition-all cursor-pointer select-none';
        if (isSelected) cls += ' bg-brand-600 border-brand-600 text-white shadow-md scale-105';
        else if (isToday) cls += ' bg-brand-50 dark:bg-brand-500/20 border-brand-200 dark:border-brand-500/40 text-brand-700 dark:text-brand-200';
        else cls += ' bg-slate-50 dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-700';
        return `<div onpointerdown="handleDayPointerDown('${d}')" onpointerup="handleDayPointerUp()" onpointerleave="handleDayPointerUp()" onclick="handleDayClick('${d}')" class="${cls}"><span class="text-[10px] font-bold mb-0.5">${dateObj.toLocaleDateString('he-IL', { weekday: 'short' })}</span><span class="text-sm font-extrabold">${dateObj.getDate()}</span><span class="h-1.5 mt-0.5 flex items-center">${perDay[d] ? '<span class="w-1.5 h-1.5 rounded-full bg-current opacity-80"></span>' : ''}</span></div>`;
    }).join('');

    const bar = $('schedule-selection-bar');
    if(selectedScheduleDays.size > 0) { bar.classList.replace('hidden', 'flex'); $('schedule-selection-text').textContent = `נבחרו ${selectedScheduleDays.size} ימים`; }
    else bar.classList.replace('flex', 'hidden');

    const buckets = { overdue: [], today: [], tomorrow: [], upcoming: [], later: [] };
    const todayStr = days[0], tomorrowStr = days[1];
    visibleTasks.forEach(t => {
        if (selectedScheduleDays.size > 0 && !selectedScheduleDays.has(t.dueDate) && !isTaskOverdue(t)) return;
        if (isTaskOverdue(t)) buckets.overdue.push(t);
        else if (t.dueDate === todayStr) buckets.today.push(t);
        else if (t.dueDate === tomorrowStr) buckets.tomorrow.push(t);
        else if (days.includes(t.dueDate)) buckets.upcoming.push(t);
        else buckets.later.push(t);
    });

    const renderGroup = (title, tasks, icon, colorClass, emptyMsg) => {
        if (tasks.length === 0 && selectedScheduleDays.size > 0) return '';
        return `<div class="space-y-3">
            <h3 class="text-sm font-bold flex items-center gap-2 text-slate-800 dark:text-slate-100"><i class="ph-fill ${icon} ${colorClass}"></i> ${title} <span class="px-1.5 py-0.5 rounded-md text-[10px] bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-200">${tasks.length}</span></h3>
            ${tasks.length > 0
                ? `<div class="space-y-2.5">${tasks.map(t => {
                    const pr=PRIORITY_META[t.priority]||PRIORITY_META.medium, done=t.status==='completed', asg=t.assigneeName||'פתוח';
                    return `<div class="card rounded-2xl p-3 flex items-center gap-3 ${done?'opacity-80':''}">
                        <button onclick="toggleTaskCompletion('${t.id}')" aria-label="סמן כהושלם" class="w-6 h-6 rounded-xl border-2 flex items-center justify-center shrink-0 ${done?'bg-emerald-500 border-emerald-500 text-white':'border-slate-300 dark:border-slate-500'}">${done?'<i class="ph-bold ph-check text-xs"></i>':''}</button>
                        <div class="flex-1 min-w-0"><h4 class="text-xs font-bold text-slate-900 dark:text-white ${done?'line-through':''} truncate">${escapeHtml(t.title)}</h4>
                        <div class="flex items-center gap-2 mt-1"><span class="chip ${pr.badge}">${pr.label}</span>${t.dueDate && !isTaskOverdue(t) ? `<span class="text-[10px] text-slate-500 dark:text-slate-400">${fmtDateShort(t.dueDate)}</span>` : ''}<span class="text-[10px] text-slate-600 dark:text-slate-300 truncate">${escapeHtml(asg)}</span></div></div>
                        <button onclick="openPostponeModal('${t.id}')" aria-label="דחה" class="w-7 h-7 rounded-xl bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0"><i class="ph-bold ph-calendar-plus"></i></button>
                    </div>`;
                }).join('')}</div>`
                : `<div class="bg-slate-50 dark:bg-slate-800/50 border border-dashed border-slate-300 dark:border-slate-700 rounded-2xl p-4 text-center"><p class="text-xs font-medium text-slate-500 dark:text-slate-400">${emptyMsg}</p></div>`
            }
        </div>`;
    };

    bucketsEl.innerHTML =
        (buckets.overdue.length > 0 ? renderGroup('באיחור', buckets.overdue, 'ph-warning-circle', 'text-rose-500', '') : '') +
        renderGroup('היום', buckets.today, 'ph-sun', 'text-amber-500', 'אין מטלות להיום') +
        renderGroup('מחר', buckets.tomorrow, 'ph-arrow-circle-left', 'text-brand-500', 'אין מטלות למחר') +
        renderGroup('בהמשך השבועיים', buckets.upcoming, 'ph-calendar-blank', 'text-indigo-400', 'אין מטלות קרובות') +
        (selectedScheduleDays.size === 0 && buckets.later.length > 0 ? renderGroup('עתידיות', buckets.later, 'ph-calendar-dots', 'text-slate-400', '') : '');
}

function renderAnalyticsView() {
    const v = getVisibleActiveTasks();
    const total = v.length;
    const completed = v.filter(t => t.status === 'completed').length;
    const completionRate = total === 0 ? 0 : Math.round((completed / total) * 100);
    $('stat-completion-rate').textContent = `${completionRate}%`;
    $('stat-completion-sub').textContent = `${completed} מתוך ${total} הושלמו`;

    let totalSubs = 0, doneSubs = 0;
    v.forEach(t => { const subs = getActiveSubtasks(t); totalSubs += subs.length; doneSubs += subs.filter(s => s.done).length; });
    $('stat-avg-progress').textContent = `${totalSubs === 0 ? 0 : Math.round((doneSubs / totalSubs) * 100)}%`;
    $('stat-subtasks-done').textContent = `${doneSubs}/${totalSubs} תתי-משימות`;

    const sCounts = { todo: 0, 'in-progress': 0, completed: 0 };
    v.forEach(t => { if(sCounts[t.status] !== undefined) sCounts[t.status]++; });
    const bar = $('status-bar-stacked');
    bar.innerHTML = '';
    if(total > 0) {
        const wT = (sCounts.todo/total)*100, wI = (sCounts['in-progress']/total)*100, wC = (sCounts.completed/total)*100;
        if(wT>0) bar.innerHTML += `<div style="width:${wT}%" class="bg-slate-400 dark:bg-slate-500"></div>`;
        if(wI>0) bar.innerHTML += `<div style="width:${wI}%" class="bg-brand-500"></div>`;
        if(wC>0) bar.innerHTML += `<div style="width:${wC}%" class="bg-emerald-500"></div>`;
    }
    $('status-legend').innerHTML = `
        <div class="text-center"><div class="text-[10px] text-slate-600 dark:text-slate-300">טרם התחיל</div><div class="text-xs font-bold text-slate-800 dark:text-slate-100">${sCounts.todo}</div></div>
        <div class="text-center border-r border-slate-100 dark:border-slate-700"><div class="text-[10px] text-brand-700 dark:text-brand-300">בתהליך</div><div class="text-xs font-bold text-brand-700 dark:text-brand-300">${sCounts['in-progress']}</div></div>
        <div class="text-center border-r border-slate-100 dark:border-slate-700"><div class="text-[10px] text-emerald-700 dark:text-emerald-300">הושלם</div><div class="text-xs font-bold text-emerald-700 dark:text-emerald-300">${sCounts.completed}</div></div>`;

    const aMap = {};
    v.forEach(t => { const a = t.assigneeName || 'לא משויך'; aMap[a] = (aMap[a] || 0) + 1; });
    $('assignee-breakdown').innerHTML = Object.entries(aMap).sort((a,b)=>b[1]-a[1]).map(([name, count]) => {
        const pct = Math.round((count/total)*100);
        return `<div class="space-y-1"><div class="flex justify-between text-[11px]"><span class="font-bold text-slate-800 dark:text-slate-100">${escapeHtml(name)}</span><span class="text-slate-600 dark:text-slate-300">${count} מטלות (${pct}%)</span></div><div class="h-1.5 w-full bg-slate-100 dark:bg-slate-700 rounded-full overflow-hidden"><div class="h-full bg-indigo-400 rounded-full" style="width:${pct}%"></div></div></div>`;
    }).join('') || '<p class="text-[11px] text-slate-500 dark:text-slate-400">אין נתונים</p>';

    const pMap = { low: 0, medium: 0, high: 0, critical: 0 };
    v.forEach(t => { if(pMap[t.priority] !== undefined) pMap[t.priority]++; });
    $('priority-bars').innerHTML = Object.entries(pMap).filter(([_,c])=>c>0).sort((a,b)=>PRIORITY_META[b[0]].rank - PRIORITY_META[a[0]].rank).map(([p, c]) => {
        const pct = Math.round((c/total)*100), meta = PRIORITY_META[p];
        return `<div class="flex items-center gap-2"><span class="w-12 text-[11px] font-bold text-slate-700 dark:text-slate-200">${meta.label}</span><div class="flex-1 h-1.5 bg-slate-100 dark:bg-slate-700 rounded-full overflow-hidden"><div class="h-full ${meta.bar} rounded-full" style="width:${pct}%"></div></div><span class="w-6 text-left text-[11px] font-bold text-slate-800 dark:text-slate-100">${c}</span></div>`;
    }).join('') || '<p class="text-[11px] text-slate-500 dark:text-slate-400">אין נתונים</p>';

    const cMap = {};
    v.forEach(t => { const c = t.category || 'ללא קטגוריה'; cMap[c] = (cMap[c] || 0) + 1; });
    $('course-breakdown').innerHTML = Object.entries(cMap).sort((a,b)=>b[1]-a[1]).map(([c, count]) => `<div class="flex justify-between items-center p-2 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-100 dark:border-slate-700"><span class="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100"><span class="w-2.5 h-2.5 rounded-full" style="background-color:${escapeHtml(c === 'ללא קטגוריה' ? '#94a3b8' : categoryColor(c))}"></span>${escapeHtml(c)}</span><span class="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-700 text-[10px] font-bold text-slate-700 dark:text-slate-200 shadow-sm border border-slate-200 dark:border-slate-600">${count}</span></div>`).join('') || '<p class="text-[11px] text-slate-500 dark:text-slate-400">אין נתונים</p>';
}

function renderTeamView() {
    updateProfileUI();
    const listEl = $('team-members-list');
    if (!listEl) return;
    const members = allRoomMembers.length > 0 ? allRoomMembers : [{ uid: currentUser?.uid || 'local', name: userProfile.name, color: userProfile.color }];
    listEl.innerHTML = members.map(m => `
        <div class="flex items-center justify-between p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-700">
            <div class="flex items-center gap-3">
                <span style="background-color: ${escapeHtml(m.color || '#6366f1')}" class="w-9 h-9 rounded-2xl text-white font-extrabold text-xs flex items-center justify-center">${escapeHtml((m.name || 'א').charAt(0).toUpperCase())}</span>
                <div>
                    <p class="text-xs font-bold text-slate-900 dark:text-white">${escapeHtml(m.name)}${m.memberId && m.memberId === userProfile.memberId ? ' <span class="text-[10px] text-brand-700 dark:text-brand-300">(את/ה)</span>' : ''}</p>
                    ${m.lastSeen ? `<p class="text-[10px] text-slate-500 dark:text-slate-400">נראה לאחרונה: ${new Date(m.lastSeen).toLocaleString('he-IL', {day:'numeric', month:'numeric', hour:'2-digit', minute:'2-digit'})}</p>` : ''}
                </div>
            </div>
        </div>`).join('');
    $('members-count-badge').textContent = `${members.length} חברים`;
}

// ---------- Task actions ----------
async function toggleTaskCompletion(id) {
    if (!currentUser) return;
    const t = allRoomTasks.find(a => a.id === id); if (!t) return;
    const done = t.status !== 'completed';
    const fields = { status: done ? 'completed' : 'in-progress', progress: done ? 100 : (t.progress === 100 ? 50 : t.progress || 0), completedAt: done ? Date.now() : null };
    await updateTask(id, fields, logEntry(done ? 'completed' : 'reopened'));
    if (done) await createNextOccurrence({ ...t, ...fields });
}
async function toggleCardSubtask(tId, sId) {
    if (!currentUser) return;
    const t = allRoomTasks.find(a => a.id === tId); if (!t) return;
    const target = t.subtasks.find(x => x.id === sId); if (!target) return;
    const s = t.subtasks.map(x => x.id === sId ? { ...x, done: !x.done } : x);
    const p = calculateSubtaskPct(s);
    const status = p === 100 ? 'completed' : (p > 0 ? 'in-progress' : (t.status === 'completed' ? 'in-progress' : t.status));
    const fields = { subtasks: s, subtasksJson: JSON.stringify(s), progress: p, status, completedAt: status === 'completed' ? (t.completedAt || Date.now()) : null };
    const entries = [logEntry('subtask', `"${target.text}" ${target.done ? '– בוטל הסימון' : 'בוצעה'}`)];
    const becameDone = status === 'completed' && t.status !== 'completed';
    if (becameDone) entries.push(logEntry('completed', 'כל תתי-המשימות בוצעו'));
    await updateTask(tId, fields, entries);
    if (becameDone) await createNextOccurrence({ ...t, ...fields });
}
async function restoreSubtask(tId, sId) {
    const t = allRoomTasks.find(a => a.id === tId); if (!t) return;
    const target = t.subtasks.find(x => x.id === sId); if (!target) return;
    const s = t.subtasks.map(x => { if (x.id !== sId) return x; const { deletedAt, ...rest } = x; return rest; });
    await updateTask(tId, { subtasks: s, subtasksJson: JSON.stringify(s), progress: calculateSubtaskPct(s) }, logEntry('subtask', `"${target.text}" שוחזרה`));
    showToast('תת-המשימה שוחזרה');
}
function toggleActivity(id) { expandedActivity.has(id) ? expandedActivity.delete(id) : expandedActivity.add(id); renderTasksList(); }
function shortTitle(t) { const s = (t && t.title) || 'המטלה'; return s.length > 22 ? s.slice(0, 21) + '…' : s; }

async function claimOrAssignToMe(id) {
    if (!currentUser || !hasIdentified) return;
    const t = allRoomTasks.find(x => x.id === id); if (!t) return;
    if (isMine(t)) return showToast('המטלה כבר משויכת אליך');
    if (t.assigneeName) {
        const ok = await askConfirm({ title: 'להעביר את המטלה אליך?', message: `"${t.title}" משויכת כרגע ל-${t.assigneeName}.`, confirmText: 'העבר אליי', tone: 'primary' });
        if (!ok) return;
    }
    const previous = { assigneeMemberId: t.assigneeMemberId || null, assigneeUid: t.assigneeUid || null, assigneeName: t.assigneeName || null, assigneeColor: t.assigneeColor || null };
    await updateTask(id, { assigneeMemberId: userProfile.memberId, assigneeUid: currentUser.uid, assigneeName: userProfile.name, assigneeColor: userProfile.color }, logEntry('claimed', `ל-${userProfile.name}${t.assigneeName ? ` (במקום ${t.assigneeName})` : ''}`));
    showToast('המטלה שויכה אליך', { actionLabel: 'בטל', duration: 5000, onAction: () => updateTask(id, previous, logEntry('claimed', `הוחזרה ל-${t.assigneeName || 'לא משויך'}`)) });
}
async function deleteAssignment(id) {
    if (!currentUser) return;
    const t = allRoomTasks.find(x => x.id === id); if (!t) return;
    const ok = await askConfirm({ title: 'למחוק את המטלה?', message: `"${t.title}"\nאפשר לשחזר אותה מסל המחזור במשך שבוע.`, confirmText: 'מחק' });
    if (!ok) return;
    await updateTask(id, { deletedAt: Date.now() }, logEntry('deleted'));
    showToast(`"${shortTitle(t)}" נמחקה`, { actionLabel: 'בטל', duration: 6000, onAction: () => recoverAssignment(id) });
}
async function recoverAssignment(id) { if (currentUser) await updateTask(id, { deletedAt: null }, logEntry('restored')); }
async function permanentDeleteAssignment(id) {
    if (!currentUser) return;
    const t = allRoomTasks.find(x => x.id === id);
    const ok = await askConfirm({ title: 'למחוק לצמיתות?', message: `"${t ? t.title : ''}"\nאי אפשר יהיה לשחזר את המטלה אחר כך (אלא מקובץ גיבוי).`, confirmText: 'מחק לצמיתות' });
    if (!ok) return;
    try { await deleteDoc(taskDoc(id)); showToast('נמחקה לצמיתות'); } catch (e) { console.error(e); showToast('המחיקה נכשלה'); }
}

function openPostponeModal(id) { postponingTaskId=id; const t=allRoomTasks.find(x=>x.id===id); if(t) { $('postpone-task-title').textContent=t.title; $('postpone-date-input').value=t.dueDate||''; $('postpone-modal').classList.remove('hidden'); } }
function closePostponeModal() { postponingTaskId=null; $('postpone-modal').classList.add('hidden'); }

async function confirmPostponeTask() {
    if (!postponingTaskId || !currentUser) return;
    const t = allRoomTasks.find(x => x.id === postponingTaskId); if (!t) return;
    const newDate = $('postpone-date-input').value;
    if (!newDate) return showToast('בחר/י תאריך חדש');
    const oldDate = t.dueDate || 'ללא';
    const history = [...(t.postponeHistory || []), { oldDate, newDate, byName: userProfile.name, at: Date.now() }];
    const id = postponingTaskId;
    closePostponeModal();
    await updateTask(id, { dueDate: newDate, postponeHistory: history }, logEntry('postponed', `מ-${t.dueDate ? fmtDate(t.dueDate) : 'ללא תאריך'} ל-${fmtDate(newDate)}`));
    showToast('נדחה בהצלחה');
}

// ---------- Task editor ----------
function categoryOptionsHtml(extra) {
    const list = getCategoryList();
    if (extra && !list.some(c => c.name === extra)) list.push({ name: extra, color: '#64748b' });
    return `<option value="">ללא קטגוריה</option>` + list.map(c => `<option value="${escapeHtml(c.name)}">${escapeHtml(c.name)}</option>`).join('');
}
function refreshCategorySelect() {
    const sel = $('field-category'); if (!sel || !isOpen('assignment-modal')) return;
    const v = sel.value; sel.innerHTML = categoryOptionsHtml(v); sel.value = v;
}

function openAssignmentModal(id=null) {
    const t = id ? allRoomTasks.find(x => x.id === id) : null;
    $('assignment-form').reset();
    toggleCustomCategoryInput(false);
    $('modal-title').textContent = t ? 'עריכת מטלה' : 'הוספת מטלה';
    $('field-category').innerHTML = categoryOptionsHtml(t && t.category);

    // Assignee: matched by profile id; older tasks fall back to device id / name
    let assigneeValue = '', keepOption = '';
    if (t && (t.assigneeMemberId || t.assigneeUid || t.assigneeName)) {
        const match = allRoomMembers.find(x => (t.assigneeMemberId && x.memberId === t.assigneeMemberId) || (!t.assigneeMemberId && ((t.assigneeUid && x.uids.includes(t.assigneeUid)) || (t.assigneeName && normalizeName(x.name) === normalizeName(t.assigneeName)))));
        if (match) assigneeValue = match.memberId;
        else if (t.assigneeName) { assigneeValue = '__keep__'; keepOption = `<option value="__keep__">${escapeHtml(t.assigneeName)}</option>`; }
    }
    $('field-assignee').innerHTML = `<option value="">צוות (לא משויך)</option>` + keepOption + allRoomMembers.map(c => `<option value="${escapeHtml(c.memberId)}">${escapeHtml(c.name)}</option>`).join('');
    $('field-assignee').value = assigneeValue;

    if (t) {
        $('field-id').value = t.id;
        $('field-title').value = t.title || '';
        $('field-category').value = t.category || '';
        $('field-date').value = t.dueDate || '';
        $('field-status').value = t.status || 'todo';
        $('field-progress').value = t.progress || 0;
        $('field-notes').value = t.notes || '';
        $('field-recurrence').value = t.recurrence || 'none';
        modalSubtasks = (t.subtasks || []).map(s => ({ ...s }));
        selectPriority(t.priority || 'medium');
    } else {
        $('field-id').value = '';
        $('field-category').value = '';
        $('field-date').value = '';          // new tasks start WITHOUT a due date
        $('field-progress').value = 0;
        $('field-recurrence').value = 'none';
        modalSubtasks = [];
        selectPriority('medium');
    }
    $('field-progress-label').textContent = $('field-progress').value + '%';
    $('field-recurrence').onchange = updateRecurrenceHint; updateRecurrenceHint();
    renderModalSubtasks();
    $('assignment-modal').classList.remove('hidden');
    // Always open at the top of the form
    $('assignment-form').scrollTop = 0;
    requestAnimationFrame(() => { $('assignment-form').scrollTop = 0; });
}
function updateRecurrenceHint() { $('recurrence-hint').classList.toggle('hidden', $('field-recurrence').value === 'none'); }
function closeAssignmentModal() { $('assignment-modal').classList.add('hidden'); }
function selectPriority(p) { modalPriority=p; document.querySelectorAll('.prio-btn').forEach(b => { b.className = b.getAttribute('data-prio')===p ? `prio-btn border-2 font-extrabold ring-2 ring-brand-500/40 ${PRIORITY_META[p].badge}` : 'prio-btn'; }); }
function handleStatusChange(v) { const p=$('field-progress'); if(v==='completed')p.value=100; else if(v==='todo')p.value=0; else if(p.value==0||p.value==100)p.value=25; $('field-progress-label').textContent=p.value+'%'; }
function handleSliderInput(v) { $('field-progress-label').textContent=v+'%'; const s=$('field-status'); if(v==100)s.value='completed'; else if(v==0)s.value='todo'; else s.value='in-progress'; }

function toggleCustomCategoryInput(force) {
    const box = $('custom-category-box');
    const show = typeof force === 'boolean' ? force : box.classList.contains('hidden');
    box.classList.toggle('hidden', !show);
    box.classList.toggle('flex', show);
    if (show) { $('field-custom-category').value = ''; setTimeout(() => $('field-custom-category').focus(), 0); }
}
// Adds the category permanently to the room, selects it, and closes the add line
async function addCustomCategory() {
    const name = await createCategory($('field-custom-category').value);
    if (!name) return;
    const sel = $('field-category');
    sel.innerHTML = categoryOptionsHtml(name);
    sel.value = name;
    toggleCustomCategoryInput(false);
}
function addModalSubtask() { const v=$('new-subtask-input').value.trim(); if(v){ modalSubtasks.push({id:'s_'+Date.now().toString(36)+Math.random().toString(36).slice(2,5), text:v.slice(0,300), done:false}); $('new-subtask-input').value=''; renderModalSubtasks(); } }
function renderModalSubtasks() {
    const list = modalSubtasks.filter(s => !s.deletedAt);
    $('modal-subtasks-list').innerHTML = list.length ? list.map(s => `<div class="flex items-center justify-between gap-2 p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"><label class="flex items-center gap-2 text-xs text-slate-800 dark:text-slate-100 cursor-pointer min-w-0"><input type="checkbox" ${s.done?'checked':''} onchange="toggleModalSubtask('${escapeHtml(s.id)}')"><span class="${s.done?'line-through text-slate-500 dark:text-slate-400':''}">${escapeHtml(s.text)}</span></label><button type="button" onclick="removeModalSubtask('${escapeHtml(s.id)}')" aria-label="מחק תת-משימה" class="w-7 h-7 rounded-lg flex items-center justify-center text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15 shrink-0"><i class="ph-bold ph-trash"></i></button></div>`).join('') : `<p class="text-[11px] text-slate-600 dark:text-slate-400 text-center">אין עדיין תתי-משימות</p>`;
}
function toggleModalSubtask(id) { modalSubtasks=modalSubtasks.map(s=>s.id===id?{...s,done:!s.done}:s); renderModalSubtasks(); }
// Soft delete, so the subtask can still be recovered from the recycle bin for a week
function removeModalSubtask(id) { modalSubtasks=modalSubtasks.map(s=>s.id===id?{...s,deletedAt:Date.now()}:s); renderModalSubtasks(); }

// Short description of what changed, for the activity log
function describeChanges(old, p) {
    const parts = [];
    const ch = (label, a, b) => parts.push(`${label}: מ-${a || '—'} ל-${b || '—'}`);
    if ((old.title || '') !== p.title) parts.push('שם המטלה');
    if ((old.category || '') !== (p.category || '')) ch('קטגוריה', old.category || 'ללא', p.category || 'ללא');
    if ((old.dueDate || '') !== (p.dueDate || '')) ch('תאריך', old.dueDate ? fmtDate(old.dueDate) : 'ללא', p.dueDate ? fmtDate(p.dueDate) : 'ללא');
    if ((old.priority || 'medium') !== p.priority) ch('דחיפות', PRIORITY_META[old.priority || 'medium']?.label, PRIORITY_META[p.priority]?.label);
    if ((old.status || 'todo') !== p.status) ch('סטטוס', STATUS_LABELS[old.status || 'todo'], STATUS_LABELS[p.status]);
    else if ((old.progress || 0) !== p.progress) ch('התקדמות', `${old.progress || 0}%`, `${p.progress}%`);
    if ('assigneeName' in p && (old.assigneeName || null) !== (p.assigneeName || null)) ch('אחראי', old.assigneeName || 'לא משויך', p.assigneeName || 'לא משויך');
    if ((old.recurrence || 'none') !== p.recurrence) ch('חזרה', RECURRENCE_LABELS[old.recurrence || 'none'], RECURRENCE_LABELS[p.recurrence]);
    if ((old.notes || '') !== (p.notes || '')) parts.push('הערות');
    const subKey = (arr) => JSON.stringify((arr || []).filter(s => !s.deletedAt).map(s => [s.text, !!s.done]));
    if (subKey(old.subtasks) !== subKey(p.subtasks)) parts.push('תתי-משימות');
    return parts.join(' · ');
}

async function saveAssignment(e) {
    e.preventDefault(); if (!currentUser) return showToast('מתחבר לענן...');
    const title = $('field-title').value.trim();
    if (!title) return showToast('יש להזין שם מטלה');
    // A category typed in the "+" line but not added yet is added now
    if (!$('custom-category-box').classList.contains('hidden') && $('field-custom-category').value.trim()) await addCustomCategory();
    const id = $('field-id').value || 'task_' + Date.now();
    const existing = allRoomTasks.find(x => x.id === id);
    const status = $('field-status').value;
    const recurrence = $('field-recurrence').value || 'none';
    const assigneeVal = $('field-assignee').value;
    let assignee = {};
    if (!assigneeVal) assignee = { assigneeMemberId: null, assigneeUid: null, assigneeName: null, assigneeColor: null };
    else if (assigneeVal !== '__keep__') {
        const mm = allRoomMembers.find(x => x.memberId === assigneeVal);
        if (mm) assignee = { assigneeMemberId: mm.memberId, assigneeUid: mm.uids[0] || null, assigneeName: mm.name, assigneeColor: mm.color || null };
    }
    const p = {
        id, title, category: $('field-category').value, dueDate: $('field-date').value,
        priority: modalPriority, status, progress: Number($('field-progress').value), notes: $('field-notes').value,
        recurrence, seriesId: (existing && existing.seriesId) || (recurrence !== 'none' ? id : null),
        subtasks: modalSubtasks, subtasksJson: JSON.stringify(modalSubtasks), roomCode: currentRoom, updatedAt: Date.now(), ...assignee
    };
    if (!existing) { p.createdAt = Date.now(); p.createdBy = userProfile.name; }
    p.completedAt = status === 'completed' ? ((existing && existing.completedAt) || Date.now()) : null;
    if (!p.dueDate) { pendingPayloadWithoutDate = p; $('nodate-modal').classList.remove('hidden'); return; }
    persistAssignmentPayload(p);
}
function closeNoDateModal() { pendingPayloadWithoutDate=null; $('nodate-modal').classList.add('hidden'); }
function proceedSaveWithoutDate() { const p = pendingPayloadWithoutDate; closeNoDateModal(); if (p) persistAssignmentPayload(p); }

// Closes the editor right away; the cloud write finishes in the background (a message appears if it fails)
function persistAssignmentPayload(p) {
    const existing = allRoomTasks.find(x => x.id === p.id);
    const entries = [];
    if (!existing) entries.push(logEntry('created'));
    else { const diff = describeChanges(existing, p); if (diff) entries.push(logEntry('edited', diff)); }
    const becameDone = p.status === 'completed' && (!existing || existing.status !== 'completed');
    if (becameDone && existing) entries.push(logEntry('completed'));
    const data = { ...p };
    if (entries.length) data.activity = arrayUnion(...entries);
    closeAssignmentModal();
    showToast(existing ? 'המטלה עודכנה' : 'המטלה נשמרה');
    setDoc(taskDoc(p.id), data, { merge: true })
        .then(() => { if (becameDone) return createNextOccurrence({ ...(existing || {}), ...p }); })
        .catch(async err => {
            console.error(err);
            // The cloud refused the save (offline saves don't fail: they wait on the phone). Say so clearly and offer a retry.
            const retry = await askConfirm({ title: 'המטלה לא נשמרה', message: `"${p.title}" לא נשמרה בענן${err && err.code ? ` (${err.code})` : ''}.\nבדוק/י את החיבור ונסה/י שוב.`, confirmText: 'נסה שוב', cancelText: 'סגור', tone: 'warning' });
            if (retry) persistAssignmentPayload(p);
        });
}

// ---------- Recurring tasks ----------
function nextDueDate(dueDate, rec) {
    const base = dueDate ? new Date(`${dueDate}T12:00:00`) : new Date();
    if (rec === 'weekly') base.setDate(base.getDate() + 7);
    else {
        const day = base.getDate();
        base.setDate(1); base.setMonth(base.getMonth() + 1);
        const last = new Date(base.getFullYear(), base.getMonth() + 1, 0).getDate();
        base.setDate(Math.min(day, last));
    }
    return localDateStr(base);
}
// When a recurring task is completed, create the next one (only once per occurrence)
async function createNextOccurrence(t) {
    if (!t || !t.recurrence || t.recurrence === 'none') return;
    const seriesId = t.seriesId || t.id;
    const nextDue = nextDueDate(t.dueDate, t.recurrence);
    const nextId = `${seriesId}__${nextDue}`.replace(/[^A-Za-z0-9_\-]/g, '-');
    if (allRoomTasks.some(x => x.id === nextId) || t.nextOccurrenceId === nextId) return;
    const subs = (t.subtasks || []).filter(s => !s.deletedAt).map(s => ({ id: s.id, text: s.text, done: false }));
    const now = Date.now();
    const next = {
        id: nextId, title: t.title, category: t.category || '', priority: t.priority || 'medium', notes: t.notes || '',
        recurrence: t.recurrence, seriesId, dueDate: nextDue, status: 'todo', progress: 0,
        subtasks: subs, subtasksJson: JSON.stringify(subs), roomCode: currentRoom,
        assigneeMemberId: t.assigneeMemberId || null, assigneeUid: t.assigneeUid || null, assigneeName: t.assigneeName || null, assigneeColor: t.assigneeColor || null,
        createdAt: now, createdBy: userProfile.name, updatedAt: now, completedAt: null, deletedAt: null, postponeHistory: [],
        activity: [logEntry('recurring', `המשך של המטלה מ-${t.dueDate ? fmtDate(t.dueDate) : 'ללא תאריך'}`)]
    };
    try {
        await setDoc(taskDoc(nextId), next);
        await updateDoc(taskDoc(t.id), { nextOccurrenceId: nextId }).catch(() => {});
        showToast(`נוצרה המטלה הבאה ל-${fmtDateShort(nextDue)}`);
    } catch (e) { console.error(e); showToast('יצירת המטלה החוזרת נכשלה'); }
}

// ---------- Navigation & menus ----------
function switchTab(t) { activeTab=t; ['tasks','schedule','analytics','team'].forEach(x=>{const e=$(`view-${x}`); if(e) e.classList.toggle('hidden', x!==t);}); document.querySelectorAll('.nav-btn').forEach(b=>b.classList.toggle('is-active', b.getAttribute('data-tab')===t)); renderAll(); if(t==='team') updatePushStatusUI(); }
function setFilter(f) { activeFilter=f; if (f === 'deleted' && activeTab !== 'tasks') switchTab('tasks'); renderAll(); }
function setScopeFilter(s) { scopeFilter=s; renderAll(); }
function handleSearch(v) { searchQuery=v; $('clear-search-btn').classList.toggle('hidden', !v); renderTasksList(); }
function clearSearch() { $('search-input').value=''; handleSearch(''); }
function handleSort(v) { sortBy=v; renderTasksList(); } function toggleExpandCard(id) { expandedCards.has(id)?expandedCards.delete(id):expandedCards.add(id); renderTasksList(); }
function toggleTheme() { const isDark = document.documentElement.classList.toggle('dark'); lsSet('airtasks_theme', isDark ? 'dark' : 'light'); }
function openDataMenu() { $('data-modal').classList.remove('hidden'); } function closeDataMenu() { $('data-modal').classList.add('hidden'); }

async function clearRoomTasks() {
    if (!currentUser) return;
    const v = getVisibleActiveTasks();
    if (v.length === 0) return showToast('החדר כבר ריק');
    closeDataMenu();
    const ok = await askConfirm({ title: 'לנקות את כל המטלות בחדר?', message: `${v.length} מטלות יועברו לסל המחזור.\nאפשר לשחזר אותן במשך שבוע.`, confirmText: 'נקה הכל' });
    if (!ok) return;
    const ids = v.map(t => t.id), now = Date.now(), entry = logEntry('deleted', 'ניקוי כל החדר');
    try {
        for (let i = 0; i < ids.length; i += 400) { const batch = writeBatch(db); ids.slice(i, i + 400).forEach(id => batch.update(taskDoc(id), { deletedAt: now, updatedAt: now, activity: arrayUnion(entry) })); await batch.commit(); }
    } catch (e) { console.error(e); return showToast('הניקוי נכשל'); }
    showToast('כל המטלות נמחקו', { actionLabel: 'בטל', duration: 8000, onAction: async () => { const restore = logEntry('restored'); for (let i = 0; i < ids.length; i += 400) { const batch = writeBatch(db); ids.slice(i, i + 400).forEach(id => batch.update(taskDoc(id), { deletedAt: null, updatedAt: Date.now(), activity: arrayUnion(restore) })); await batch.commit(); } } });
}

// ---------- Confirm dialog ("are you sure?") ----------
let confirmResolve = null;
const CONFIRM_TONES = {
    danger: { btn: 'bg-rose-600 hover:bg-rose-500', icon: 'ph-warning', box: 'bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300' },
    warning: { btn: 'bg-amber-700 hover:bg-amber-600', icon: 'ph-warning-circle', box: 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300' },
    primary: { btn: 'bg-brand-600 hover:bg-brand-500', icon: 'ph-question', box: 'bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300' }
};
function askConfirm({ title, message = '', confirmText = 'אישור', cancelText = 'ביטול', tone = 'danger' }) {
    const t = CONFIRM_TONES[tone] || CONFIRM_TONES.danger;
    $('confirm-title').textContent = title;
    $('confirm-message').textContent = message;
    $('confirm-message').classList.toggle('hidden', !message);
    $('confirm-icon').className = `w-9 h-9 rounded-2xl flex items-center justify-center shrink-0 ${t.box}`;
    $('confirm-icon').innerHTML = `<i class="ph-fill ${t.icon} text-lg"></i>`;
    $('confirm-ok').className = `w-1/2 py-2.5 rounded-2xl text-white text-xs font-extrabold transition ${t.btn}`;
    $('confirm-ok').textContent = confirmText;
    $('confirm-cancel').textContent = cancelText;
    $('confirm-modal').classList.remove('hidden');
    return new Promise(resolve => { if (confirmResolve) confirmResolve(false); confirmResolve = resolve; });
}
function closeConfirm(result) {
    $('confirm-modal').classList.add('hidden');
    const r = confirmResolve; confirmResolve = null;
    if (r) r(result);
}

// ---------- Backup & restore ----------
let xlsxPromise = null;
function loadXLSX() { if (!xlsxPromise) xlsxPromise = import(XLSX_URL).catch(e => { xlsxPromise = null; throw e; }); return xlsxPromise; }

const TASK_FIELDS = ['id', 'title', 'category', 'dueDate', 'priority', 'status', 'progress', 'notes', 'subtasks', 'roomCode', 'assigneeMemberId', 'assigneeUid', 'assigneeName', 'assigneeColor', 'createdAt', 'createdBy', 'updatedAt', 'completedAt', 'deletedAt', 'postponeHistory', 'activity', 'recurrence', 'seriesId', 'nextOccurrenceId'];
function cleanTask(t) { const o = {}; TASK_FIELDS.forEach(f => { if (t[f] !== undefined) o[f] = t[f]; }); o.subtasks = Array.isArray(t.subtasks) ? t.subtasks : []; return o; }

function buildBackupData() {
    return {
        format: 'airtasks-backup', formatVersion: 1, appVersion: APP_VERSION,
        roomCode: currentRoom, exportedAt: Date.now(), exportedBy: userProfile.name,
        categories: getCategoryList(),
        members: allRoomMembers.map(m => ({ memberId: m.memberId, name: m.name, color: m.color || null, lastSeen: m.lastSeen || null, createdAt: m.createdAt || null })),
        tasks: allRoomTasks.map(cleanTask)
    };
}

function openBackupModal() { closeDataMenu(); $('backup-modal').classList.remove('hidden'); loadAutoBackups(); }
function closeBackupModal() { $('backup-modal').classList.add('hidden'); }

// Excel file: readable sheets for people + a hidden "_data" sheet that the app uses to restore everything exactly
async function exportBackupExcel() {
    const btn = $('backup-export-btn'); btn.disabled = true;
    try {
        const XLSX = await loadXLSX();
        const data = buildBackupData();
        const yes = (b) => b ? 'כן' : '';
        const tasks = data.tasks;
        const titleOf = Object.fromEntries(tasks.map(t => [t.id, t.title]));
        const subRows = [], postRows = [], actRows = [];
        tasks.forEach(t => {
            (t.subtasks || []).forEach((s, i) => subRows.push([t.title, i + 1, s.text, yes(s.done), s.deletedAt ? fmtDateTime(s.deletedAt) : '', t.id, s.id]));
            (t.postponeHistory || []).forEach(h => postRows.push([t.title, h.oldDate === 'ללא' ? 'ללא' : fmtDate(h.oldDate), fmtDate(h.newDate), h.byName || '', fmtDateTime(h.at)]));
            (t.activity || []).forEach(a => actRows.push([t.title, fmtDateTime(a.at), a.by || '', (ACTIVITY_META[a.action] || { text: a.action }).text, a.detail || '', a.at || 0]));
        });
        actRows.sort((a, b) => b[5] - a[5]); actRows.forEach(r => r.pop());
        const catCount = {}; tasks.forEach(t => { if (t.category && !t.deletedAt) catCount[t.category] = (catCount[t.category] || 0) + 1; });

        const wb = XLSX.utils.book_new();
        const add = (name, rows, widths) => { const ws = XLSX.utils.aoa_to_sheet(rows); ws['!cols'] = widths.map(w => ({ wch: w })); XLSX.utils.book_append_sheet(wb, ws, name); };
        const totalSubs = tasks.reduce((n, t) => n + (t.subtasks || []).length, 0);
        add('פרטי גיבוי', [
            ['AirTasks – גיבוי חדר'], ['חדר', data.roomCode], ['תאריך הגיבוי', fmtDateTime(data.exportedAt)], ['נוצר ע"י', data.exportedBy],
            ['גרסת האפליקציה', APP_VERSION], ['מטלות', tasks.length], ['תתי-משימות', totalSubs], ['קטגוריות', data.categories.length], ['חברי צוות', data.members.length], [],
            ['לשחזור: באפליקציה ⋮ ← גיבוי ושחזור ← בחר קובץ גיבוי.'], ['השחזור משתמש בגיליון המוסתר _data. שינויים בגיליונות האחרים לא ישוחזרו.']
        ], [22, 40]);
        add('מטלות', [
            ['שם המטלה', 'קטגוריה', 'דחיפות', 'סטטוס', 'התקדמות %', 'אחראי', 'תאריך הגשה', 'חזרה', 'תתי-משימות (בוצעו/סה"כ)', 'מספר דחיות', 'הערות', 'נוצרה', 'נוצרה ע"י', 'עודכנה', 'הושלמה', 'נמחקה', 'מזהה'],
            ...tasks.map(t => { const subs = (t.subtasks || []).filter(s => !s.deletedAt); return [t.title, t.category || '', PRIORITY_META[t.priority]?.label || '', STATUS_LABELS[t.status] || t.status || '', t.progress || 0, t.assigneeName || '', fmtDate(t.dueDate), RECURRENCE_LABELS[t.recurrence || 'none'], `${subs.filter(s => s.done).length}/${subs.length}`, (t.postponeHistory || []).length, t.notes || '', fmtDateTime(t.createdAt), t.createdBy || '', fmtDateTime(t.updatedAt), fmtDateTime(t.completedAt), fmtDateTime(t.deletedAt), t.id]; })
        ], [34, 14, 9, 10, 9, 14, 12, 10, 12, 9, 40, 17, 12, 17, 17, 17, 22]);
        add('תתי-משימות', [['שם המטלה', '#', 'תת-משימה', 'בוצעה', 'נמחקה', 'מזהה מטלה', 'מזהה תת-משימה'], ...subRows], [34, 4, 40, 7, 17, 22, 16]);
        add('דחיות', [['שם המטלה', 'מתאריך', 'לתאריך', 'ע"י', 'מתי'], ...postRows], [34, 12, 12, 14, 17]);
        add('יומן פעילות', [['שם המטלה', 'מתי', 'מי', 'פעולה', 'פרטים'], ...actRows], [34, 17, 14, 22, 50]);
        add('קטגוריות', [['קטגוריה', 'צבע', 'מטלות פעילות'], ...data.categories.map(c => [c.name, c.color, catCount[c.name] || 0])], [20, 10, 12]);
        add('חברי צוות', [['שם', 'צבע', 'נראה לאחרונה'], ...data.members.map(m => [m.name, m.color || '', fmtDateTime(m.lastSeen)])], [18, 10, 17]);
        const json = JSON.stringify(data);
        const rows = [['AIRTASKS_BACKUP_DATA v1 – לא לערוך']];
        for (let i = 0; i < json.length; i += 30000) rows.push([json.slice(i, i + 30000)]);
        XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(rows), '_data');
        wb.Workbook = { Views: [{ RTL: true }], Sheets: wb.SheetNames.map(n => ({ Hidden: n === '_data' ? 1 : 0 })) };
        XLSX.writeFile(wb, `AirTasks_${currentRoom}_backup_${localDateStr()}.xlsx`);
        showToast('קובץ הגיבוי הורד');
    } catch (e) {
        console.error(e);
        showToast('יצירת הגיבוי נכשלה – בדוק/י חיבור');
    } finally { btn.disabled = false; }
}

async function handleBackupFile(input) {
    const file = input.files && input.files[0];
    input.value = '';
    if (!file) return;
    if (file.size > 25 * 1024 * 1024) return showToast('הקובץ גדול מדי');
    let data;
    try {
        const XLSX = await loadXLSX();
        const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
        const ws = wb.Sheets['_data'];
        if (!ws) return showToast('זה לא קובץ גיבוי של AirTasks');
        const rows = XLSX.utils.sheet_to_json(ws, { header: 1, raw: true });
        data = JSON.parse(rows.slice(1).map(r => (r && r[0] != null) ? String(r[0]) : '').join(''));
    } catch (e) { console.error(e); return showToast('לא ניתן לקרוא את קובץ הגיבוי'); }
    await restoreBackupData(data, `קובץ: ${file.name}`);
}

// Only known fields and plain values are written back, so a damaged or edited file cannot break the room
function sanitizeBackupTask(t) {
    if (!t || typeof t !== 'object' || typeof t.id !== 'string' || !SAFE_ID.test(t.id)) return null;
    const o = {};
    TASK_FIELDS.forEach(f => { const v = t[f]; if (v === null || ['string', 'number', 'boolean'].includes(typeof v)) o[f] = v; });
    o.title = String(t.title || 'ללא שם').slice(0, 300);
    const num = (v) => (typeof v === 'number' && isFinite(v)) ? v : null;
    o.subtasks = (Array.isArray(t.subtasks) ? t.subtasks : []).filter(s => s && typeof s.text === 'string').slice(0, 500).map((s, i) => {
        const x = { id: (typeof s.id === 'string' && SAFE_ID.test(s.id)) ? s.id : `s_r${i}`, text: s.text.slice(0, 300), done: Boolean(s.done) };
        if (num(s.deletedAt)) x.deletedAt = s.deletedAt;
        return x;
    });
    o.subtasksJson = JSON.stringify(o.subtasks);
    o.postponeHistory = (Array.isArray(t.postponeHistory) ? t.postponeHistory : []).filter(h => h && typeof h === 'object').slice(0, 200).map(h => ({ oldDate: String(h.oldDate || ''), newDate: String(h.newDate || ''), byName: String(h.byName || ''), at: num(h.at) || 0 }));
    o.activity = (Array.isArray(t.activity) ? t.activity : []).filter(a => a && typeof a === 'object').slice(-500).map(a => ({ at: num(a.at) || 0, by: String(a.by || ''), byMemberId: String(a.byMemberId || ''), action: String(a.action || ''), detail: String(a.detail || '').slice(0, 300) }));
    return o;
}

async function restoreBackupData(data, sourceLabel) {
    if (!data || data.format !== 'airtasks-backup' || !Array.isArray(data.tasks)) return showToast('קובץ הגיבוי לא תקין');
    const tasks = data.tasks.map(sanitizeBackupTask).filter(Boolean);
    const cats = Array.isArray(data.categories) ? data.categories.filter(c => c && typeof c.name === 'string' && c.name.trim()) : [];
    const ok = await askConfirm({
        title: 'לשחזר מהגיבוי?',
        message: `${sourceLabel}\nחדר ${data.roomCode || '?'} · ${fmtDateTime(data.exportedAt)}\n${tasks.length} מטלות, ${cats.length} קטגוריות.\n\nהמטלות יוחזרו לחדר ${currentRoom}. מטלה שקיימת גם בגיבוי תוחלף בגרסה מהגיבוי. מטלות שנוספו אחרי הגיבוי יישארו.`,
        confirmText: 'שחזר', tone: 'warning'
    });
    if (!ok) return;
    const entry = logEntry('backup-restored', `גיבוי מ-${fmtDateTime(data.exportedAt)}`);
    try {
        for (let i = 0; i < tasks.length; i += 400) {
            const batch = writeBatch(db);
            tasks.slice(i, i + 400).forEach(t => batch.set(taskDoc(t.id), { ...t, roomCode: currentRoom, updatedAt: Date.now(), activity: [...t.activity, entry] }));
            await batch.commit();
        }
        const list = getCategoryList();
        cats.forEach(c => { const name = c.name.trim().slice(0, 30); if (!list.some(x => x.name === name)) list.push({ name, color: isHexColor(c.color) ? c.color : '#64748b' }); });
        await saveRoomCategories(list);
    } catch (e) { console.error(e); return showToast('השחזור נכשל באמצע – נסה/י שוב'); }
    closeBackupModal();
    showToast(`שוחזרו ${tasks.length} מטלות`);
}

async function loadAutoBackups() {
    const box = $('auto-backups-list');
    box.innerHTML = `<p class="text-[11px] text-slate-500 dark:text-slate-400">טוען...</p>`;
    try {
        const snap = await getDocs(query(backupsCol(), where('roomCode', '==', currentRoom)));
        const items = []; snap.forEach(d => items.push({ id: d.id, ...d.data() }));
        items.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        box.innerHTML = items.length ? items.map(b => `<div class="flex items-center justify-between gap-2 p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700"><div><p class="text-xs font-bold text-slate-800 dark:text-slate-100">${fmtDateTime(b.createdAt)}</p><p class="text-[10px] text-slate-500 dark:text-slate-400">${b.taskCount || 0} מטלות</p></div><button onclick="restoreAutoBackup('${escapeHtml(b.id)}')" class="btn-secondary px-3 py-1.5 text-[11px]">שחזר</button></div>`).join('')
            : `<p class="text-[11px] text-slate-500 dark:text-slate-400">עדיין אין גיבויים אוטומטיים לחדר הזה. הראשון ייווצר ביום חמישי הקרוב ב-20:00.</p>`;
    } catch (e) {
        console.error(e);
        box.innerHTML = `<p class="text-[11px] text-rose-700 dark:text-rose-300">לא ניתן לטעון גיבויים אוטומטיים (ייתכן שצריך לעדכן את חוקי Firestore).</p>`;
    }
}
async function restoreAutoBackup(id) {
    try {
        const snap = await getDocs(collection(db, 'artifacts', appId, 'backups', id, 'parts'));
        const parts = []; snap.forEach(d => parts.push(d.data()));
        parts.sort((a, b) => a.index - b.index);
        await restoreBackupData(JSON.parse(parts.map(p => p.data).join('')), 'גיבוי אוטומטי');
    } catch (e) { console.error(e); showToast('לא ניתן לקרוא את הגיבוי'); }
}

// ---------- Suggestions / feedback list ----------
function openFeedbackModal() {
    closeDataMenu();
    editingFeedbackId = null; feedbackError = '';
    $('feedback-modal').classList.remove('hidden');
    renderFeedbackList();
    if (unsubscribeFeedback) unsubscribeFeedback();
    unsubscribeFeedback = onSnapshot(feedbackCol(), (snap) => {
        const items = []; snap.forEach(d => items.push({ id: d.id, ...d.data() }));
        feedbackItems = items.sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
        feedbackError = '';
        if (!editingFeedbackId) renderFeedbackList();
    }, (err) => { console.error(err); feedbackError = 'לא ניתן לטעון את הרשימה (ייתכן שצריך לעדכן את חוקי Firestore).'; renderFeedbackList(); });
}
function closeFeedbackModal() {
    $('feedback-modal').classList.add('hidden');
    if (unsubscribeFeedback) { unsubscribeFeedback(); unsubscribeFeedback = null; }
    editingFeedbackId = null;
}
async function submitFeedback() {
    const text = $('feedback-text').value.trim();
    if (!text) return showToast('כתוב/כתבי הצעה קודם');
    try {
        const now = Date.now();
        await setDoc(doc(feedbackCol()), { text: text.slice(0, 2000), status: 'new', uid: currentUser?.uid || null, memberId: userProfile.memberId || null, name: userProfile.name, roomCode: currentRoom, createdAt: now, updatedAt: now });
        $('feedback-text').value = '';
        showToast('ההצעה נוספה לרשימה – תודה!');
    } catch (e) { console.error(e); showToast('שגיאה בשליחה'); }
}
function renderFeedbackList() {
    const box = $('feedback-list'); if (!box) return;
    if (feedbackError) { box.innerHTML = `<p class="text-[11px] text-rose-700 dark:text-rose-300">${escapeHtml(feedbackError)}</p>`; return; }
    const filter = $('feedback-filter').value;
    const items = feedbackItems.filter(f => { const s = f.status || 'new'; return filter === 'all' || (filter === 'open' ? (s === 'new' || s === 'in-progress') : (s === 'done' || s === 'rejected')); });
    if (!items.length) { box.innerHTML = `<p class="text-[11px] text-center text-slate-500 dark:text-slate-400 py-3">אין הצעות להצגה</p>`; return; }
    box.innerHTML = items.map(f => {
        const st = FEEDBACK_STATUS[f.status] || FEEDBACK_STATUS.new;
        if (f.id === editingFeedbackId) {
            return `<div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-brand-300 dark:border-brand-500/50 space-y-2">
                <textarea id="feedback-edit-text" rows="3" maxlength="2000" class="field w-full px-3 py-2 rounded-xl text-xs bg-white dark:bg-slate-900">${escapeHtml(f.text || '')}</textarea>
                <select id="feedback-edit-status" class="field w-full px-3 py-2 rounded-xl text-xs font-bold bg-white dark:bg-slate-900">${Object.entries(FEEDBACK_STATUS).map(([k, v]) => `<option value="${k}" ${k === (f.status || 'new') ? 'selected' : ''}>${v.label}</option>`).join('')}</select>
                <div class="flex gap-2"><button onclick="cancelEditFeedback()" class="btn-secondary flex-1 py-2">ביטול</button><button onclick="saveFeedbackEdit('${f.id}')" class="btn-primary flex-1 py-2">שמור</button></div>
            </div>`;
        }
        return `<div class="p-3 rounded-2xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 space-y-1.5">
            <div class="flex items-center justify-between gap-2"><span class="chip ${st.cls}">${st.label}</span><div class="flex gap-0.5"><button onclick="startEditFeedback('${f.id}')" aria-label="ערוך" class="w-7 h-7 rounded-lg flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700"><i class="ph-bold ph-pencil-simple text-xs"></i></button><button onclick="deleteFeedback('${f.id}')" aria-label="מחק" class="w-7 h-7 rounded-lg flex items-center justify-center text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/15"><i class="ph-bold ph-trash text-xs"></i></button></div></div>
            <p class="text-xs text-slate-800 dark:text-slate-100 whitespace-pre-line break-words">${escapeHtml(f.text || '')}</p>
            <p class="text-[10px] text-slate-500 dark:text-slate-400">${escapeHtml(f.name || 'אנונימי')} · ${escapeHtml(f.roomCode || '')} · ${fmtDateTime(f.createdAt)}${f.updatedBy ? ` · נערך ע"י ${escapeHtml(f.updatedBy)}` : ''}</p>
        </div>`;
    }).join('');
}
function startEditFeedback(id) { editingFeedbackId = id; renderFeedbackList(); setTimeout(() => $('feedback-edit-text')?.focus(), 0); }
function cancelEditFeedback() { editingFeedbackId = null; renderFeedbackList(); }
async function saveFeedbackEdit(id) {
    const text = ($('feedback-edit-text')?.value || '').trim();
    if (!text) return showToast('ההצעה לא יכולה להיות ריקה');
    try {
        await updateDoc(doc(feedbackCol(), id), { text: text.slice(0, 2000), status: $('feedback-edit-status').value, updatedAt: Date.now(), updatedBy: userProfile.name });
        editingFeedbackId = null; renderFeedbackList(); showToast('ההצעה עודכנה');
    } catch (e) { console.error(e); showToast('העדכון נכשל'); }
}
async function deleteFeedback(id) {
    const f = feedbackItems.find(x => x.id === id);
    const ok = await askConfirm({ title: 'למחוק את ההצעה?', message: f ? `"${String(f.text || '').slice(0, 80)}"` : '', confirmText: 'מחק' });
    if (!ok) return;
    try { await deleteDoc(doc(feedbackCol(), id)); showToast('ההצעה נמחקה'); } catch (e) { console.error(e); showToast('המחיקה נכשלה'); }
}

// ---------- What's new ----------
function openWhatsNew() {
    closeDataMenu();
    $('whatsnew-list').innerHTML = CHANGELOG.map((v, i) => `<div class="space-y-1.5"><div class="flex items-center gap-2"><span class="chip ${i === 0 ? 'bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300' : 'bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200'}" dir="ltr">v${v.version}</span><span class="text-[11px] text-slate-500 dark:text-slate-400">${v.date}</span>${i === 0 ? '<span class="text-[10px] font-bold text-brand-700 dark:text-brand-300">הגרסה הנוכחית</span>' : ''}</div><ul class="space-y-1 pr-1">${v.items.map(it => `<li class="flex gap-2 text-xs text-slate-800 dark:text-slate-100"><i class="ph-bold ph-check text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0"></i><span>${escapeHtml(it)}</span></li>`).join('')}</ul></div>`).join('');
    $('whatsnew-modal').classList.remove('hidden');
}
function closeWhatsNew() { $('whatsnew-modal').classList.add('hidden'); }

// ---------- Identity popup ----------
// Shown when this device does not know who the user is (first visit, or storage was cleared).
// Lists the names already used in each room so a returning user just taps their name.
function showIdentityModal(canClose) {
    identityModalOpen = true;
    $('identity-modal').classList.remove('hidden');
    $('identity-close-btn').classList.toggle('hidden', !canClose);
    $('identity-new-room-input').value = '';
    $('identity-new-input').value = '';
    const roomSelect = $('identity-existing-room-select');
    roomSelect.innerHTML = '';
    roomSelect.dataset.selected = hasIdentified ? currentRoom : '';
    refreshIdentityModal();
}

function refreshIdentityModal() {
    const roomSelect = $('identity-existing-room-select');
    const selected = roomSelect.value || roomSelect.dataset.selected || '';
    // No room is pre-chosen: a new device must pick its room (it used to fall into DEFAULT-TEAM by mistake)
    roomSelect.innerHTML = `<option value="" ${selected ? '' : 'selected'}>בחר/י חדר...</option>` + allAvailableRooms.map(r => `<option value="${escapeHtml(r)}" ${r === selected ? 'selected' : ''}>${escapeHtml(r)}</option>`).join('');
    onIdentityRoomChange();
}

function closeIdentityModal() {
    if (!hasIdentified) return; // a name is required to use the app
    identityModalOpen = false;
    $('identity-modal').classList.add('hidden');
}

function getIdentityRoomChoice() {
    return normalizeRoom($('identity-new-room-input').value) || $('identity-existing-room-select').value || '';
}

function onIdentityRoomChange() {
    const room = getIdentityRoomChoice();
    if (!room) { $('identity-existing-names').innerHTML = `<p class="text-[11px] text-slate-500 dark:text-slate-400">${membersLoaded ? 'בחר/י חדר כדי לראות את השמות בו.' : 'טוען...'}</p>`; return; }
    const members = allMembersRaw.filter(m => m.roomCode === room).sort((a, b) => a.name.localeCompare(b.name, 'he'));
    $('identity-existing-names').innerHTML = members.length
        ? members.map(m => `<button type="button" onclick="submitIdentityExisting('${escapeHtml(m.memberId)}')" class="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-100 border ${hasIdentified && m.memberId === userProfile.memberId ? 'border-brand-500 ring-2 ring-brand-500/30' : 'border-slate-200 dark:border-slate-700'} hover:border-brand-500 transition text-xs font-bold flex items-center gap-2"><span style="background-color:${escapeHtml(m.color || '#6366f1')}" class="w-5 h-5 rounded-full text-white text-[10px] font-extrabold flex items-center justify-center">${escapeHtml(m.name.charAt(0))}</span><span>${escapeHtml(m.name)}</span></button>`).join('')
        : `<p class="text-[11px] text-slate-500 dark:text-slate-400">${membersLoaded ? 'אין עדיין משתמשים בחדר זה. הזן/י שם למטה.' : 'טוען...'}</p>`;
}

async function enterAsMember(p) {
    const roomChanged = p.roomCode !== currentRoom || !unsubscribeTasks;
    applyIdentity(p);
    identityModalOpen = false;
    $('identity-modal').classList.add('hidden');
    expandedCards.clear(); selectedScheduleDays.clear(); scopeFilter = 'all';
    memberLinkPromise = null;
    if (roomChanged) setupRoomListeners();
    refreshRoomMembers(); renderAll();
    await ensureMemberLinked();
}

// Returning user taps their name -> this device joins their existing profile (no new profile)
async function submitIdentityExisting(memberId) {
    const m = allMembersRaw.find(x => x.memberId === memberId);
    if (!m) return;
    await enterAsMember({ memberId: m.memberId, name: m.name, color: m.color, roomCode: m.roomCode });
    showToast(`ברוך הבא, ${m.name}!`);
}

// New user: picks a name + room. If that name already exists in the room, it is the same person.
async function submitIdentity() {
    const name = $('identity-new-input').value.trim().replace(/\s+/g, ' ');
    if (!isValidName(name)) return showToast('אנא הזן שם תקין');
    if (!membersLoaded) return showToast('טוען נתונים, נסה שוב בעוד רגע');
    let room = getIdentityRoomChoice();
    if (!room) {
        // No room chosen: if this name exists in exactly one room, that's the room
        const rooms = [...new Set(allMembersRaw.filter(m => normalizeName(m.name) === normalizeName(name)).map(m => m.roomCode))];
        if (rooms.length !== 1) return showToast('בחר/י חדר או הקלד/י קוד חדר חדש');
        room = rooms[0];
    }
    const existing = findMember(room, name);
    if (existing) {
        await enterAsMember({ memberId: existing.memberId, name: existing.name, color: existing.color, roomCode: room });
        return showToast(`התחברת לפרופיל הקיים של ${existing.name}`);
    }
    await enterAsMember({ memberId: '', name, color: userProfile.color, roomCode: room });
    showToast(`ברוך הבא, ${name} (#${room})!`);
}

// ---------- Toast ----------
// showToast('text') or showToast('text', { actionLabel: 'בטל', onAction: fn, duration: ms, afterText: 'בוטל' | null })
let toastTimer = null;
function showToast(m, opts = {}) {
    const t = $('toast'), btn = $('toast-action');
    $('toast-msg').textContent = m;
    clearTimeout(toastTimer);
    if (opts.actionLabel && opts.onAction) {
        btn.textContent = opts.actionLabel;
        btn.classList.remove('hidden');
        const after = opts.afterText === undefined ? 'בוטל' : opts.afterText;
        btn.onclick = async () => { hideToast(); try { await opts.onAction(); if (after) showToast(after); } catch (e) { console.error(e); showToast('הפעולה נכשלה'); } };
        t.classList.replace('pointer-events-none', 'pointer-events-auto');
    } else {
        btn.classList.add('hidden');
        btn.onclick = null;
        t.classList.replace('pointer-events-auto', 'pointer-events-none');
    }
    t.classList.replace('opacity-0', 'opacity-100');
    toastTimer = setTimeout(hideToast, opts.duration || 2200);
}
function hideToast() {
    const t = $('toast');
    t.classList.replace('opacity-100', 'opacity-0');
    t.classList.replace('pointer-events-auto', 'pointer-events-none');
    $('toast-action').onclick = null;
}
function escapeHtml(s) { return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }

Object.assign(window, {
    switchTab, setFilter, setScopeFilter, handleSearch, clearSearch, handleSort, toggleExpandCard, toggleActivity,
    toggleTaskCompletion, toggleCardSubtask, restoreSubtask, claimOrAssignToMe, deleteAssignment, recoverAssignment, permanentDeleteAssignment,
    openAssignmentModal, closeAssignmentModal, saveAssignment, closeNoDateModal, proceedSaveWithoutDate,
    toggleCustomCategoryInput, addCustomCategory, selectPriority, handleStatusChange, handleSliderInput,
    addModalSubtask, toggleModalSubtask, removeModalSubtask, toggleTheme, openDataMenu, closeDataMenu, clearRoomTasks,
    selectAvatarColor, saveUserProfile, openSwitchUser, copyRoomCode, copyUserUid,
    handleDayPointerDown, handleDayPointerUp, handleDayClick, clearScheduleDaySelection,
    openPostponeModal, closePostponeModal, confirmPostponeTask, subscribeUserToPush, unsubscribeUserFromPush,
    openFeedbackModal, closeFeedbackModal, submitFeedback, renderFeedbackList, startEditFeedback, cancelEditFeedback, saveFeedbackEdit, deleteFeedback,
    openCategoriesModal, closeCategoriesModal, addCategoryFromManager, startEditCategory, cancelEditCategory, pickCategoryColor, saveCategoryEdit, deleteCategory,
    openBackupModal, closeBackupModal, exportBackupExcel, handleBackupFile, restoreAutoBackup, openWhatsNew, closeWhatsNew,
    submitIdentity, submitIdentityExisting, closeIdentityModal, onIdentityRoomChange
});

// Initialize script immediately
initApp();
