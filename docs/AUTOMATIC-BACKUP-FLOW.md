# Automatic weekly backup (Power Automate)

A flow that writes the same kind of backup file as the app's **Download a backup now** button, every week, into a SharePoint library, and records the date so the app's reminder stays quiet. Written for build 546. I could not run Power Automate from here, so the menu names below are from its usual layout; if one differs on your screen, the intent is what matters.

The app's **Check a backup file** and **Restore** accept the files this flow writes.

## Before you start

- **A library for the files.** On the SHIC SharePoint site, create a document library named `Backups`. Remove "Everyone" from it: the files hold every CE. Give access only to the owner and TSG admins.
- **The list names.** The flow reads the app's lists. Their titles are the prefix plus a name, for example `SHICCE_CEs`. Check them in Site contents (or the prefix in SP Setup in the app).
- **Whose account runs it.** The flow runs as whoever creates it and needs to read every list and write to `Backups`. Use a shared admin account, add a second person as co-owner, and note that it stops if the owner's account is disabled.

## Build the flow

Power Automate, **Create**, **Scheduled cloud flow**. Name: `SHIC weekly backup`. Start: next Friday 18:00, repeat every 1 week, on Friday, time zone `(UTC+08:00) Kuala Lumpur, Singapore` (or your own).

Put steps 1 to 3 inside a **Scope** action named `Backup` (Control, Scope), so one failure notice covers all of them.

**1. Get items, nine times.** Add the SharePoint action **Get items** once for each list, and rename each action exactly as shown (right-click, Rename):

| Rename it | List name |
|---|---|
| `Get CEs` | `SHICCE_CEs` |
| `Get CE_MP` | `SHICCE_CE_MP` |
| `Get CE_Resources` | `SHICCE_CE_Resources` |
| `Get Monitoring` | `SHICCE_Monitoring` |
| `Get CE_Documents` | `SHICCE_CE_Documents` |
| `Get Masterlist` | `SHICCE_Masterlist` |
| `Get SowLib` | `SHICCE_SowLib` |
| `Get Companies` | `SHICCE_Companies` |
| `Get Drafts` | `SHICCE_Drafts` |

For each: Site Address = the SHIC site. Leave every other box empty. Open the action's **Settings** (the three dots), turn **Pagination** ON, and set the **Threshold** to `100000`. Without this a list is cut off at 100 rows and the backup looks fine but is incomplete.

Do not add the `Users` list. It holds password hashes.

**2. Compose.** Add **Compose**, rename it `Backup file`. In **Inputs**, paste this, then check each `body(...)` line turned into a green expression chip (if the editor shows them as plain text, retype each one with **Expression**, `fx`):

```
{
  "format": "shic-backup",
  "v": 1,
  "at": "@{utcNow()}",
  "by": "Power Automate flow",
  "lists": {
    "CEs": @{body('Get_CEs')?['value']},
    "CE_MP": @{body('Get_CE_MP')?['value']},
    "CE_Resources": @{body('Get_CE_Resources')?['value']},
    "Monitoring": @{body('Get_Monitoring')?['value']},
    "CE_Documents": @{body('Get_CE_Documents')?['value']},
    "Masterlist": @{body('Get_Masterlist')?['value']},
    "SowLib": @{body('Get_SowLib')?['value']},
    "Companies": @{body('Get_Companies')?['value']},
    "Drafts": @{body('Get_Drafts')?['value']}
  }
}
```

**3. Create file** (SharePoint). Site Address = the SHIC site. Folder Path = `/Backups`. File Name:

```
shic-backup-@{formatDateTime(utcNow(),'yyyy-MM-dd')}.json
```

File Content: Expression `string(outputs('Backup_file'))`.

## Record the date (after the Scope)

So the app knows a backup was made:

**4. Get items** (SharePoint), rename `Get last backup`. List `SHICCE_Companies`. **Filter Query**: `Title eq 'last_backup'`.

**5. Condition.** Left side: expression `length(body('Get_last_backup')?['value'])`, `is greater than`, `0`.

- **If yes:** **Update item** on `SHICCE_Companies`. Id = expression `first(body('Get_last_backup')?['value'])?['ID']`. Title = `last_backup`. In the `shicData` box (open "Show all" if you can't see it) paste:
  `{"at":"@{utcNow()}","by":"Power Automate flow","complete":true}`
- **If no:** **Create item** on `SHICCE_Companies` with Title `last_backup` and the same `shicData`.

Make step 4 run only if the Scope succeeded: it does by default.

## Tell someone when it fails

Add **Send an email (V2)** (Office 365 Outlook) after the Scope. Open its **three dots, Configure run after**, tick **has failed** and **has timed out**, untick **is successful**. To: the TSG head. Subject: `SHIC weekly backup FAILED`. Body: `The weekly backup did not finish. Check the flow's run history.` Also set the run-after on steps 4 and 5 so they do not record a date for a failed run (leave **is successful** ticked only).

## Test it

1. Press **Save**, then **Test**, **Manually**, **Run flow**. Wait for green ticks (a minute or two).
2. Open the `Backups` library. A file `shic-backup-DATE.json` should be there, and its size should be more than a few hundred KB.
3. In the app, Users tab, **Backup and restore**: the **Last backup** line should show today and "Power Automate flow". Reload the app first.
4. Download the file, then press **Check a backup file** and choose it. Expect "The file is whole" with CE and line counts that match what you know, and "Every CE in the file is still on SharePoint."
5. If a count is far too low (for example CEs 100 when you have 600), Pagination is off on that Get items.

## Looking after it

- **Keep a few files, not all.** Each week adds a file. Delete the ones older than about 90 days, by hand, or with a second flow (Get files, filter on Created, Delete file).
- **A copy outside SharePoint.** The library is on the same site as the data. Once a month, download the newest file and keep it somewhere else (see BACKUP-AND-RESTORE.md).
- **If it fails with a size or time-out error,** the lists have outgrown a single file. Tell TSG; the fix is one file per list and a way for the app to join them.
- **Not included:** attachment files and user accounts, as for the app's own backup.
