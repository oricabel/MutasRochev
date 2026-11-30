// Using rock-solid Firebase v10.14.1 to avoid missing CDN script issues (404 errors)
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import { getAuth, signInAnonymously, onAuthStateChanged } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import { getFirestore, doc, setDoc, getDoc, updateDoc, deleteDoc, onSnapshot, collection, query, where, arrayUnion } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import { initializeAppCheck, ReCaptchaV3Provider } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app-check.js";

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
let app, db, auth, currentUser, unsubscribeTasks, unsubscribeMembers;
const DEFAULT_CATEGORIES = ['פרויקט', 'מבחן', 'הגשה', 'כללי'];
const AVATAR_COLORS = ['#6366f1', '#10b981', '#f59e0b', '#f43f5e', '#0ea5e9', '#8b5cf6'];
       const PRIORITY_META = {
    low: { label: 'נמוכה', rank: 1, badge: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300', dot: 'bg-slate-400', bar: 'bg-slate-400' },
    medium: { label: 'בינונית', rank: 2, badge: 'bg-sky-50 text-sky-600 dark:bg-sky-500/15 dark:text-sky-300', dot: 'bg-sky-500', bar: 'bg-sky-500' },
    high: { label: 'גבוהה', rank: 3, badge: 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300', dot: 'bg-amber-500', bar: 'bg-amber-500' },
    critical: { label: 'קריטית', rank: 4, badge: 'bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300', dot: 'bg-rose-500', bar: 'bg-rose-500' }
};

// ---------- Identity: remembered on this device (localStorage) + in the cloud (per-device profile doc) ----------
const LS = { member: 'airtasks_member_id', name: 'airtasks_user_name', room: 'airtasks_room_code', color: 'airtasks_user_color' };
function lsGet(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
function isValidName(n) { return Boolean(n) && n.length <= 24 && !n.startsWith('חבר צוות') && n !== 'אורח'; }
function normalizeName(n) { return String(n || '').trim().replace(/\s+/g, ' ').toLowerCase(); }
function normalizeRoom(r) { return String(r || '').trim().toUpperCase().replace(/[^A-Z0-9\-_א-ת]/g, '-'); }
function newMemberId() { return 'm_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8); }

const savedName = lsGet(LS.name) || '';
const savedRoom = lsGet(LS.room) || '';
let currentRoom = savedRoom || 'DEFAULT-TEAM';
let userProfile = { uid: '', memberId: lsGet(LS.member) || '', name: isValidName(savedName) ? savedName : '', color: lsGet(LS.color) || AVATAR_COLORS[0] };
let hasIdentified = Boolean(userProfile.name && savedRoom);
let membersLoaded = false, identityModalOpen = false, memberLinkPromise = null;
let allRoomTasks = [], allRoomMembers = [], allMembersRaw = [], allAvailableRooms = ['DEFAULT-TEAM'], categories = [...DEFAULT_CATEGORIES];

const membersCol = () => collection(db, 'artifacts', appId, 'public', 'data', 'workspace_members');
const memberDoc = (id) => doc(db, 'artifacts', appId, 'public', 'data', 'workspace_members', id);
const tasksCol = () => collection(db, 'artifacts', appId, 'public', 'data', 'assignments');
const taskDoc = (id) => doc(db, 'artifacts', appId, 'public', 'data', 'assignments', id);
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

let activeTab = 'tasks', activeFilter = 'all', scopeFilter = 'all', searchQuery = '', sortBy = 'dueDate';
let expandedCards = new Set(), selectedScheduleDays = new Set();
let isScheduleMultiSelectMode = false, longPressTimer = null, longPressTriggered = false;
let modalPriority = 'medium', modalSubtasks = [], pendingPayloadWithoutDate = null, postponingTaskId = null;

function getDueTimestamp(t) { return !t.dueDate ? 8640000000000000 : new Date(`${t.dueDate}T23:59:59`).getTime(); }
function isTaskOverdue(t) { return t.status !== 'completed' && t.dueDate && getDueTimestamp(t) < Date.now(); }
function isTaskSoftDeleted(t) { return t.deletedAt && (Date.now() - t.deletedAt < ONE_WEEK_MS); }
function isTaskExpiredDeleted(t) { return t.deletedAt && (Date.now() - t.deletedAt >= ONE_WEEK_MS); }
function hasRecentDeletedSubtasks(t) { return (t.subtasks || []).some(st => st.deletedAt && (Date.now() - st.deletedAt < ONE_WEEK_MS)); }
function isCompletedArchived(t) { return t.status === 'completed' && t.completedAt && (Date.now() - t.completedAt >= ONE_WEEK_MS); }
function getVisibleActiveTasks() { return allRoomTasks.filter(t => !t.deletedAt && !isCompletedArchived(t)); }
function getActiveSubtasks(t) { return (t.subtasks || []).filter(st => !st.deletedAt); }
function calculateSubtaskPct(subs) { const a = (subs || []).filter(s => !s.deletedAt); return a.length === 0 ? 0 : Math.round((a.filter(s => s.done).length / a.length) * 100); }

function getRelativeDueBadge(t) {
    if (t.status === 'completed') return { text: 'הושלם', classes: 'text-emerald-600 bg-emerald-50 dark:bg-emerald-500/15 dark:text-emerald-400' };
    if (!t.dueDate) return { text: 'ללא תאריך', classes: 'text-slate-400 bg-slate-100 dark:bg-slate-800' };
    const today = localDateStr();
    const tomorrowDate = new Date(); tomorrowDate.setDate(tomorrowDate.getDate() + 1);
    const tomorrow = localDateStr(tomorrowDate);
    if (isTaskOverdue(t)) return { text: 'באיחור', classes: 'text-rose-600 bg-rose-50 dark:bg-rose-500/15 dark:text-rose-400 font-bold' };
    if (t.dueDate === today) return { text: 'היום', classes: 'text-amber-600 bg-amber-50 dark:bg-amber-500/15 dark:text-amber-400 font-bold' };
    if (t.dueDate === tomorrow) return { text: 'מחר', classes: 'text-brand-600 bg-brand-50 dark:bg-brand-500/15 dark:text-brand-400 font-bold' };
    return { text: new Date(`${t.dueDate}T12:00:00`).toLocaleDateString('he-IL', { month: 'short', day: 'numeric' }), classes: 'text-slate-500 bg-slate-100 dark:bg-slate-800 dark:text-slate-400' };
}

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
    const badge = document.getElementById('push-status-badge');
    const hint = document.getElementById('push-status-hint');
    const enableBtn = document.getElementById('push-enable-btn');
    const disableBtn = document.getElementById('push-disable-btn');
    if (!badge) return;
    const BADGE = {
        on: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300',
        off: 'bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-300',
        blocked: 'bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300'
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

async function initApp() {
    renderAvatarColorPicker();
    updateProfileUI();
    switchTab('tasks'); setFilter('all');
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('./sw.js').then(updatePushStatusUI).catch(err => console.error('SW registration failed:', err));
    else updatePushStatusUI();
    // Permission may be changed in the phone settings while the app is in the background
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') updatePushStatusUI(); });
    try {
        app = initializeApp(firebaseConfig);
        if (APP_CHECK_SITE_KEY) {
            // On localhost, Firebase prints a debug token in the console; register it in the console to test locally
            if (['localhost', '127.0.0.1'].includes(location.hostname)) self.FIREBASE_APPCHECK_DEBUG_TOKEN = true;
            try { initializeAppCheck(app, { provider: new ReCaptchaV3Provider(APP_CHECK_SITE_KEY), isTokenAutoRefreshEnabled: true }); }
            catch (e) { console.error('App Check init failed:', e); }
        }
        auth = getAuth(app);
        db = getFirestore(app);
        onAuthStateChanged(auth, async (u) => {
            if (!u) return;
            currentUser = u;
            userProfile.uid = u.uid;
            if (!hasIdentified) await restoreProfileFromCloud();
            setupMembersListener();
            setupTasksListener();
        });
        await signInAnonymously(auth);
    } catch (err) { console.error("Init err:", err); }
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
        const rooms = new Set(['DEFAULT-TEAM']);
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
        rooms.add(currentRoom);
        allAvailableRooms = Array.from(rooms).sort();
        membersLoaded = true;
        refreshRoomMembers();
        if (hasIdentified) ensureMemberLinked();
        if (identityModalOpen) refreshIdentityModal();
        else if (!hasIdentified) showIdentityModal(false);
        renderAll();
    }, err => console.error('Members listener error:', err));
}

function setupTasksListener() {
    if (!currentUser) return;
    if (unsubscribeTasks) unsubscribeTasks();
    allRoomTasks = []; renderAll();
    const room = currentRoom;
    // Only this room's tasks are downloaded. DEFAULT-TEAM also holds very old tasks saved without a roomCode,
    // which a where() query cannot match, so that one room still filters on the device.
    const q = room === 'DEFAULT-TEAM' ? tasksCol() : query(tasksCol(), where('roomCode', '==', room));
    unsubscribeTasks = onSnapshot(q, (snap) => {
        const raw = [];
        snap.forEach(d => {
            const data = d.data();
            let subs = []; try { subs = Array.isArray(data.subtasks) ? data.subtasks : JSON.parse(data.subtasksJson || '[]'); } catch(e){}
            raw.push({ ...data, id: d.id, subtasks: subs });
        });
        allRoomTasks = raw.filter(t => (t.roomCode || 'DEFAULT-TEAM') === room && !isTaskExpiredDeleted(t));
        categories = Array.from(new Set([...DEFAULT_CATEGORIES, ...allRoomTasks.map(t => t.category).filter(Boolean)]));
        renderAll();
    }, err => console.error('Tasks listener error:', err));
}

function updateProfileUI() {
    const ini = (userProfile.name || 'א').charAt(0).toUpperCase();
    const setTxt = (id, v) => { const e = document.getElementById(id); if(e) e.textContent = v; };
    setTxt('header-avatar', ini); setTxt('profile-preview-avatar', ini);
    document.getElementById('header-avatar').style.backgroundColor = userProfile.color;
    document.getElementById('profile-preview-avatar').style.backgroundColor = userProfile.color;
    setTxt('header-room-badge', currentRoom); setTxt('team-room-code-display', currentRoom);
    setTxt('members-room-title', currentRoom); setTxt('modal-room-name', currentRoom);
    setTxt('profile-uid-display', currentUser ? currentUser.uid : 'מתחבר...');
    const ni = document.getElementById('profile-name-input'); if(ni && document.activeElement !== ni) ni.value = userProfile.name;
    renderAvatarColorPicker();
}
function renderAvatarColorPicker() { const c = document.getElementById('avatar-color-picker'); if(c) c.innerHTML = AVATAR_COLORS.map(color => `<button onclick="selectAvatarColor('${color}')" style="background-color:${color}" class="w-7 h-7 rounded-full transition ${color === userProfile.color ? 'ring-2 ring-brand-500 scale-110' : 'opacity-75'}"></button>`).join(''); }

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
    const v = (document.getElementById('profile-name-input')?.value || '').trim().replace(/\s+/g, ' ');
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

function renderAll() { renderDashboardSummary(); renderFilterCounts(); renderTasksList(); if(activeTab==='schedule')renderScheduleView(); if(activeTab==='analytics')renderAnalyticsView(); if(activeTab==='team')renderTeamView(); }
function renderDashboardSummary() {
    const a = getVisibleActiveTasks(), t = a.length;
    const pct = t===0 ? 0 : Math.round(a.reduce((s,x)=>s+(x.status==='completed'?100:Number(x.progress||0)),0)/t);
    const r = document.getElementById('hero-progress-ring'); if(r) r.style.strokeDashoffset = 201.06 - (pct/100)*201.06;
    const p = document.getElementById('hero-progress-pct'); if(p) p.textContent = pct+'%';
    const txt = document.getElementById('header-online-text'); if(txt) txt.textContent = allRoomMembers.length > 1 ? `${allRoomMembers.length} חברים` : 'חבר 1';
}
function renderFilterCounts() {
    const v = getVisibleActiveTasks();
    const sc = scopeFilter==='mine' ? v.filter(isMine) : v;
    document.getElementById('count-mine').textContent = v.filter(isMine).length;
    const c = { all: sc.length, todo: sc.filter(x=>x.status==='todo').length, 'in-progress': sc.filter(x=>x.status==='in-progress').length, 'due-soon': sc.filter(x=>x.status!=='completed'&&x.dueDate&&getDueTimestamp(x)-Date.now()<=172800000).length, overdue: sc.filter(x=>isTaskOverdue(x)).length, completed: sc.filter(x=>x.status==='completed').length };
    Object.keys(c).forEach(k => { const e=document.getElementById(`count-${k}`); if(e) e.textContent=c[k]; });
    document.querySelectorAll('.filter-tab').forEach(b => {
        if(b.getAttribute('data-filter')===activeFilter){ 
            b.className='filter-tab flex flex-col items-center justify-center p-2 rounded-2xl transition bg-white/20 border border-white/40 shadow-sm'; 
            b.querySelector('span:first-child').className='text-white font-black text-lg leading-none mb-1'; 
            b.querySelector('span:last-child').className='text-white font-bold text-[11px] leading-none'; 
        } else { 
            b.className='filter-tab flex flex-col items-center justify-center p-2 rounded-2xl transition bg-white/5 hover:bg-white/10 border border-transparent'; 
            b.querySelector('span:first-child').className='text-white/90 font-bold text-lg leading-none mb-1'; 
            b.querySelector('span:last-child').className='text-indigo-200/80 font-medium text-[11px] leading-none'; 
        }
    });
}
function renderTasksList() {
    const c = document.getElementById('tasks-list'); if(!c) return;
    const f = allRoomTasks.filter(t => {
        if(activeFilter==='deleted') return isTaskSoftDeleted(t) || (!t.deletedAt && hasRecentDeletedSubtasks(t));
        if(t.deletedAt || isCompletedArchived(t)) return false;
        if(scopeFilter==='mine' && !isMine(t)) return false;
        if(activeFilter==='todo'&&t.status!=='todo') return false; if(activeFilter==='in-progress'&&t.status!=='in-progress') return false; if(activeFilter==='completed'&&t.status!=='completed') return false; if(activeFilter==='overdue'&&!isTaskOverdue(t)) return false; if(activeFilter==='due-soon'&&(t.status==='completed'||!t.dueDate||getDueTimestamp(t)-Date.now()<0||getDueTimestamp(t)-Date.now()>172800000)) return false;
        if(searchQuery){ const q=searchQuery.toLowerCase(); return (t.title||'').toLowerCase().includes(q) || (t.category||'').toLowerCase().includes(q) || (t.assigneeName||'').toLowerCase().includes(q); }
        return true;
    }).sort((a,b)=>{
        if(a.status==='completed'&&b.status!=='completed')return 1; if(b.status==='completed'&&a.status!=='completed')return -1;
        if(sortBy==='dueDate')return getDueTimestamp(a)-getDueTimestamp(b); if(sortBy==='priority')return (PRIORITY_META[b.priority]?.rank||2)-(PRIORITY_META[a.priority]?.rank||2); if(sortBy==='progress')return (b.progress||0)-(a.progress||0); return (a.category||'').localeCompare(b.category||'','he');
    });
   if(f.length===0){ 
    c.innerHTML=`<div class="bg-white dark:bg-slate-800/90 border border-slate-200 dark:border-slate-700 rounded-3xl p-8 text-center text-sm font-bold text-slate-700 dark:text-slate-300">לא נמצאו מטלות</div>`; 
    return; 
}
    c.innerHTML = f.map(t => {
        if(activeFilter==='deleted') return `<article class="bg-white border-rose-200 rounded-3xl p-4 space-y-2"><h3 class="text-sm font-bold">${escapeHtml(t.title)}</h3><div class="flex justify-between"><button onclick="permanentDeleteAssignment('${t.id}')" class="text-xs text-rose-500">מחק לצמיתות</button><button onclick="recoverAssignment('${t.id}')" class="px-3 py-1 bg-emerald-600 text-white rounded-xl text-xs">שחזר</button></div></article>`;
        const pr=PRIORITY_META[t.priority]||PRIORITY_META.medium, b=getRelativeDueBadge(t), done=t.status==='completed', ex=expandedCards.has(t.id), asg=t.assigneeName||'פתוח', sub=getActiveSubtasks(t);
        return `
        <article class="bg-white dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700/80 rounded-3xl p-4 shadow-xs transition-all ${done?'opacity-75':''}">
            <div class="flex justify-between mb-2">
    <div class="flex gap-1.5">
${t.category?`<span class="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-brand-50 dark:bg-brand-500/15 text-brand-600 dark:text-brand-300">${escapeHtml(t.category)}</span>`:''}
<span class="px-2 py-0.5 rounded-lg text-[10px] font-bold ${pr.badge}">${pr.label}</span>
    </div><div class="flex gap-1"><span class="px-2 py-0.5 rounded-lg text-[10px] ${b.classes}">${b.text}</span>${!done?`<button onclick="openPostponeModal('${t.id}')" class="px-2 py-0.5 rounded-lg text-[10px] font-bold bg-amber-50 text-amber-600">דחה</button>`:''}</div></div>
            <div class="flex gap-3"><button onclick="toggleTaskCompletion('${t.id}')" class="w-6 h-6 rounded-xl border-2 flex items-center justify-center shrink-0 ${done?'bg-emerald-500 border-emerald-500 text-white':''}">${done?'<i class="ph-bold ph-check text-xs"></i>':''}</button><div class="flex-1 min-w-0 cursor-pointer" onclick="toggleExpandCard('${t.id}')"><h3 class="text-sm font-bold ${done?'line-through':''}">${escapeHtml(t.title)}</h3></div><button onclick="toggleExpandCard('${t.id}')" class="p-1 text-slate-400"><i class="ph-bold ${ex?'ph-caret-up':'ph-caret-down'}"></i></button></div>
            <div class="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-700/60 flex justify-between gap-2 items-center">
    <button onclick="claimOrAssignToMe('${t.id}')" class="px-2 py-1 rounded-xl bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300 flex gap-1 items-center">
<span style="background-color:${escapeHtml(t.assigneeColor||'#64748b')}" class="w-4 h-4 rounded-full text-white text-[9px] flex items-center justify-center">${escapeHtml(asg.charAt(0))}</span>
<span class="text-[10px] font-bold">${escapeHtml(asg)}</span>
    </button>
    <div class="flex-1 flex items-center gap-1.5 px-1">
<div class="flex-1 h-1.5 bg-slate-100 dark:bg-slate-700 rounded-full">
    <div class="h-full rounded-full ${done?'bg-emerald-500':'bg-brand-500'}" style="width:${t.progress||0}%"></div>
</div>
<span class="text-[10px] font-bold w-6 text-slate-600 dark:text-slate-400">${t.progress||0}%</span>
    </div>
                <div class="flex gap-0.5"><button onclick="openAssignmentModal('${t.id}')" class="w-7 h-7 flex items-center justify-center text-slate-500"><i class="ph-bold ph-pencil-simple text-xs"></i></button><button onclick="deleteAssignment('${t.id}')" class="w-7 h-7 flex items-center justify-center text-rose-400"><i class="ph-bold ph-trash text-xs"></i></button></div>
            </div>
            ${ex ? `<div class="mt-3 pt-3 border-t space-y-2.5">${t.notes?`<div class="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 text-slate-700 dark:text-slate-300 text-xs">${escapeHtml(t.notes)}</div>`:''}${sub.length>0?`<div class="space-y-1.5">${sub.map(s=>`<div class="flex justify-between gap-2 p-2 rounded-xl bg-slate-50"><label class="flex gap-2 items-center flex-1 cursor-pointer"><input type="checkbox" ${s.done?'checked':''} onchange="toggleCardSubtask('${t.id}','${s.id}')" class="rounded text-brand-600"><span class="text-xs ${s.done?'line-through':''}">${escapeHtml(s.text)}</span></label></div>`).join('')}</div>`:'<p class="text-[11px] text-slate-400 text-center">אין תתי-משימות</p>'}</div>` : ''}
        </article>`;
    }).join('');
}

function handleDayPointerDown(d) { longPressTriggered=false; clearTimeout(longPressTimer); longPressTimer=setTimeout(()=>{longPressTriggered=true; isScheduleMultiSelectMode=true; if(selectedScheduleDays.has(d))selectedScheduleDays.delete(d); else selectedScheduleDays.add(d); renderScheduleView();},420); }
function handleDayPointerUp() { clearTimeout(longPressTimer); }
function handleDayClick(d) { if(longPressTriggered){longPressTriggered=false;return;} if(isScheduleMultiSelectMode){if(selectedScheduleDays.has(d))selectedScheduleDays.delete(d);else selectedScheduleDays.add(d);if(selectedScheduleDays.size===0)isScheduleMultiSelectMode=false;}else{if(selectedScheduleDays.size===1&&selectedScheduleDays.has(d))selectedScheduleDays.clear();else{selectedScheduleDays.clear();selectedScheduleDays.add(d);}} renderScheduleView(); }
function clearScheduleDaySelection() { selectedScheduleDays.clear(); isScheduleMultiSelectMode=false; renderScheduleView(); }

function renderScheduleView() {
    const strip = document.getElementById('week-strip');
    const bucketsEl = document.getElementById('schedule-buckets');
    if(!strip || !bucketsEl) return;
    
    const today = new Date();
    const days = [];
    for (let i = 0; i < 14; i++) {
        const d = new Date(today);
        d.setDate(today.getDate() + i);
        days.push(localDateStr(d));
    }

    strip.innerHTML = days.map((d, i) => {
        const dateObj = new Date(`${d}T12:00:00`);
        const isSelected = selectedScheduleDays.has(d);
        const dayName = dateObj.toLocaleDateString('he-IL', { weekday: 'short' });
        const dayNum = dateObj.getDate();
        const isToday = i === 0;
        
        let baseClasses = 'flex flex-col items-center justify-center p-2 rounded-2xl border transition-all cursor-pointer select-none';
        if (isSelected) {
            baseClasses += ' bg-brand-600 border-brand-600 text-white shadow-md transform scale-105';
        } else if (isToday) {
            baseClasses += ' bg-brand-50 dark:bg-brand-500/20 border-brand-200 dark:border-brand-500/30 text-brand-700 dark:text-brand-300';
        } else {
            baseClasses += ' bg-slate-50 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-300 dark:hover:bg-slate-700';
        }
        
        return `<div onpointerdown="handleDayPointerDown('${d}')" onpointerup="handleDayPointerUp()" onpointerleave="handleDayPointerUp()" onclick="handleDayClick('${d}')" class="${baseClasses}"><span class="text-[10px] font-bold mb-1">${dayName}</span><span class="text-sm font-extrabold">${dayNum}</span></div>`;
    }).join('');

    const bar = document.getElementById('schedule-selection-bar');
    if(selectedScheduleDays.size > 0) {
        bar.classList.replace('hidden', 'flex');
        document.getElementById('schedule-selection-text').textContent = `נבחרו ${selectedScheduleDays.size} ימים`;
    } else {
        bar.classList.replace('flex', 'hidden');
    }

    const visibleTasks = getVisibleActiveTasks().filter(t => t.dueDate);
    const buckets = { overdue: [], today: [], tomorrow: [], upcoming: [], later: [] };
    const todayStr = days[0];
    const tomorrowStr = days[1];
    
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
        return `
        <div class="space-y-3">
            <h3 class="text-sm font-bold flex items-center gap-2 text-slate-800 dark:text-slate-200"><i class="ph-fill ${icon} ${colorClass}"></i> ${title} <span class="px-1.5 py-0.5 rounded-md text-[10px] bg-slate-200 dark:bg-slate-700 text-slate-600 dark:text-slate-300 ml-2">${tasks.length}</span></h3>
            ${tasks.length > 0 
                ? `<div class="space-y-2.5">${tasks.map(t => {
                    const pr=PRIORITY_META[t.priority]||PRIORITY_META.medium, done=t.status==='completed', asg=t.assigneeName||'פתוח';
                    return `<div class="bg-white dark:bg-slate-800/90 border border-slate-200/80 dark:border-slate-700/80 rounded-2xl p-3 shadow-xs flex items-center gap-3 ${done?'opacity-75':''}">
                        <button onclick="toggleTaskCompletion('${t.id}')" class="w-6 h-6 rounded-xl border-2 flex items-center justify-center shrink-0 ${done?'bg-emerald-500 border-emerald-500 text-white':'border-slate-300 dark:border-slate-600'}">${done?'<i class="ph-bold ph-check text-xs"></i>':''}</button>
                        <div class="flex-1 min-w-0"><h4 class="text-xs font-bold text-slate-900 dark:text-white ${done?'line-through':''} truncate">${escapeHtml(t.title)}</h4>
                        <div class="flex items-center gap-2 mt-1"><span class="text-[9px] font-bold ${pr.badge} px-1.5 py-0.5 rounded border ${pr.badge}">${pr.label}</span><span class="text-[9px] text-slate-500 dark:text-slate-400 truncate">${escapeHtml(asg)}</span></div></div>
                        <button onclick="openPostponeModal('${t.id}')" class="w-7 h-7 rounded-xl bg-slate-50 dark:bg-slate-700 text-slate-500 dark:text-slate-400 flex items-center justify-center shrink-0"><i class="ph-bold ph-calendar-plus"></i></button>
                    </div>`;
                }).join('')}</div>`
                : `<div class="bg-slate-50 dark:bg-slate-800/50 border border-dashed border-slate-200 dark:border-slate-700 rounded-2xl p-4 text-center"><p class="text-xs font-medium text-slate-500 dark:text-slate-400">${emptyMsg}</p></div>`
            }
        </div>`;
    };
    
    bucketsEl.innerHTML = 
        (buckets.overdue.length > 0 ? renderGroup('באיחור', buckets.overdue, 'ph-warning-circle', 'text-rose-500', '') : '') +
        renderGroup('היום', buckets.today, 'ph-sun', 'text-amber-500', 'אין מטלות להיום') +
        renderGroup('מחר', buckets.tomorrow, 'ph-arrow-circle-right', 'text-brand-500', 'אין מטלות למחר') +
        renderGroup('בהמשך השבוע', buckets.upcoming, 'ph-calendar-blank', 'text-indigo-400', 'אין מטלות קרובות') +
        (selectedScheduleDays.size === 0 && buckets.later.length > 0 ? renderGroup('עתידיות', buckets.later, 'ph-calendar-dots', 'text-slate-400', '') : '');
}

function renderAnalyticsView() {
    const v = getVisibleActiveTasks();
    const total = v.length;
    const completed = v.filter(t => t.status === 'completed').length;
    const completionRate = total === 0 ? 0 : Math.round((completed / total) * 100);
    
    document.getElementById('stat-completion-rate').textContent = `${completionRate}%`;
    document.getElementById('stat-completion-sub').textContent = `${completed} מתוך ${total} הושלמו`;
    
    let totalSubs = 0, doneSubs = 0;
    v.forEach(t => { const subs = getActiveSubtasks(t); totalSubs += subs.length; doneSubs += subs.filter(s => s.done).length; });
    const subRate = totalSubs === 0 ? 0 : Math.round((doneSubs / totalSubs) * 100);
    document.getElementById('stat-avg-progress').textContent = `${subRate}%`;
    document.getElementById('stat-subtasks-done').textContent = `${doneSubs}/${totalSubs} תתי-משימות`;
    
    const sCounts = { todo: 0, 'in-progress': 0, completed: 0 };
    v.forEach(t => { if(sCounts[t.status] !== undefined) sCounts[t.status]++; });
    
    const bar = document.getElementById('status-bar-stacked');
    bar.innerHTML = '';
    if(total > 0) {
        const wT = (sCounts.todo/total)*100, wI = (sCounts['in-progress']/total)*100, wC = (sCounts.completed/total)*100;
        if(wT>0) bar.innerHTML += `<div style="width:${wT}%" class="bg-slate-300 dark:bg-slate-600"></div>`;
        if(wI>0) bar.innerHTML += `<div style="width:${wI}%" class="bg-brand-500"></div>`;
        if(wC>0) bar.innerHTML += `<div style="width:${wC}%" class="bg-emerald-500"></div>`;
    }
    
    document.getElementById('status-legend').innerHTML = `
        <div class="text-center"><div class="text-[10px] text-slate-500 dark:text-slate-400">טרם התחיל</div><div class="text-xs font-bold text-slate-700 dark:text-slate-200">${sCounts.todo}</div></div>
        <div class="text-center border-r border-slate-100 dark:border-slate-700"><div class="text-[10px] text-brand-600 dark:text-brand-400">בתהליך</div><div class="text-xs font-bold text-brand-700 dark:text-brand-300">${sCounts['in-progress']}</div></div>
        <div class="text-center border-r border-slate-100 dark:border-slate-700"><div class="text-[10px] text-emerald-600 dark:text-emerald-400">הושלם</div><div class="text-xs font-bold text-emerald-700 dark:text-emerald-300">${sCounts.completed}</div></div>
    `;
    
    const aMap = {};
    v.forEach(t => { const a = t.assigneeName || 'לא משויך'; aMap[a] = (aMap[a] || 0) + 1; });
    document.getElementById('assignee-breakdown').innerHTML = Object.entries(aMap).sort((a,b)=>b[1]-a[1]).map(([name, count]) => {
        const pct = Math.round((count/total)*100);
        return `<div class="space-y-1"><div class="flex justify-between text-[10px]"><span class="font-bold text-slate-700 dark:text-slate-300">${escapeHtml(name)}</span><span class="text-slate-500 dark:text-slate-400">${count} מטלות (${pct}%)</span></div><div class="h-1.5 w-full bg-slate-100 dark:bg-slate-700 rounded-full overflow-hidden"><div class="h-full bg-indigo-400 rounded-full" style="width:${pct}%"></div></div></div>`;
    }).join('') || '<p class="text-[11px] text-slate-400">אין נתונים</p>';
    
    const pMap = { low: 0, medium: 0, high: 0, critical: 0 };
    v.forEach(t => { if(pMap[t.priority] !== undefined) pMap[t.priority]++; });
    const pBars = document.getElementById('priority-bars');
    if(pBars) {
        pBars.innerHTML = Object.entries(pMap).filter(([_,c])=>c>0).sort((a,b)=>PRIORITY_META[b[0]].rank - PRIORITY_META[a[0]].rank).map(([p, c]) => {
            const pct = Math.round((c/total)*100);
            const meta = PRIORITY_META[p];
            return `<div class="flex items-center gap-2"><span class="w-12 text-[10px] font-bold text-slate-600 dark:text-slate-400">${meta.label}</span><div class="flex-1 h-1.5 bg-slate-100 dark:bg-slate-700 rounded-full overflow-hidden"><div class="h-full ${meta.bar} rounded-full" style="width:${pct}%"></div></div><span class="w-6 text-left text-[10px] font-bold text-slate-700 dark:text-slate-300">${c}</span></div>`;
        }).join('') || '<p class="text-[11px] text-slate-400">אין נתונים</p>';
    }

    const cMap = {};
    v.forEach(t => { const c = t.category || 'ללא קטגוריה'; cMap[c] = (cMap[c] || 0) + 1; });
    const cBars = document.getElementById('course-breakdown');
    if(cBars) {
        cBars.innerHTML = Object.entries(cMap).sort((a,b)=>b[1]-a[1]).map(([c, count]) => {
            return `<div class="flex justify-between items-center p-2 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-100 dark:border-slate-700"><span class="text-xs font-bold text-slate-700 dark:text-slate-300">${escapeHtml(c)}</span><span class="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-700 text-[10px] font-bold text-slate-600 dark:text-slate-300 shadow-sm border border-slate-200 dark:border-slate-600">${count}</span></div>`;
        }).join('') || '<p class="text-[11px] text-slate-400">אין נתונים</p>';
    }
}

function renderTeamView() {
    updateProfileUI();
    const listEl = document.getElementById('team-members-list');
    if (!listEl) return;
    const members = allRoomMembers.length > 0 ? allRoomMembers : [{ uid: currentUser?.uid || 'local', name: userProfile.name, color: userProfile.color }];
    listEl.innerHTML = members.map(m => `
        <div class="flex items-center justify-between p-3 rounded-2xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200/60 dark:border-slate-700/60">
            <div class="flex items-center gap-3">
                <span style="background-color: ${m.color || '#6366f1'}" class="w-9 h-9 rounded-2xl text-white font-extrabold text-xs flex items-center justify-center">${(m.name || 'א').charAt(0).toUpperCase()}</span>
                <div>
                    <p class="text-xs font-bold text-slate-900 dark:text-white">${escapeHtml(m.name)}${m.memberId && m.memberId === userProfile.memberId ? ' <span class="text-[10px] text-brand-500">(את/ה)</span>' : ''}</p>
                    ${m.lastSeen ? `<p class="text-[9px] text-slate-400 dark:text-slate-500">נראה לאחרונה: ${new Date(m.lastSeen).toLocaleString('he-IL', {day:'numeric', month:'numeric', hour:'2-digit', minute:'2-digit'})}</p>` : ''}
                </div>
            </div>
        </div>
    `).join('');
    document.getElementById('members-count-badge').textContent = `${members.length} חברים`;
}

async function toggleTaskCompletion(id) { if(!currentUser)return; const t=allRoomTasks.find(a=>a.id===id); if(!t)return; const d=t.status!=='completed'; await updateDoc(doc(db,'artifacts',appId,'public','data','assignments',id), {status:d?'completed':'in-progress', progress:d?100:(t.progress===100?50:t.progress||0), completedAt:d?Date.now():null, updatedAt:Date.now()}); }
async function toggleCardSubtask(tId, sId) { if(!currentUser)return; const t=allRoomTasks.find(a=>a.id===tId); if(!t)return; const s=t.subtasks.map(x=>x.id===sId?{...x,done:!x.done}:x); const p=calculateSubtaskPct(s); await updateDoc(doc(db,'artifacts',appId,'public','data','assignments',tId),{subtasks:s,subtasksJson:JSON.stringify(s),progress:p,status:p===100?'completed':(p>0?'in-progress':t.status),updatedAt:Date.now()}); }
function shortTitle(t) { const s = (t && t.title) || 'המטלה'; return s.length > 22 ? s.slice(0, 21) + '…' : s; }

async function claimOrAssignToMe(id) {
    if (!currentUser || !hasIdentified) return;
    const t = allRoomTasks.find(x => x.id === id); if (!t) return;
    if (isMine(t)) return showToast('המטלה כבר משויכת אליך');
    // Taking a task from someone else needs a confirmation
    if (t.assigneeName && !confirm(`המטלה "${t.title}" משויכת ל-${t.assigneeName}.\nלהעביר אותה אליך?`)) return;
    const previous = { assigneeMemberId: t.assigneeMemberId || null, assigneeUid: t.assigneeUid || null, assigneeName: t.assigneeName || null, assigneeColor: t.assigneeColor || null };
    await updateDoc(taskDoc(id), { assigneeMemberId: userProfile.memberId, assigneeUid: currentUser.uid, assigneeName: userProfile.name, assigneeColor: userProfile.color, updatedAt: Date.now() });
    showToast('המטלה שויכה אליך', { actionLabel: 'בטל', duration: 5000, onAction: () => updateDoc(taskDoc(id), { ...previous, updatedAt: Date.now() }) });
}
async function deleteAssignment(id) {
    if (!currentUser) return;
    const t = allRoomTasks.find(x => x.id === id);
    await updateDoc(taskDoc(id), { deletedAt: Date.now() });
    showToast(`"${shortTitle(t)}" נמחקה`, { actionLabel: 'בטל', duration: 6000, onAction: () => recoverAssignment(id) });
}
async function recoverAssignment(id) { if(currentUser) await updateDoc(doc(db,'artifacts',appId,'public','data','assignments',id),{deletedAt:null}); }
async function permanentDeleteAssignment(id) { if(currentUser && confirm('למחוק את המטלה לצמיתות? אי אפשר לשחזר אותה אחר כך.')) await deleteDoc(doc(db,'artifacts',appId,'public','data','assignments',id)); }

function openPostponeModal(id) { postponingTaskId=id; const t=allRoomTasks.find(x=>x.id===id); if(t) { document.getElementById('postpone-task-title').textContent=t.title; document.getElementById('postpone-date-input').value=t.dueDate||''; document.getElementById('postpone-modal').classList.remove('hidden'); } }
function closePostponeModal() { postponingTaskId=null; document.getElementById('postpone-modal').classList.add('hidden'); }

async function confirmPostponeTask() { 
    if(postponingTaskId && currentUser){ 
        const t = allRoomTasks.find(x => x.id === postponingTaskId);
        const oldDate = t.dueDate || 'ללא';
        const newDate = document.getElementById('postpone-date-input').value;
        const history = t.postponeHistory || [];
        history.push({ oldDate, newDate, byName: userProfile.name, at: Date.now() });
        await updateDoc(doc(db,'artifacts',appId,'public','data','assignments',postponingTaskId),{dueDate: newDate, postponeHistory: history, updatedAt: Date.now()}); 
        closePostponeModal(); showToast('נדחה בהצלחה'); 
    } 
}

function openAssignmentModal(id=null) {
    const m = document.getElementById('assignment-modal');
    const $ = (x) => document.getElementById(x);
    const t = id ? allRoomTasks.find(x => x.id === id) : null;
    $('assignment-form').reset();
    $('custom-category-box').classList.add('hidden');
    $('modal-title').textContent = t ? 'עריכת מטלה' : 'הוספת מטלה';

    const cats = (t && t.category && !categories.includes(t.category)) ? [...categories, t.category] : categories;
    $('field-category').innerHTML = `<option value="">ללא קטגוריה</option>` + cats.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');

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
        modalSubtasks = (t.subtasks || []).map(s => ({ ...s }));
        selectPriority(t.priority || 'medium');
    } else {
        $('field-id').value = '';
        $('field-date').value = localDateStr();
        $('field-progress').value = 0;
        modalSubtasks = [];
        selectPriority('medium');
    }
    $('field-progress-label').textContent = $('field-progress').value + '%';
    renderModalSubtasks();
    m.classList.remove('hidden');
}
function closeAssignmentModal() { document.getElementById('assignment-modal').classList.add('hidden'); }
function selectPriority(p) { modalPriority=p; document.querySelectorAll('.prio-btn').forEach(b=>b.className=b.getAttribute('data-prio')===p?`prio-btn py-2 rounded-xl text-xs font-extrabold border-2 ${PRIORITY_META[p].badge} ring-2 ring-brand-500/30`:'prio-btn py-2 rounded-xl text-xs font-bold border opacity-70'); }
function handleStatusChange(v) { const p=document.getElementById('field-progress'); if(v==='completed')p.value=100; else if(v==='todo')p.value=0; else if(p.value==0)p.value=25; document.getElementById('field-progress-label').textContent=p.value+'%'; }
function handleSliderInput(v) { document.getElementById('field-progress-label').textContent=v+'%'; const s=document.getElementById('field-status'); if(v==100)s.value='completed'; else if(v==0)s.value='todo'; else s.value='in-progress'; }

function toggleCustomCategoryInput() { document.getElementById('custom-category-box').classList.toggle('hidden'); }
function addCustomCategory() {
    const i = document.getElementById('field-custom-category'); const v = i.value.trim();
    if (!v) return;
    if (!categories.includes(v)) categories.push(v);
    const sel = document.getElementById('field-category');
    if (![...sel.options].some(o => o.value === v)) sel.insertAdjacentHTML('beforeend', `<option value="${escapeHtml(v)}">${escapeHtml(v)}</option>`);
    sel.value = v; i.value = ''; document.getElementById('custom-category-box').classList.add('hidden');
}
function addModalSubtask() { const v=document.getElementById('new-subtask-input').value.trim(); if(v){ modalSubtasks.push({id:'s_'+Date.now(), text:v, done:false}); document.getElementById('new-subtask-input').value=''; renderModalSubtasks(); } }
function renderModalSubtasks() { document.getElementById('modal-subtasks-list').innerHTML=modalSubtasks.filter(s=>!s.deletedAt).map(s=>`<div class="flex justify-between p-2 rounded-xl bg-white dark:bg-slate-900"><label class="flex gap-2 text-xs"><input type="checkbox" ${s.done?'checked':''} onchange="toggleModalSubtask('${escapeHtml(s.id)}')"><span>${escapeHtml(s.text)}</span></label><button type="button" onclick="removeModalSubtask('${escapeHtml(s.id)}')" class="text-rose-500"><i class="ph-bold ph-trash"></i></button></div>`).join(''); }
function toggleModalSubtask(id) { modalSubtasks=modalSubtasks.map(s=>s.id===id?{...s,done:!s.done}:s); renderModalSubtasks(); }
// Soft delete, so the subtask can still be recovered from the "deleted" view for a week
function removeModalSubtask(id) { modalSubtasks=modalSubtasks.map(s=>s.id===id?{...s,deletedAt:Date.now()}:s); renderModalSubtasks(); }

async function saveAssignment(e) {
    e.preventDefault(); if(!currentUser) return showToast('מתחבר לענן...');
    const $ = (x) => document.getElementById(x);
    const id = $('field-id').value || 'task_' + Date.now();
    const existing = allRoomTasks.find(x => x.id === id);
    const status = $('field-status').value;
    const assigneeVal = $('field-assignee').value;
    let assignee = {};
    if (!assigneeVal) assignee = { assigneeMemberId: null, assigneeUid: null, assigneeName: null, assigneeColor: null };
    else if (assigneeVal !== '__keep__') {
        const mm = allRoomMembers.find(x => x.memberId === assigneeVal);
        if (mm) assignee = { assigneeMemberId: mm.memberId, assigneeUid: mm.uids[0] || null, assigneeName: mm.name, assigneeColor: mm.color || null };
    }
    const p = {
        id, title: $('field-title').value.trim(), category: $('field-category').value, dueDate: $('field-date').value,
        priority: modalPriority, status, progress: Number($('field-progress').value), notes: $('field-notes').value,
        subtasks: modalSubtasks, subtasksJson: JSON.stringify(modalSubtasks), roomCode: currentRoom, updatedAt: Date.now(), ...assignee
    };
    if (!existing) { p.createdAt = Date.now(); p.createdBy = userProfile.name; }
    if (status === 'completed') p.completedAt = (existing && existing.completedAt) || Date.now(); else p.completedAt = null;
    if(!p.dueDate) { pendingPayloadWithoutDate=p; document.getElementById('nodate-modal').classList.remove('hidden'); return; }
    await persistAssignmentPayload(p);
}
function closeNoDateModal() { pendingPayloadWithoutDate=null; document.getElementById('nodate-modal').classList.add('hidden'); }
async function proceedSaveWithoutDate() { await persistAssignmentPayload(pendingPayloadWithoutDate); closeNoDateModal(); }
async function persistAssignmentPayload(p) { await setDoc(doc(db,'artifacts',appId,'public','data','assignments',p.id), p, {merge:true}); closeAssignmentModal(); showToast('נשמר!'); }

function switchTab(t) { activeTab=t; ['tasks','schedule','analytics','team'].forEach(x=>{const e=document.getElementById(`view-${x}`); if(e){ if(x===t)e.classList.remove('hidden'); else e.classList.add('hidden'); }}); document.querySelectorAll('.nav-btn').forEach(b=>b.className=`nav-btn flex flex-col items-center gap-1 py-1 px-3 ${b.getAttribute('data-tab')===t?'text-brand-600 font-bold':'text-slate-400'}`); renderAll(); if(t==='team') updatePushStatusUI(); }
function setFilter(f) { activeFilter=f; renderAll(); } function setScopeFilter(s) { scopeFilter=s; renderAll(); }
function handleSearch(v) { searchQuery=v; renderTasksList(); } function clearSearch() { document.getElementById('search-input').value=''; handleSearch(''); }
function handleSort(v) { sortBy=v; renderTasksList(); } function toggleExpandCard(id) { expandedCards.has(id)?expandedCards.delete(id):expandedCards.add(id); renderTasksList(); }
function toggleTheme() { const isDark = document.documentElement.classList.toggle('dark'); lsSet('airtasks_theme', isDark ? 'dark' : 'light'); }
function openDataMenu() { document.getElementById('data-modal').classList.remove('hidden'); } function closeDataMenu() { document.getElementById('data-modal').classList.add('hidden'); }

       function exportAssignmentsExcel() {
    const v = getVisibleActiveTasks();
    if(v.length === 0) return showToast('אין מטלות לייצוא');
    const csvRows = [];
    csvRows.push(['שם המטלה', 'קטגוריה', 'דחיפות', 'סטטוס', 'אחראי', 'תאריך יצירה', 'תאריך יעד נוכחי', 'מספר פעמים שנדחתה', 'היסטורית דחיות', 'תתי משימות (V/X)', 'הערות'].join(','));
    
    v.forEach(t => {
        const pHist = t.postponeHistory || [];
        const pStr = pHist.map(h => `נדחה מ-${h.oldDate} ל-${h.newDate} ע"י ${h.byName}`).join(' | ');
        const subStr = (t.subtasks||[]).map(s => `[${s.done?'V':'X'}] ${s.text}`).join(' | ');
        const createdStr = t.createdAt ? new Date(t.createdAt).toLocaleDateString('he-IL') : '';

        csvRows.push([
            `"${(t.title||'').replace(/"/g,'""')}"`,
            `"${(t.category||'').replace(/"/g,'""')}"`,
            PRIORITY_META[t.priority] ? PRIORITY_META[t.priority].label : '',
            t.status==='todo'?'טרם התחיל':(t.status==='in-progress'?'בתהליך':'הושלם'),
            `"${(t.assigneeName||'').replace(/"/g,'""')}"`,
            createdStr,
            t.dueDate||'',
            pHist.length,
            `"${pStr.replace(/"/g,'""')}"`,
            `"${subStr.replace(/"/g,'""')}"`,
            `"${(t.notes||'').replace(/"/g,'""')}"`
        ].join(','));
    });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob(['\uFEFF' + csvRows.join('\n')], { type: 'text/csv;charset=utf-8;' }));
    link.setAttribute('download', `Airtasks_${currentRoom}_Expanded_${localDateStr()}.csv`);
    document.body.appendChild(link); link.click(); document.body.removeChild(link);
    showToast('הקובץ הורד בהצלחה!'); closeDataMenu();
}

