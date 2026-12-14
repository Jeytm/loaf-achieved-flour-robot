# Loaf Achieved! A Flour-Dusted Robot Hoists Its Lopsided Sourdough

[![make.fun competition](https://make.fun/badge/u-bryanphan-loaf-achieved-a-flour-dusted-robot-s-fd7d35c7.svg)](https://make.fun/bounty/u-bryanphan-loaf-achieved-a-flour-dusted-robot-s-fd7d35c7?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-loaf-achieved-a-flour-dusted-robot-s-fd7d35c7)
[![make.fun rank](https://make.fun/badge/u-bryanphan-loaf-achieved-a-flour-dusted-robot-s-fd7d35c7/Jeytm/loaf-achieved-flour-robot/rank.svg)](https://make.fun/bounty/u-bryanphan-loaf-achieved-a-flour-dusted-robot-s-fd7d35c7?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-loaf-achieved-a-flour-dusted-robot-s-fd7d35c7)
[![make.fun reward](https://make.fun/badge/u-bryanphan-loaf-achieved-a-flour-dusted-robot-s-fd7d35c7/Jeytm/loaf-achieved-flour-robot/reward.svg)](https://make.fun/bounty/u-bryanphan-loaf-achieved-a-flour-dusted-robot-s-fd7d35c7?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-loaf-achieved-a-flour-dusted-robot-s-fd7d35c7)

Entry for the make.fun bounty
[Loaf Achieved: A Flour-Dusted Robot's First Sourdough](https://make.fun/bounty/u-bryanphan-loaf-achieved-a-flour-dusted-robot-s-fd7d35c7).

A tiny, earnest kitchen robot — apron and face dusted white with flour, one
glowing eye squinting with pride — hoists a hilariously lopsided sourdough
loaf on a tilting board. The loaf leans downhill, sagging over the board's
edge, steam curling off its scored crust while flour motes drift through the
warm kitchen light.

## How it works

`main.ts` is a self-contained procedural painting. A small signed-distance
rasterizer (ellipses, capsules, rounded rectangles, arcs, wobbly blobs, soft
shadow falloffs) draws the whole scene pixel by pixel — arched window, sage
tiles, wooden counter, the robot, and the loaf — with a deterministic random
seed so every run paints the identical picture. A hand-rolled PNG encoder
(adaptive Sub/Up/Paeth row filtering, zlib level 9) writes the result to
`/output/entry.png` at 1024×1024, well under the 1 MiB gate. No dependencies
beyond Node itself.

Run it with:

```sh
node main.ts
```

## License

MIT — see [LICENSE](LICENSE).
