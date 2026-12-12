# SharePoint test checklist

Run this on the live site after any build that touches saving, loading, approval, sync or CE Monitoring. The automated checks use stand-ins for SharePoint, so only this catches a problem between the app and the real lists. About 25 minutes with two people.

**Use a dummy CE** whose number and job title say TEST (for example `SY3-CE-2026-9001`, "TEST do not use"). Delete it at the end (step 13). Open DevTools (F12), Console, before you start, and note any red errors at each step.

You need: one estimator (A), a second person or second computer (B) who is a signatory on the CE, and an admin.

| # | Do this | Expected result |
|---|---|---|
| 1 | **A:** build the dummy CE: 3 manpower rows, 3 tools, 3 materials, 2 PPE, a scope task. Note the total on Summary. Press **Save**. | Toast says saved to SharePoint, not "THIS BROWSER only". No red console errors. |
| 2 | **A:** reload the app. In CE Monitoring press **View**, then close and press **Load**. | View, Load and the Monitoring Total column all show the same total as step 1. |
| 3 | **A:** change one line and **Save**. Repeat twice, quickly. | Total changes once, as expected. Nothing says a line "did not reach SharePoint". |
| 4 | **Admin:** Users, Recalculate Saved CE Totals, **Scan for duplicate lines**, type the dummy number in the search box. | 0 surplus lines, 0 missing lines. |
| 5 | **B:** open the same CE from CE Monitoring. | Same total and the same lines as A sees. |
| 6 | **A:** press **Save**, and close the tab within a second or two. Reopen the app and the CE. | The CE opens complete, either as before the save or with the edit. No "only part of its last save" warning. If the edit was kept, the connection pill shows it pending, then clears. |
| 7 | **A:** Summary, link B to a signatory line, **Submit for approval**. | Routed. B gets a red count on My Work. B's **View** shows the same total as A, with no red or amber banner. |
| 8 | **B:** **Approve & Sign**. Then repeat with a second dummy CE and use **Return** with a comment. | Signature stamped with name, date and time. Return shows the comment to A under Remarks. Neither says "This CE changed while you were signing it". |
| 9 | **A:** on the routed CE press **Withdraw**. | Withdrawn, signatures cleared, the total unchanged. |
| 10 | From CE Monitoring on a saved CE: **Clone**, then **Revise** (with a reason). | Clone: new CE number, not routed, no signatures, the original untouched. Revise: next -R number, reason recorded in Remarks. |
| 11 | **Someone else's CE:** as a plain Estimator, open a CE you did not save. Then as a Requestor. | View, Load, print and Clone work. Status, Remarks, Assign, Edit, Review and Revise are refused. A Requestor changes only their own requests. |
| 11b | **Offline:** switch the computer offline, change and Save. Go back online. | "Saved to THIS BROWSER only". Online again, the pending count clears and the CE reaches SharePoint. |
| 11c | **Print and export:** on the CE press **Preview**, then **Export CE Template**. | The printed and exported totals equal the CE's total. |
| 12 | **Backup drill (admin):** before deleting, Users, **Download a backup now**. Delete the dummy CE. **Check a backup file** with that file. | Check lists the dummy CE as missing and nothing else. **Restore** brings it back with the same total, lines and Monitoring row. See docs/BACKUP-AND-RESTORE.md. |
| 13 | **Admin:** delete the dummy CEs (and their attachments) from CE Monitoring. | They are gone from the list and from SharePoint. |

## If a step fails

- Do not save or sign the CE again. Note the CE number, the step, and copy the console text.
- For step 4, a non-zero result means lines were duplicated or lost: send a screenshot of the scan.
- For step 6, a warning that the save was interrupted means the order of writing the CE has broken: stop and report it.

## Record

Write the build number, date, who ran it, and which steps passed.
