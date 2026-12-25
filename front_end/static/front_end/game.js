'use strict';

// Draws whatever the server says this player can see, and sends their moves.
// The server decides what is allowed: 'moves' lists every legal move for this player.

const page = document.getElementById('game');
const statusLine = document.getElementById('status');
const errorLine = document.getElementById('error');
const token = document.querySelector('[name=csrfmiddlewaretoken]').value;

const POLL_MS = 1500;
const HIDDEN_POLL_MS = 15000;
const RANKS = {9: ['9', 'Nine'], t: ['10', 'Ten'], j: ['J', 'Jack'], q: ['Q', 'Queen'], k: ['K', 'King'], a: ['A', 'Ace']};
const SUITS = {
  s: ['\u2660\uFE0E', 'spades'], h: ['\u2665\uFE0E', 'hearts'],
  c: ['\u2663\uFE0E', 'clubs'], d: ['\u2666\uFE0E', 'diamonds'],
};

let drawn = '';
let moving = false;
let timer = null;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function bidName(bid) {
  if (bid === 'pass') return 'Pass';
  if (bid === '48') return 'Hasenpfeffer (48)';
  if (bid.endsWith('h')) return bid.slice(0, -1) + ' No Trump';
  if (bid.endsWith('l')) return bid.slice(0, -1) + ' Low';
  return bid;
}

function cardNode(card, tag) {
  const [rank, suit] = card;
  const node = el(tag, 'card' + ('hd'.includes(suit) ? ' red' : ''));
  node.append(el('span', '', RANKS[rank][0]), el('span', '', SUITS[suit][0]));
  for (const part of node.children) part.setAttribute('aria-hidden', 'true');
  node.setAttribute('aria-label', RANKS[rank][1] + ' of ' + SUITS[suit][1]);
  if (tag !== 'button') node.setAttribute('role', 'img');
  return node;
}

function teamNames(game, team) {
  return game.names[team] + ' and ' + game.names[team + 2];
}

function signed(points) {
  return points > 0 ? '+' + points : String(points);
}

function describe(game) {
  const waiting = game.waiting_on.filter(seat => seat !== game.player).map(seat => game.names[seat]).join(' and ');
  const yours = game.waiting_on.includes(game.player);
  const bidder = game.highest_bidder;
  const who = bidder === game.player ? 'You' : game.names[bidder];
  const contract = () => bidName(game.winning_bid) + (game.trump ? ' in ' + SUITS[game.trump][1] : '');

  switch (game.phase) {
    case 'bidding':
      return yours ? 'Your turn to bid' : 'Waiting for ' + waiting + ' to bid';
    case 'trump':
      return yours ? 'You won the bid. Choose trump' : 'Waiting for ' + waiting + ' to choose trump';
    case 'going_along':
      return who + ' bid ' + contract() + '. ' + (yours ? 'Will you go along?' : 'Waiting for ' + waiting + ' to go along or fold');
    case 'exchange':
      return yours ? 'Choose a card to give your partner' : 'Waiting for ' + waiting + ' to choose a card to exchange';
    case 'playing':
      if (yours) return 'Your turn to play a card';
      return (game.sitting_out === game.player ? 'You sit this round out. ' : '') + 'Waiting for ' + waiting + ' to play';
  }
  const team = bidder % 2;
  const result = game.folded
    ? teamNames(game, 1 - team) + ' folded, so ' + teamNames(game, team) + ' get their bid of ' + contract()
    : teamNames(game, team) + (game.made_bid ? ' made' : ' missed') + ' their bid of ' + contract();
  return result + (game.winning_team === null ? '' : '. ' + teamNames(game, game.winning_team) + ' win the game!');
}

function drawScores(game) {
  const over = game.phase === 'round_over' || game.phase === 'game_over';
  const body = document.getElementById('scores');
  body.replaceChildren(...[game.player % 2, 1 - game.player % 2].map(team => {
    const row = el('tr');
    const name = el('th', '', teamNames(game, team));
    name.scope = 'row';
    row.append(name, el('td', '', over ? signed(game.round_points[team]) : ''),
      el('td', '', game.taken[team]), el('td', 'points', game.scores[team]));
    return row;
  }));
  const bid = game.winning_bid && game.phase !== 'bidding'
    ? 'Bid: ' + bidName(game.winning_bid) + ' by ' + game.names[game.highest_bidder] : '';
  const trump = game.trump ? 'Trump: ' + SUITS[game.trump][0] + ' ' + SUITS[game.trump][1] : '';
  document.getElementById('contract').textContent = [bid, trump].filter(Boolean).join('. ');
}

