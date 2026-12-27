import * as bids from './bid.js';
import * as deck from './deck.js';
import {IllegalAction} from './errors.js';

export const WINNING_SCORE = 52;

// Phases of a round, in order. Going along and the exchange are skipped when they don't apply.
export const BIDDING = 'bidding';
export const TRUMP = 'trump';
export const GOING_ALONG = 'going_along';
export const EXCHANGE = 'exchange';
export const PLAYING = 'playing';
export const ROUND_OVER = 'round_over';
export const GAME_OVER = 'game_over';

const PLAYERS = [0, 1, 2, 3];
const nobody = () => [null, null, null, null];
const sum = numbers => numbers.reduce((total, n) => total + n, 0);

/**
 * The full state of a game. The properties are saved as JSON between turns, and have the same names
 * as in the player's view. Never send the whole state to a player, since it has every hand.
 */
export class Game {
  constructor(names, teamNames = [null, null]) {
    this.names = names;
    this.team_names = teamNames; // null for a team that hasn't chosen one
    this.scores = [0, 0];
    this.history = []; // The result of every finished round, oldest first
    this.dealer = null;
    this.#resetRound();
  }

  static load(state) {
    return Object.assign(new Game(state.names), structuredClone(state));
  }

  save() {
    return structuredClone({...this});
  }

  /** What one player is allowed to know. Anything not listed here stays on the server. */
  viewFor(player) {
    const tricksDone = sum(this.taken);
    const answered = this.phase !== GOING_ALONG;
    const roundOver = this.phase === ROUND_OVER || this.phase === GAME_OVER;
    return {
      player,
      names: this.names,
      team_names: this.team_names,
      hand: deck.sortHand(this.hands[player], this.trump),
      moves: this.legalMoves(player),
      phase: this.phase,
      waiting_on: this.waitingOn(),
      dealer: this.dealer,
      next_dealer: this.nextDealer(),
      bids: this.bids,
      highest_bidder: this.highest_bidder,
      winning_bid: this.winningBid(),
      trump: this.trump,
      // Opponents answer at the same time, so neither sees the other's answer early
      going_along: this.going_along.map((answer, p) => (answered || p === player ? answer : null)),
      folded: this.folded,
      exchanged: this.exchange[player],
      sitting_out: this.phase === EXCHANGE || this.phase === PLAYING ? this.sittingOut() : null,
      trick: this.tricks[tricksDone] ?? null,
      last_trick: this.tricks[tricksDone - 1] ?? null,
      leader: this.leader,
      taken: this.taken,
      scores: this.scores,
      round_points: this.round_points,
      history: this.history,
      made_bid: roundOver ? this.madeBid() : null,
      winning_team: this.phase === GAME_OVER ? this.winningTeam() : null,
    };
  }

  /** Every card played so far this round, which everyone at the table has seen. */
  playedCards() {
    return this.tricks.flat().filter(card => card !== null);
  }

  /** Whether a finished trick is still on the table, since nobody has led the next one. */
  showingLastTrick() {
    return sum(this.taken) > 0 && !this.#currentTrick()?.some(card => card !== null);
  }

  nextDealer() {
    return (this.dealer + 1) % 4;
  }

  winningBid() {
    return this.highest_bidder === null ? null : this.bids[this.highest_bidder];
  }

  /** The bidder's partner does not play on bids of 12, 24 or 48. */
  sittingOut() {
    return bids.value(this.winningBid()) >= 12 ? (this.highest_bidder + 2) % 4 : null;
  }

  madeBid() {
    return this.folded || this.taken[this.highest_bidder % 2] >= Math.min(bids.value(this.winningBid()), 6);
  }

  winningTeam() {
    // If both teams are tied at or past the winning score, the game continues
    const [first, second] = this.scores;
    if (Math.max(first, second) < WINNING_SCORE || first === second) return null;
    return first > second ? 0 : 1;
  }

  /** The players who can act now. Folding and exchanging are simultaneous, so there may be two. */
  waitingOn() {
    switch (this.phase) {
      case BIDDING:
        return [(this.dealer + 1 + this.bids.filter(bid => bid !== null).length) % 4];
      case TRUMP:
        return [this.highest_bidder];
      case GOING_ALONG:
        return this.#opponents().filter(p => this.going_along[p] === null);
      case EXCHANGE:
        return this.#biddingTeam().filter(p => this.exchange[p] === null);
      case PLAYING: {
        const trick = this.#currentTrick();
        const order = PLAYERS.map(i => (this.leader + i) % 4);
        return order.filter(p => trick[p] === null && p !== this.sittingOut()).slice(0, 1);
      }
      default:
        return [];
    }
  }

  /**
   * Applies one player's move. The action must name the current phase, and cards are given by name
   * (such as 'jh'). Throws IllegalAction, leaving the game unchanged, if it isn't allowed.
   */
  applyAction(player, action, move) {
    if (this.phase === ROUND_OVER || this.phase === GAME_OVER) throw new IllegalAction('The round is over!');
    if (action !== this.phase) throw new IllegalAction("That can't be done right now!");
    if (!this.waitingOn().includes(player)) throw new IllegalAction("It's not your turn!");
    if (typeof move !== 'string') throw new IllegalAction('Invalid move!');
    switch (this.phase) {
      case BIDDING: return this.#bid(player, move);
      case TRUMP: return this.#chooseTrump(move);
      case GOING_ALONG: return this.#answerGoingAlong(player, move);
      case EXCHANGE: return this.#exchangeCard(player, move);
      case PLAYING: return this.#playCard(player, move);
    }
  }

