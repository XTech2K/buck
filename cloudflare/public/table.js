// Draws the card table from what the server says this player can see. The server decides what is
// allowed: 'moves' lists every legal move for this player.

import {penNode, planCelebration} from './celebrate.js';
import {drawHand} from './hand.js';
import {drawSqueezed} from './squeeze.js';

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

function playerNames(game, team) {
  return game.names[team] + ' and ' + game.names[team + 2];
}

/** What to call a team: the name it was given, or else its players. */
function teamNames(game, team) {
  return game.team_names[team] ?? playerNames(game, team);
}

function signed(points) {
  return points > 0 ? '+' + points : String(points);
}

/** What this player can do about the next deal: 'deal', 'ready', or null to wait. */
function dealTask(game, deal) {
  if (game.phase !== 'round_over') return null;
  if (game.next_dealer === game.player) return deal.allowed ? 'deal' : null;
  return deal.allowed || deal.ready[game.player] ? null : 'ready';
}

function describe(game, deal) {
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
    : (game.made_bid ? '' : 'Uff da! ') + teamNames(game, team) + (game.made_bid ? ' made' : ' got set on') + ' their bid of ' + contract();
  if (game.winning_team !== null) return result + '. ' + teamNames(game, game.winning_team) + ' win the game!';
  const dealer = game.next_dealer;
  const task = dealTask(game, deal);
  if (task === 'deal') return result + '. Your turn to deal';
  if (task === 'ready') return result + '. Are you ready for the next deal?';
  if (deal.allowed) return result + '. Waiting for ' + game.names[dealer] + ' to deal';
  const others = game.names.filter((name, seat) => seat !== dealer && !deal.ready[seat]);
  return result + '. Waiting for ' + others.join(' and ') + ' to be ready';
}

function drawScores(game) {
  const over = game.phase === 'round_over' || game.phase === 'game_over';
  const body = document.getElementById('scores');
  body.replaceChildren(...[game.player % 2, 1 - game.player % 2].map(team => {
    const row = el('tr');
    const name = el('th', '', teamNames(game, team));
    // Says who is on a team that has a name of its own
    if (game.team_names[team] !== null) name.append(' ', el('small', '', playerNames(game, team)));
    name.scope = 'row';
    const points = el('td', 'points');
    points.append(totalNode(game.scores[team]));
    row.append(name, el('td', '', over ? signed(game.round_points[team]) : ''), el('td', '', game.taken[team]), points);
    return row;
  }));
  const bid = game.winning_bid && game.phase !== 'bidding'
    ? 'Bid: ' + bidName(game.winning_bid) + ' by ' + game.names[game.highest_bidder] : '';
  const trump = game.trump ? 'Trump: ' + SUITS[game.trump][0] + ' ' + SUITS[game.trump][1] : '';
  document.getElementById('contract').textContent = [bid, trump].filter(Boolean).join('. ');
}

/** What was bid in a finished round, and how it went. */
function resultNode(game, {bidder, bid, trump, folded, made}) {
  const node = el('td', '', `${game.names[bidder]}: ${bidName(bid)}`);
  if (trump) {
    const pip = el('span', 'hd'.includes(trump) ? 'red' : '', SUITS[trump][0]);
    pip.setAttribute('role', 'img');
    pip.setAttribute('aria-label', SUITS[trump][1]);
    node.append('\u00A0', pip);
  }
  node.append(el('small', made ? '' : 'missed', folded ? 'Others folded' : made ? 'Made' : 'Got set'));
  return node;
}

/** A team's total. As on paper, one below zero is circled in red instead of having a minus sign. */
function totalNode(score) {
  if (score >= 0) return el('strong', '', score);
  const node = el('strong', 'negative', -score);
  node.setAttribute('role', 'img');
  node.setAttribute('aria-label', `minus ${-score}`);
  return node;
}

