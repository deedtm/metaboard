# MetaBoard

English | [Русский](README.ru.md)

> **Play online:** **[deedtm.github.io/metaboard](https://deedtm.github.io/metaboard/)**

An arcade mashup of classic board and card games played on a single shared board. Every round switches to a game from your lobby pool while keeping every game alive. Win the most games in the pool to win the match — or play right away offline in **Sandbox** mode.

## Built-in Games

- **Checkers** — Russian or English rules, multi-jumps, kings, drag-and-drop.
- **Chess** — Classic, Chess960, or King of the Hill, drag-and-drop.
- **Go 9×9** — Territory scoring or quick first-to-5 captures.
- **Minesweeper** *(2–6 players)* — Classic, 3 Lives, or Mine Hunt, with private flags.
- **Durak** *(2–6 players)* — Throw-in or Transfer, 36 or 52 cards, multi-card attacks.
- **Reversi** — Classic, 2 Corners, or Anti-Reversi.
- **Battleship** *(2–6 players)* — Duel or Hunt arena, manual drag-and-rotate fleet placement.

## Highlights

- **Chaos mode**: optional cross-game events where mines blast chess pieces, sinking ships flips discs, and capturing stones deals penalty cards.
- **Open & private lobbies**: rooms are private by default (invite code only) or can be opened to the live lobby browser with search and filters by games, Chaos effects, and open seats.
- **Shared board views**: switch between **Overlay** (latest move on top) and **Phantom** (translucent background layers with adjustable opacity).
- **Community game catalog**: browse games by title, board type, and author (verified creators like **MetaBoard** carry a checkmark badge), save your favorites, and test them in Sandbox.
- **No-account sync & game packs**: transfer your nickname, theme, settings, and saved games to another device with a QR code or link — or share your favorite game pack with friends.
- **Light & dark themes**, English & Russian interface, installable as an app on phone or desktop (PWA).

## Documentation

### For Players
- **[Player Guide](docs/user/PLAY_GUIDE.md)** — lobbies, Chaos mode, Sandbox, Community Catalog, author search, and QR profile transfer / pack sharing.

### For Developers & Self-Hosters
- **[Creating Games](docs/dev/CREATING_GAMES.md)** — build community or official game modules, explore 3 starter examples (Beginner → Advanced), and submit to the catalog.
- **[Hosting & Deployment](docs/dev/HOSTING.md)** — run your own server (GitHub Pages + backend, Docker Compose, or Node.js).
- **[Local Development](docs/dev/DEVELOPMENT.md)** — repository layout, running locally, and running tests.

## More Games

- **[SyncChess](https://deedtm.github.io/syncchess/)** ([repo](https://github.com/deedtm/syncchess)) — simultaneous-turn chess where both players move at the same time.

## License

MetaBoard is released under the [GNU General Public License v3.0 or later](LICENSE) (`GPL-3.0-or-later`).
