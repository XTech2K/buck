// The moving effects that play once over the final score. All but the loose card are drawn on a canvas
// that covers the screen and lets clicks through, so that the buttons under it still work.

const COLORS = ['#f2b544', '#b8292f', '#2c7da0', '#3f8f5b', '#e07a3f', '#7b4fa3'];
const TURN = 2 * Math.PI;

const between = (low, high) => low + Math.random() * (high - low);
const pick = list => list[Math.floor(Math.random() * list.length)];
const clamp = (value, low, high) => Math.min(high, Math.max(low, value));

// Each effect starts with what is on the screen: c to draw with, its width and height, and the box that the
// card is in. It returns a function that draws one frame, from the seconds since the start and since the last
// frame, and returns whether there is more to come. That can also have a tap function, which gets each press.
const EFFECTS = {confetti, fireworks, cards, bucks, rain, snow, mosquitoes, rabbits, escape};

// 'loose' is the only one that moves the card itself
export const WINNING = ['confetti', 'fireworks', 'cards', 'bucks'];
export const LOSING = ['rain', 'snow', 'mosquitoes', 'loose'];

// For Hasenpfeffer, which is rabbit stew
export const RABBITS = 'rabbits';
export const ESCAPE = 'escape';

let stop = () => {};

/** Plays an effect until it ends or the pop-up closes. */
export function playEffect(name, popup, canvas) {
  stop();
  const ending = new AbortController();
  let frame = 0;
  let swing = null;
  stop = () => {
    ending.abort();
    cancelAnimationFrame(frame);
    swing?.cancel();
    popup.classList.remove('loose');
    canvas.hidden = true;
  };
  const {signal} = ending;
  popup.addEventListener('close', stop, {signal});
  if (name === 'loose') {
    popup.classList.add('loose');
    swing = swingCard(popup);
    swing.addEventListener('finish', stop, {signal});
    return;
  }

  canvas.hidden = false;
  const c = canvas.getContext('2d');
  const screen = {c};
  const fit = () => {
    const scale = Math.min(devicePixelRatio || 1, 2);
    Object.assign(screen, {width: innerWidth, height: innerHeight, card: popup.getBoundingClientRect()});
    canvas.width = innerWidth * scale;
    canvas.height = innerHeight * scale;
    c.scale(scale, scale);
  };
  fit();
  addEventListener('resize', fit, {signal});
  const draw = EFFECTS[name](screen);

  let ignoreClick = false;
  popup.addEventListener('pointerdown', event => {
    ignoreClick = false;
    // The buttons always work, even with a mosquito on them
    if (draw.tap?.(event.clientX, event.clientY) && !event.target.closest('button')) ignoreClick = true;
  }, {capture: true, signal});
  // Swatting a mosquito beside the card shouldn't close it
  popup.addEventListener('click', event => {
    // Clicks from the keyboard have no detail, and no pointerdown before them
    if (ignoreClick && event.detail > 0) event.stopImmediatePropagation();
    ignoreClick = false;
  }, {capture: true, signal});

  let last = null;
  let time = 0;
  const step = now => {
    // Frames stop while the page is in the background, so a long gap doesn't count
    const passed = last === null ? 0 : Math.min(0.04, (now - last) / 1000);
    last = now;
    time += passed;
    c.clearRect(0, 0, screen.width, screen.height);
    if (draw(time, passed)) frame = requestAnimationFrame(step);
    else stop();
  };
  frame = requestAnimationFrame(step);
}

/** Things that flutter down from above the screen. draw gets each one, with the canvas moved to where it is. */
function shower(screen, count, extra, draw) {
  const {c} = screen;
  const pieces = Array.from({length: Math.round(count * clamp(screen.width / 430, 1, 2.2))}, () => ({
    x: between(0, screen.width), y: between(-screen.height * 1.1, -20), fall: between(110, 210),
    sway: between(2, 5), phase: between(0, TURN), angle: between(0, TURN), spin: between(-3, 3), ...extra(),
  }));
  const step = (time, passed) => {
    for (const piece of pieces) {
      piece.y += piece.fall * passed;
      piece.x += Math.sin(time * piece.sway * 0.6 + piece.phase) * 36 * passed;
      piece.angle += piece.spin * passed;
      c.save();
      c.translate(piece.x, piece.y);
      draw(piece, time);
      c.restore();
    }
    return pieces.some(piece => piece.y < screen.height + 30);
  };
  return {pieces, step};
}

