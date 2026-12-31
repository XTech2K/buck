**Warning: Spoilers ahead**

This lists everything that can happen on the final score at the end of a game. It's more fun to find out by playing.

# Trying out the celebrations
Open `/?celebrate` to see a made-up final score with random celebrations. New game shows another.

To choose, add names from the lists below, separated by commas, such as `/?celebrate=snow` or `/?celebrate=confetti,crown,comeback`. Anything that isn't named is random.

| Effects for the winners | |
|---|---|
| `confetti` | Confetti |
| `fireworks` | Fireworks |
| `cards` | Bouncing aces and jacks |
| `bucks` | A shower of antlered spades |
| `win` | Any of these |

| Effects for the losers | |
|---|---|
| `rain` | A rain cloud |
| `snow` | Snow that piles up on the card |
| `mosquitoes` | Mosquitoes to swat |
| `loose` | The card comes loose and swings |
| `lose` | Any of these |

| Hasenpfeffer | |
|---|---|
| `rabbits` | It was made, so there are rabbits everywhere |
| `escape` | It was missed, so the rabbits jump out of the stew pot |

Both teams see the Hasenpfeffer effects in place of the usual ones. Add `win` or `lose` to choose which team's note to see, such as `/?celebrate=escape,lose`.

| Pen marks and faces | |
|---|---|
| `circle`, `starburst`, `crown` | Around the winning score |
| `smiley`, `antlers` | The winners' face, with a sad one for the losers |
| `angel` | An angel for the winners and a devil for the losers |

| Kinds of game, which change the note | |
|---|---|
| `usual` | Nothing out of the ordinary |
| `comeback` | The winners were in the hole at some point |
| `close` | The winners won by one or two points |
| `runaway` | The losers finished in the hole |

Nothing moves on a device that is set to reduce motion. The names are defined in `cloudflare/public/celebrate.js` and `cloudflare/public/effects.js`.
