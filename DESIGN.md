---
name: ResearchLens AI
description: A calm research desk. Paper stays paper, espresso acts, a copper thread leads to the page, yellow is a reader's mark.
colors:
  background: "#f8f6f1"
  surface: "#fffefc"
  surface-muted: "#f1ede5"
  faded: "#e8decd"
  walnut: "#54443a"
  chalk: "#f6efe4"
  foreground: "#211a16"
  muted: "#574b42"
  subtle: "#655a50"
  border: "#e4dccf"
  border-strong: "#87796b"
  action: "#2c231d"
  action-hover: "#4a3a30"
  accent: "#9c4a26"
  accent-ink: "#7c3819"
  accent-soft: "#f5e0d2"
  marker: "#ffe08a"
  success: "#1f6b3c"
  success-soft: "#e2edda"
  warning: "#735000"
  warning-soft: "#f7e8bd"
  danger: "#a3172f"
  danger-soft: "#f9dfe0"
  on-dark-success: "#a9d6ab"
  on-dark-warning: "#f3cf7a"
  on-dark-danger: "#f6b0b4"
  on-dark-thread: "#e59a6f"
typography:
  display: { fontFamily: "Newsreader, Georgia, serif", fontWeight: 400 }
  body: { fontFamily: "Geist, ui-sans-serif, sans-serif", fontWeight: 400 }
  paper: { fontFamily: "STIX Two Text, Times New Roman, serif", fontWeight: 400 }
  note: { fontFamily: "Nanum Pen Script, cursive", fontWeight: 400 }
  technical: { fontFamily: "Geist Mono, monospace", fontSize: "13px" }
rounded: { paper: "0", chip: "5px", badge: "6px", control: "8px", card: "12px", panel: "14px" }
---

# Design System: ResearchLens AI

This file describes the interface as built and is the source of truth for new work. Tokens live in `src/app/globals.css`; signed-in styles in `src/components/app/desk.css` (surfaces, sidebar, background, Dashboard), `pages.css` (Projects, Documents, the composer, matrix, verdict) and `workspace.css` (results and evidence cards); the background both share in `src/components/app/backdrop.css`; public-page styles in `src/components/landing/home.css` (tokens, surfaces, buttons, navigation, hero), `story.css` (the pinned story), `scenes.css` (every later section), `src/app/(auth)/auth.css` and `src/app/tour/tour.css`.

## Idea

A researcher's desk. Papers lie on ivory, folders are kraft, and one marked sentence can always be followed from an answer back to its page. The interface is quiet so the evidence stands out.

## Colour

| Name | Value | Means |
|---|---|---|
| Ivory | `#f8f6f1` | The desk: page background |
| Paper | `#fffefc` | Anything from a source, and forms |
| Stone | `#f1ede5` | Quiet areas: evidence trays, switches, skeletons |
| Kraft | `#e8decd` | Folders and scans |
| Ink / graphite / pencil | `#211a16` / `#574b42` / `#655a50` | Text, supporting text, metadata |
| Rule / field | `#e4dccf` / `#87796b` | Dividers / control borders (3:1) |
| Espresso | `#2c231d` | An action or a selected control |
| Copper | `#9c4a26` | The thread from a statement to its page. As text: `#7c3819` |
| Marker | `#ffe08a` | A highlighted sentence |

**The Light Room Rule.** Every page is one light desk, before and after signing in. `.shell` (signed in) and `.home` (public) set the same values; keep them equal. Espresso is used only for small, important things: the main button, the current page's icon, a step number, a tooltip. No page gives a section or band to it.

**Evidence types** keep one colour everywhere, set by `[data-type]`: text `#7b4d33`, table `#c4541f`, figure `#3f7d6b`, scan `#7d7d2e`, research note `#b98a2e`. The type's glyph or name is always there too, because colour alone is not enough.

**The Thread Rule.** Copper means "this leads to evidence". Yellow means "this sentence". Neither is decoration, and buttons are espresso, not copper.

**The Outcome Rule.** Green, ochre and crimson belong to verdicts, stances and status. Each always has an icon and a plain word with it. On espresso, use the lighter `on-dark` values.

## Type

| Voice | Face | Where |
|---|---|---|
| Headings, questions, claims, answers, verdicts | Newsreader 400 | `.page-title`, `.section-title`, `font-serif` |
| Controls, explanation, metadata | Geist | Default |
| Words from a paper, and paper titles | STIX Two Text | `font-paper` |
| A reader's notes | Nanum Pen Script | `font-script`. Never controls or instructions |