function confetti(screen) {
  const {c} = screen;
  return shower(screen, 190, () => ({color: pick(COLORS), size: between(7, 13)}), (piece, time) => {
    c.rotate(piece.angle);
    c.scale(1, Math.cos(time * piece.sway + piece.phase)); // Turning over as it falls
    c.fillStyle = piece.color;
    c.fillRect(-piece.size / 2, -3, piece.size, 6);
  }).step;
}

/** The antlered spade from mark.svg. */
function bucks(screen) {
  const {c} = screen;
  const antlers = new Path2D('M14.6 14.2C8.5 14 4.2 10.5 4.6 3.4M7 10.6C9 9 9.6 6.5 9.2 3.8M17.4 14.2C23.5 14 27.8 10.5 27.4 3.4M25 10.6C23 9 22.4 6.5 22.8 3.8');
  const spade = new Path2D('M16 11C12.5 16 7.5 18 7.5 22.3a4.3 4.3 0 0 0 7.4 3L13.4 29.5h5.2l-1.5-4.2a4.3 4.3 0 0 0 7.4-3C24.5 18 19.5 16 16 11z');
  const extra = () => ({size: between(0.8, 1.7), color: pick(['#d9951f', '#d9951f', '#2c7da0', '#b8292f']), fall: between(90, 180), spin: between(-1, 1)});
  return shower(screen, 46, extra, piece => {
    c.rotate(Math.sin(piece.angle) * 0.6);
    c.scale(piece.size, piece.size);
    c.translate(-16, -16);
    c.strokeStyle = c.fillStyle = piece.color;
    c.lineWidth = 2.3;
    c.lineCap = c.lineJoin = 'round';
    c.stroke(antlers);
    c.fill(spade);
  }).step;
}

function fireworks(screen) {
  const {c} = screen;
  const ROCKETS = 11;
  let launched = 0;
  let rockets = [];
  let sparks = [];

  function burst({x, y, color}) {
    const second = pick(COLORS);
    const size = between(0.8, 1.25);
    for (let i = 0; i < 64; i++) {
      const angle = i / 64 * TURN;
      const speed = between(110, 330) * size;
      sparks.push({x, y, dx: speed * Math.cos(angle), dy: speed * Math.sin(angle), color: i % 3 ? color : second, age: 0, life: between(0.9, 1.6)});
    }
  }

  return (time, passed) => {
    if (launched < ROCKETS && time > launched * 0.36) {
      launched++;
      rockets.push({x: between(0.12, 0.88) * screen.width, y: screen.height, top: between(0.1, 0.55) * screen.height, color: pick(COLORS)});
    }
    c.fillStyle = '#f2b544';
    for (const rocket of rockets) {
      rocket.y -= Math.max(520, screen.height * 0.8) * passed;
      c.fillRect(rocket.x - 1.5, rocket.y, 3, 14);
      if (rocket.y <= rocket.top) burst(rocket);
    }
    rockets = rockets.filter(rocket => rocket.y > rocket.top);
    c.lineWidth = 3.4;
    c.lineCap = 'round';
    for (const spark of sparks) {
      const slowing = 1 - 1.3 * passed;
      spark.age += passed;
      spark.dx *= slowing;
      spark.dy = spark.dy * slowing + 90 * passed;
      spark.x += spark.dx * passed;
      spark.y += spark.dy * passed;
      c.globalAlpha = clamp(2 - 2 * spark.age / spark.life, 0, 1);
      c.strokeStyle = spark.color;
      c.beginPath();
      c.moveTo(spark.x, spark.y);
      c.lineTo(spark.x - spark.dx * 0.06, spark.y - spark.dy * 0.06);
      c.stroke();
    }
    c.globalAlpha = 1;
    sparks = sparks.filter(spark => spark.age < spark.life);
    return launched < ROCKETS || rockets.length > 0 || sparks.length > 0;
  };
}

