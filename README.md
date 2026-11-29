# Disaster Rewind

Automated pipeline for @disaster.rewind: one 3D-animated "on this day" disaster video every day.

- `RUNBOOK.md`: the step-by-step the daily scheduled task follows (research, fact-check, build, post).
- `engine/`: the 3D video template (three.js). Each story is just a `spec.json`.
- `pipeline/`: voice (ElevenLabs "Hank" via the GitHub Actions workflow in `.github/`, Kokoro Fenrir as backup), render, sound effects, mix.
- `stories/`: one folder per video. `videos/`: finished MP4s (public links used by Buffer).
- `examples/`: visual test specs for ship sinking, explosion+collapse+fire, flood, and tank burst.
- `config.json`: `review_mode: true` = videos go to Buffer as drafts for approval.