Workspace body is 15–16px and nothing is below 13px. No uppercase labels above headings. One h1 per page, and no skipped levels.

## Materials

- **Slab** (`.slab`): the main surface on every page, forms included. Near white, 20px corners, a light top edge, a hairline and a soft layered shadow. Slabs are never nested. Paper may lie on a slab.
- **Outcome** (`.outcome[data-tone]`): a light panel in green, crimson or ochre with a solid icon and the verdict in words.
- **Buttons**: one system. Primary is espresso with a lit top edge, secondary is raised white, danger is crimson text. `Button` in the app and `.btn` on public pages use the same `--btn-*` shadows from `globals.css`; change them there.
- **Well** (`.well`): a text field pressed into its slab.
- **Chip** (`.chip`): a raised example. Choosing one fills a field and never sends it.

- **Paper** (`.paper`, `.sheet`): square corners, soft offset shadow. Never glass. Real sentences are short, exact and credited; other lines are grey bars, never invented prose.
- **Folder** (`.folder`, `.space-folder`, `.side-project`): kraft with a tab. Always means a project.
- **Evidence id** (`.eid`): `E1`. Always leads to a passage, and turns solid copper when its passage is selected.
- **Warm glass** (`.glass`, `.glass-warm`): only for something floating over paper, such as the public navigation or the citation inspector. Never glass in glass, never forms or tables. Solid when transparency is reduced.

## Navigation

Full sidebar from 1100px, a labelled 96px rail from 768px, and a floating bar with five labelled items on phones. The sidebar is an inset sheet of frosted paper. The current item is one raised key with an espresso icon and a copper dot, and the key slides to the page you choose. Below it stands the latest project as a folder. Each icon has one small movement on hover that shows what the page does: tiles settle, a folder opens, a text line is marked, an answer gains its citation, two sources meet in a check.

Public pages have a floating warm-glass bar. The same raised key with a copper dot slides to the section being read. Sign-in and sign-up keep only the logo, Home and Product tour.

## Behind the work

`Backdrop` stands behind every page, public ones too. It draws paper discs, page outlines and one citation thread, drifting over 38–80 seconds from 1100px up. It stays behind slabs and holds no meaning. The control beside the logo pauses it and remembers the choice; reduced motion stops it.

## Patterns

- **Evidence map** (`EvidenceMap`): one column per page, one slip per stored passage, coloured by type. It is drawn only when every stored passage is accounted for.
- **Examples come from the paper** (`src/lib/guide.ts`). A question or claim is offered with its page only if the supporting sentence is found in the reader's own stored passages. Otherwise general starters are shown. Example claims state what the paper says, never a verdict.
- **How ResearchLens answers**: eight steps the reader chooses, acted out with two passages. It always says that it is prepared and that no AI runs.
- **Why this answer?** tells the steps of that one question from its own trace. A step that did not run is not listed.

- **Evidence before verdict.** Verify Claim reads claim, evidence with each paper's position, matrix, verdict. The verdict is a light panel in its outcome colour with a solid icon, the largest text in the result, and it appears after what it rests on. Each matrix row opens to show the words its position rests on. Below 900px rows become cards. A link leads straight to the verdict.
- **One paper, one position**, however many passages it has.
- **Answer beside evidence.** In Research Chat the answer is on the left and its cited passages on the right; a drawn copper thread joins the chosen citation to its passage. They stack on narrower screens. Uncited passages and technical details are closed by default.
- **No answer is a result.** Abstention says "The evidence isn't here." and what was searched. Abstention, outage and load failures (`LoadError`) get full sentences and a next step, and are never styled as a crash.
- **Real stages only** (`Stages`, `src/lib/document-view.ts`): Stored, Text indexed, Tables, captions and scans. Nothing is shown that is not stored. There is no activity log, so none is implied.
- **Empty states** name the next step. **Loading states** have the shape of the result and announce themselves.

## Motion

Curves: `--ease-out` `cubic-bezier(0.23, 1, 0.32, 1)`, and `--ease-across` `cubic-bezier(0.77, 0, 0.175, 1)` for objects crossing the screen.

