# Chess-O-Pedia ♞

An interactive, beginner-friendly chess course that takes you from the origins of the game to endgame technique — with a real board on every page.

**Live site:** [https://bytehub.github.io](https://bytehub.github.io)

---

## Highlights

- **7 guided chapters** — history, the pieces, notation, tactics, opening principles, trading and endgames.
- **Interactive boards everywhere** — click or drag pieces on a built-in chessboard that knows legal moves, check and checkmate. No plugins, no downloads.
- **Practice labs** — piece playground, interactive timeline, notation decoder, square trainer, guided opening explorer and decision drills.
- **Knowledge checks** — 23 quiz questions with hints, explanations, a score ring and unlimited retries.
- **Board challenges** — a puzzle in every chapter, plus a mate-in-one on the home page.
- **Progress that stays with you** — completed chapters, quiz bests and solved puzzles are saved locally in your browser.
- **Light and dark themes**, responsive layout, keyboard-friendly controls and reduced-motion support.
- **Works offline** — no frameworks, no CDN and no external fonts. The only third-party request is the Google Analytics page-view tag.

## Pages and files

| Path | Purpose |
| --- | --- |
| `index.html` | Home page: interactive mate-in-one, course overview, chapter map with live progress, lab previews |
| `chapters/ch1.html` … `chapters/ch7.html` | The seven chapters, each with a lesson, practice lab, board challenge and quiz |
| `style.css` | Shared design system: themes, layout, boards, diagrams, quizzes, labs and responsive rules |
| `app.js` | Shared behaviour: theme, mobile navigation, progress store, chess engine, board view, quiz and lab logic |
| `chapters/ch1.css` … `chapters/ch7.css` | Per-chapter accent colour and small page-specific touches |
| `images/` | Illustrations for Chapter 1 |
| `favicon.png` | Site icon |
| `sitemap.xml`, `robots.txt` | Search-engine metadata |
| `Google Analytics Script` | Reference copy of the Google Analytics (gtag.js) tag embedded in every page |

## Run locally

There is no build step and nothing to install.

- **Quickest:** open `index.html` in a modern browser.
- **Local server (recommended):**

  ```bash
  python -m http.server 8000
  ```

  Then visit [http://localhost:8000](http://localhost:8000).

## Deploying

The site is fully static. Publish the contents of this folder with GitHub Pages (or any static host) using `index.html` as the entry point. Every link and asset path is relative, so it also works from a sub-folder.

## Saved data and privacy

- Course progress (completed chapters, quiz bests, solved board puzzles, visited chapters) is stored in `localStorage` under `chessopedia-v1`.
- The light/dark theme choice is stored under `chessopedia-theme`.
- **Reset saved progress** in the footer clears the saved course progress; the theme choice is kept.
- No accounts are needed. Page views are measured with Google Analytics (measurement ID `G-ZQ93NX8W6J`, loaded from `googletagmanager.com`); course progress stays in your browser and is not sent to it.

## Browser support

Built for current versions of Chrome, Edge, Firefox and Safari. Lessons and diagrams are plain HTML/CSS; JavaScript powers the interactive boards, quizzes, labs and progress tracking.

## Credits

Course content and Chapter 1 illustrations by Chess-O-Pedia.