function openFeedbackModal() { closeDataMenu(); document.getElementById('feedback-modal').classList.remove('hidden'); }
function closeFeedbackModal() { document.getElementById('feedback-modal').classList.add('hidden'); document.getElementById('feedback-text').value=''; }
async function submitFeedback() {
    const text = document.getElementById('feedback-text').value.trim();
    if(!text) return;
    try {
        await setDoc(doc(collection(db, 'artifacts', appId, 'public', 'data', 'feedback')), { text, uid: currentUser?.uid, name: userProfile.name, roomCode: currentRoom, createdAt: Date.now() });
        closeFeedbackModal(); showToast('המשוב נשלח בהצלחה! תודה');
    } catch(e) { console.error(e); showToast('שגיאה בשליחה'); }
}

async function clearRoomTasks() {
    if(!currentUser) return;
    const v = getVisibleActiveTasks();
    if(v.length === 0) return showToast('החדר כבר ריק');
    if(confirm(`למחוק את כל ${v.length} המטלות בחדר?\nאפשר לשחזר אותן במשך שבוע.`)) {
        const ids = v.map(t => t.id), now = Date.now();
        await Promise.all(ids.map(id => updateDoc(taskDoc(id), { deletedAt: now })));
        closeDataMenu();
        showToast('כל המטלות נמחקו', { actionLabel: 'בטל', duration: 8000, onAction: () => Promise.all(ids.map(id => updateDoc(taskDoc(id), { deletedAt: null }))) });
    }
}
	
