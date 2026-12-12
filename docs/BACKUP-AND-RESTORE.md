# Backup and restore

The CEs live in SharePoint lists. This is how to keep a copy outside SharePoint and how to get CEs back. Written for build 544.

## Make a backup

Users tab, scroll to **💾 Backup and restore**, press **Download a backup now**. Wait for the green "Backup saved" line. The file is named `shic-backup-DATE-NNNCEs.json`.

- It holds the CEs, their lines, Monitoring, attachments' list, Masterlist, scope library, settings, drafts and the audit log, read from SharePoint itself.
- It leaves out the **user accounts**, because they hold password hashes. SharePoint's own recycle bin and version history cover that list.
- It does **not** hold attachment files (drawings, TOR). Those stay in SharePoint; see "What this does not cover".
- The card shows when the last backup was made and turns red after 7 days.

**When:** every Friday, and before anything risky (archiving, a big import, a repair, a new build that changes saving). Keep the last four, in a place that is **not** this computer or this SharePoint site (another drive, or a different cloud folder). Name the file with the date; do not rename the inside.

**Automatic:** a weekly Power Automate flow can write this file to a SharePoint library for you; see AUTOMATIC-BACKUP-FLOW.md. The app checks and restores those files the same way. Keep a manual copy elsewhere as well.

## Check a backup file (safe)

Press **Check a backup file** and pick the file. It proves the file is whole (counts and a fingerprint of each list) and compares it with SharePoint now. It changes nothing. It reports:

- CEs in the file that SharePoint no longer has (these can be restored),
- CEs that have lost all their lines,
- CEs whose total or line count differs (usually because they were saved after the backup),
- how many match.

## Restore

If the check lists missing CEs, press **Restore N missing CE(s)** and confirm. Each one is saved back through the ordinary save, with its lines, approval, signatures and Monitoring row. Then press ↻ Refresh in CE Monitoring.

- It **only adds**. A CE that exists is never changed or replaced.
- A restored CE's Saved date becomes the day you restore it. Its CE number, total and lines are as in the file.
- Its **attachments** do not come back (see below). It gets a new internal id, so anything that points at the old id by number (Monitoring) is rebuilt for you.
- If a CE had been archived, its lines are in the archive file; restore that first (Archive old CEs).

Not done by the button: a CE that exists but has lost its lines, or whose lines are wrong. The check lists it. Ask TSG; the lines are in the file and can be put back one CE at a time.

## Practise it once (10 minutes, do this before you need it)

1. Make a dummy CE (see the SharePoint test checklist), save it, make a backup.
2. Delete the dummy CE from CE Monitoring.
3. Check the backup file: it must list the dummy CE as missing.
4. Restore. Open it: same total, same lines, Monitoring row back.
5. Delete the dummy CE again.

## What this does not cover

- **Attachments** (drawings, TOR files). SharePoint keeps them with the Monitoring row. Use SharePoint's **Recycle bin** (kept about 93 days) and, for a whole list, a site-level restore by your Microsoft 365 admin.
- **User accounts and permissions.** Same recycle bin; ask your Microsoft 365 admin about retention and a site backup.
- **The Masterlist, scope library and settings** are in the file but have no one-button restore. If one is damaged, send the file to TSG.
- **A backup is only as good as its last date.** Anything saved after it is not in it.

## Also switch on, outside this app

Ask your Microsoft 365 administrator to confirm: the SharePoint site's **version history** is on for the lists, the **recycle bin** retention has not been shortened, and the site is covered by whatever backup the company already has for Microsoft 365. This app cannot check that for you.
