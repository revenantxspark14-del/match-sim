# Fixture simulator

Simulate your own fictional tournaments with realistic results.

- **League phase with knockouts** in the Champions League style: pots, 8 games each for 36 teams, a live table, play-offs, round of 16, quarter-finals, semi-finals and a final.
- **Groups with knockouts**: random group draws from pots, best runners-up or third-placed teams, brackets with byes.
- **League** (single or double round robin) and **knockout cups**.
- **Group draw tool** with a step by step reveal.
- Your team's matches are left for you to enter. Everything else is simulated.
- Works on a phone, installs as an app, works offline. No account and no server. Data stays on your device.

## How results are made
Every team has a rating from 1 to 100. For each match the app works out the expected goals for both sides from the rating gap and a small home advantage, then draws real scores at random. A strong team is a favourite, not a certainty, so upsets happen. On the Settings tab you can change the average goals, the home advantage and how much ratings matter, and test any pairing.

Knockout ties are decided on aggregate. If level: extra time, then penalties. Finals are on neutral ground.

## Using it
1. **Teams**: add your teams (or press *Load 36 sample teams*). Set a rating for each. Mark your own team with the circle.
2. **Tournaments → New tournament**: choose the type, the teams and the options, then Create.
3. Press **Simulate to the end**. Your team's matches are left open. Enter your scores in the Fixtures tab (or press Sim on a match), then simulate again.
4. Use **Step back** to undo the last round, and **Redraw fixtures** before any match is played.

Ties on points are split by goal difference, goals scored, wins, then a fixed coin flip.

## Put it online (GitHub Pages)
1. Create a new GitHub repository and upload everything in this folder, including the hidden `.github` folder.
2. **Settings → Pages**: set **Source** to **GitHub Actions**.
3. The **Actions** tab runs the tests and publishes the site at `https://YOUR-NAME.github.io/REPO-NAME/`.

There is no sign-in and no Google setup for this app.

## Install on Android
Open the site in Chrome and choose **Install app**. For an `.apk` file, see `docs/APK.md`.

## For developers
```
npm test     # engine tests (fixtures, draws, brackets, a full 36 team run)
npm start    # serves public/ at http://localhost:8080
```

## Custom groups, draws and export

- **Paste your own groups or pots.** In New tournament, choose "Paste my own pots / groups". Put one team per line with a blank line between groups (for example 4 groups of 9). Names are matched to your saved teams (so "Man City" finds "Manchester City") and keep their ratings and countries. For the league phase each pasted group is a pot, and every team plays 2 opponents from each pot (8 games with 4 pots). Unknown names can be added as new teams with one button.
- **Same country.** Tick "Allow teams from the same country" to turn the country separation off. It is off by default.
- **Group draw tool.** Draw at random, paste your own groups, or place teams by hand. After any of these, use "Move to…" on a team to change its group. Same-country teams in a group are marked.
- **Edit my fixtures (Champions League style).** In a league-phase tournament, open **Edit my fixtures** before any match is played. For each pot choose who your team hosts and who it visits (picking a team you already have in the other slot swaps them). Everything else is adjusted automatically: every team still plays 2 opponents from each pot, and only the fixtures that involve your pot change.
- **Draw tool → League phase.** Choose *League phase (Champions League style)* as the method, draw it, edit your own team's opponents, then press *Create tournament from this draw*.
- **Final tournament rankings.** When a tournament ends, a **FINAL TOURNAMENT RANKINGS** table appears at the top of it, with every team exactly once (#1 to the last place). #1 is the champion, #2 the runner-up, #3 and #4 the winner and loser of the third-place playoff. The other teams that reached the knockout rounds follow, ranked by how late they went out, then by how narrow the defeat was (aggregate goal difference), then by league-phase position. Teams that never reached the knockouts keep their original league-phase order. P W D L GF GA GD Pts are the league-phase records. The table is worked out from the saved results every time, so it is always there when you reopen the tournament and it follows any result you edit later. **Copy for Sheets**, CSV and Excel use the same columns and format as the league table.
- **Third-place playoff.** New league-phase, group and cup tournaments have a *Third-place playoff* option (on by default) between the two semi-final losers. The tournament ends after it. Tournaments saved earlier keep working without it.
- **Export.** In a table view use "Copy for Sheets" (paste straight into a sheet), CSV, or Excel (.xlsx). Columns: Pos Team P W D L GF GA GD Pts.
- **Manual results.** Any result can be typed in or changed, including earlier rounds. Changing an earlier round asks first and removes later rounds.

## Custom formats, national teams and full control (new)

- **National teams.** Teams tab → *National teams*: 81 national teams with flags, confederations and rough strength ratings (estimates, edit them freely). Add all, one or more confederations, or only the strongest N.
- **Format builder.** Tournaments → New tournament. Start from a ready-made format (World Cup 48 and 32, Euros, Copa América, two group stages, Champions League, classic and away-goals cups, leagues, play-offs, knockout cup) or build your own from stages: **Groups**, **League**, **League phase with pots**, **Knockout**. Each stage sends its best teams to the next. A live summary shows how many teams each stage gets and warns about anything that does not work. Save your formats, or copy and paste them as text.
- **Teams advancing.** Top N per group, plus any number of "best M teams finishing in place P" rules (best third places etc.), league cut-offs, and Champions League style direct places + play-off. While a stage is on (or paused at its end), *Teams going through* shows who is in and lets you reorder, remove or add teams by hand.
- **Knockouts.** Seeded, random, or group-winner-v-runner-up brackets; keep group mates apart; fixed bracket, re-seed or fresh draw every round; one or two legs per round (or per single round); neutral venues; third-place playoff. Level ties: away goals, extra time, penalties, then higher seed or coin toss. Edit the pairings and rules of the current round before it is played, or set a winner by hand (walkover).
- **Tables.** Points for win/draw/loss, tie-break order (head-to-head, goal difference, goals, fewest conceded, wins, away goals), bonus or deduction points, 1 to 4 meetings per pair, three ways to draw groups (pots, snake, random).
- **Matches.** Add a match, swap home and away, or remove a match in any league or group stage.
- **Hosts and venues.** Neutral ground tournaments, with host nations keeping their home edge and placed first in the draw. Keep teams apart by country or confederation (optionally allow 2 European teams per group).
- **Per tournament.** Change goals, home advantage and rating strength, and every team's rating, for one tournament only.

Old saved tournaments keep working. `npm test` now also covers the new engine (58 tests).

## Android APK
See `docs/APK.md`. `.github/workflows/apk.yml` builds `FixtureSim.apk` on GitHub and posts it under Releases.

- **Export my fixtures.** In a tournament, the **Export my fixtures** section (shown when your team is marked on the Teams tab) has a **Copy for Sheets** button. It copies only your team's matches from every stage as `GP | Opponent | Results`, with Opponent over 2 merged cells and Results over 3 merged cells. Results are written with your score first (`2-1`), and left blank until played. Tick *Include header row* if you want the GP / Opponent / Results header too.
