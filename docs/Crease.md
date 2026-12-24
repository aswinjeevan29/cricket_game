# Crease cricket

Run `npm ci` followed by `npm run dev` with Node.js 25. The server uses port 3000 unless `PORT` is set. Open the address in Chrome or Edge with WebGL2 enabled. The same Express server handles multiplayer via `/ws`. For two local players use different browser profiles so each player gets a separate ID.

## Controls

Choose International or IPL, two different teams and 1, 2 or 5 overs. Solo matches start with you batting. Each innings has five wickets.

| Action | Keys |
| --- | --- |
| Aim | A / D or left / right |
| Move across the crease | Q / E |
| Front / back foot | W / S |
| Toggle loft | Shift |
| Swing | Space as the marker enters green |
| Browse shots between deliveries | X |
| Browse bowling variations | B or 1-6 for quick selection |
| Set the field before bowling | F |
| Adjust bowling line and length | Arrow keys |
| Start the bowling meter and release | Space twice |
| Camera, mute, pause, restart | C, M, P, R |

[Menu](screenshots/title.jpg) / [Batting](screenshots/game.jpg) / [Bowling](screenshots/bowling.jpg) / [Mobile](screenshots/mobile.jpg) / [Settings](screenshots/settings.jpg) / [Result](screenshots/end.jpg)

## Competitions and squads

