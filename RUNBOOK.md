# Disaster Rewind: daily video runbook

This is the instruction sheet the daily scheduled task follows (7 days a week). One run = one finished, fact-checked video added to the Buffer queue for @disaster.rewind. Also read `PLAYBOOK.md` (hooks, completion, search keywords, safe zone, first comment) and apply it to every video.

## 0. Setup (every run, fresh machine)
```
git clone --depth 1 https://github.com/dionte-obertein/disaster-rewind ~/disaster-rewind   # if not already there
cd ~/disaster-rewind && bash pipeline/setup.sh
```

## 1. Pick the disaster
- TARGET DATE: the date the video will POST. The account stays 5 days ahead (changed from 7 on 2026-11-30: Buffer's free plan allows only 10 scheduled posts in total across all channels): a normal daily run makes the video for (today + 5 days, US Central time). Before creating a post, count all scheduled posts in the organization; never go above 10. A catch-up run is told its target date explicitly.
- Gap fill: in a normal daily run, first call list_posts for the channel (status scheduled). If any date between tomorrow and today+4 has no scheduled post, make that date's video too (max 2 videos per run; earliest gap first).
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
  - `world.ice: true` (added 2026-12-16): with `water: back`/`all`, the water is drawn as pale frozen ice (frozen rivers/harbors, e.g. the 1835 Great Fire of New York).
  - `world.setting` (added 2026-12-08): `town` (default) | `mountain` (no streets or lamps: snowy rock peaks behind, a few small snow-roofed wooden huts; use with `ground: snow` for alpine camps, avalanches, mountain mines).
  - `hero.type`: building (`w`,`d`,`h`,`color`,`sign`, `style`: brick | stone | plaster | wood, matching the real building), tank (`r`,`h`,`color`), ship (`l`,`b`,`decks`,`funnels`,`color`,`funnel_color`).
  - `hero.type: "bridge"` (added 2026-12-10): eyebar-chain suspension bridge over a river, with rush-hour traffic and its own cameras (watchers stand on the near bank). `{"type":"bridge","span":80,"side":34,"deck_y":12,"tower_h":30,"width":8,"color":"#b8bdc2","cars":34,"start":"right"}` + effect `{"type":"collapse","at":0}` (deck falls in a wave from the `start` side, towers topple, splashes). In setup/detail/buildup one chain bar shows a small glowing crack mark (the detail camera frames it). Use `world.water: "none"` (the river is part of the bridge) and `crowd.mode: "watch"`. See `stories/2026-12-15-silver-bridge/spec.json`.
  - `hero.sub: true` (added 2026-12-17, with `type: "ship"`): 1920s-style submarine (low cigar hull, conning tower, periscope, no funnels or masts). It rides awash before the first effect (submerged run) and surfaces just before it. Pair with effect `{"type":"ram","at":0,"l":22,"funnels":4,"color":"#5b636b","angle":-55,"speed":5}`: a second ship (destroyer) steams in from behind and rams the hero at `at` (white-water spray, shake, burst sound), then `{"type":"sink","at":0.5,"duration":5}`. `crowd.where: "rammer"` puts the figures on the ramming ship's deck (use `mode: "watch"`). `ram` works with any ship hero. See `stories/2026-12-17-uss-s4/spec.json` (hook_cam `{"dist":0.9,"look":2.8,"height":1.6}` keeps the ships under the cover headline).
  - Storms at sea (added 2026-12-18): `world.sea: "rough"` (big rolling swells, spray on the crests, ships ride and roll), `world.rain: true` (wind-driven rain streaks; with either, sfx.py adds a howling wind + rain bed), `world.open_sea: true` (no shore or harbor town). `hero.heading` (deg) turns a ship toward the camera; use ~70 with `sink.capsize: true` (the ship heels over past 90 degrees, then goes down) so the roll reads on screen. Effect `{"type":"escort","x":4,"z":10.5,"heading":72,"l":20,"funnels":2}` adds a second warship keeping station nearby (no collision); with `crowd.where: "rammer"` + `mode: "watch"` its crew watches from its deck, so no figures are on the ship that sinks. `crowd.hats: false` = bare-headed crews. See `stories/2026-12-18-typhoon-cobra/spec.json`.
  - `hero.carrier: true` (added 2026-12-19, with `type: "ship"`): 1960s aircraft carrier fitting out at a yard: flat overhanging flight deck, island on the far side, wooden scaffolding and dark hangar openings on the near hull. Fire emitters sit in the hangar openings and the middle of the flight deck (figures on the deck ends stay clear of the flames). Pair with `world.water: "all"` and a `fire` effect with `size` ~0.55 (bigger blows out the frame), `hook_s0` ~2.5, `hook_cam` `{"dist":1.5,"look":1.0,"height":2.2}`. See `stories/2026-12-19-uss-constellation-fire/spec.json`.
  - `hero.rail: true` (added 2026-12-24, with `type: "bridge"`): low railway girder bridge on concrete piers over a river, a night steam express (locomotive, tender, red carriages; `cars`, `speed`, `stop` = how far past the edge the front gets before it halts, so the last cars stay on the bridge) and effect `{"type":"lahar","at":0,"speed":8,"height":2.3}`: a volcanic mudflow surges down the river (from -z), knocks out the pier at `pier_x` (default 0), the spans beside it hinge down and the train runs down them into the mud and sinks out of sight (no people on the train). Snowy volcano backdrop: `volcano_x`, `volcano_z`, `volcano_scale` (put it behind the bridge in the hook view, e.g. 260, -150, 0.62). Cameras: near bank downstream; detail shot frames the volcano. Crowd: `watch` + small count on the near bank. See `stories/2026-12-24-tangiwai/spec.json` (`hook_s0` 1.95 puts the train tipping into the gap on the cover).
  - `effects`: list of `{type, at, ...}` in story-seconds. Types: fire (`spread` secs, `origin` center|left|right, `size`), explosion (`size`), collapse, flood (`liquid` water|mud|molasses|lava|snow (avalanche: `source` far, set `level` ~ building height to bury it), `source` hero|far, `height`, `speed`), sink (`duration`, `upend`). Combine, e.g. explosion at 0 then fire at 0.3.
  - `hook_s0`: story-second shown at the start of the hook (fire: ~4 so it's already raging; explosion/collapse/flood: -0.6 so it hits at 0.6s; sink: ~4). `impact_s0` (default -0.8) and `impact_speed` (1 to 1.6).
  - Look: the town is detailed automatically (real brick/stone/plaster/wood fronts, lit windows at night, cornices, chimneys, sidewalks, street lamps, moon and stars, embers, glow). The era of the street (old lamps and hats vs modern) follows `crowd.era`; set top-level `era` if there is no crowd. Pick `world.time` to match the real event (night fires look best at night; don't fake night for a daytime event).
  - `crowd` (people, REQUIRED from 2026-12-07 on unless the disaster had nobody around, like a ghost ship): stylized faceless clay figures. `{"count": 20-50, "mode": "flee" | "watch" | "sick" | "gather", "era": "old" | "modern", "react_at": story-second (optional, defaults to the first effect)}`.
    - `flee`: normal street life, then they run (and for burning or collapsing buildings, people escape out of the front during the disaster). Fires, explosions, collapses, floods.
    - `watch`: crowd stands and reacts (hands on heads) without running. Disasters watched from a distance (a launch, a stadium, a far explosion).
    - `sick`: slow hunched shuffle with coughing fits. Plagues, gas leaks, smog, poisonings.
    - `era`: "old" (hats, long coats, dresses) before about 1960, "modern" after.
    - `gap` (added 2026-12-22, default 0): extra distance (units) between the hero and the crowd. Use ~6 with a building `collapse` so the debris never lands among the figures (a w14 d8 building's blocks spread ~3 to 5 units out). See `stories/2026-12-22-chicago-stockyards-fire/spec.json` (fire at 0, collapse at 3.5, `hook_s0` 2.9 so the collapse hits 0.6 s into the hook, `impact_s0` 0.3, crowd `watch` + `gap` 6).
    - `dress: false`: no dresses (soldiers, miners, sailors, work crews). Figures right in front of a camera are now hidden automatically so none fills the lens.
    - Ships: figures stand on the deck and run along it.
  - `sound` (optional): `{"calm": "murmur" | "cough" | "none", "panic": "screams" | "gasps" | "cough" | "none"}`. Defaults: flee = murmur then screams, watch = murmur then gasps, sick = coughs throughout. Pick what fits the real event: screams for panic and fires, gasps for something watched, coughing for disease or smoke or gas, none when silence is more respectful.
  - Respect rules for people: NEVER show blood, wounds, bodies, people being hit, burned, crushed or drowned on screen. Figures only go about life, react, run and escape. Crowd sounds stay distant, under the narrator. If a disaster mainly killed children, use `watch` or `none` for sound and keep it gentle.
- `pin` (from 2026-12-07): `{"place": "ATLANTA, GEORGIA", "date": "DEC 7, 1946"}` draws a small location pin + date stamp at the top of the hook (replaces `hook_label` there). Always set it.
- `cover` (from 2026-12-07): the thumbnail moment. `{"text": "THE *\"FIREPROOF\"* / HOTEL", "sub": "119 DEAD", "line": 0, "offset": 0.1, "hold": 0.6}`. The hook freezes on the disaster at the start of hook line `line` (+`offset` s) for `hold` s and a huge 2 to 5 word headline slams in (` / ` = 2 rows, `*word*` = amber), centered inside the 3:4 safe area. Give that hook line no `cap` (the headline replaces it). Unique to the day. Check that exact frame in the preview (`window.COVER.t` is written to `build/timeline.json` as `cover.t`).
- `hook_cam` (optional): `{"dist": 1.7, "look": 0.55, "height": 1.6}` pulls the hook camera back so the street and crowd show (needed for tall buildings; figures must be visible in hook and impact).
- Variety fields (from 2026-12-07, also logged in history.json): `theme`, `hook_type`, `ending`. Read the last 7 history entries first. Weekly theme by ISO week % 5: 0 Disasters that changed the law, 1 One tiny mistake, 2 Nature's fury, 3 Engineering failures, 4 Strange and unbelievable (soft preference, never forces a weaker or wrong-date story; mention only in the caption as "Theme week: ..."). Hook types rotate (shocking number, contradiction, open loop, direct address, this really happened), never the same 2 days running. Endings rotate (could it happen today / modern tie-in ~2x a week, binary comment question ~2x, haunting final fact ~2x, seamless loop ~1x), never the same 2 days running. Plant one spoken tease early ("Remember that." / "...but the strangest part came after") and pay it off. Two-parters: max one every 2 weeks.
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

Narration: `pipeline/voice.py` (run by make_video.py and the preview step) uses ElevenLabs voice "Hank" (set in `config.json`) through the GitHub Actions workflow `ElevenLabs voiceover`, because this machine can't reach ElevenLabs directly. It pushes `stories/<slug>/eleven/request.json`, waits 1 to 3 minutes for the clips, and caches them, so a second run is instant unless a line changed. If it prints `WARNING: ElevenLabs narration failed`, the video uses the Kokoro Fenrir backup voice: still post it, and put the warning in your report. Hank reads slower than Fenrir (even a 3-word line takes ~2.5 s): if the video runs past 45 s, trim or merge lines rather than speeding up the voice. Aim for about 9 to 10 spoken lines. voice.py pulls with --autostash, so uncommitted edits don't block the clips from arriving.

## 5. Publish the file
- Add the event to `history.json`.
- Delete video files in `videos/` older than 21 days, and `stories/<slug>/eleven/` folders older than 21 days (keeps the repo small; Buffer already has its copy).
- `git add videos/<slug>.* stories/<slug>/spec.json stories/<slug>/timing.json stories/<slug>/eleven history.json && git commit`, then `git pull --rebase` and `git push` (other runs may push at the same time; if history.json conflicts, keep BOTH sides' entries, then continue the rebase). Retry the pull+push up to 3 times.
- Video link: `https://raw.githubusercontent.com/dionte-obertein/disaster-rewind/main/videos/<slug>.mp4`. Confirm it returns HTTP 200 before posting.

## 6. Send to Buffer
- Organization: Dionte's Buffer. Channel: the @disaster.rewind Instagram channel (look up its ID with list_channels; never guess).
- `create_post` with: video asset = the raw link (thumbnailOffset = the cover moment in ms: make_video.py prints `COVER_MS`; 1600 only for old specs without `cover`), `metadata.instagram = {type: "reel", shouldShareToFeed: true}` (asset shape that works: `{"video": {"url": "<raw link>", "metadata": {"thumbnailOffset": COVER_MS}}}`; Buffer's upload_asset was refused for missing permissions on 2026-12-13), `schedulingType: "automatic"`, text = caption + blank line + hashtags (max 5 hashtags, count them before posting).
- MODE: see `config.json` → `"review_mode": true` means `saveToDraft: true` (Dionte approves in Buffer). `false` means `mode: "customScheduled"` with `dueAt` = TARGET DATE at 12:00 PM America/Chicago. Before scheduling, use list_posts to check that no post is already scheduled for that date; if one is, do not create a duplicate (stop and report). If the target date is today and noon has already passed, use 7:00 PM today.

## 7. Report
End with a short summary: the event, the video link, the Buffer post status, and any fact you softened or cut.
