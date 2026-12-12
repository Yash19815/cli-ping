# cli-ping — The Waiting Game

**Approved plan:** eight scenes, 39.5 seconds, landscape, local voice production. The storyboard preserves narration, timing, sound direction and factual limits.

Invocation: `/brag --voice --duration 39.5 --format landscape`. Full Brag workflow, local production only.

## Planning rubric

<details markdown="1">
<summary>Full explanation and supporting context</summary>

1. **Product:** a zero-dependency Node.js CLI that connects supported coding-agent lifecycle hooks to ntfy phone notifications.
2. **Claim:** “Stop watching your terminal.” The joke is an agent waiting for the developer who delegated the work.
3. **Visual hook:** first-person hands submit a terminal task, then reach for a phone while the terminal stalls unnoticed.
4. **Actual material:** landing-page terminal treatment, local fonts, terminal favicon/wordmark, green and amber notification palette. Runtime titles and event labels are reproduced faithfully.
5. **Minimum satisfying duration:** 39.5 seconds, explicitly requested; eight scenes need room for the punchline and a three-second install hold.
6. **Tone:** cinematic with dry humour; an ordinary permission prompt receives disproportionate dramatic attention.
7. **Audio:** original restrained electronic score, original synthesized action sounds, local Kokoro male narration. Music withdraws at the realization.
8. **Share caption:** You delegated the work. Your agent delegated the waiting. Stop watching your terminal with cli-ping.
9. **User flow:** delegate a task; receive a supported attention notification; return to the terminal to approve; leave for coffee and receive a completion notification.

</details>

## Identity and claims

Ground `#09090b`, elevated `#18181b`, ink `#fafafa`, muted `#a1a1aa`, green `#22c55e`, amber `#f59e0b`. Inter headings/body, JetBrains Mono terminals/wordmark. Reuse `docs/assets/landing/favicon.svg` and existing OFL fonts.

Notification title: `Claude Code`. Bodies: `Needs your input`, `Task finished`, from `src/notify-runtime.mjs:buildMessage` and `LABELS`. The simulated terminal approval is local; the phone is not an approval interface. The film labels demonstrations and agent event/qualification differences. No assertion of live permission qualification, exactly-once completion, delivery guarantees, privacy guarantees or fixed premature background completion. No CLI source changes.

## Storyboard and approved narration

<details markdown="1">
<summary>Complete results and supporting evidence</summary>

| Time | Scene and motion | Narration | Sound / transition |
| --- | --- | --- | --- |
| 00–04 | First-person warm desk, laptop and understated hands. Type `Fix the bug and run the tests.` Submit; work starts. Hand lifts phone. | You delegated the work. Brilliant. | Keyboard; low electronic bed. Camera follows phone. |
| 04–09 | Same phone fills foreground. Original cat, illustration and absurd feed cards scroll progressively faster. Desk clock advances; laptop behind it stops. | Naturally, you reward yourself with a little scrolling. | Restrained swipes. Pull attention back to terminal. |
| 09–14 | Camera pushes into `Allow this command? [y/n]` / `Waiting for approval...`. Clock reveals lost minutes. Freeze scrolling. | Unfortunately, your AI delegated the waiting... back to you. | Music drops; dry pause before punchline. Cursor becomes reveal seed. |
| 14–18 | Cursor expands into a green signal; actual favicon and cli-ping wordmark resolve against website charcoal. | Meet cli-ping. | Controlled bass impact. Rhythm opens at reveal. |
| 18–24 | Familiar desk in cleaner light. Terminal attention event travels through an explicitly labelled ntfy path to amber phone notification. Hand returns to keyboard; `y` appears there and agent resumes. | When your agent needs you, your phone lets you know. | Original double ping; approval key at terminal. Match phone into coffee view. |
| 24–29 | First-person hand lifts ceramic coffee cup away from desk. Same laptop continues working. Phone shows green `Task finished`. | And when it's finished, you'll know that too. | Ascending chime, calm musical lift. Cup circle carries into graphic stage. |
| 29–35.5 | Three large, staggered benefits: **Zero extra AI tokens. Zero npm dependencies. Free and open source.** Eight agent names arranged in two quiet rows. | Zero extra AI tokens. Zero npm dependencies. Completely open source. | Precise rhythmic typography. Collapse into install container. |
| 35.5–39.5 | Actual branding; **Stop watching your terminal. Let your AI agent ping you.** Type `npx cli-ping`, completed by 36.25 seconds. `Free · MIT licensed · Windows · macOS · Linux`. | Stop watching your terminal. Let your AI agent ping you. | Original sonic signature; fade score at end. |

</details>

## Voiceover production

Audition catalogue male voices `am_adam`, `am_michael`, `bm_george`, not undocumented identifiers. Keep audition WAVs locally. Generate scene lines independently with natural pauses; measure every WAV before fixing placements. Phonetic synthesis input uses `C L I ping`; transcript/captions retain `cli-ping`. No pitch shifting. Automated voice analysis cannot substitute for the owner's final listening review.

## Music cue guidance

Original synthesized score, no external music or stock footage. Reveal impact is beat-locked at 14.0 seconds; permission double ping at 19.0 seconds; completion chime at 26.0 seconds. A deliberate 9–14-second sparse passage preserves the punchline. Audio envelope data drives only the reveal signal, not continuous moving titles. Music stays well below narration.

## Scope and storage

Dedicated section immediately after hero; keep all current hero controls and interactive demo. Native video, local poster, no eager video source download, captions, transcript, no player dependency. Optimized assets live under `docs/assets/launch/`; master and intermediates stay ignored under `brag-output/`. Editable source/audio and reproducible commands are retained here. No subagents, worktrees, npm publication, release tags, merges or deployment.