function drawTable(game) {
  const position = seat => (seat - game.player + 4) % 4;
  const players = game.names.map((name, seat) => {
    const node = el('div', 'player at-' + position(seat) + (game.waiting_on.includes(seat) ? ' turn' : ''));
    node.append(el('strong', '', name + (seat === game.player ? ' (you)' : '')));
    node.append(el('span', '', game.bids[seat] ? 'Bid: ' + bidName(game.bids[seat]) : 'No bid yet'));
    if (seat === game.dealer) node.append(el('span', '', 'Dealer'));
    if (seat === game.sitting_out) node.append(el('span', '', 'Sitting out'));
    if (game.going_along[seat]) node.append(el('span', '', game.going_along[seat] === 'y' ? 'Going along' : 'Folded'));
    if (game.away[seat]) node.append(el('span', 'away', 'Away'));
    return node;
  });

  // The finished trick stays on the table until the next card is played
  const started = game.trick && game.trick.some(Boolean);
  const cards = started ? game.trick : game.last_trick;
  const trick = el('div', 'trick' + (started ? '' : ' done'));
  if (cards) {
    cards.forEach((card, seat) => {
      if (!card) return;
      const node = cardNode(card, 'div');
      node.classList.add('p' + position(seat));
      if (!started && seat === game.leader) node.classList.add('won');
      trick.append(node);
    });
  }
  document.getElementById('table').replaceChildren(...players, trick);
}

function moveButton(text, action, value, quiet) {
  const button = el('button', quiet ? 'quiet' : '', text);
  button.dataset.value = value;
  button.addEventListener('click', () => send(page.dataset.move, {action, value}));
  return button;
}

function drawActions(game) {
  const buttons = [];
  if (game.phase === 'bidding') {
    // Passing comes last, and the rest go from low to high
    const bids = [...game.moves].sort((a, b) => (a === 'pass') - (b === 'pass'));
    buttons.push(...bids.map(bid => moveButton(bidName(bid), 'bidding', bid, bid === 'pass')));
  } else if (game.phase === 'trump') {
    buttons.push(...game.moves.map(suit => moveButton(SUITS[suit][0] + ' ' + SUITS[suit][1], 'trump', suit)));
  } else if (game.phase === 'going_along') {
    buttons.push(...game.moves.map(answer => moveButton(answer === 'y' ? 'Go along' : 'Fold', 'going_along', answer, answer === 'n')));
  } else if (game.phase === 'round_over') {
    const button = el('button', '', 'Deal next round');
    button.addEventListener('click', () => send(page.dataset.next, {}));
    buttons.push(button);
  }
  document.getElementById('actions').replaceChildren(...buttons);
}

function drawHand(game) {
  const choosing = ['playing', 'exchange'].includes(game.phase) && game.moves.length > 0;
  const hand = document.getElementById('hand');
  hand.classList.toggle('idle', !choosing);
  hand.replaceChildren(...game.hand.map(card => {
    const node = cardNode(card, 'button');
    node.dataset.value = card;
    node.disabled = !choosing || !game.moves.includes(card);
    node.addEventListener('click', () => send(page.dataset.move, {action: game.phase, value: card}));
    return node;
  }));
}

function draw(game) {
  const json = JSON.stringify(game);
  if (json === drawn) return;
  drawn = json;
  const focused = document.activeElement && document.activeElement.dataset.value;
  drawScores(game);
  drawTable(game);
  drawActions(game);
  drawHand(game);
  const text = describe(game);
  if (statusLine.textContent !== text) statusLine.textContent = text;
  document.title = (game.moves.length ? 'Your turn: ' : '') + 'Buck game ' + page.dataset.code;
  if (focused) {
    const again = page.querySelector('[data-value="' + focused + '"]:not(:disabled)');
    if (again) again.focus();
  }
}

async function send(url, values) {
  if (moving) return;
  moving = true;
  clearTimeout(timer);
  errorLine.textContent = '';
  try {
    const response = await fetch(url, {method: 'POST', headers: {'X-CSRFToken': token}, body: new URLSearchParams(values)});
    const result = await response.json();
    if (response.ok) draw(result);
    // Someone else dealing first isn't a mistake
    else if (url !== page.dataset.next) errorLine.textContent = result.error;
  } catch (error) {
    errorLine.textContent = "That didn't reach the server. Please try again.";
  }
  moving = false;
  poll();
}

async function poll() {
  clearTimeout(timer);
  try {
    const response = await fetch(page.dataset.state);
    if (response.status === 403) {
      // Someone else has taken this seat, and the game page explains what to do
      window.location.assign(page.dataset.page);
      return;
    }
    if (!response.ok) throw new Error('status ' + response.status);
    const game = await response.json();
    // A move made in the meantime has newer news
    if (!moving) draw(game);
    if (errorLine.dataset.offline) {
      errorLine.textContent = '';
      delete errorLine.dataset.offline;
    }
  } catch (error) {
    errorLine.textContent = 'Connection lost. Trying again...';
    errorLine.dataset.offline = 'true';
  }
  clearTimeout(timer);
  if (!moving) timer = setTimeout(poll, document.hidden ? HIDDEN_POLL_MS : POLL_MS);
}

document.addEventListener('visibilitychange', () => { if (!document.hidden && !moving) poll(); });
poll();