  /** Every value the player could give applyAction right now. */
  legalMoves(player) {
    if (!this.waitingOn().includes(player)) return [];
    const hand = this.hands[player];
    switch (this.phase) {
      case BIDDING:
        return bids.BIDS.flatMap(count => [...bids.MODIFIERS, ''].map(modifier => count + modifier))
          .filter(bid => isAllowed(() => bids.validateBid(bid, this.winningBid(), player === this.dealer)));
      case TRUMP:
        return [...deck.SUITS];
      case GOING_ALONG:
        return ['y', 'n'];
      case EXCHANGE:
        return [...hand];
      default:
        return hand.filter(card => isAllowed(() => deck.validatePlay(card, hand, this.trump, this.#ledSuit())));
    }
  }

  startNextRound() {
    if (this.phase !== ROUND_OVER) throw new IllegalAction("The round isn't over!");
    this.#resetRound();
  }

  #resetRound() {
    this.dealer = this.dealer === null ? 0 : this.nextDealer();
    this.phase = BIDDING;
    this.highest_bidder = null;
    this.trump = null;
    this.bids = nobody();
    this.going_along = nobody();
    this.exchange = nobody();
    this.folded = false;
    this.leader = null;
    this.hands = deck.deal();
    this.tricks = Array.from({length: 6}, nobody);
    this.taken = [0, 0];
    this.round_points = [0, 0];
  }

  #opponents() {
    return [(this.highest_bidder + 1) % 4, (this.highest_bidder + 3) % 4];
  }

  #biddingTeam() {
    return [this.highest_bidder, (this.highest_bidder + 2) % 4];
  }

  #currentTrick() {
    return this.tricks[sum(this.taken)];
  }

  #ledSuit() {
    const card = this.#currentTrick()[this.leader];
    return card === null ? null : deck.trueSuit(card, this.trump);
  }

  #bid(player, move) {
    this.bids[player] = bids.validateBid(move, this.winningBid(), player === this.dealer);
    if (move !== 'pass') this.highest_bidder = player;
    if (this.bids.includes(null)) return;
    if (bids.modifier(this.winningBid()) === null) this.phase = TRUMP;
    else this.#startPlay();
  }

  #chooseTrump(move) {
    this.trump = deck.validateTrump(move);
    if (bids.canFold(this.winningBid())) this.phase = GOING_ALONG;
    else this.#startPlay();
  }

  #answerGoingAlong(player, move) {
    this.going_along[player] = bids.validateGoingAlong(move);
    if (this.waitingOn().length > 0) return;
    // The round is played if either opponent goes along
    this.folded = !this.going_along.includes('y');
    if (this.folded) this.#endRound();
    else if (bids.value(this.winningBid()) === 12) this.phase = EXCHANGE;
    else this.#startPlay();
  }

  #exchangeCard(player, move) {
    this.exchange[player] = deck.validatePlay(move, this.hands[player], this.trump, null);
    if (this.waitingOn().length > 0) return;
    // Cards only change hands once both are chosen, since the exchange is simultaneous
    const [bidder, partner] = this.#biddingTeam();
    for (const [giver, receiver] of [[bidder, partner], [partner, bidder]]) {
      this.#removeCard(giver, this.exchange[giver]);
      this.hands[receiver].push(this.exchange[giver]);
    }
    this.#startPlay();
  }

  #startPlay() {
    this.phase = PLAYING;
    // On a high or low bid, the player to the bidder's left leads
    this.leader = bids.modifier(this.winningBid()) === null ? this.highest_bidder : this.#opponents()[0];
  }

  #playCard(player, move) {
    const card = deck.validatePlay(move, this.hands[player], this.trump, this.#ledSuit());
    this.#removeCard(player, card);
    this.#currentTrick()[player] = card;
    if (this.waitingOn().length === 0) this.#endTrick();
  }

  #removeCard(player, card) {
    this.hands[player].splice(this.hands[player].indexOf(card), 1);
  }

  #endTrick() {
    const led = this.#ledSuit();
    const modifier = bids.modifier(this.winningBid());
    const strengths = this.#currentTrick().map(card => (card === null ? -1 : deck.evalCard(card, this.trump, led, modifier)));
    const winner = strengths.indexOf(Math.max(...strengths));
    this.taken[winner % 2] += 1;
    this.leader = winner;
    if (sum(this.taken) === this.tricks.length) this.#endRound();
  }

  #endRound() {
    const bid = bids.value(this.winningBid());
    const bidding = this.highest_bidder % 2;
    const others = 1 - bidding;
    const penalty = -Math.max(bid, 6);
    this.round_points = [0, 0];
    this.round_points[bidding] = this.madeBid() ? bid : penalty;
    // Going along and then taking nothing costs as much as missing the bid
    if (!this.folded) this.round_points[others] = this.taken[others] || penalty;
    this.scores = this.scores.map((score, team) => score + this.round_points[team]);
    this.history.push({
      bidder: this.highest_bidder,
      bid: this.winningBid(),
      trump: this.trump,
      folded: this.folded,
      made: this.madeBid(),
      points: [...this.round_points],
      scores: [...this.scores],
    });
    this.phase = this.winningTeam() === null ? ROUND_OVER : GAME_OVER;
  }
}

function isAllowed(validate) {
  try {
    validate();
    return true;
  } catch (error) {
    if (error instanceof IllegalAction) return false;
    throw error;
  }
}
