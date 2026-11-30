# Disaster Rewind: daily video runbook

This is the instruction sheet the daily scheduled task follows (7 days a week). One run = one finished, fact-checked video added to the Buffer queue for @disaster.rewind. Also read `PLAYBOOK.md` (hooks, completion, search keywords, safe zone, first comment) and apply it to every video.

## 0. Setup (every run, fresh machine)
```
git clone --depth 1 https://github.com/dionte-obertein/disaster-rewind ~/disaster-rewind   # if not already there
cd ~/disaster-rewind && bash pipeline/setup.sh
```

## 1. Pick the disaster
- TARGET DATE: the date the video will POST. The account stays 7 days ahead: a normal daily run makes the video for (today + 7 days, US Central time). A catch-up run is told its target date explicitly.
- Gap fill: in a normal daily run, first call list_posts for the channel (status scheduled). If any date between tomorrow and today+6 has no scheduled post, make that date's video too (max 2 videos per run; earliest gap first).
- Find disasters that happened ON THE TARGET DATE'S month + day in any year.
- Search (web search: "disasters on <Month Day> in history", "on this day <Month Day> disaster", Wikipedia "<Month Day>" page Events section).
- Check `history.json`: never repeat an event already listed.
- Prefer: a strange or ironic cause, a clear villain or mistake, a big number, a "this is why X exists today" ending. American/European stories with a striking visual (fire, explosion, flood, collapse, sinking) do best.
- Skip: events under ~25 years old, terrorism and mass shootings, anything where the victims' families are still in the news. Keep it respectful: no jokes about victims.
- If nothing good happened on that exact date, use the nearest date within 3 days and say "This week in <year>" instead of the exact date.

## 2. Fact-check (required, do not skip)
- Every number, date, time and claim that appears in the voiceover, captions or post caption needs at least 2 independent reputable sources (Britannica, Wikipedia + its cited sources, Smithsonian, History.com, government/fire-service sites, major newspapers, university sites).
- When sources disagree (e.g. death toll), use the most widely cited figure, or soften the wording ("over 400", "about 1,000").
- If a cause is disputed, say so softly ("witnesses said", "it's believed").
- Record every claim and its sources in `fact_check` in spec.json. If a key claim can't be confirmed by 2 sources, cut it.