// ---------- Identity popup ----------
// Shown when this device does not know who the user is (first visit, or storage was cleared).
// Lists the names already used in each room so a returning user just taps their name.
function showIdentityModal(canClose) {
    identityModalOpen = true;
    const modal = document.getElementById('identity-modal');
    modal.classList.remove('hidden');
    document.getElementById('identity-close-btn').classList.toggle('hidden', !canClose);
    document.getElementById('identity-new-room-input').value = '';
    document.getElementById('identity-new-input').value = '';
    const roomSelect = document.getElementById('identity-existing-room-select');
    roomSelect.innerHTML = '';
    roomSelect.dataset.selected = currentRoom;
    refreshIdentityModal();
}

function refreshIdentityModal() {
    const roomSelect = document.getElementById('identity-existing-room-select');
    const selected = roomSelect.value || roomSelect.dataset.selected || currentRoom;
    roomSelect.innerHTML = allAvailableRooms.map(r => `<option value="${escapeHtml(r)}" ${r === selected ? 'selected' : ''}>${escapeHtml(r)}</option>`).join('');
    onIdentityRoomChange();
}

function closeIdentityModal() {
    if (!hasIdentified) return; // a name is required to use the app
    identityModalOpen = false;
    document.getElementById('identity-modal').classList.add('hidden');
}

