# Core (shared by Taskboard, Kalender and Management)

What all three web apps have in common: login and the start-password change, the local-first sync
(store, outbox, server-sent events), the account menu (switching apps, Android downloads, password, sign out),
date and repetition helpers and fields, and the CODE;BLACK design (`styles/app.css`).

**This folder lives in the Taskboard repo** (`client/src/core`). The Calender repo (`web/src/core`) and the
Management repo (`web/src/core`) contain copies made by `tools/sync-core.ps1` in the Taskboard repo:

```powershell
.\tools\sync-core.ps1          # copy into the other repos
.\tools\sync-core.ps1 -Check   # only compare
```

Change these files only in the Taskboard repo – changes in a copy are overwritten by the next sync.

An app starts with `startApp('taskboard' | 'kalender' | 'management', <App />)` from `start.tsx`.