/** Every finished round, newest first, with each team's total after that round. Once the game is over, the winners go above and the final score gets pen marks. */
export function drawHistory(game, celebration = game.winning_team === null ? null : planCelebration(game)) {
  const over = game.winning_team !== null;
  document.getElementById('history-title').textContent = over ? 'Final score' : 'Score history';
  document.getElementById('game-end').hidden = !over;
  document.getElementById('winners').textContent = over ? teamNames(game, game.winning_team) + ' win!' : '';
  document.getElementById('scribble').textContent = celebration?.note ?? '';
  const body = document.getElementById('history-rounds');
  if (game.history.length === 0) {
    body.replaceChildren(el('p', '', 'No rounds have been finished yet.'));
    return;
  }
  const teams = [game.player % 2, 1 - game.player % 2];
  const table = el('table');
  const head = el('tr');
  head.append(...['Round', 'Bid', ...teams.map(team => teamNames(game, team))].map(text => {
    const cell = el('th', '', text);
    cell.scope = 'col';
    return cell;
  }));
  const rows = game.history.map((round, i) => {
    const final = over && i === game.history.length - 1;
    const row = el('tr', final ? 'final' : '');
    const number = el('th', '', i + 1);
    number.scope = 'row';
    row.append(number, resultNode(game, round), ...teams.map(team => {
      const cell = el('td');
      cell.append(totalNode(round.scores[team]));
      if (final) cell.append(penNode(team === game.winning_team ? celebration.winner : celebration.loser));
      return cell;
    }));
    return row;
  });
  const thead = el('thead');
  thead.append(head);
  const tbody = el('tbody');
  tbody.append(...rows.reverse());
  table.append(thead, tbody);
  body.replaceChildren(table);
  if (game.history.some(round => round.scores.some(score => score < 0))) {
    body.append(el('p', 'note', 'Scores are circled when a team is "in the hole" (has a negative score).'));
  }
}

/** A button for adding or removing a bot. It isn't a submit button, since it can be inside the seating form. */
export function botButton(seat, text, label, onClick) {
  const button = el('button', 'quiet', text);
  button.type = 'button';
  button.dataset.value = `bot-${seat}`;
  button.setAttribute('aria-label', label);
  button.addEventListener('click', onClick);
  return button;
}

/** Trump, or High or Low, for the corner of the table. */
function contractNode(game) {
  const node = el('div', 'contract');
  if (game.phase === 'bidding') return node;
  const modifier = {h: 'High', l: 'Low'}[game.winning_bid.slice(-1)];
  if (game.trump) {
    const pip = el('span', 'suit' + ('hd'.includes(game.trump) ? ' red' : ''), SUITS[game.trump][0]);
    pip.setAttribute('role', 'img');
    pip.setAttribute('aria-label', SUITS[game.trump][1]);
    node.append(el('small', '', 'Trump'), pip);
  } else if (modifier) {
    node.append(el('small', '', 'No trump'), el('strong', '', modifier));
  }
  return node;
}

/** Each team's tricks, for the corner of the table. The bidders' are out of how many they need. */
function tricksNode(game) {
  const node = el('div', 'tricks');
  if (game.folded || !['playing', 'round_over', 'game_over'].includes(game.phase)) return node;
  const needed = Math.min(parseInt(game.winning_bid), 6);
  const us = game.player % 2;
  node.append(...[us, 1 - us].map(team => {
    const bidding = team === game.highest_bidder % 2;
    const count = el('div');
    count.setAttribute('role', 'img');
    count.setAttribute('aria-label', `${team === us ? 'Your team' : 'The other team'} has taken ${game.taken[team]}`
      + (bidding ? ` of the ${needed} tricks they need` : ' tricks'));
    count.append(el('small', '', team === us ? 'Us' : 'Them'),
      el('strong', '', game.taken[team] + (bidding ? '/' + needed : '')));
    return count;
  }));
  return node;
}