| Use | Time |
|---|---|
| Press | 120ms, scale 0.98 |
| Control, colour (`--t-control`) | 160ms |
| Panel, icon, selection (`--t-panel`) | 240ms |
| Thread from citation to passage (`--t-thread`) | 360ms |
| Arrival of a picture or panel (public pages) | 320–520ms |
| Homepage story | One stage per stretch of ordinary scrolling, reversible |

Only transform, opacity and clip-path move, plus the drawn highlight. No loops except loading and the signed-in backdrop, no bounce, no captured scrolling. A page settles in 200ms. Inside the app, `[data-scene]` plays once when it comes into view, and each arrival says what the thing is: passages slide out of a sheet, papers drop into a folder, a thread draws, a verdict lands last. Fields never animate. The workspace stays much calmer than the public pages. A drawn thread measures its two ends again when they stop moving. With reduced motion, everything shows its finished state.

**The homepage story.** The same objects from start to finish: scattered material gathers into a folder, is recognised, becomes evidence cards, answers a question, tests a claim and leads back to page 5. Below 960px, on short windows and with reduced motion it is seven still pictures in reading order.

**After the story.** Ask (the answer comes only after its passages), Verify (three prepared outcomes, chosen by the reader), abstention (the line stops), the way back from answer to sentence, the workspace, privacy as nested boundaries, the steps of the system, the four pages, and one paper to start with. A section shows its result without a click, and `--p` or `data-s` only replays how it got there.

## Sign in and sign up

- The form is first, on a slab, and visible without scrolling at every checked width. The picture beside it is told once and hidden below 960px, where the teaching sections follow the form.
- Sign in shows what a reader returns to: a page, its marked sentence, `E1`, a note. Sign up shows an empty folder becoming a place to work.
- Below: what happens next, traceable answers, inspectable claims, privacy. Sign up adds "Your first five minutes", one path with a picture for each step. Neither says how long indexing takes.
- The last button returns to the form and puts the cursor in its first field.
- `shared.tsx` holds what both pages show. Every example is the same paper as the homepage.

## Layout

Checked at 1440, 1024, 768 and 375px. Primary touch targets are 44px on phones. Tables that cannot shrink scroll inside their own focusable region; the page never scrolls sideways. Grid columns that hold titles use `minmax(0, 1fr)` or `grid-cols-1`.

## Accessibility

WCAG 2.2 AA. Skip link on every page with navigation, visible focus on everything (the upload area shows the focus of its hidden file field), errors tied to their fields, and results announced through a status region. Text needs 4.5:1, control borders 3:1.

## Never

- Invent metrics, users, testimonials, activity or capabilities. Illustrations are labelled.
- Suggest that figure images are understood, or that handwriting is always read correctly.
- Hide that Verify Claim is a research preview with calibration pending.
- Use gradients as decoration, orbs, robot or brain art, blue or purple accents, or a dark signed-in page.

## Technical notes

- Write only the standard `backdrop-filter`; the build drops it if the prefixed form is added.
- Keep `translate` and `transform` in separate rules, because the CSS build merges them.
- Server-rendered files may not read the clock or random values (`tests/security-static.test.ts`).
- The pinned-story media query in `story.css` and `pinned()` in `flow.tsx` must match.

## Teaching sections (Research Chat and Verify Claim)

Below the field, each page explains itself with worked examples. Code: `src/components/app/lessons/`. They leave the page as soon as a question or claim is sent.

- **Truth.** Every quote is word for word from *Attention Is All You Need*, on its printed page. All of it lives in `content.ts`. Sections say "Illustration"; wrong claims are called wrong; Papers A, B and C are called made up. `tests/lessons.test.ts` holds the outcomes to the real splitting and verdict rules. Lessons never import the engine.
- **Order.** Evidence always appears before an answer, and the matrix before a verdict. Timelines list only steps the code performs, in the order it performs them.
- **Scroll.** `Stories` (`story.tsx`) sets `data-on` on beats, forwards and backwards. A held story needs 1320 by 700; everywhere else it is a vertical trail of caption, then picture. CSS may hide only `[data-on="false"]`, so without JavaScript or with reduced motion everything stands finished.
- **The stop.** Missing evidence is amber, never red. The line is drawn, ends in a bar, and does not reach the result. An empty dashed box stands where the answer would be.
- **Glass.** Only the question or claim, the answer, and the note over the open page. Passages and pages stay paper; matrices stay tables, or cards below 600px of room.
- **Examples.** A card fills the field and moves focus there. It never sends.