function getIdentityRoomChoice() {
    return normalizeRoom(document.getElementById('identity-new-room-input').value) || document.getElementById('identity-existing-room-select').value || 'DEFAULT-TEAM';
}

function onIdentityRoomChange() {
    const room = getIdentityRoomChoice();
    const members = allMembersRaw.filter(m => m.roomCode === room).sort((a, b) => a.name.localeCompare(b.name, 'he'));
    const box = document.getElementById('identity-existing-names');
    box.innerHTML = members.length
        ? members.map(m => `<button type="button" onclick="submitIdentityExisting('${escapeHtml(m.memberId)}')" class="px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border ${hasIdentified && m.memberId === userProfile.memberId ? 'border-brand-500 ring-2 ring-brand-500/30' : 'border-slate-200 dark:border-slate-700'} hover:border-brand-500 transition text-xs font-bold flex items-center gap-2"><span style="background-color:${escapeHtml(m.color || '#6366f1')}" class="w-5 h-5 rounded-full text-white text-[10px] font-extrabold flex items-center justify-center">${escapeHtml(m.name.charAt(0))}</span><span>${escapeHtml(m.name)}</span></button>`).join('')
        : `<p class="text-[11px] text-slate-400">${membersLoaded ? 'אין עדיין משתמשים בחדר זה. הזן/י שם למטה.' : 'טוען...'}</p>`;
}