/**
 * A bid that changes how the round is played, for the middle of the table until the first card is led.
 * Choosing a card to swap on a 12 looks different from playing one, since the two are easy to mix up.
 */
function noticeNode(game) {
  if (!['trump', 'going_along', 'exchange', 'playing'].includes(game.phase)) return null;
  const count = parseInt(game.winning_bid);
  const modifier = game.winning_bid.slice(-1);
  const bidder = game.highest_bidder;
  const who = bidder === game.player ? 'You play' : game.names[bidder] + ' plays';
  // The full name of a 48 is too wide for a title here
  let title = count === 48 ? '48' : bidName(game.winning_bid);
  let details;
  if (game.phase === 'exchange') {
    const partner = game.names[(game.player + 2) % 4];
    const swapping = game.player % 2 === bidder % 2;
    const choosing = game.waiting_on.includes(game.player);
    title = choosing ? 'Pass a card' : 'Passing cards';
    if (choosing) details = `This card goes to ${partner}. You aren't playing it.`;
    else if (swapping) details = `Waiting for ${partner} to pass you a card`;
    else details = `${game.names[bidder]} and ${game.names[(bidder + 2) % 4]} each pass one`;
  } else if (count === 12) {
    details = who + ' alone, ' + (game.phase === 'playing' ? 'and the cards are passed. Time to play!' : 'after passing cards');
  } else if (count > 12) {
    details = (count === 48 ? 'Hasenpfeffer! ' : '') + who + ' alone, without passing cards';
  } else if (modifier === 'h') {
    details = 'No trump. Aces are best';
  } else if (modifier === 'l') {
    details = 'No trump. Nines are best';
  } else {
    return null;
  }
  const node = el('div', 'notice' + (game.phase === 'exchange' ? ' passing' : ''));
  node.append(el('strong', '', title), el('span', '', details));
  return node;
}

/** A player's bid. Once play starts it's hidden, but keeps its space, so that the table doesn't move. */
function bidNode(game, seat) {
  const bid = game.bids[seat];
  const kind = !bid ? ' none' : bid === 'pass' ? ' pass' : seat === game.highest_bidder ? ' highest' : '';
  // The full name of a 48 doesn't fit here
  const text = !bid ? 'No bid yet' : bid === '48' ? bid : bidName(bid);
  return el('span', 'bid-made' + kind + (game.leader === null ? '' : ' past'), text);
}

function drawTable(game, seats, chooseBot) {
  const position = seat => (seat - game.player + 4) % 4;
  const started = game.trick && game.trick.some(Boolean);
  const cardPlayed = started || game.last_trick !== null;
  const players = game.names.map((name, seat) => {
    const node = el('div', 'player at-' + position(seat) + (game.waiting_on.includes(seat) ? ' turn' : ''));
    const title = el('div', 'name');
    title.append(el('strong', '', name + (seat === game.player ? ' (you)' : '')));
    if (seat === game.dealer) {
      const chip = el('span', 'dealer', 'D');
      chip.title = 'Dealer';
      chip.setAttribute('role', 'img');
      chip.setAttribute('aria-label', 'Dealer');
      title.append(chip);
    }
    node.append(title);
    if (game.leader === null) node.append(bidNode(game, seat));
    if (seat === game.sitting_out) node.append(el('span', '', 'Sitting out'));
    if (game.going_along[seat]) {
      // Only matters until play starts. It keeps its space, so that the table doesn't move
      const answer = el('span', cardPlayed ? 'past' : '', game.going_along[seat] === 'y' ? 'Going along' : 'Folded');
      node.append(answer);
    }
    // Hidden once play starts, so it goes last to not leave a gap
    if (game.leader !== null) node.append(bidNode(game, seat));
    if (seats[seat].away) {
      node.append(el('span', 'away', 'Away'));
      if (seat !== game.player && game.phase !== 'game_over') {
        node.append(botButton(seat, 'Add bot', `Have a bot take over from ${name}`, () => chooseBot(seat)));
      }
    }
    return node;
  });

  // The finished trick stays on the table until the next card is played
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
  const notice = cardPlayed ? null : noticeNode(game);
  if (notice) trick.append(notice);
  document.getElementById('table').replaceChildren(contractNode(game), tricksNode(game), ...players, trick);
}

