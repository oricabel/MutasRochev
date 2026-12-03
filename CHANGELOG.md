# AirTasks – version history

Each version lists what changed and the commit message to use when uploading it to GitHub.

**When you release a new version:**
1. Raise `APP_VERSION` in `app.js` and add an entry at the top of the `CHANGELOG` list there (this is what users see in ⋮ → "מה חדש").
2. Add the same entry at the top of this file.
3. Raise `?v=` in `index.html` (3 places) and `CACHE_NAME` + `?v=` in `sw.js` to the new number.
4. Use the commit message written below the version.

Version numbers: `MAJOR.MINOR.PATCH`. Raise PATCH for small fixes (1.3.0 → 1.3.1), MINOR for new features (1.3.0 → 1.4.0).

Your data is never affected by an update. Tasks, rooms, categories and suggestions live in Firebase, and the name/room saved on each phone use the same storage keys in every version.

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