/** Aces and jacks, the cards that matter most, that bounce down the screen and land in a heap along the bottom, which then drops out of sight. */
function cards(screen) {
  const {c} = screen;
  const DECK = ['A', 'J', 'A', 'J'].flatMap(rank => ['\u2660', '\u2665', '\u2663', '\u2666'].map(suit => ({rank, suit})));
  const DEAL = 0.13; // Seconds between cards
  const LEAVE = 5.4;
  const TRAIL = 5; // How many places behind it each card is still seen in
  const size = clamp(screen.width / 430, 1, 1.6);
  const [width, height] = [44 * size, 61 * size];
  const bouncing = [];

  function drawCard({rank, suit}, [x, y, angle], alpha) {
    c.save();
    c.globalAlpha = alpha;
    c.translate(x, y);
    c.rotate(angle);
    c.fillStyle = '#fbf7ec';
    c.strokeStyle = '#1d3b4c';
    c.lineWidth = 1;
    c.beginPath();
    c.roundRect(-width / 2, -height / 2, width, height, 5 * size);
    c.fill();
    c.stroke();
    c.fillStyle = '\u2665\u2666'.includes(suit) ? '#b8292f' : '#1b2429';
    c.textAlign = 'center';
    c.font = `700 ${20 * size}px system-ui, sans-serif`;
    c.fillText(rank, 0, -6 * size);
    c.font = `${26 * size}px system-ui, sans-serif`;
    c.fillText(suit + '\uFE0E', 0, 21 * size);
    c.restore();
  }

  function move(card, passed) {
    // Later cards land on top of earlier ones
    const floor = screen.height - height * (0.4 + 0.45 * card.order / DECK.length);
    card.dy += 1500 * size * passed;
    card.x += card.dx * passed;
    card.y += card.dy * passed;
    card.angle += (card.rest - card.angle) * 2 * passed;
    if (card.x < width / 2 || card.x > screen.width - width / 2) {
      card.x = clamp(card.x, width / 2, screen.width - width / 2);
      card.dx *= -1;
    }
    if (card.y < floor || card.dy < 0) return;
    card.y = floor;
    card.dx *= 0.7;
    card.dy *= -0.55;
    // The last bounces are too small to see
    if (card.dy > -90) card.dx = card.dy = 0;
  }

  return (time, passed) => {
    while (bouncing.length < DECK.length && time > bouncing.length * DEAL) {
      const order = bouncing.length;
      // Spread evenly, but not dealt from left to right
      const x = screen.width * (0.06 + 0.88 * (order * 7 % DECK.length) / (DECK.length - 1));
      bouncing.push({...DECK[order], order, x, y: -height, dx: pick([-1, 1]) * between(30, 130) * size, dy: 0, angle: between(-2, 2), rest: between(-0.5, 0.5), trail: [], wait: 0});
    }
    const drop = Math.max(0, time - LEAVE) ** 2 * 900;
    for (const card of bouncing) {
      move(card, passed);
      card.wait += passed;
      if (card.wait > 0.03) {
        card.wait = 0;
        card.trail = [...card.trail, [card.x, card.y, card.angle]].slice(-TRAIL);
      }
      if (card.dy) card.trail.forEach((place, i) => drawCard(card, place, 0.1 + 0.08 * i));
      drawCard(card, [card.x, card.y + drop, card.angle], 1);
    }
    return drop < height * 2;
  };
}

