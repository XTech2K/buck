// Squeezes the table up while this player bids, so that their cards fit on the screen
// below the buttons, and opens it again afterwards. Everything glides between its two places.

const DURATION = 1000; // Less than the time a bot takes to move, so that its bid doesn't come partway through

let end = 0; // When the latest change will have finished

/** Whether this player has the bid buttons, which need some of the table's space. */
const needsSpace = game => game.phase === 'bidding' && game.waiting_on.includes(game.player);

const byId = id => document.getElementById(id);

/** What moves, by names that still fit after the players are drawn again. */
function movingParts() {
  const players = [...document.querySelectorAll('#table .player')].map((node, position) => [position, node]);
  return new Map([...players, ...['status', 'hand', 'hand-help'].map(id => [id, byId(id)])]);
}

/** Where everything is now, which can be partway through a change. */
function measure() {
  return {
    height: getComputedStyle(byId('table'), '::before').height,
    places: new Map([...movingParts()].map(([name, node]) => [name, node.getBoundingClientRect()])),
  };
}

/** Calls draw, which draws this game, and animates the change if that squeezes or opens the table. */
export function drawSqueezed(game, draw) {
  const section = byId('game');
  const squeezed = needsSpace(game);
  const changing = section.classList.contains('squeezed') !== squeezed;
  const now = performance.now();
  // Another player's move can also arrive partway through, and then the rest of the change carries on
  const animated = (changing || now < end) && section.checkVisibility() && !matchMedia('(prefers-reduced-motion: reduce)').matches;
  const before = animated ? measure() : null;
  draw();
  section.classList.toggle('squeezed', squeezed);
  if (!animated) return;

  if (changing) end = now + DURATION;
  const options = {id: 'squeeze', duration: end - now, easing: changing ? 'cubic-bezier(.4, 0, .15, 1)' : 'ease-out'};
  const parts = movingParts();
  for (const animation of [...parts.values(), byId('table')].flatMap(node => node.getAnimations({subtree: node.id === 'table'}))) {
    if (animation.id === 'squeeze') animation.cancel();
  }
  const after = measure();
  byId('table').animate({height: [before.height, after.height]}, {...options, pseudoElement: '::before'});
  for (const [name, node] of parts) {
    const from = before.places.get(name);
    const to = after.places.get(name);
    if (!from) continue;
    // By their centers, since a player's box can change width. The prompt starts at the left
    const x = name === 'status' ? from.left - to.left : from.left + from.width / 2 - to.left - to.width / 2;
    node.animate({transform: [`translate(${x}px, ${from.top - to.top}px)`, 'none']}, options);
  }
  if (!changing) return;
  // These only have a place in one of the two layouts, so they appear once there is room for them.
  // Buttons can't be pressed before they can be seen
  for (const node of [byId('actions'), byId('pass'), document.querySelector('#table .trick')]) {
    node.animate([
      {opacity: 0, pointerEvents: 'none'},
      {opacity: 0, pointerEvents: 'none', offset: .54},
      {opacity: 0, pointerEvents: 'auto', offset: .55},
      {opacity: 1, pointerEvents: 'auto'},
    ], options);
  }
}
