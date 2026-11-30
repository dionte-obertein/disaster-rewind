# Visual upgrade: status + Dionte's notes (Nov 30, 2026)

Branch `visual-upgrade` holds: globe fly-in (engine/globe.js + pipeline/geo.py, needs `geo` in spec and
`npm install --no-save d3-geo topojson-client world-atlas`), shaped ship hull with masts/rigging/deck, mushroom
cloud + shockwave, aftermath behind the toll, wharf crowd (`crowd.where: "shore"`), `scene_s` (ship already burning
in detail/buildup), and real archival photos (`photos` in spec, Ken Burns + "REAL PHOTO" tag).
The Archive photos workflow (public domain only, with credits) is already on main.
Test: stories/test-halifax-upgrade. NOT live yet: daily runs still use main. Turn on only after Dionte approves.

## Dionte's feedback on test v2 (fix these before turning on)
- REALITY CHECK every video (top priority): nothing may float or run on air or water. In the hook, people ran
  off the wharf edge into the air. People must stand on solid ground; anyone going past an edge must visibly
  jump or fall into the water (splash), or the wharf/deck must be big enough. Around 20 s in (buildup crowd
  shot) people looked like they were floating: feet must touch the ground (check shadows/contact).
  Check preview frames for this before every full render.
- More pop-up visuals: whenever the narration mentions a thing (e.g. "Christmas tree", "relief train",
  "blizzard"), show it on screen as a quick pop-up visual or illustration so something new appears every few
  seconds. More visuals = better.
- Keep: real photos (he likes them), the globe/map, real people in every video (no injuries or death shown),
  the hook style ("the biggest man-made blast before the atomic bomb").