/** A sad cloud that hangs over the card. */
function rain(screen) {
  const {c} = screen;
  const SECONDS = 9;
  const drops = Array.from({length: 70}, () => ({across: Math.random(), down: Math.random(), speed: between(0.9, 1.3)}));
  const PUFFS = [[-52, 8, 24], [-22, -10, 32], [18, -14, 36], [52, 6, 26], [0, 12, 30]];
  return (time, passed) => {
    const {card} = screen;
    const x = card.left + card.width / 2 + Math.sin(time * 0.8) * card.width * 0.16;
    const y = Math.max(52, card.top + 22) + Math.sin(time * 2) * 3;
    const shown = clamp(Math.min(time, SECONDS - time) / 0.8, 0, 1);
    c.strokeStyle = '#3f7fa6';
    c.lineWidth = 2;
    c.lineCap = 'round';
    for (const drop of time > 0.7 ? drops : []) {
      drop.down = (drop.down + drop.speed * passed) % 1;
      const dropX = x - 78 + drop.across * 156 - drop.down * 18;
      const dropY = y + 18 + drop.down * Math.min(420, screen.height * 0.62);
      c.globalAlpha = shown * (1 - drop.down * 0.75);
      c.beginPath();
      c.moveTo(dropX, dropY);
      c.lineTo(dropX - 3, dropY + 12);
      c.stroke();
    }
    c.globalAlpha = shown;
    for (const [color, lower] of [['#5d7480', 4], ['#93a9b4', 0]]) {
      c.fillStyle = color;
      c.beginPath();
      for (const [across, down, radius] of PUFFS) {
        c.moveTo(x + across + radius, y + down + lower);
        c.arc(x + across, y + down + lower, radius, 0, TURN);
      }
      c.fill();
    }
    c.strokeStyle = '#2f444f';
    c.lineWidth = 2.5;
    c.beginPath();
    for (const eye of [-10, 12]) {
      c.moveTo(x + eye, y - 6);
      c.lineTo(x + eye, y);
    }
    c.moveTo(x - 9, y + 14);
    c.quadraticCurveTo(x + 1, y + 5, x + 11, y + 14);
    c.stroke();
    c.globalAlpha = 1;
    return time < SECONDS;
  };
}

/** Snow that piles up along the top of the card, then melts. */
function snow(screen) {
  const {c} = screen;
  const SECONDS = 15;
  const LAST = 40;
  const depths = new Array(LAST + 1).fill(0); // Along the top of the card, from left to right
  const extra = () => ({fall: between(60, 130) * clamp(screen.height / 660, 1, 1.5), size: between(2.5, 6), spin: between(-1, 1), landed: false});
  const flakes = shower(screen, 230, extra, flake => {
    c.rotate(flake.angle);
    c.strokeStyle = '#8fb4c8'; // Dark enough to see on the paper
    c.lineWidth = 1.4;
    c.beginPath();
    for (let i = 0; i < 3; i++) {
      c.rotate(TURN / 6);
      c.moveTo(-flake.size, 0);
      c.lineTo(flake.size, 0);
    }
    c.stroke();
  });
  return (time, passed) => {
    const {card} = screen;
    flakes.step(time, passed);
    // A tall card has little room above it
    const deepest = clamp(card.top - 2, 12, 30);
    for (const flake of flakes.pieces) {
      if (flake.landed || flake.y < card.top) continue;
      flake.landed = true;
      const middle = Math.round((flake.x - card.left) / card.width * LAST);
      if (middle < 0 || middle > LAST) continue;
      for (let i = Math.max(0, middle - 3); i <= Math.min(LAST, middle + 3); i++) {
        depths[i] = Math.min(deepest, depths[i] + (4 - Math.abs(i - middle)) * 0.42);
      }
    }
    const edge = card.top + 7;
    const drips = Math.min(16, Math.max(...depths));
    const top = depths.map((depth, i) => [card.left + i / LAST * card.width, card.top + 3 - depth * Math.min(1, 0.35 + Math.sin(i / LAST * Math.PI))]);
    c.globalAlpha = clamp((SECONDS - time) / 1.5, 0, 1);
    c.fillStyle = '#eef6fa';
    c.beginPath();
    c.moveTo(card.left - 3, edge);
    for (let i = 0; i < LAST; i++) c.quadraticCurveTo(...top[i], (top[i][0] + top[i + 1][0]) / 2, (top[i][1] + top[i + 1][1]) / 2);
    c.lineTo(card.right + 3, edge);
    for (let i = 8; i >= 0; i--) c.quadraticCurveTo(card.left + (i + 0.5) / 9 * card.width, edge + drips * (i % 2 ? 0.7 : 0.35), card.left + i / 9 * card.width, edge);
    c.fill();
    c.globalAlpha = 1;
    return time < SECONDS;
  };
}