International has the eight existing national XIs. IPL offers the ten franchises in the [official team directory](https://www.iplt20.com/teams). Choose **Squads** beside the competition switch to see the suggested XI and remaining squad members. Players in the XI are used for the match. Both solo and friends matches use the same team data. The host chooses the competition.

The game includes a local snapshot taken on 24 December 2026. The official squad pages had moved to the [2027 post-auction season](https://www.iplt20.com/auction/2027/teams). The first eleven rows for each franchise in [ipl.ts](../src/game/ipl.ts) are suggested game selections. Roles are adapted to the simulator, ratings and appearances are generic, and missing shirt numbers use the squad order. The squads do not auto-update.

| Official squad | Players |
|---|---:|
| [Chennai Super Kings](https://www.iplt20.com/teams/chennai-super-kings/squad) | 25 |
| [Delhi Capitals](https://www.iplt20.com/teams/delhi-capitals/squad) | 25 |
| [Gujarat Titans](https://www.iplt20.com/teams/gujarat-titans/squad) | 25 |
| [Kolkata Knight Riders](https://www.iplt20.com/teams/kolkata-knight-riders/squad) | 25 |
| [Lucknow Super Giants](https://www.iplt20.com/teams/lucknow-super-giants/squad) | 25 |
| [Mumbai Indians](https://www.iplt20.com/teams/mumbai-indians/squad) | 24 |
| [Punjab Kings](https://www.iplt20.com/teams/punjab-kings/squad) | 25 |
| [Rajasthan Royals](https://www.iplt20.com/teams/rajasthan-royals/squad) | 25 |
| [Royal Challengers Bengaluru](https://www.iplt20.com/teams/royal-challengers-bengaluru/squad) | 25 |
| [Sunrisers Hyderabad](https://www.iplt20.com/teams/sunrisers-hyderabad/squad) | 25 |

[IPL selection](screenshots/ipl.jpg) / [Squads](screenshots/squads.jpg) / [Free hit](screenshots/free-hit.jpg)

## Wides, no-balls and free hits

Release in green. The last 5.5 percent at the high end of the bowling meter simulates a front-foot overstep. A wide or no-ball adds one penalty run and the bowler must deliver an extra ball. No-balls take priority over wides. Runs off the bat are credited separately, so a six on a no-ball normally scores seven. A no-ball gives the next striker a free hit. A wide or another no-ball carries it forward. A catch or bowled dismissal on a no-ball or free hit does not cost a wicket. The field stays locked if the same striker faces the free hit.

The simulator judges wides with right-handed reach and position estimates at the popping crease, including a head-height check and an allowance for moving across the crease. Bat contact cancels a wide. The over limit is two fast balls above shoulder height in IPL matches and one in international matches. The next such delivery incurs a no-ball. These rules use [IPL playing conditions, clauses 21, 22 and 41](https://documents.iplt20.com/bcci/documents/1775736835406_TATA_IPL_2026_Match_Playing_Conditions.pdf) and the [ICC T20I short-ball rule](https://www.icc-cricket.com/news/mens-t20i-match-clause-41-unfair-play). The short format has simplified field limits and currently models caught and bowled dismissals. It does not implement the full competition rulebooks or a league tournament.

## Tactics and commentary

The catalogue contains 121 choices. The 35 strokes include a leave, two defensive strokes, sweeps, chips and aerial shots. They share 10 movement families. You can change your selection between balls. Manual changes to aim, loft or footwork restore automatic shot selection. Opening the shot list holds the solo bowler until you close it.

The 16 deliveries vary in pace, seam bias, side spin and overspin. A bowler can start with one of 14 fields and move each of the nine outfielders among 56 named positions. Press F before starting the meter, then drag a marker or select one and tap the grass. Apply the field to commit the changes. Manual positions are stored to the nearest 10 cm. Keep them away from the pitch, at least 1 m inside the rope and 1.8 m from other players. The field editor allows up to five outside the circle and up to two behind square on the leg side. These are simplified limits for this short format. Keeper and bowler are fixed. The match radar, interception simulation and multiplayer delivery all use the same validated list.

Settings includes text commentary. The call uses the score at release for milestones, chase requirements and the winning runs. There is no voice track.

[Shot list](screenshots/shots.jpg) / [Field setup](screenshots/field.jpg) / [Mobile field setup](screenshots/field-mobile.jpg)

## Camera and motion study

The review sampled selected passages from the [YouTube broadcast camera match](https://www.youtube.com/watch?v=XHwvk8sDXB8&t=81s) and the [Steam trailer preview](https://store.steampowered.com/app/3468650/). No footage or third-party game models ship with Crease. Times below refer to the decoded presentation timestamps. The Steam preview is the short 8.62-second version.

| Source and time | Observation | Crease implementation |
| --- | --- | --- |
| YouTube 1:21.915 to 1:22.282 | Consecutive frames show the hands counter-swinging while the camera tracks the upper body. The player graphic stays fixed. | A slow camera arc and subtle shoulder movement sit behind stationary match controls. |
| YouTube 1:42.536 to 1:48.609 | The camera holds the set field and the run-up before tightening toward the striker. | The automatic bowling view keeps both ends visible and pushes forward during flight. |
| YouTube 1:48.809 to 1:49.376 | Across 18 consecutive frames at roughly 33 ms intervals, the batter drops the blade. The view cuts wider between 1:49.142 and 1:49.176. | The bowling camera cuts to a high angle on contact. The batting view follows the exit direction. |
| YouTube 1:49.710 to 1:51.912 | The frame moves into the outfield with a chasing player and the ball. | A fielder accelerates after a reaction delay and moves toward the predicted interception. |
| Steam preview 0:03.050 to 0:03.233 | Consecutive 60 fps frames show the back heel rising while the blade descends. | A front-foot drive bends the knees, transfers weight, turns the spine and guides both hands along the bat handle. |

## Simulation and assets

- The existing Three.js scene owns WebGL2 rendering. React owns the screens. GSAP handles the title entrance. The bowler uses a Three.js animation clip. Batter shirts use skinned geometry. The shoulders and legs use two-link inverse kinematics with grip and ground constraints. The players and stadium are procedural. Instanced spectators and team flags animate in the vertex shader. Boundary displays react to play, with umpire signals and keeper footwork driven by the delivery. There are no imported face scans, motion capture assets or GLBs.
- The deterministic 240 Hz ball integrator is shared by the renderer, predictions and room manager. It includes quadratic drag, spin drift, seam swing, bounce and rolling resistance. Rapier handles detached wickets when its WebAssembly module is available. A lightweight fallback covers early hits during loading.
- The timing window accounts for 100 ms of swing lead. Shot resolution uses a contact plane, finite blade width, estimated reach, effective bat mass and a restitution impulse. Ground runs use estimates for sprint and return times. The ball has a 36 mm radius and a minimum screen size for visibility. The coefficients are game tuning values and have not been fitted to tracking data.
- The default graphics preset adjusts resolution based on observed frame time. Low uses projected joint shadows. High permits a pixel ratio up to two on supported hardware. The twilight lighting uses a fixed sun and an HDR environment. GPU frame rates vary by machine.
- Run `npm test`, `npm run lint` and `npm run build` for simulation and room tests, strict type checking and a production bundle. The room test uses two in-process socket doubles. It checks the authoritative contact point, shared score and dismissal.

## Asset credits

Poly Haven supplies the local CC0 ground scans and environment lighting. See [Grass Ground](https://polyhaven.com/a/grass_ground), [Brown Mud Dry](https://polyhaven.com/a/brown_mud_dry) and [Venice Sunset](https://polyhaven.com/a/venice_sunset). The shot and tactics work draws on the [Cricket 26 patch notes](https://board.bigant.com/t/extended-patch-notes-25-june/4899) and the [field tactics discussion](https://board.bigant.com/t/hints-and-tips-thread/4955).

The UI bundles Barlow Condensed and Plus Jakarta Sans from Fontsource under the SIL Open Font License 1.1, plus seven national flags from flag-icons by Panayiotis Lipiridis under MIT. The West Indies emblem is text. See [asset notices](../public/asset-notices.txt). Existing roster data remains in `src/game/teams.ts`.
