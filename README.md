# Studio desk_. — All work (Part 1)

- **Repository:** https://github.com/jaykumar14921/Studio_desk_.
- **Live demo:** https://studiodesk-self.vercel.app/
- **Before:** ![The starting screen](docs/starting-screen.png)

---

## The 3 Questions (When someone opens **Studio desk_.** at 10 AM, they want to answer three questions in under 5 seconds:)

1. **What is already overdue, and who owns it?**
   Answered immediately by the **Overdue** queue tile and default active table.
2. **What is blocked, and who do I follow up with?**
   Answered by the **Blocked** queue tile and table.
3. **What is due today that still needs action?**
   Answered by the **Due today** queue tile and table.
---

## What Changed: Removed, Grouped, and Moved (and Why)

### Removed (cut from visual noise, without dropping data)
- **Three flat metadata columns (`ID`, `Brand`, `Type`)**: folded into a subtle second line under each task title so the table scans **Task → Priority → Status → Owner → Due** (5 columns instead of 9).
- **Done tasks from the default view**: hidden behind the **Hide Done** toggle (checked by default) so completed work never competes with open work. They remain reachable via the **All** tile (listed last) or by unchecking **Hide Done** / selecting `Done` in the status filter.
- **Full names/roles inline in every row**: rows show a coloured initials avatar + first name for quick scanning, while full names and roles stay available in hover tooltips and the Owner dropdown.
- **Table chrome in empty mode**: when there is no data at all (`Empty` state), the summary tiles and filter toolbar hide so the screen shows a single clean message instead of dead controls.
- **Wide multi-chip status bar & tall summary tile footers**: compacted during iteration (see commit `dee895e`) into a single multi-select **Status** dropdown and slim single-row queue tiles so desktop filters stay on one line and more tasks fit above the fold.
- **Desktop table header on mobile**: replaced with stacked responsive grid rows so nothing requires horizontal scrolling on phones.

### Grouped
- **5 queue tiles acting as tabs (`All`, `Overdue`, `Blocked`, `Due today`, `Coming up`)**: every task belongs to **exactly one** urgent queue in priority order (`Overdue → Blocked → Due today → Coming up`, with `Done` last in `All`), eliminating duplicates and showing counts at a glance.
- **Task identity cell**: `title` sits above `client · brand · type · id`, keeping related context together.
- **Time and category sub-headers**:
  - **Coming up** groups by due window (*Due today, waiting on client*, *Tomorrow*, day-by-day through day 6, *In a week or two*, *Further out*).
  - **All** groups by queue.
  - **By client** and **By status** segmented toggles let users re-group the full open dataset on demand.
- **Toolbar controls inside the queue card**: search, multi-select status dropdown, client/owner/priority filters, grouping switcher, **Hide Done**, and **Clear filter** live directly above the table they control.
- **Sidebar client links with open counts**: open task counts sit next to each client name; clicking toggles the client filter.
- **15-row pagination**: keeps table length calm and consistent even with 5× data (250 items).

### Moved
- **Urgent work to the top & auto-selected**: on load, the view automatically opens the first non-empty urgent queue (`Overdue`, then `Blocked`, then `Due today`, else `Coming up`), sorted by lateness and then priority, due date, and ID.
- **Relative due urgency into the right-aligned `Due` column**: overdue rows highlight a bold `N days late` figure in red instead of an italic date, with the calendar date beneath it.
- **Client-review tasks due today** moved from **Due today** into **Coming up → Due today, waiting on client**, with a note in the queue description explaining why.
- **Blocked items that are also overdue** moved into **Overdue**, with the **Blocked** queue description explicitly noting how many blocked tasks are listed there.
- **Theme toggle & demo state switcher (`Normal` / `Empty` / `5×`)** placed in the top-right page header for quick switching.
- **Mobile navigation** moved into a sticky top bar with a slide-in sidebar drawer (`aria-expanded`, `inert`, backdrop click, and `Escape` key support).

---

## How I use AI Tools

- I have used AI tools throughout the development process to support my work, but I have reviewed and verified the generated code before committing it.