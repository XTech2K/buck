// This player's own hand, which they can put in any order by dragging or with the arrow keys. The
// order is only kept in this browser tab: the server and the other players never know about it.

const DRAG_DISTANCE = 8; // pixels before a tap becomes a drag

let saved = null; // the cards in this player's order, or null to keep the order from the server
let dragging = false;
let redraw = null;

/**
 * Puts a hand into the saved order. Returns null if that order is from an earlier round.
 * A card gained in an exchange goes where the card given away was.
 */
export function arrange(hand, order, bidding) {
  if (order === null) return null;
  const gained = hand.filter(card => !order.includes(card));
  // Only an exchange adds a card during a round, and only one
  if (gained.length > (bidding ? 0 : 1)) return null;
  const arranged = order.flatMap(card => (hand.includes(card) ? card : gained.splice(0, 1)));
  return [...arranged, ...gained];
}

/** Returns a copy of the cards with one moved to another position. */
export function moveCard(cards, from, to) {
  const moved = [...cards];
  moved.splice(to, 0, ...moved.splice(from, 1));
  return moved;
}

const storageKey = () => 'buck-hand' + location.search;

function load() {
  try {
    const order = JSON.parse(sessionStorage.getItem(storageKey()));
    return Array.isArray(order) ? order : null;
  } catch {
    return null; // Storage can be turned off, and then the order lasts until the page is reloaded
  }
}

function save(order) {
  saved = order;
  try {
    if (order) sessionStorage.setItem(storageKey(), JSON.stringify(order));
    else sessionStorage.removeItem(storageKey());
  } catch {
    // As above
  }
}

/** Draws the hand. cardNode makes the button for a card, and play is called with the one chosen. */
export function drawHand(game, cardNode, play) {
  redraw = () => {
    const container = document.getElementById('hand');
    const choosing = ['playing', 'exchange'].includes(game.phase) && game.moves.length > 0;
    const arranged = arrange(game.hand, saved ?? load(), game.phase === 'bidding');
    save(arranged);
    const cards = arranged ?? game.hand;
    container.classList.toggle('idle', !choosing);
    container.replaceChildren(...cards.map((card, index) => {
      const node = cardNode(card);
      node.dataset.value = card;
      node.setAttribute('aria-describedby', 'hand-help');
      // Cards that can't be played can still be moved, so they aren't really disabled
      const playable = choosing && game.moves.includes(card);
      if (!playable) node.setAttribute('aria-disabled', 'true');
      const move = to => {
        save(moveCard(cards, index, to));
        redraw();
      };
      const wasDragged = makeDraggable(node, index, container, move);
      node.addEventListener('click', () => {
        if (playable && !wasDragged()) play(card);
      });
      node.addEventListener('keydown', event => {
        const to = index + ({ArrowLeft: -1, ArrowRight: 1}[event.key] ?? 0);
        if (to === index || event.ctrlKey || event.altKey || event.metaKey) return;
        event.preventDefault();
        if (to < 0 || to >= cards.length) return;
        move(to);
        container.children[to].focus();
      });
      return node;
    }));
    document.getElementById('hand-help').hidden = cards.length < 2;
  };
  // Drawing would replace the card being dragged, so that waits until it's dropped
  if (!dragging) redraw();
}

/** Lets a card be dragged to a new place. Returns a function that says whether the last press was a drag. */
function makeDraggable(node, index, container, move) {
  let start = null;
  let dragged = false;
  let target = index;

  node.addEventListener('pointerdown', event => {
    if (event.button !== 0 || !event.isPrimary) return;
    start = {x: event.clientX, y: event.clientY};
    dragged = false;
    target = index;
    // Keeps sending events here when the pointer moves off the card
    node.setPointerCapture(event.pointerId);
  });
  node.addEventListener('pointermove', event => {
    if (start === null) return;
    const distance = event.clientX - start.x;
    const cards = [...container.children];
    if (!dragged) {
      if (Math.hypot(distance, event.clientY - start.y) < DRAG_DISTANCE || cards.length < 2) return;
      dragged = dragging = true;
      node.classList.add('dragging');
    }
    const width = cards[1].offsetLeft - cards[0].offsetLeft;
    target = Math.max(0, Math.min(cards.length - 1, index + Math.round(distance / width)));
    // The cards in between make room by moving one place over
    cards.forEach((card, i) => {
      const shift = i > index && i <= target ? -width : i < index && i >= target ? width : 0;
      card.style.transform = `translateX(${card === node ? distance : shift}px)`;
    });
  });
  // Otherwise a phone also treats the drag as a swipe, and ignores a tap soon afterwards
  node.addEventListener('touchmove', event => { if (dragged && event.cancelable) event.preventDefault(); }, {passive: false});
  const finish = dropped => {
    start = null;
    if (!node.classList.contains('dragging')) return;
    node.classList.remove('dragging');
    dragging = false;
    // If the hand changed during the drag, redrawing fits the new order to it
    if (dropped && target !== index) move(target);
    else redraw();
  };
  node.addEventListener('pointerup', () => finish(true));
  node.addEventListener('pointercancel', () => finish(false));
  return () => dragged;
}