function moveButton(send, text, action, value, quiet) {
  const button = el('button', quiet ? 'quiet' : '', text);
  button.dataset.value = value;
  button.addEventListener('click', () => send({type: 'move', action, value}));
  return button;
}

function suitButton(send, suit) {
  const button = moveButton(send, SUITS[suit][0], 'trump', suit);
  button.className = 'suit' + ('hd'.includes(suit) ? ' red' : '');
  button.setAttribute('aria-label', SUITS[suit][1]);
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
  return [ladder, el('p', 'note', 'At the same number, High beats Low, and trump beats both.')];
}

let countdown = null;

/** Shows the seconds left on a button. The server decides when the time is really up. */
function countDown(button, text, msLeft) {
  const end = performance.now() + msLeft;
  const tick = () => { button.textContent = `${text} (${Math.max(1, Math.ceil((end - performance.now()) / 1000))})`; };
  // Otherwise a screen reader could read out every second
  button.setAttribute('aria-label', text);
  tick();
  countdown = setInterval(tick, 200);
}

function drawActions(game, deal, send) {
  clearInterval(countdown);
  const buttons = [];
  if (game.phase === 'bidding') {
    if (game.moves.length) buttons.push(...bidLadder(game.moves, send));
  } else if (game.phase === 'trump') {
    buttons.push(...game.moves.map(suit => suitButton(send, suit)));
  } else if (game.phase === 'going_along') {
    buttons.push(...game.moves.map(answer => moveButton(send, answer === 'y' ? 'Go along' : 'Fold', 'going_along', answer, answer === 'n')));
  } else if (game.phase === 'round_over') {
    // The next dealer deals, once the others are ready or the countdown ends
    const yours = game.next_dealer === game.player;
    if (yours || !deal.allowed) {
      const type = yours ? 'next' : 'ready';
      const text = yours ? 'Deal next round' : deal.ready[game.player] ? "You're ready" : 'Ready for next deal';
      const button = el('button', 'deal', text);
      button.dataset.value = type;
      button.disabled = dealTask(game, deal) === null;
      button.addEventListener('click', () => send({type}));
      if (!deal.allowed) countDown(button, text, deal.ms_left);
      buttons.push(button);
    }
  }
  document.getElementById('actions').replaceChildren(...buttons);
  // Next to the prompt, which is always short when it's this player's turn to bid
  const beside = [];
  if (game.phase === 'bidding' && game.moves.length) {
    // The first player to bid can't pass, so there's room to say why
    beside.push(game.moves.includes('pass') ? moveButton(send, bidName('pass'), 'bidding', 'pass', true) : el('span', '', 'Under the gun'));
  }
  document.getElementById('pass').replaceChildren(...beside);
}

/** Draws a game that this player has a seat in. send is called with the message for each move, and chooseBot with a seat to add a bot to. */
export function drawGame({game, seats, deal}, send, chooseBot) {
  drawHistory(game);
  drawSqueezed(game, () => {
    drawScores(game);
    drawTable(game, seats, chooseBot);
    drawActions(game, deal, send);
    drawHand(game, card => cardNode(card, 'button'), card => send({type: 'move', action: game.phase, value: card}));
    // Only changes to the text are read out by screen readers
    const line = document.getElementById('status');
    const text = describe(game, deal);
    if (line.textContent !== text) line.textContent = text;
    const yours = game.waiting_on.includes(game.player) || dealTask(game, deal) !== null;
    line.classList.toggle('yours', yours);
  });
}
