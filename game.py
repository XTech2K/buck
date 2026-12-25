import json

import bid
import deck
from errors import IllegalAction
from player import Player

WINNING_SCORE = 52

# Phases of a round, in order. Going along and the exchange are skipped when they don't apply.
BIDDING = 'bidding'
TRUMP = 'trump'
GOING_ALONG = 'going_along'
EXCHANGE = 'exchange'
PLAYING = 'playing'
ROUND_OVER = 'round_over'
GAME_OVER = 'game_over'


class Game:
    """The full state of a game. Everything here is saved as JSON between turns, so attributes must
    be JSON types, and lists indexed by player are used instead of dicts with player keys."""

    def __init__(self, id=None, json_string=None):

        if id is not None:
            self.game_id = id
            self.names = ['0', '1', '2', '3'] # TODO: allow players to name themselves 
            self.scores = [0, 0]
            self.dealer = None
            self.reset_round()

        elif json_string is not None:
            data = json.loads(json_string)
            for key in data:
                setattr(self, key, data[key])
        
        else:
            raise TypeError

    def reset_round(self):
        self.dealer = (self.dealer + 1) % 4 if self.dealer is not None else 0
        self.highest_bidder = None
        self.phase = BIDDING
        self.trump = None
        self.bids = [None] * 4
        self.going_along = [None] * 4
        self.exchange = [None] * 4
        self.folded = False
        self.leader = None
        self.hands = deck.deal()
        self.tricks = [[None] * 4 for _ in range(6)]
        self.taken = [0, 0]
        self.round_points = [0, 0]

    def to_json(self):
        """Everything needed to save the game, including every hand. Never send this to a player."""
        return json.dumps(vars(self), sort_keys=True)

    def view_for(self, player):
        """What one player is allowed to know. Anything not listed here stays on the server."""
        tricks_done = sum(self.taken)
        answered = self.phase != GOING_ALONG
        return {
            'player': player,
            'names': self.names,
            'hand': deck.sort_hand(self.hands[player], self.trump),
            'moves': self.legal_moves(player),
            'phase': self.phase,
            'waiting_on': self.waiting_on(),
            'dealer': self.dealer,
            'bids': self.bids,
            'highest_bidder': self.highest_bidder,
            'winning_bid': self.winning_bid(),
            'trump': self.trump,
            # Opponents answer at the same time, so neither sees the other's answer early
            'going_along': [a if answered or p == player else None for p, a in enumerate(self.going_along)],
            'folded': self.folded,
            'exchanged': self.exchange[player],
            'sitting_out': self.sitting_out() if self.phase in (EXCHANGE, PLAYING) else None,
            'trick': self.tricks[tricks_done] if tricks_done < len(self.tricks) else None,
            'last_trick': self.tricks[tricks_done - 1] if tricks_done else None,
            'leader': self.leader,
            'taken': self.taken,
            'scores': self.scores,
            'round_points': self.round_points,
            'made_bid': bid.made_bid(self) if self.phase in (ROUND_OVER, GAME_OVER) else None,
            'winning_team': self.winning_team() if self.phase == GAME_OVER else None,
        }

    def winning_bid(self): # TODO: make property?
        return self.bids[self.highest_bidder] if self.highest_bidder is not None else None

    def sitting_out(self):
        # The bidder's partner does not play on bids of 12, 24 or 48
        return (self.highest_bidder + 2) % 4 if bid.value(self.winning_bid()) >= 12 else None

    def winning_team(self):
        # If both teams are tied at or past the winning score, the game continues
        if max(self.scores) < WINNING_SCORE or self.scores[0] == self.scores[1]:
            return None
        return self.scores.index(max(self.scores))


    def opponents(self):
        return [(self.highest_bidder + 1) % 4, (self.highest_bidder + 3) % 4]

    def bidding_team(self):
        return [self.highest_bidder, (self.highest_bidder + 2) % 4]

    def current_trick(self):
        return self.tricks[sum(self.taken)]

    def led_suit(self):
        card = self.current_trick()[self.leader]
        return deck.true_suit(card, self.trump) if card is not None else None

    def waiting_on(self):
        """The players who can act now. Folding and exchanging are simultaneous, so there may be two."""
        if self.phase == BIDDING:
            bids_made = sum(b is not None for b in self.bids)
            return [(self.dealer + 1 + bids_made) % 4]
        if self.phase == TRUMP:
            return [self.highest_bidder]
        if self.phase == GOING_ALONG:
            return [p for p in self.opponents() if self.going_along[p] is None]
        if self.phase == EXCHANGE:
            return [p for p in self.bidding_team() if self.exchange[p] is None]
        if self.phase == PLAYING:
            trick = self.current_trick()
            order = [(self.leader + i) % 4 for i in range(4)]
            return [p for p in order if trick[p] is None and p != self.sitting_out()][:1]
        return []

    def apply_action(self, player, action, value):
        """Applies one player's move. The action must name the current phase, and cards are given by
        name (such as 'jh'). Raises IllegalAction, leaving the game unchanged, if it isn't allowed."""
        handlers = {
            BIDDING: self._bid,
            TRUMP: self._choose_trump,
            GOING_ALONG: self._answer_going_along,
            EXCHANGE: self._exchange_card,
            PLAYING: self._play_card,
        }
        if self.phase not in handlers:
            raise IllegalAction("The round is over!")
        if action != self.phase:
            raise IllegalAction("That can't be done right now!")
        if player not in self.waiting_on():
            raise IllegalAction("It's not your turn!")
        if not isinstance(value, str):
            raise IllegalAction("Invalid move!")
        handlers[self.phase](player, value.strip().lower())

    def legal_moves(self, player):
        """Every value the player could give apply_action right now."""
        if player not in self.waiting_on():
            return []
        if self.phase == BIDDING:
            return self._allowed(
                [b + modifier for b in bid.BIDS for modifier in ['l', 'h', '']],
                lambda value: bid.validate_bid(value, self.winning_bid(), player == self.dealer))
        if self.phase == TRUMP:
            return list(deck.SUITS)
        if self.phase == GOING_ALONG:
            return ['y', 'n']
        if self.phase == EXCHANGE:
            return list(self.hands[player])
        return self._allowed(
            self.hands[player],
            lambda card: deck.validate_play(card, self.hands[player], self.trump, self.led_suit()))

    @staticmethod
    def _allowed(values, validate):
        allowed = []
        for value in values:
            try:
                allowed.append(validate(value))
            except IllegalAction:
                pass
        return allowed

    def start_next_round(self):
        if self.phase != ROUND_OVER:
            raise IllegalAction("The round isn't over!")
        self.reset_round()

    def _bid(self, player, value):
        self.bids[player] = bid.validate_bid(value, self.winning_bid(), player == self.dealer)
        if self.bids[player] != 'pass':
            self.highest_bidder = player
        if None in self.bids:
            return
        if bid.modifier(self.winning_bid()) is None:
            self.phase = TRUMP
        else:
            self._start_play()

    def _choose_trump(self, player, value):
        self.trump = deck.validate_trump(value)
        if bid.can_fold(self.winning_bid()):
            self.phase = GOING_ALONG
        else:
            self._start_play()

    def _answer_going_along(self, player, value):
        self.going_along[player] = bid.validate_going_along(value)
        if self.waiting_on():
            return
        # The round is played if either opponent goes along
        self.folded = 'y' not in self.going_along
        if self.folded:
            self._end_round()
        elif bid.value(self.winning_bid()) == 12:
            self.phase = EXCHANGE
        else:
            self._start_play()

    def _exchange_card(self, player, value):
        self.exchange[player] = deck.validate_play(value, self.hands[player], self.trump, None)
        if self.waiting_on():
            return
        # Cards only change hands once both are chosen, since the exchange is simultaneous
        bidder, partner = self.bidding_team()
        for giver, receiver in [(bidder, partner), (partner, bidder)]:
            self.hands[giver].remove(self.exchange[giver])
            self.hands[receiver].append(self.exchange[giver])
        self._start_play()

    def _start_play(self):
        self.phase = PLAYING
        regular = bid.modifier(self.winning_bid()) is None
        self.leader = self.highest_bidder if regular else self.opponents()[0]

    def _play_card(self, player, value):
        card = deck.validate_play(value, self.hands[player], self.trump, self.led_suit())
        self.hands[player].remove(card)
        self.current_trick()[player] = card
        if not self.waiting_on():
            self._end_trick()

    def _end_trick(self):
        led = self.led_suit()
        modifier = bid.modifier(self.winning_bid())
        evals = [-1 if card is None else deck.eval_card(card, self.trump, led, modifier) for card in self.current_trick()]
        winner = evals.index(max(evals))
        self.taken[winner % 2] += 1
        self.leader = winner
        if sum(self.taken) == len(self.tricks):
            self._end_round()

    def _end_round(self):
        bid.update_scores(self)
        self.phase = ROUND_OVER if self.winning_team() is None else GAME_OVER