/** Mosquitoes that wander around until they are swatted, or leave by themselves. */
function mosquitoes(screen) {
  const {c} = screen;
  const LEAVE = 13;
  let now = 0;
  let swarm = Array.from({length: 4}, (_, i) => ({
    x: i % 2 ? screen.width + 20 : -20, y: between(0.2, 0.8) * screen.height,
    phase: between(0, 9), pace: between(0.75, 1.25), facing: 1, swatted: null,
  }));

  function fly(bug, time, passed) {
    const across = 0.5 + 0.42 * Math.sin(time * 0.9 * bug.pace + bug.phase) * Math.cos(time * 0.37 + bug.phase * 2);
    const down = 0.5 + 0.4 * Math.sin(time * 0.7 * bug.pace + bug.phase * 3);
    const goal = time > LEAVE ? (bug.x < screen.width / 2 ? -200 : screen.width + 200) : screen.card.left + across * screen.card.width;
    const before = bug.x;
    bug.x += (goal - bug.x) * 1.8 * passed + between(-1.5, 1.5);
    bug.y += (screen.card.top + down * screen.card.height - bug.y) * 1.8 * passed + between(-1.5, 1.5);
    if (Math.abs(bug.x - before) > 0.6) bug.facing = Math.sign(bug.x - before);
  }

  function drawBug(bug, time) {
    c.save();
    c.translate(bug.x, bug.y);
    c.scale(bug.facing * 1.5, 1.5);
    c.lineCap = 'round';
    c.fillStyle = 'rgb(150 180 195 / .75)';
    for (const wing of [-0.5, 0.35]) {
      c.save();
      c.translate(0, -3);
      c.rotate(wing + Math.sin(time * 70) * 0.35);
      c.beginPath();
      c.ellipse(-2, -8, 3, 8, 0, 0, TURN);
      c.fill();
      c.restore();
    }
    c.strokeStyle = c.fillStyle = '#6b5a4a';
    c.lineWidth = 3;
    c.beginPath();
    c.moveTo(1, 0);
    c.lineTo(-10, 4);
    c.stroke();
    c.beginPath();
    c.arc(4, -1, 3, 0, TURN);
    c.fill();
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(6, 0);
    c.lineTo(13, 5);
    for (const leg of [-5, -1, 3]) {
      c.moveTo(leg, 2);
      c.lineTo(leg - 3, 7);
      c.lineTo(leg - 1, 13);
    }
    c.stroke();
    c.restore();
  }

  function drawSplat({x, y, phase, swatted}, time) {
    c.globalAlpha = clamp(1 - (time - swatted) / 1.6, 0, 1);
    c.fillStyle = '#b8292f';
    c.beginPath();
    c.arc(x, y, 6, 0, TURN);
    for (let i = 0; i < 6; i++) c.arc(x + 13 * Math.cos(i + phase), y + 13 * Math.sin(i + phase), 2.2, 0, TURN);
    c.fill();
    c.globalAlpha = 1;
  }

  const step = (time, passed) => {
    now = time;
    for (const bug of swarm) {
      if (bug.swatted !== null) {
        drawSplat(bug, time);
        continue;
      }
      fly(bug, time, passed);
      drawBug(bug, time);
    }
    swarm = swarm.filter(bug => bug.swatted === null || time - bug.swatted < 1.6);
    return swarm.length > 0 && time < LEAVE + 3;
  };
  step.tap = (x, y) => {
    const bug = swarm.find(bug => bug.swatted === null && Math.hypot(bug.x - x, bug.y - y) < 34);
    if (bug) bug.swatted = now;
    return bug !== undefined;
  };
  return step;
}