async function enterAsMember(p) {
    const roomChanged = p.roomCode !== currentRoom || !unsubscribeTasks;
    applyIdentity(p);
    identityModalOpen = false;
    document.getElementById('identity-modal').classList.add('hidden');
    expandedCards.clear(); selectedScheduleDays.clear(); scopeFilter = 'all';
    memberLinkPromise = null;
    if (roomChanged) setupTasksListener();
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
    const name = document.getElementById('identity-new-input').value.trim().replace(/\s+/g, ' ');
    if (!isValidName(name)) return showToast('אנא הזן שם תקין');
    if (!membersLoaded) return showToast('טוען נתונים, נסה שוב בעוד רגע');
    const room = getIdentityRoomChoice();
    const existing = findMember(room, name);
    if (existing) {
        await enterAsMember({ memberId: existing.memberId, name: existing.name, color: existing.color, roomCode: room });
        return showToast(`התחברת לפרופיל הקיים של ${existing.name}`);
    }
    await enterAsMember({ memberId: '', name, color: userProfile.color, roomCode: room });
    showToast(`ברוך הבא, ${name} (#${room})!`);
}

// showToast('text') or showToast('text', { actionLabel: 'בטל', onAction: fn, duration: ms })
let toastTimer = null;
function showToast(m, opts = {}) {
    const t = document.getElementById('toast'), btn = document.getElementById('toast-action');
    document.getElementById('toast-msg').textContent = m;
    clearTimeout(toastTimer);
    if (opts.actionLabel && opts.onAction) {
        btn.textContent = opts.actionLabel;
        btn.classList.remove('hidden');
        btn.onclick = async () => { hideToast(); try { await opts.onAction(); showToast('בוטל'); } catch (e) { console.error(e); showToast('הביטול נכשל'); } };
        t.classList.replace('pointer-events-none', 'pointer-events-auto');
    } else {
        btn.classList.add('hidden');
        btn.onclick = null;
        t.classList.replace('pointer-events-auto', 'pointer-events-none');
    }
    t.classList.replace('opacity-0', 'opacity-100');
    toastTimer = setTimeout(hideToast, opts.duration || 2000);
}
function hideToast() {
    const t = document.getElementById('toast');
    t.classList.replace('opacity-100', 'opacity-0');
    t.classList.replace('pointer-events-auto', 'pointer-events-none');
    document.getElementById('toast-action').onclick = null;
}
function escapeHtml(s) { return String(s ?? '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;'); }

Object.assign(window, { switchTab, setFilter, setScopeFilter, handleSearch, clearSearch, handleSort, toggleExpandCard, toggleTaskCompletion, toggleCardSubtask, claimOrAssignToMe, deleteAssignment, recoverAssignment, permanentDeleteAssignment, openAssignmentModal, closeAssignmentModal, saveAssignment, closeNoDateModal, proceedSaveWithoutDate, toggleCustomCategoryInput, addCustomCategory, selectPriority, handleStatusChange, handleSliderInput, addModalSubtask, toggleModalSubtask, removeModalSubtask, toggleTheme, openDataMenu, closeDataMenu, clearRoomTasks, selectAvatarColor, saveUserProfile, openSwitchUser, copyRoomCode, copyUserUid, exportAssignmentsExcel, handleDayPointerDown, handleDayPointerUp, handleDayClick, clearScheduleDaySelection, openPostponeModal, closePostponeModal, confirmPostponeTask, subscribeUserToPush, unsubscribeUserFromPush, openFeedbackModal, closeFeedbackModal, submitFeedback, submitIdentity, submitIdentityExisting, closeIdentityModal, onIdentityRoomChange});

// Initialize script immediately
initApp();
