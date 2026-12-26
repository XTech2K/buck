// Draws the card table from what the server says this player can see. The server decides what is
// allowed: 'moves' lists every legal move for this player.

const RANKS = {9: ['9', 'Nine'], t: ['10', 'Ten'], j: ['J', 'Jack'], q: ['Q', 'Queen'], k: ['K', 'King'], a: ['A', 'Ace']};
const SUITS = {
  s: ['\u2660\uFE0E', 'spades'], h: ['\u2665\uFE0E', 'hearts'],
  c: ['\u2663\uFE0E', 'clubs'], d: ['\u2666\uFE0E', 'diamonds'],
};

export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function bidName(bid) {
  if (bid === 'pass') return 'Pass';
  if (bid === '48') return 'Hasenpfeffer (48)';
  if (bid.endsWith('h')) return bid.slice(0, -1) + ' High';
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

/** A button that adds or removes a bot. It isn't a submit button, since it can be inside the seating form. */
export function botButton(send, type, seat, text, label) {
  const button = el('button', 'quiet', text);
  button.type = 'button';
  button.dataset.value = `bot-${seat}`;
  button.setAttribute('aria-label', label);
  button.addEventListener('click', () => send({type, seat}));
  return button;
}

function drawTable(game, seats, send) {
  const position = seat => (seat - game.player + 4) % 4;
  const players = game.names.map((name, seat) => {
    const node = el('div', 'player at-' + position(seat) + (game.waiting_on.includes(seat) ? ' turn' : ''));
    node.append(el('strong', '', name + (seat === game.player ? ' (you)' : '')));
    node.append(el('span', '', game.bids[seat] ? 'Bid: ' + bidName(game.bids[seat]) : 'No bid yet'));
    if (seat === game.dealer) node.append(el('span', '', 'Dealer'));
    if (seat === game.sitting_out) node.append(el('span', '', 'Sitting out'));
    if (game.going_along[seat]) node.append(el('span', '', game.going_along[seat] === 'y' ? 'Going along' : 'Folded'));
    if (seats[seat].away) {
      node.append(el('span', 'away', 'Away'));
      if (seat !== game.player && game.phase !== 'game_over') {
        node.append(botButton(send, 'addBot', seat, 'Add bot', `Have a bot take over from ${name}`));
      }
    }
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

function moveButton(send, text, action, value, quiet) {
  const button = el('button', quiet ? 'quiet' : '', text);
  button.dataset.value = value;
  button.addEventListener('click', () => send({type: 'move', action, value}));
  return button;
}

/** One column for each count, from low to high. Within a column, the bids are stronger towards the top. */
function bidLadder(moves, send) {
  const bidButton = (bid, text, className) => {
    const button = moveButton(send, text, 'bidding', bid);
    button.className = className;
    button.disabled = !moves.includes(bid);
    button.setAttribute('aria-label', bidName(bid));
    return button;
  };
  // Bids that are too low stay in place but can't be chosen. 48 is only shown when it's allowed, which is rare
  const counts = ['3', '4', '5', '6', '12', '24', '48'].filter(count => count !== '48' || moves.includes(count));
  const ladder = el('div', 'bids');
  ladder.setAttribute('role', 'group');
  ladder.setAttribute('aria-label', 'Bids, from low to high');
  ladder.append(...counts.map(count => {
    const column = el('div', 'bid');
    column.append(bidButton(count, count, 'count'));
    if (['4', '5', '6'].includes(count)) {
      column.append(bidButton(count + 'h', 'High', 'option'), bidButton(count + 'l', 'Low', 'option'));
    }
    return column;
  }));
  const nodes = [ladder, el('p', 'note', 'Bids rise from left to right. At the same number, High beats Low, and the number alone (with trump) beats both.')];
  if (moves.includes('pass')) nodes.push(moveButton(send, bidName('pass'), 'bidding', 'pass', true));
  return nodes;
}

function drawActions(game, send) {
  const buttons = [];
  if (game.phase === 'bidding') {
    if (game.moves.length) buttons.push(...bidLadder(game.moves, send));
  } else if (game.phase === 'trump') {
    buttons.push(...game.moves.map(suit => moveButton(send, SUITS[suit][0] + ' ' + SUITS[suit][1], 'trump', suit)));
  } else if (game.phase === 'going_along') {
    buttons.push(...game.moves.map(answer => moveButton(send, answer === 'y' ? 'Go along' : 'Fold', 'going_along', answer, answer === 'n')));
  } else if (game.phase === 'round_over') {
    const button = el('button', '', 'Deal next round');
    button.addEventListener('click', () => send({type: 'next'}));
    buttons.push(button);
  }
  document.getElementById('actions').replaceChildren(...buttons);
}

function drawHand(game, send) {
  const choosing = ['playing', 'exchange'].includes(game.phase) && game.moves.length > 0;
  const hand = document.getElementById('hand');
  hand.classList.toggle('idle', !choosing);
  hand.replaceChildren(...game.hand.map(card => {
    const node = cardNode(card, 'button');
    node.dataset.value = card;
    node.disabled = !choosing || !game.moves.includes(card);
    node.addEventListener('click', () => send({type: 'move', action: game.phase, value: card}));
    return node;
  }));
}

/** Draws a game that this player has a seat in. send is called with the message for each move. */
export function drawGame({game, seats}, send) {
  drawScores(game);
  drawTable(game, seats, send);
  drawActions(game, send);
  drawHand(game, send);
  // Only changes to the text are read out by screen readers
  const line = document.getElementById('status');
  const text = describe(game);
  if (line.textContent !== text) line.textContent = text;
}