/** A rabbit facing right, with its feet at x and y. hop goes from 0 on the ground to 1 at the top of a jump. */
function drawRabbit(c, {x, y, size, facing, color}, hop) {
  const shape = (color, ...ovals) => {
    c.fillStyle = color;
    c.beginPath();
    for (const [across, down, width, height, angle = 0] of ovals) {
      c.moveTo(across + width * Math.cos(angle), down + width * Math.sin(angle));
      c.ellipse(across, down, width, height, angle, 0, TURN);
    }
    c.fill();
  };
  const leaping = hop > 0.25;
  const lean = -0.2 - hop * 0.6; // The ears blow back
  const ear = (across, angle) => [across + 11 * Math.sin(angle), -24 - 11 * Math.cos(angle), 2.8, 10, angle];
  const parts = [
    ear(12, lean - 0.15), ear(16, lean + 0.15),
    [0, -12, 15, 9, -0.12], [-8, -11, 9.5, 9], [15, -20, 7.5, 6.5, 0.2],
    ...leaping ? [[-18, -4, 8, 2.7, -0.5], [17, -7, 7, 2.4, 0.5]] : [[-7, -2.5, 8.5, 2.7], [11, -2.5, 5.5, 2.4]],
  ];
  c.save();
  c.translate(x, y);
  c.scale(facing * size, size);
  // An outline that shows on both the paper and the dark table
  shape('#fbf7ec', ...parts.map(([across, down, width, height, angle]) => [across, down, width + 1.3, height + 1.3, angle]), [-19, -14, 5.6, 5.6]);
  shape(color, ...parts);
  shape('#e9e2d0', [-19, -14, 4.3, 4.3]);
  shape('#1b2429', [17.5, -21, 1.4, 1.4], [22, -18.5, 1.3, 1]);
  c.restore();
}

const FUR = ['#8a6a4c', '#a98660', '#6f655d', '#94908a', '#5b4636'];

/** Rabbits everywhere, for Hasenpfeffer. */
function rabbits(screen) {
  const {c} = screen;
  const COUNT = Math.round(24 * clamp(screen.width / 430, 1, 1.8));
  // From the top down, so that nearer ones are drawn over farther ones
  const herd = Array.from({length: COUNT}, (_, i) => ({
    lane: 0.1 + 0.88 * (i + 1) / COUNT, color: pick(FUR), size: 1.05 + 0.75 * i / COUNT, facing: 1,
    delay: between(0, 5), speed: between(0.27, 0.42), rate: between(5.5, 7.5), phase: between(0, Math.PI),
  }));
  return time => {
    let more = false;
    for (const rabbit of herd) {
      const running = time - rabbit.delay;
      const x = -50 + running * rabbit.speed * Math.max(430, screen.width * 0.7);
      if (x < screen.width + 60) more = true;
      if (running < 0) continue;
      const hop = Math.abs(Math.sin(running * rabbit.rate + rabbit.phase));
      drawRabbit(c, {...rabbit, x, y: rabbit.lane * screen.height - hop * 24 * rabbit.size}, hop);
    }
    return more;
  };
}

