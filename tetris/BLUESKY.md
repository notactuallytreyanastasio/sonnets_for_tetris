# Bluesky thread draft

Voice reference: [the existing Daughter thread](https://bsky.app/profile/bobbby.online/post/3n5gmv2ocsc2m).
Revised to lead with the programmed heuristic and keep the measured results.
Each numbered post is below 300 characters including its number.

---

1/8

So the Tetris experiment works. 199 pieces and 75.85 lines on average over 20 held-out games.

We programmed a heuristic into a copy of the poetry model’s weights. No retraining. That’s what this is, not the model figuring out Tetris from poetry

---

2/8

The untouched model got 9.6 pieces on average through our adapter. Random got 20.8. Neither cleared a line. Five games each.

Built the testbed in TypeScript. It finds reachable placements and gives each resulting board to the model: 40 character tokens for the board, four more for framing

---

3/8

Started by making it count filled cells. 1,764 boards, worst error about 0.000015 cells.

Then column heights: 22,760 checks, worst error about 0.000002 cells. These are computations we put into the network. The adapter isn’t calculating those features and feeding it the answers

---

4/8

Total column height minus occupied cells gives you holes. Add unevenness between columns, cleared lines and a penalty for dying. That’s the heuristic.

About 61% of the copied weight values changed. A substantial rewrite. The original weights and earlier experiments are still intact

---

5/8

20 held-out seeds, 200-piece cap:

edited model: 199 pieces / 75.85 lines on average
random: 21.05 / 0
same heuristic in plain code: 200 / 76.85

The model hit the cap in 19/20 games. One died at 180. Simplified rules, no gravity between decisions

---

6/8

It’s running the evaluator through the original inference code. We aren’t calculating the heuristic outside the model and calling that its answer.

But the strategy is ours. The result is that we can program this computation into the existing network and get useful play out of it

---

7/8

172 ms per decision on the clean repeat. Same weights, same moves.

The first timing run had a gap that looks like the computer sleeping. Two games reported 18–19 seconds per decision. Kept the failed run and repeated the whole suite instead of removing those samples

---

8/8

All 8,401 turns replayed correctly. 55 tests pass. Original model, counter, height circuit and evaluator are separate files.

The decisions and failed runs are in Deciduous. The research notebook has the construction, controls and results. Next I want to get the poetry involved again