## 3. Write `stories/<TARGET-DATE YYYY-MM-DD>-<short-name>/spec.json`
Copy the shape of `stories/2026-11-28-cocoanut-grove/spec.json`. For the `world`/`hero`/`effects` part of other disaster types, see `examples/` (ship.json, explode.json, flood.json, tank.json). Rules:
- 7 scenes, fixed order: hook, rewind, setup, detail, buildup, impact, toll.
- Each line: `say` (what the narrator, Hank, reads, numbers written as words, e.g. "four hundred ninety-two") and optional `cap` (on-screen caption, ALL CAPS, `*word*` = amber highlight, ` / ` splits into 2 rows).
- Keep it tight: total spoken words about 75 to 95. Each line under 12 words. Video ends up 32 to 40 seconds.
- hook: the most shocking number or outcome, 2 short lines. rewind: one question ("How does X kill Y?"). setup: where/when (`title` + top-level `date_label`). detail: the weird or damning detail. buildup: `big` = a time, temperature, count etc. (`{"text":"10:15 PM","top":"SATURDAY NIGHT"}` or `{"from":2,"to":40,"suffix":"°F"}`). impact: what happened. toll: `number` + `label` + optional `sub`, then 1 to 2 lines ending with the legacy ("It's why...").
- Visuals:
  - `world.time`: day | dusk | night | storm. `world.ground`: cobble | dirt | grass | snow | sand | asphalt (modern streets). `world.water`: none | back | all (all = open sea, use for ships).
  - `hero.type`: building (`w`,`d`,`h`,`color`,`sign`, `style`: brick | stone | plaster | wood, matching the real building), tank (`r`,`h`,`color`), ship (`l`,`b`,`decks`,`funnels`,`color`,`funnel_color`).
  - `effects`: list of `{type, at, ...}` in story-seconds. Types: fire (`spread` secs, `origin` center|left|right, `size`), explosion (`size`), collapse, flood (`liquid` water|mud|molasses|lava, `source` hero|far, `height`, `speed`), sink (`duration`, `upend`). Combine, e.g. explosion at 0 then fire at 0.3.
  - `hook_s0`: story-second shown at the start of the hook (fire: ~4 so it's already raging; explosion/collapse/flood: -0.6 so it hits at 0.6s; sink: ~4). `impact_s0` (default -0.8) and `impact_speed` (1 to 1.6).
  - Look: the town is detailed automatically (real brick/stone/plaster/wood fronts, lit windows at night, cornices, chimneys, sidewalks, street lamps, moon and stars, embers, glow). The era of the street (old lamps and hats vs modern) follows `crowd.era`; set top-level `era` if there is no crowd. Pick `world.time` to match the real event (night fires look best at night; don't fake night for a daytime event).
  - `crowd` (people, REQUIRED from 2026-12-07 on unless the disaster had nobody around, like a ghost ship): stylized faceless clay figures. `{"count": 20-50, "mode": "flee" | "watch" | "sick" | "gather", "era": "old" | "modern", "react_at": story-second (optional, defaults to the first effect)}`.
    - `flee`: normal street life, then they run (and for burning or collapsing buildings, people escape out of the front during the disaster). Fires, explosions, collapses, floods.
    - `watch`: crowd stands and reacts (hands on heads) without running. Disasters watched from a distance (a launch, a stadium, a far explosion).
    - `sick`: slow hunched shuffle with coughing fits. Plagues, gas leaks, smog, poisonings.
    - `era`: "old" (hats, long coats, dresses) before about 1960, "modern" after.
    - Ships: figures stand on the deck and run along it.
  - `sound` (optional): `{"calm": "murmur" | "cough" | "none", "panic": "screams" | "gasps" | "cough" | "none"}`. Defaults: flee = murmur then screams, watch = murmur then gasps, sick = coughs throughout. Pick what fits the real event: screams for panic and fires, gasps for something watched, coughing for disease or smoke or gas, none when silence is more respectful.
  - Respect rules for people: NEVER show blood, wounds, bodies, people being hit, burned, crushed or drowned on screen. Figures only go about life, react, run and escape. Crowd sounds stay distant, under the narrator. If a disaster mainly killed children, use `watch` or `none` for sound and keep it gentle.
- `post.caption`: 3 to 5 plain sentences, then `post.hashtags`: EXACTLY 5 hashtags or fewer (Instagram via Buffer rejects more than 5). Always include #history #onthisday #disaster, plus up to 2 story-specific tags.

## 4. Preview frames, then build
```
python3 pipeline/render.py <slug> test 0:1.5 2:2.5 3:2.0 4:2.0 5:3.0 6:2.0
```
Look at the JPGs in `stories/<slug>/build/test/`. Fix anything broken (camera inside a building, text cut off, effect not visible). Then:
```
python3 pipeline/make_video.py <slug>       # about 10 to 15 min
```
Output: `videos/<slug>.mp4` and `videos/<slug>.jpg`. Check a few frames of the mp4 and that duration is 30 to 45 s.

Narration: `pipeline/voice.py` (run by make_video.py and the preview step) uses ElevenLabs voice "Hank" (set in `config.json`) through the GitHub Actions workflow `ElevenLabs voiceover`, because this machine can't reach ElevenLabs directly. It pushes `stories/<slug>/eleven/request.json`, waits 1 to 3 minutes for the clips, and caches them, so a second run is instant unless a line changed. If it prints `WARNING: ElevenLabs narration failed`, the video uses the Kokoro Fenrir backup voice: still post it, and put the warning in your report. Hank reads slower than Fenrir: if the video runs past 45 s, trim lines rather than speeding up the voice.

## 5. Publish the file
- Add the event to `history.json`.
- Delete video files in `videos/` older than 21 days, and `stories/<slug>/eleven/` folders older than 21 days (keeps the repo small; Buffer already has its copy).
- `git add videos/<slug>.* stories/<slug>/spec.json stories/<slug>/timing.json stories/<slug>/eleven history.json && git commit`, then `git pull --rebase` and `git push` (other runs may push at the same time; if history.json conflicts, keep BOTH sides' entries, then continue the rebase). Retry the pull+push up to 3 times.
- Video link: `https://raw.githubusercontent.com/dionte-obertein/disaster-rewind/main/videos/<slug>.mp4`. Confirm it returns HTTP 200 before posting.

## 6. Send to Buffer
- Organization: Dionte's Buffer. Channel: the @disaster.rewind Instagram channel (look up its ID with list_channels; never guess).
- `create_post` with: video asset = the raw link (thumbnailOffset 1600), `metadata.instagram = {type: "reel", shouldShareToFeed: true}`, `schedulingType: "automatic"`, text = caption + blank line + hashtags (max 5 hashtags, count them before posting).
- MODE: see `config.json` → `"review_mode": true` means `saveToDraft: true` (Dionte approves in Buffer). `false` means `mode: "customScheduled"` with `dueAt` = TARGET DATE at 12:00 PM America/Chicago. Before scheduling, use list_posts to check that no post is already scheduled for that date; if one is, do not create a duplicate (stop and report). If the target date is today and noon has already passed, use 7:00 PM today.

## 7. Report
End with a short summary: the event, the video link, the Buffer post status, and any fact you softened or cut.