/** A stew pot that the rabbits jump out of, for a Hasenpfeffer that was missed. */
function escape(screen) {
  const {c} = screen;
  const SECONDS = 10;
  const PEEK = 1.1; // How long each one looks around before it jumps
  const LEAP = 0.75;
  const runaways = [1, 3, 5].map((start, i) => ({start, facing: i % 2 ? -1 : 1, color: FUR[i], size: 1.7}));

  /** The outside of the pot, below its rim. */
  function drawFront(x, rim) {
    c.fillStyle = '#26323a';
    c.beginPath();
    c.moveTo(x - 70, rim);
    c.bezierCurveTo(x - 88, rim + 85, x - 50, rim + 100, x, rim + 100);
    c.bezierCurveTo(x + 50, rim + 100, x + 88, rim + 85, x + 70, rim);
    c.ellipse(x, rim, 70, 15, 0, 0, Math.PI);
    c.fill();
    c.strokeStyle = '#5d7480';
    c.lineWidth = 5;
    c.beginPath();
    c.ellipse(x, rim, 70, 15, 0, 0, Math.PI);
    c.stroke();
    c.lineWidth = 6;
    c.beginPath();
    for (const side of [-1, 1]) {
      c.moveTo(x + side * 76, rim + 24);
      c.quadraticCurveTo(x + side * 100, rim + 26, x + side * 78, rim + 48);
    }
    c.stroke();
  }

  function drawBack(x, rim, time) {
    c.strokeStyle = '#a9bcc5';
    c.lineWidth = 5;
    c.lineCap = 'round';
    for (const [i, across] of [-34, 0, 34].entries()) {
      c.globalAlpha = 0.45 + 0.25 * Math.sin(time * 2 + i);
      c.beginPath();
      for (let up = 0; up <= 60; up += 6) c.lineTo(x + across + 7 * Math.sin(up / 10 - time * 4 + i), rim - 18 - up);
      c.stroke();
    }
    c.globalAlpha = 1;
    c.fillStyle = '#a2562b';
    c.strokeStyle = '#5d7480';
    c.beginPath();
    c.ellipse(x, rim, 70, 15, 0, 0, TURN);
    c.fill();
    c.stroke();
    c.fillStyle = '#e07a3f';
    c.beginPath();
    for (let i = 0; i < 5; i++) {
      const across = -44 + i * 22;
      const bubble = 2 + 3 * Math.abs(Math.sin(time * 3 + i * 1.7));
      c.moveTo(x + across + bubble, rim + 4 * (i % 2));
      c.arc(x + across, rim + 4 * (i % 2), bubble, 0, TURN);
    }
    c.fill();
  }

  return time => {
    const x = screen.width / 2;
    const floor = screen.height - 8;
    // The pot comes up from below the screen, and goes back down
    const shown = clamp(Math.min(time, SECONDS - time) / 0.6, 0, 1);
    const rim = floor - 100 + (1 - shown) * 180;
    drawBack(x, rim, time);
    const loose = [];
    for (const rabbit of runaways) {
      const waited = time - rabbit.start;
      if (waited < 0) continue;
      if (waited < PEEK) {
        const up = clamp(waited / 0.3, 0, 1);
        c.save();
        // Only the part above the stew
        c.beginPath();
        c.rect(0, 0, screen.width, rim + 6);
        c.clip();
        drawRabbit(c, {...rabbit, x: x - 14 * rabbit.facing, y: rim + 68 - 40 * up}, 0);
        c.restore();
        continue;
      }
      const flying = Math.min(1, (waited - PEEK) / LEAP);
      const running = Math.max(0, waited - PEEK - LEAP);
      const hop = running ? Math.abs(Math.sin(running * 7)) : 4 * flying * (1 - flying);
      const from = rim + 28;
      loose.push([{
        ...rabbit,
        x: x + rabbit.facing * (-14 + flying * 150 + running * 260),
        y: running ? floor - hop * 38 : from + (floor - from) * flying - hop * 150,
      }, hop]);
    }
    drawFront(x, rim);
    for (const rabbit of loose) drawRabbit(c, ...rabbit);
    return time < SECONDS;
  };
}

/** Swings the card from the tack in its corner, then puts it straight. */
function swingCard(popup) {
  const at = (degrees, offset, easing = 'ease-in-out') => ({transform: `rotate(${degrees}deg)`, offset, easing});
  return popup.animate([at(0, 0, 'ease-in'), at(17, 0.12), at(7, 0.22), at(13, 0.32), at(9, 0.42), at(10, 0.8), at(0, 1)], {duration: 6500});
}
