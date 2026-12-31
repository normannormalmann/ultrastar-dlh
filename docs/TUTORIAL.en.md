🇩🇪 [Deutsch](TUTORIAL.md) | 🇬🇧 English | 🇪🇸 [Español](TUTORIAL.es.md)

# Tutorial: UltraStar - Dirty Little Helper

This tutorial takes you from installation to a well-kept karaoke library — step by step. No prior knowledge needed.

> The pictures show a demo library with made-up artists and titles. Your app looks exactly the same, just with your songs.

**Contents**
1. [Installing and first launch](#1-installing-and-first-launch)
2. [Basic settings](#2-basic-settings)
3. [Importing an existing collection](#3-importing-an-existing-collection)
4. [Searching for and downloading songs](#4-searching-for-and-downloading-songs)
5. [Bulk downloads with the queue](#5-bulk-downloads-with-the-queue)
6. [The library: filter, sort, find](#6-the-library-filter-sort-find)
7. [Filling in genres automatically](#7-filling-in-genres-automatically)
8. [Repairing videos](#8-repairing-videos)
9. [Creating songs yourself](#9-creating-songs-yourself)
10. [Fixing notes: the correction editor](#10-fixing-notes-the-correction-editor)
11. [Library check, USDB updates and trash](#11-library-check-usdb-updates-and-trash)
12. [Live vocals in Melody Mania](#12-live-vocals-in-melody-mania)
13. [Troubleshooting](#13-troubleshooting)

---

## 1. Installing and first launch

1. Download the latest `UltraStar-DLH-Setup-*.exe` from the [releases](https://github.com/normannormalmann/ultrastar-dlh/releases). For Linux there is an `UltraStar-DLH-*.AppImage` — make it executable and start it.
2. Run it. Windows SmartScreen shows a warning (the app is not signed): choose **"More info" → "Run anyway"**. The installation runs through without further questions and starts the app.
3. On the first launch, this happens by itself:
   - The app creates an anonymous **USDB account** and signs in.
   - If **yt-dlp**, **ffmpeg** or **Deno** (yt-dlp uses it to solve YouTube's JavaScript checks) are missing, the app downloads them itself. You do not have to do anything.
   - First of all the app asks **where your songs should go**. It suggests `Music\UltraStar`; **"Pick another folder…"** takes one of your own. There is no way past this question. The app's install folder is not accepted, because Windows replaces it on every update. If your songs were in there until now, the app offers to move them after the update.

On the left is the sidebar with every section; at its bottom sit the **status dots**: USDB sign-in, yt-dlp, ffmpeg, Deno and AI (the AI environment for [creating your own songs](#9-creating-songs-yourself)). Green means ready, yellow means "still checking". The AI dot stays red until you set up the AI environment — you do not need it for searching and downloading, and the red dot does not get in the way there.

> **Updates:** the app tells you itself when a new version is out: **Settings → App → "Check for updates"**, download, **"Restart and install"**. Because the installer is unsigned, SmartScreen asks once more on update as well. Doing it by hand still works: install a new version straight over the old one — settings, library and queue are kept.

> **Tour and what's new:** on the first launch the app offers a short tour, and after an update it shows what is new. You get both back in **Settings** under **App**: **"Take the tour again"** and **"Show what's new"**.

## 2. Basic settings

Open **Settings** (the cog in the sidebar):

![Settings](screenshots/en/settings.png)

- **Library:** the folders your songs live in (or should live in) — e.g. `D:\UltraStar\Songs`. New downloads go to the **download target**, see [Library across several drives](#library-across-several-drives). *These are the same folders you add as song folders in Melody Mania, or enter as SongDir in UltraStar Deluxe.*
- **Browser for YouTube cookies:** pick the browser you are **signed in** to YouTube with (e.g. Edge, Chrome or Firefox). YouTube often blocks anonymous downloads; with your browser cookies the app gets past that. Important while downloading: close the browser, otherwise its cookie database is locked.
- **Downloads:**
  - *Folder layout for new downloads* — how new songs are filed:
    - `Artist - Title` (flat): everything on one level — the default.
    - `Artist / Artist - Title`: one subfolder per artist.
    - `A / Artist - Title`: subfolders by first letter.
    The example line below shows the path live. UltraStar Deluxe copes with all variants (even mixed); songs you already have are never moved.
  - *Parallel downloads* (1–5): how many songs load at once. 2–3 is a good default.
  - *Video quality*: 720p max. saves space, 1080p max. is the default, "Best available" takes whatever YouTube offers.
- **Genre source:** see [chapter 7](#7-filling-in-genres-automatically).

**"Save"** below the genre source applies these settings — and the language as well (see below).

Further down are these sections:

- **Tools:** where yt-dlp, ffmpeg and Deno come from ("System" = already installed, "App-managed" = fetched by the app). If one is missing, **"Install the missing tools automatically"** gets it. **"Empty the cover cache"** deletes the cached preview images of the search.
- **AI environment (song creation):** status and setup, see [chapter 9](#9-creating-songs-yourself).
- **App:** the installed version and **"Check for updates"**.
- **Language:** German, English or Spanish. The interface switches right away; the choice is stored for good with "Save" further up. With no choice of your own the app follows your system language.

### Library across several drives

**Settings → Library** lists all your song folders, each with its path, status ("reachable" or "offline") and number of songs. Changes here apply immediately, without "Save".

- **Adding a folder:** choose **"Add folder…"**. The folders may be on different drives, but not inside one another, or songs would be counted twice. If a folder already holds songs the app does not know yet, bring them into the list with the [archive import](#3-importing-an-existing-collection).
- **Download target:** new and self-created songs go into exactly one folder. Change it with **"Set as download target"**.
- **Drive letter changed?** Choose **"Change path…"** on that folder and pick its new location. The entries stay with the folder, nothing is downloaded again. Do not remove and re-add the folder for this: under a new path the entries would not be recognised.
- **Drive not connected:** its songs stay in the library, greyed out as "Offline". They still count as present and are not downloaded again. After connecting it, click **"Refresh"** under **Downloaded**. While the download target is offline, the queue does not start.
- **"Remove":** only takes the folder off the list, your files stay untouched. Add the same folder again later and its songs reappear. The last folder cannot be removed.

**One-time migration in 1.9.0:** on the first start the app assigns every existing entry to its folder, even if the drive letter has changed since. With large collections this takes a moment, a progress bar shows where it is. Before its first change it saves the old list as `downloaded.json.before-1.9.0` next to `downloaded.json` (on Windows in `%LOCALAPPDATA%\ultrastar-cli\Cache`). Entries for which no folder is found are not deleted. If they live on a drive that is missing right now, add its folder and the app will assign them.

If several entries point at the same folder, **"Check validity & duplicates"** reports a duplicate entry. **"Forget entry"** removes only the surplus list entry, never files; **"Clean up all"** does the same for every affected folder at once, after asking; folders with different USDB numbers are left for you to decide.

## 3. Importing an existing collection

Already have songs on disk? Import them first — otherwise the app does not know what you own and would download songs twice.

1. Make sure your collection is listed under **Settings → Library** (chapter 2).
2. Open **Downloaded** in the sidebar → click **"Import archive"**.
3. The app scans every song folder (nested one level too, e.g. `ABBA\ABBA - Waterloo\`) and takes in every folder holding a song file (usually `song.txt`, but [any name](#song-files-with-any-name) works) — **without downloading anything**. On large collections (10,000+) this takes a few minutes; a progress bar shows where it is.
4. Read the result message: "N songs imported (N of them without a video — run the repair) · M already present". Songs **without a video** only appear in the list after a [repair](#8-repairing-videos), but they are already protected against double downloads.

**Worth knowing:**
- The import reads language, genre, year and the rest straight from the song.txt files — your filters work immediately.
- Clicking "Import archive" **again** never hurts: it finds new folders and fills in missing metadata on entries already imported.
- Deleted or changed folders outside the app? Click **"Refresh"** — the app re-checks what is on disk.

## 4. Searching for and downloading songs

1. Open **Search** (the magnifier). Enter artist and/or title, press `Enter` or "Search".
2. The table shows cover, artist, title, languages, rating (★) and views. Songs you already own carry a green **✓** — nothing to do for those.

![Search results](screenshots/en/search.png)

3. Unfold **Filters** (the slider icon) for more control:
   - **Language, genre, year** — filtered on the server across the *whole* database, not just the current page.
   - **Sort order** plus direction (e.g. "Rating descending" for the most popular first).
   - **Golden notes only / Songcheck only** — quality markers from the database.
   - **Library:** "Only missing" hides what you already have — perfect for browsing for something new.
   - Changing a filter searches again by itself (a small counter on the filter button shows the active ones).

![Search filters](screenshots/en/search-filters.png)

4. **Downloading:** the ⬇ button on the row fetches the song right away. The download bar appears at the bottom with progress. A complete song (lyrics + cover + video) usually takes under a minute, depending on the video.

The finished song then sits as a folder in your download folder — with `song.txt`, `cover.jpg` and `video.mp4` — and is immediately singable in UltraStar Deluxe (re-read the songs there if needed).

## 5. Bulk downloads with the queue

For anything beyond a handful of songs:

1. Collect them in the search:
   - **"＋ Queue"** on the row: a single song.
   - **"＋ Page to queue"**: every (visible) hit on the current page.
   - **"＋ All N pages"**: *every* page of the current search — e.g. all of "Language: German, Genre: Schlager". It respects every active filter.
   - **"Whole database to queue"**: literally everything (tens of thousands of songs — with a confirmation dialog).
   Songs you already own or already queued are skipped automatically; the counter next to "Queue" in the sidebar grows accordingly.
2. Open **Queue** → **"▶ Download N songs"**. The app works through the list at the parallelism you set.

![Queue with failed downloads](screenshots/en/queue.png)

3. You can **cancel** at any time (after the batch in flight) — the queue is saved, across app restarts and crashes alike. "▶" simply carries on later.
4. **Failed downloads** land in the collapsible area below (most common cause: YouTube bot protection → see [troubleshooting](#13-troubleshooting)). "↻ Retry" puts them back in the queue; there is also a `failed-downloads.xlsx` in the songs folder with all the details.

Below the downloads is the **Creations** section for songs you build yourself — more on that in [chapter 9](#9-creating-songs-yourself).

## 6. The library: filter, sort, find

**Downloaded** is your view of what you own:

![Library](screenshots/en/library.png)

- The **text filter** searches artist and title.
- **Language/genre dropdowns** only offer values that fit the rest of your selection — with hit counts. Songs in several languages ("Japanese, German") appear under each.
- **Year from/to** narrows down periods ("just the 80s": 1980–1989).
- **Sorting:** newest first, artist A–Z, title A–Z, year ascending.
- The list loads more as you scroll ("showing X of Y").
- **"Edit"** on each row opens the song in the [correction editor](#10-fixing-notes-the-correction-editor), **"Folder"** opens it in Explorer.
- **"Refresh"** reconciles the list with what is actually on disk (e.g. after deleting something by hand).
- **USDB quality data:** the **USDB** column shows the USDB rating (★ 4.5; the views are in the tooltip), a check badge for songs with a **songcheck** (checked by the USDB team) and a sparkle icon for **golden notes**. You can also sort by **Best rating** and **Most views**, and filter with **★ 3 / 4 / 4.5 and up**, **Songcheck only** and **Golden notes only**. Songs without data stay visible as long as none of these filters is on.
- **"Refresh USDB quality data"** fetches these values for the whole library: the app pages through the USDB lists (100 songs per request, at most one request per second — a few minutes for a large library) instead of asking for every song. You need to be logged in to USDB; downloads cannot be started meanwhile. You can cancel at any time: what was read up to then stays saved, and no song is wrongly marked as "not checked". New downloads bring rating, views and golden notes along from the search.

## 7. Filling in genres automatically

Many USDB songs arrive with no genre — which leaves your filters just as empty. The app can fill in missing genres (and years) from online music databases:

1. Pick a **Settings → Genre source** and save:
   - **Deezer** (recommended): no sign-up, a good hit rate, roughly 1–2 hours for 10,000 songs.
   - **Last.fm**: the best genre variety, needs a free [API key](https://www.last.fm/api/account/create) (the field appears once you pick it).
   - **MusicBrainz**: an open database that finds partly different songs — but is limited to one request per second (and is slow accordingly).
2. **Downloaded → "Fill in genres"**. Progress: "Looking up genres… (x/y · z found)".
3. You can **cancel at any time** — the state is saved, and the next run skips songs already enriched. Downloading alongside the run is no problem.
4. Genres that are found get normalised (a consistent "Hip-Hop" instead of "rap/hip hop" and so on), written into the library **and** as `#GENRE:` into the respective song.txt — so they are visible in UltraStar Deluxe too.

**Tip for maximum coverage:** first a full Deezer run, then switch the source to MusicBrainz and run again — the second run only tries the songs left over and often finds more. Whatever is still missing usually simply does not exist in those databases (remixes, niche titles) — you can add those by hand in the song.txt if you care to.

## 8. Repairing videos

When videos are missing or broken (aborted downloads, deleted files, imported collections without video):

1. **Repair** in the sidebar → **"Start scan"**.
2. The app searches all reachable library folders for songs with a missing or suspiciously small `video.mp4` and re-downloads **the videos only** — lyrics and covers are left alone. Songs without a tracking entry are reconstructed along the way.
3. The closing report shows repaired / reconstructed / beyond repair. Songs beyond repair are grouped by cause, each with a hint on what helps. Freshly repaired songs then appear in the library.

![Repair report](screenshots/en/repair.png)

The same applies here: if the USDB comments hold a VIDEOGAP correction for the video, the app carries it into the song.txt automatically.

## 9. Creating songs yourself

A song is missing from USDB? The app builds it for you — from a recording and the lyrics. An AI separates the vocals, recognises the sung words, places them at the right moments and determines the pitches. The result is an ordinary song folder with `song.txt`, audio and cover.

**Once: set up the AI environment**
1. **Settings → AI environment (song creation) → "Set up the AI environment (~8 GB)"**. The app downloads Python, Torch and the models itself and checks whether a graphics card can be used. Depending on your connection this takes a while — progress is shown next to it. If the **Microsoft Visual C++ runtime** is missing on Windows, the app downloads it from Microsoft and installs it; Windows asks for administrator rights once.
2. The **"AI"** dot at the bottom left of the sidebar turns green once everything is in place. It also works without a graphics card, just much more slowly.

**A song in five steps** — **Create** in the sidebar:

1. **Song:** artist, title and language (required), plus genre, year and BPM if you like. Leave BPM empty if you don't know it — the pipeline works out the tempo itself.

   ![Step 1: song](screenshots/en/create-song.png)

2. **Source:** "Search YouTube" shows five hits with their duration. "Choose" takes one of them. Alternatively paste a YouTube link and click "Apply", or pick a **local audio file**.

   ![Step 2: source](screenshots/en/create-source.png)

3. **Lyrics:** "Look on LRCLIB" fetches the lyrics with timestamps if they exist — that noticeably improves the timing. Otherwise paste the lyrics by hand: one line per sung phrase, blank lines separate blocks. The app asks when something is unclear (e.g. "2x" at the end of a line or a bare chorus reference).

   ![Step 3: lyrics](screenshots/en/create-lyrics.png)

4. **Image:** album cover, YouTube image, your own file — or deliberately "No image".

   ![Step 4: image](screenshots/en/create-cover.png)

5. **Review:** check the summary, **"Add to queue"**. If a song of the same name is already in the library, the app says so; the new folder then goes next to it and the old one stays untouched.

   ![Step 5: review](screenshots/en/create-review.png)

Creations start in the **Queue**, section **"Creations"**: **"▶ Create N songs"**. Only one song runs at a time, with progress per stage (separate, recognise, align, pitch …). "Cancel the running song" stops only the current one; the queue carries on with the next. Once a song is finished, the arrow on the row opens the details: cover, **"Edit"** in the correction editor and **"Open folder"**.

![Creations in the queue](screenshots/en/queue-creations.png)

> **To be honest:** an AI creation is a good first draft, not finished USDB quality. If the app says *"The sync is uncertain"*, the detection was inconclusive in several places — then it is worth a look in the [correction editor](#10-fixing-notes-the-correction-editor).

## 10. Fixing notes: the correction editor

The editor straightens out the timing, pitches and syllables of a song — whether you created it or downloaded it. To open it: **"Edit"** on a row in **Downloaded**, or in the details of a finished creation.

![Correction editor](screenshots/en/editor.png)

**What you see:** the toolbar at the top (undo, play, play line, play note tones, sing in, zoom, GAP), the notes as bars in the middle — time from left to right, pitch from bottom to top, syllables underneath. Dashed lines are line breaks, the green line is the playback position. On the right are the values of the selected note (syllable, beat, length, pitch, type, time) and its whole lyric line with the selected syllable highlighted.

**How to fix typical mistakes:**
- **Everything from some point on is early or late:** select the note, **Ctrl + Shift + ← / →** moves it and everything after it. With the mouse: drag the note while holding **Shift**.
- **The whole song is off:** adjust the **GAP** at the top (in milliseconds). It moves all notes at once.
- **A pitch is wrong:** **↑ / ↓** (with Shift by an octave). With **"Play note tones"** (note icon or **T**) you hear the note pitches on top of the original during playback — a wrong one stands out immediately. Or [sing the line in](#singing-in).
- **Wrong syllable:** press **E**, type, **Enter**.
- **Note too long or too short:** **Ctrl + ← / →**, or drag its right edge with the mouse.
- **Two syllables on one note / one syllable on two notes:** **S** splits, **M** merges with the next one.

To check: **P** plays the line of the selected note, **Space** plays from the playback position (a click on empty space sets it). Notes outlined in red overlap the one before — usually a slip. All shortcuts are listed in the editor under **"Keyboard shortcuts"**.

**Save** with the button or **Ctrl + S**. On the first save the editor puts the original version into the song folder as `song.txt.bak`; later saves do not overwrite it. To go back to the original, just rename it back.

**File changed elsewhere in the meantime?** If another program (or filling in genres) changed the `song.txt` while the editor was open, the editor does not simply save over it. Instead a bar offers three ways out:

![Conflict on save](screenshots/en/editor-conflict.png)

- **"Reload from disk"** takes the newer version from disk. Your unsaved changes in the editor are lost.
- **"Overwrite anyway"** writes your version over the newer file. The other program's changes are lost.
- **"Keep editing"** closes the bar without doing anything — e.g. to look first at what changed.

**Uncertain spots (created songs only):** where the detection had doubts, an orange band lies behind the notes — strong where the timing was only estimated, faint where the measurement was weak. A button at the top shows how many spots are left. **U** jumps to the next one, **K** marks it as checked. Checked spots are gone for good. These markers only exist for songs created with version 1.5 or newer.

![Uncertain spot](screenshots/en/editor-uncertain.png)

<a id="singing-in"></a>**Singing in:** select a note, press **I** (or the microphone icon) and sing along with the line. After a short lead-in the editor plays the line and listens through the microphone. Afterwards it shows the line you sang (green) and the suggested pitches as dashed outlines. **Enter** applies them in one step, **Esc** discards them, "Again" starts over.

![Singing in](screenshots/en/editor-singin.png)

Good to know:
- If you sing in a different register than the original (e.g. an octave lower), the editor compensates — the melody counts, not the octave.
- **Delay:** microphone, speakers and your own reaction make your singing arrive a little later than the notes are placed. The editor measures this offset from your take itself and compensates for it. When it finds one, the bar says so, e.g. "You were 120 ms behind the music — compensated."
- Only notes you sang clearly are changed; the rest stays as it is.
- Use **headphones**, otherwise the microphone hears the original too.

**Duets:** songs with two voices (`P1`/`P2`) get tabs with the singers' names above the notes; **Tab** switches voice. The other voice is shown faintly in the background.

**Good to know:** files in `RELATIVE` format are written back in the same format. Older files encoded as Windows-1252 are converted to UTF-8 on save.

### Finding your way and listening in the editor

On the left, the **keyboard** shows the pitches. The **timeline** above it shows beats and the position in seconds. The legend explains normal, golden, rap and freestyle notes as well as overlaps and uncertain passages. A selected note keeps its type colour and gets a frame.

**Speed** plays back at 100 %, 75 % or 50 %; the pitch stays the same. Singing in works at 100 %. Slower playback is especially useful for checking syllable starts and note lengths.

Songs you create from now on also contain `originalPitch.json` and `vocals.wav`. **Original vocals (turquoise line)** shows the measured pitch curve as a thin turquoise line behind the notes. **Vocals only** switches to the separated vocal track; you can then keep playing from the same position. Both appear only when the matching files exist.

New creations use a fine time grid. That is why the BPM value in the file can be much higher than the musical tempo; the playback speed stays correct. Creation moves a note start by 20 ms at most. Larger timing conflicts or words without a valid duration are reported as errors and have to be fixed in the alignment.

Without a measured pitch, a passage is saved as **freestyle** and marked for review. It is not scored when playing and creates no artificial comparison tone. The editor tells a missing pitch apart from timing that is uncertain as well. Once pitch and timing are corrected, you can set the note type to "Normal" and tick the passage off. New AI creations use the standard pitch reference C4 = 0; existing songs are not transposed automatically.

For older or downloaded songs, **Analyse original vocals** adds the data from the existing audio file. Only the voice and the pitch are computed. Your notes, lyrics, backups and unsaved corrections stay as they are. You can cancel the analysis; the last finished analysis is then kept. Matching results are reused and computed again when the audio changes or the analysis version is new. Under **Pitch reference**, "Standard" applies to typical USDB songs and "Older AI creation" to earlier AI creations of this app. With instrumental versions or several voices singing at once, the measurement can be unreliable.

After the app update, **update the AI environment in Settings**. This also replaces the old model dependencies. The new GPU installation uses Torch with CUDA 13.2 and needs a matching NVIDIA driver; CTranslate2 also gets its CUDA 12 libraries. Without a usable GPU, CPU processing stays available.

### Preview in search

In search, **Listen** opens an audio preview of the matched YouTube video. The preview is streamed and does not create a song folder. It needs a working yt-dlp and a reachable video; YouTube may block individual previews.

## 11. Library check, USDB updates and trash

### Library check

The library check has its own tab in the sidebar. Under **Library check → Check validity & duplicates**, the app also searches nested artist and letter folders. It checks the song file, required fields, note values, overlaps per voice, the closing `E` and referenced media. Audio-only songs show up in the library too. The check catches common import errors; it does not replace a full test in UltraStar Deluxe.

The findings are grouped by kind, errors first; each group starts folded and shows its count in the header. A missing background image is only reported when the song has no video, since the games show the video instead. Under **Overlapping notes**, **Fix simple overlaps** asks once and then shortens every note that runs into a later-starting next note. The song is written again like an editor save; the previous version is kept as a backup (`.bak`) next to the song file. **Check for USDB updates** then sees the song as changed locally. Notes that start at the same time or earlier stay: open them, invalid notes and unreadable files with **Open in editor**. When the audio file is missing, **Download again** puts the songs back in the queue; the download goes into a new folder and the old one stays unchanged. Folders that are not in the library list have no known USDB id; download those songs again from Search. For missing media, **Open folder** helps too.

On USDB, the note timing is set against an MP3 without the video's intro. `#VIDEOGAP` says by how many seconds the video is shifted against it. The app plays sound and picture from the same video file, so on download it folds this offset straight into the timing (`#GAP`, `#START`, `#END`, `#PREVIEWSTART`) and notes it as `#DLHVIDEOGAP`. That way you can still tell what was changed, and the change can be taken back. Older downloads do not have the offset folded in yet: the check lists them under **Video offset not folded in**. **Fix offset** repairs one song, **Fix all** the whole group after asking once. The previous song file goes to the app's [trash](#trash), from where you can restore it; restoring moves the corrected version into the trash in turn, so it is not lost. If the video starts later than the singing, this would push `#GAP` below 0; such songs are listed under **Video offset cannot be folded in** and need adjusting by hand in the editor. The video-offset check applies to every song whose audio and video are the same file.

Possible duplicates are grouped by artist and title. Different versions or duets can share the same name. The check opens the folders when you need them and never deletes anything automatically.

### Song files with any name

The song file does not have to be called `song.txt`: the app also finds it under a name such as `Artist - Title.txt`. If the folder holds a `song.txt`, that one wins. The app never renames the file; new downloads are still named `song.txt`.

If a folder holds several valid song files and none of them is `song.txt`, the library check reports **Several song files in the folder**. The app cannot tell which one counts and skips the folder until you resolve it: rename the right one to `song.txt` or remove the others.

### USDB updates

Songs on USDB get improved over time. Below the check tools on the **Library check** tab, the **USDB updates** panel compares your songs with the current version: **Check for USDB updates** takes every song with a USDB id, or only those matching the search field. The check keeps running in the background when you leave the tab.

- **Duration:** the app sends about one request per second to USDB; for 29,000 songs that is roughly 8 hours. If USDB asks for fewer requests, it slows down by itself.
- **Interrupting:** **Cancel** stops after the current request, **Resume** continues from there. After restarting the app, start the check again with the same button, the same search text and the same tick; it picks up at the saved position.
- **Already checked:** songs checked within the last 30 days are left out. Tick **Also recently checked songs** to include them.
- **Login expired:** the check stops. The **USDB** dot in the sidebar shows the state; restart the app so it signs in again, then carry on.
- **No connection:** if five requests in a row fail (no internet, USDB unreachable), the check stops and says so. Earlier results of the affected songs stay; **Resume** checks them again.
- **Not at the same time:** separating tracks, downloads (including "load the entire database") and the video repair do not run alongside the check or applying an update. That keeps it at one USDB request per second, and no repair downloads into a folder an update is rebuilding. The app tells you what it is waiting for.

**The result.** One line sums it up, for example "13 songs checked · 8 up to date · 5 with changes on USDB". If nothing changed, it says "All up to date". Below, the songs are sorted by what you need to do. Each song says in one sentence what USDB changed, such as "USDB changed the release year from 1974 to 1975." or "USDB moved the vocals 0.25 s earlier." As long as you press nothing, your song stays as it is.

| Group | What is in it | Buttons |
| :--- | :--- | :--- |
| **Ready to apply** | Small corrections that overwrite nothing of yours: added or corrected details such as year or genre, a fixed mistake in the file. | **Apply**, **Leave it**; for the whole group **Apply all** |
| **Please have a quick look** | Bigger changes: different timing, corrected lyrics, changed notes, or a detail where the app can't be sure you didn't change it yourself. A second line says when applying it is worth it, such as "Only needed if the song is out of sync for you." | **Apply**, **Leave it** |
| **You changed the song yourself** | You changed notes or timing, for example in the editor, or the same detail differently from USDB. The sentence names both sides, such as "You changed 1 note. USDB moved the vocals 0.25 s earlier." or "Release year: yours 2001, on USDB 2010." | **Use USDB's version** (asks first: your changes go to the trash), **Keep mine** |
| **Could not be checked** (folded) | Songs USDB doesn't deliver or whose folder can't be reached right now, each with the reason. | – |
| **Recently applied** (folded) | What was applied, with **Undo**. | **Undo**, **Undo all** |

If USDB only changes how the notes sit on the time grid, the song sounds the same. The app then just remembers the new USDB version, leaves your file alone and counts the song as up to date.

**Applying automatically** (off by default) lives in the **Settings** under **Library**: "Apply safe updates automatically". When it is on, the check applies the songs in **Ready to apply** right away, and the group shows "Applied automatically" instead of **Apply all**. When it is off, including on the first run, the check changes no file.

The app never overwrites your own changes by itself. If you changed notes or timing, the song goes to **You changed the song yourself** and is never applied automatically. A detail you changed (genre, year, title …) stays as long as USDB has not changed that very detail; if both sides changed it differently, the song waits for your decision. A song that is open in the editor is not touched either. This protection needs the stored USDB base version. Older downloads without one are compared with USDB directly, and the app can't reliably tell your own changes there. If USDB replaces an existing detail with a different one there (another genre, say), the song goes to **Please have a quick look**. For such songs, only details missing from your file that USDB adds and fixed mistakes are applied by themselves.

**Deciding.** **Apply** replaces the notes and the details USDB has; your extra lines and details only you changed stay. The old song file goes to the app's trash. **Leave it** and **Keep mine** change nothing in the files. The song is not offered again until USDB changes it. If USDB changes it again, it is checked again, and your changes are protected as described above. **Details** on a song shows the exact differences, the stored USDB base version, your version and the proposal.

**Also reload video and sound.** Applying always replaces only the text, even when the timing changed. The text is matched to the video already in the folder (its folded-in offset stays). If an update moves the singing against the audio, the song's **Details** also show the tick **Also reload video and sound**. Only with this tick does the app download the video linked on USDB again when you **Apply** that song; **Apply all** always applies the text only. The app then checks that the new video is long enough; otherwise everything stays as it was. When video and sound are reloaded, the old media and separated vocal and instrumental tracks move to the trash; create the tracks again with [Separating tracks](#separating-tracks) if needed. If another song file in the same folder (a duet, say) uses the same media, the app reloads nothing and says so at the song; apply the text only, or split the folder first.

**Undo.** **Recently applied** lists what was applied. **Undo** restores the old song file and replaced media for one song, **Undo all** for all of them. This only works if the song has not changed since and the old files are still in the trash.

### Trash

The app does not delete replaced files; it moves them to its trash, in the `.dlh-papierkorb` subfolder of each library folder. You find everything under **Trash** in the sidebar, with song, files, size, date, reason and library folder. The files take up space until you delete them permanently.

- **Restore** brings one operation back, **Restore selection** several. If a file with that name already sits in the old place, nothing is overwritten and the entry stays in the trash. Exceptions: restoring an entry from a USDB update that has not been undone yet undoes that update, just like **Undo** under **USDB updates** (all files of the update come back, and the song is offered as an update again). Restoring entries from folding in the video offset swaps places, and the current song file moves to the trash.
- **Delete permanently** removes the selected entries, **Empty trash** all of them. The app asks first and states number and size. Afterwards the affected updates can no longer be undone.
- Library folders that cannot be reached (unplugged drive) are not shown and stay untouched.

## 12. Live vocals in Melody Mania

While you sing in Melody Mania, you can turn the original vocals down, up or off live: with the keyboard or with a MIDI controller. The song needs separated tracks for this, and two small mods have to be enabled in the game. The app takes care of both.

### Separating tracks

**Separate tracks** (library tools under **Downloaded**) creates a vocals and an instrumental track as OGG for every song and links them in the song.txt as `#VOCALS` and `#INSTRUMENTAL`. **Check scope** first shows how many songs are open and roughly how much space the tracks need (about 25 MB per song). The separation runs at the highest quality and takes its time, much longer without a graphics card. It needs the AI environment to be set up, works one song at a time and temporarily uses about 150 MB on the system drive while it runs. You can cancel at any time; the next run picks up where it stopped. Songs that already have tracks are left alone, and failed songs are listed with the reason at the end. Applying a [USDB update](#usdb-updates) keeps the tracks linked as long as video and sound are not downloaded again.

### Installing the mods and using the keys

Under **Settings → Melody Mania**, **Install vocals keys** installs two small mods into Melody Mania: “Vocals per Taste” and “Vocals per MIDI”. If the game is closed, they are enabled right away; if it is running, enable both in the game under Options → Mods. During a song with separated tracks, **F5** lowers the original vocals, **F6** raises them, and **F9** fades them out and back in: sing freely or sing along. Holding a key adjusts smoothly. Melody Mania only uses the separated tracks while the vocals volume is below 100 %, so the mod sets it to 99 % when a song starts.

### With a MIDI controller (Windows)

A fader sets the vocals smoothly: all the way down is off, all the way up is 99 %. A button fades them out and back in like F9. Fader, button and keys can be mixed; whatever moved last wins.

For the **Korg nanoKONTROL Studio** everything is already set up: fader 1 sets the vocals, and the **M** button above it fades them out and in. All settings are under “Vocals per Taste”; “Vocals per MIDI” has none of its own, it only passes the controller's signals on.

To set up the controller:
1. Plug the controller in before you start the song. It must not be in use by another program at the same time, such as a DAW or the manufacturer's software.
2. In the game, under **Options → Mods → Vocals per Taste**, turn on **Empfangene MIDI-Regler anzeigen** (show received MIDI controllers). The mod's settings are in German.
3. Start a song and move the fader you want to use. The game then shows, for example, “MIDI-Regler 2: 64”, i.e. number 2. Do the same with the button.
4. Enter the numbers under **Fader für Vocals (CC-Nummer)** (fader CC number) and **Knopf Ein/Aus (CC-Nummer, -1 = keiner)** (button CC number, -1 = none), then turn the display off again.

To use the keys only, turn off **MIDI-Regler nutzen** (use MIDI controller).

## 13. Troubleshooting

**"YouTube bot protection blocked the download" / many failures in a row**
YouTube is blocking anonymous downloads. The fix: in the settings, pick the browser you are **signed in** to YouTube with, **close** that browser, then try again ("↻ Retry" on the failed ones). For stubborn cases: put a `cookies.txt` (browser extension "Get cookies.txt") into the songs folder.

**The yt-dlp/ffmpeg/Deno status dot stays red**
Settings → Tools → "Install the missing tools automatically". If that fails too (corporate proxy or similar): install [yt-dlp](https://github.com/yt-dlp/yt-dlp#installation), [ffmpeg](https://www.gyan.dev/ffmpeg/builds/) and [Deno](https://docs.deno.com/runtime/getting_started/installation/) (2.3 or newer, on Windows `winget install DenoLand.Deno`) by hand, add them to your PATH, restart the app.

**The AI status dot is red or yellow**
Red means: not set up, or broken. Not set up is normal as long as you do not want to create songs yourself ([chapter 9](#9-creating-songs-yourself)). If the setup failed at some step, Settings → AI environment shows the last error; "Try again" or "Reinstall" sets it up afresh. Yellow means: outdated — after an app update the environment needs an update too: Settings → AI environment → "Update now". Below the error you find **"What you can do"** when the app recognizes the cause (no network, full disk, missing Visual C++ runtime, locked file). If you are stuck: **Settings → App → "Report a bug"** opens a prefilled form on GitHub.

**Song downloaded, but the video runs out of sync with the lyrics**
Delete the song folder, click "Refresh" in the library, download the song again — the app carries VIDEOGAP corrections over from the USDB comments automatically. If the offset is in the lyrics themselves, the **GAP** in the [correction editor](#10-fixing-notes-the-correction-editor) helps.

**The library still shows deleted songs / new folders are missing**
"Refresh" in the library (reconciles with the disk) or "Import archive" (picks up new folders).

**The import says "X without a video"**
Normal for collections with missing videos. Those songs are tracked (no double download) but only appear in the list after a [repair](#8-repairing-videos).

**Singing in: "No microphone available"**
Check that a microphone is connected and that Windows allows access: Windows Settings → Privacy → Microphone.

**The app asks for a Last.fm key**
Only the Last.fm source needs one — free at [last.fm/api/account/create](https://www.last.fm/api/account/create), or simply stay with Deezer.

**Melody Mania: the fader or button does nothing**
Does the song have separated tracks? Without them, the game says so once when the song starts. Otherwise: plug the controller in before the song starts, close other programs that use it, and check the CC numbers with **Empfangene MIDI-Regler anzeigen** (see [chapter 12](#12-live-vocals-in-melody-mania)). Under **Settings → Melody Mania**, the app shows whether both mods are installed and enabled.

---

Questions, bugs, wishes? → [GitHub Issues](https://github.com/normannormalmann/ultrastar-dlh/issues)
