# AirTasks – version history

Each version lists what changed and the commit message to use when uploading it to GitHub.

**When you release a new version:**
1. Raise `APP_VERSION` in `app.js` and add an entry at the top of the `CHANGELOG` list there (this is what users see in ⋮ → "מה חדש").
2. Add the same entry at the top of this file.
3. Raise `?v=` in `index.html` (3 places) and `CACHE_NAME` + `?v=` in `sw.js` to the new number.
4. Use the commit message written below the version.

Version numbers: `MAJOR.MINOR.PATCH`. Raise PATCH for small fixes (1.3.0 → 1.3.1), MINOR for new features (1.3.0 → 1.4.0).

An update never deletes saved data. Tasks, rooms, categories and suggestions live in Firebase, and the name/room saved on each phone use the same storage keys in every version. Before 1.3.1, a task that had not reached Firebase yet (bad connection) existed only in the open app and was lost when the app reloaded. Since 1.3.1 such tasks are kept on the phone and marked "לא נשמר עדיין".

---

## 1.3.1 – 03/12/2026

**Website commit message:**
```
v1.3.1: keep unsent tasks on the phone, "not yet saved" marks, must pick a room on first open
```
Push server and Firestore rules: no change.

- Tasks and edits that haven't reached the cloud yet are stored on the phone (Firestore offline storage), so closing, reloading or updating the app no longer loses them. They are sent automatically when the connection returns.
- A task waiting to be sent shows a "לא נשמר עדיין" chip, and an amber banner says how many are waiting. It also shows when the phone is offline, and says when the connection to the cloud seems slow or blocked.
- If the cloud refuses a save, a clear "המטלה לא נשמרה" window appears with a "נסה שוב" button, instead of a short message at the bottom.
- The app warns before closing a browser tab while changes are still waiting.
- First open on a new phone (or after storage was cleared): no room is pre-selected any more, so nobody lands in DEFAULT-TEAM by mistake. Typing a name that exists in exactly one room joins that room's existing profile.

---

## 1.3.0 – 03/12/2026

**Website commit message:**
```
v1.3.0: dark mode fixes, categories, recurring tasks, activity log, full backup & restore
```
**Push server commit message (server 1.2.0):**
```
Server 1.2.0: weekly automatic backup (Thursday 20:00) + /trigger-backup
```
**Firestore rules:** updated (rooms, suggestions list, backups).

- Dark and light mode checked on every screen, card and window. Subtasks, notes, chips, buttons and fields are readable in both.
- Saving a task closes the editor immediately; the save finishes in the background.
- "Are you sure?" window before deleting a task, deleting permanently, taking someone else's task, clearing the room, restoring a backup, deleting a category or suggestion.
- A new task opens scrolled to the top, with no due date and no default categories.
- Categories are saved per room. Adding one from the task editor saves it permanently, selects it and closes the add line.
- New: ⋮ → ניהול קטגוריות (add, rename, change color, delete).
- New: recurring tasks (weekly / monthly). Completing one creates the next.
- New: activity log on every task (created, edited, completed, postponed, claimed, deleted, restored…).
- Excel backup now holds the whole room: all tasks (including completed and deleted), subtasks, postpone history, activity log, categories and team members.
- New: restore from a backup file (⋮ → גיבוי ושחזור).
- New: automatic backup of every room each Thursday at 20:00 (last 8 weeks kept), restorable from the app.
- Suggestions list under the entry line, with editing, status (new / in progress / done / won't do) and delete.
- Recycle bin reachable from the menu; deleted subtasks can be restored too.
- Version number and "what's new" screen in the menu.

## 1.2.0 – 01/12/2026

**Commit message:** `v1.2.0: push status, saved theme, faster loading, undo`

- Team tab shows whether this device gets notifications, with on/off buttons.
- Light/dark choice is remembered.
- Tasks load only for the current room; Tailwind built locally (faster, works offline).
- Undo after deleting or taking a task.
- App Check support (off until a site key is added).

## 1.1.0 – 01/12/2026

**Commit message:** `v1.1.0: user identity, push fixes, security`

- Users pick a name and room once; the app remembers it. One profile per person per room, chosen from a list on new devices.
- Push notifications fixed, one per device.
- Editing a task no longer erases notes or subtasks.
- Secrets removed from the code, server trigger protected, Firestore rules added.

## 1.0.0

- First version.
