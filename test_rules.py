import contextlib
import io
import json
import random
import unittest
from unittest import mock

import bid
import deck
import main
from errors import IllegalAction
from game import (BIDDING, EXCHANGE, GAME_OVER, GOING_ALONG, PLAYING, ROUND_OVER, TRUMP, Game)


def make_game(hands=None, dealer=0, tricks=6):
    game = Game(id=0)
    game.dealer = dealer
    if hands:
        game.hands = [hand.split() for hand in hands]
    game.tricks = [[None] * 4 for _ in range(tricks)]
    return game


def reload(game):
    return Game(json_string=game.to_json())


def start(game, bids, trump='h', along='y'):
    """Takes a game through bidding, trump and going along, saving and reloading it between turns."""
    for b in bids:
        game.apply_action(game.waiting_on()[0], BIDDING, b)
        game = reload(game)
    if game.phase == TRUMP:
        game.apply_action(game.waiting_on()[0], TRUMP, trump)
        game = reload(game)
    while game.phase == GOING_ALONG:
        game.apply_action(game.waiting_on()[0], GOING_ALONG, along)
        game = reload(game)
    return game


def play_out(game):
    """Plays the first legal card each turn. Returns the final game and the order of play."""
    order = []
    while game.phase in (EXCHANGE, PLAYING):
        player = game.waiting_on()[0]
        if game.phase == PLAYING:
            order.append(player)
        for card in list(game.hands[player]):
            try:
                game.apply_action(player, game.phase, card)
                break
            except IllegalAction:
                pass
        else:
            raise AssertionError("no legal card")
        game = reload(game)
    return game, order


class BidTests(unittest.TestCase):
    def check(self, new, prev, allowed, dealer=False):
        with self.subTest(new=new, prev=prev, dealer=dealer):
            if allowed:
                self.assertEqual(bid.validate_bid(new, prev, dealer), new)
            else:
                self.assertRaises(IllegalAction, bid.validate_bid, new, prev, dealer)

    def test_first_bid(self):
        self.check('pass', None, False)
        self.check('3', None, True)
        for junk in ['', 'h', '7', 'three']:
            self.check(junk, None, False)

    def test_high_and_low_are_only_4_to_6(self):
        for modifier in 'hl':
            for count in ['4', '5', '6']:
                self.check(count + modifier, None, True)
            for count in ['3', '12', '24', '48', 'pass']:
                self.check(count + modifier, None, False)

    def test_ranking(self):
        self.check('4', '4h', True)
        self.check('4', '4l', True)
        self.check('4h', '4', False)
        self.check('4l', '4h', False)
        self.check('4h', '4l', True)
        self.check('4h', '4h', False)
        self.check('4l', '4l', False)
        self.check('5l', '4h', True)
        self.check('4h', '5l', False)
        self.check('5l', '4', True)
        self.check('3', '4h', False)
        self.check('4', '4', False)
        self.check('12', '6h', True)
        self.check('pass', '4h', True)

    def test_hasenpfeffer(self):
        self.check('48', '24', True, dealer=True)
        self.check('48', '24', False)
        self.check('48', '12', False, dealer=True)

    def test_can_fold(self):
        for b, expected in [('3', False), ('4', True), ('6', True), ('12', True), ('24', True), ('48', True), ('4h', False), ('6l', False)]:
            with self.subTest(bid=b):
                self.assertEqual(bid.can_fold(b), expected)


class ScoringTests(unittest.TestCase):
    def test_scores(self):
        for b, taken, folded, expected in [
            ('3', [3, 3], False, [3, 3]),
            ('3', [2, 4], False, [-6, 4]),
            ('4', [6, 0], False, [4, -6]),
            ('4', [0, 0], True, [4, 0]),
            ('4h', [6, 0], False, [4, -6]),
            ('12', [6, 0], False, [12, -12]),
            ('12', [5, 1], False, [-12, 1]),
            ('24', [5, 1], False, [-24, 1]),
            ('48', [6, 0], False, [48, -48]),
            ('48', [0, 0], True, [48, 0]),
        ]:
            with self.subTest(bid=b, taken=taken, folded=folded):
                game = make_game()
                game.highest_bidder, game.bids[0] = 0, b
                game.taken, game.folded = taken, folded
                bid.update_scores(game)
                self.assertEqual(game.scores, expected)

    def test_winning_team(self):
        game = make_game()
        for scores, expected in [([51, 40], None), ([52, 40], 0), ([53, 55], 1), ([54, 54], None), ([-6, 52], 1)]:
            with self.subTest(scores=scores):
                game.scores = scores
                self.assertEqual(game.winning_team(), expected)


class RoundTests(unittest.TestCase):
    # Dealer is player 0, so bids are listed for players 1, 2, 3, 0

    def test_deal(self):
        hands = deck.deal()
        self.assertEqual([len(hand) for hand in hands], [6] * 4)
        self.assertEqual(len(set(sum(hands, []))), 24)

    def test_dealer_rotates_one_seat(self):
        game = Game(id=0)
        dealers = [game.dealer]
        for _ in range(4):
            game.reset_round()
            dealers.append(game.dealer)
        self.assertEqual(dealers, [0, 1, 2, 3, 0])

    def first_trick(self, cards, bids):
        """Plays a round of a single trick with one card per hand and returns its winner."""
        return play_out(start(make_game(cards, tricks=1), bids))[0].leader

    def test_trump_beats_led_suit(self):
        self.assertEqual(self.first_trick(['kd', 'ad', '9h', 'qd'], ['3', 'pass', 'pass', 'pass']), 2)

    def test_bowers(self):
        self.assertEqual(self.first_trick(['jd', 'ah', 'jh', 'kh'], ['3', 'pass', 'pass', 'pass']), 2)
        self.assertEqual(self.first_trick(['jd', 'ah', 'qh', 'kh'], ['3', 'pass', 'pass', 'pass']), 0)

    def test_leading_left_bower_calls_for_trump(self):
        game = start(make_game(['9s', 'jd', 'ad 9h', '9c'], tricks=1), ['3', 'pass', 'pass', 'pass'])
        game.apply_action(1, PLAYING, 'jd')
        self.assertRaises(IllegalAction, game.apply_action, 2, PLAYING, 'ad')
        game.apply_action(2, PLAYING, '9h')

    def test_high_and_low(self):
        # Player 1 bids, so player 2 leads diamonds
        cards = ['ah', 'kd', 'td', 'jd']
        self.assertEqual(self.first_trick(cards, ['4h', 'pass', 'pass', 'pass']), 1)
        self.assertEqual(self.first_trick(cards, ['4l', 'pass', 'pass', 'pass']), 2)

    def test_leader(self):
        for bids, leader in [(['3', 'pass', 'pass', 'pass'], 1), (['4h', 'pass', 'pass', 'pass'], 2), (['4h', 'pass', 'pass', '5l'], 1)]:
            with self.subTest(bids=bids):
                game = start(make_game(), bids)
                self.assertEqual((game.phase, game.waiting_on()), (PLAYING, [leader]))

    def test_opponents_answer_in_any_order_and_fold_only_together(self):
        for order in [(3, 1), (1, 3)]:
            for answers in ['nn', 'ny', 'yn', 'yy']:
                with self.subTest(order=order, answers=answers):
                    game = make_game()
                    for b in ['3', '4', 'pass', 'pass']:
                        game.apply_action(game.waiting_on()[0], BIDDING, b)
                    game.apply_action(2, TRUMP, 'spades')
                    self.assertEqual(sorted(game.waiting_on()), [1, 3])
                    game.apply_action(order[0], GOING_ALONG, answers[0])
                    self.assertEqual(game.waiting_on(), [order[1]])
                    game.apply_action(order[1], GOING_ALONG, answers[1])
                    if answers == 'nn':
                        self.assertEqual((game.phase, game.scores), (ROUND_OVER, [4, 0]))
                    else:
                        self.assertEqual((game.phase, game.waiting_on()), (PLAYING, [2]))

    def test_no_fold_option(self):
        for b in ['3', '4h', '6l']:
            with self.subTest(bid=b):
                game = make_game()
                for x in [b, 'pass', 'pass', 'pass']:
                    game.apply_action(game.waiting_on()[0], BIDDING, x)
                if game.phase == TRUMP:
                    game.apply_action(1, TRUMP, 'h')
                self.assertEqual(game.phase, PLAYING)

    def test_partner_sits_out(self):
        for bids, partner in [(['12', 'pass', 'pass', 'pass'], 3), (['24', 'pass', 'pass', 'pass'], 3), (['24', 'pass', 'pass', '48'], 2)]:
            with self.subTest(bids=bids):
                game, order = play_out(start(make_game(), bids))
                self.assertEqual(set(order), {0, 1, 2, 3} - {partner})
                self.assertEqual(sum(game.taken), 6)

    def test_exchange_on_12(self):
        for order in [(1, 3), (3, 1)]:
            with self.subTest(order=order):
                game = start(make_game(['9s', '9h th', '9c', 'ad kd']), ['12', 'pass', 'pass', 'pass'])
                self.assertEqual(game.phase, EXCHANGE)
                cards = {1: '9h', 3: 'kd'}
                self.assertRaises(IllegalAction, game.apply_action, 1, EXCHANGE, 'kd')
                game.apply_action(order[0], EXCHANGE, cards[order[0]])
                self.assertEqual(game.hands, [['9s'], ['9h', 'th'], ['9c'], ['ad', 'kd']])
                game.apply_action(order[1], EXCHANGE, cards[order[1]])
                self.assertEqual(game.hands, [['9s'], ['th', 'kd'], ['9c'], ['ad', '9h']])
                self.assertEqual((game.phase, game.waiting_on()), (PLAYING, [1]))

    def test_no_exchange_on_24(self):
        self.assertEqual(start(make_game(), ['24', 'pass', 'pass', 'pass']).phase, PLAYING)


class TurnTests(unittest.TestCase):
    def assertRejected(self, game, *action):
        before = game.to_json()
        with self.subTest(phase=game.phase, action=action):
            self.assertRaises(IllegalAction, game.apply_action, *action)
            self.assertEqual(game.to_json(), before)

    def test_rejected_actions_leave_the_game_unchanged(self):
        game = make_game(['9s', '9h th', '9c', 'ad kd'])
        self.assertRejected(game, 2, BIDDING, '3')
        self.assertRejected(game, 1, PLAYING, '9h')
        self.assertRejected(game, 1, BIDDING, 'pass')
        self.assertRejected(game, 1, 'nonsense', '3')
        for junk in [None, 3, ['3'], '']:
            self.assertRejected(game, 1, BIDDING, junk)
        for b in ['12', 'pass', 'pass', 'pass']:
            game.apply_action(game.waiting_on()[0], BIDDING, b)
        self.assertRejected(game, 1, TRUMP, 'x')
        self.assertRejected(game, 2, TRUMP, 'h')
        game.apply_action(1, TRUMP, 'h')
        self.assertRejected(game, 1, GOING_ALONG, 'y')
        self.assertRejected(game, 2, GOING_ALONG, 'maybe')
        game.apply_action(2, GOING_ALONG, 'y')
        self.assertRejected(game, 2, GOING_ALONG, 'n')
        game.apply_action(0, GOING_ALONG, 'n')
        self.assertRejected(game, 0, EXCHANGE, '9s')
        game.apply_action(1, EXCHANGE, '9h')
        self.assertRejected(game, 1, EXCHANGE, 'th')
        game.apply_action(3, EXCHANGE, 'ad')
        self.assertRejected(game, 1, PLAYING, '9h')
        self.assertRejected(game, 3, PLAYING, 'kd')

    def test_round_and_game_end(self):
        game = start(make_game(), ['4', 'pass', 'pass', 'pass'], along='n')
        self.assertEqual((game.phase, game.waiting_on()), (ROUND_OVER, []))
        self.assertRejected(game, 1, BIDDING, '3')
        game.start_next_round()
        self.assertEqual((game.phase, game.dealer, game.scores), (BIDDING, 1, [0, 4]))
        self.assertRaises(IllegalAction, game.start_next_round)
        game.scores = [48, 0]
        game = start(game, ['4', 'pass', 'pass', 'pass'], along='n')
        self.assertEqual((game.phase, game.winning_team()), (GAME_OVER, 0))
        self.assertRaises(IllegalAction, game.start_next_round)


class HelperTests(unittest.TestCase):
    def test_legal_moves(self):
        game = make_game(['9s', 'jd', 'ad 9h', '9c'], tricks=1)
        self.assertEqual(game.legal_moves(2), [])
        moves = game.legal_moves(1)
        self.assertEqual(moves, ['3', '4l', '4h', '4', '5l', '5h', '5', '6l', '6h', '6', '12', '24'])
        game = start(game, ['3', 'pass', 'pass', 'pass'])
        game.apply_action(1, PLAYING, 'jd')
        self.assertEqual(game.legal_moves(2), ['9h'])

    def test_sort_hand(self):
        hand = '9h jd ah jh ks tc'.split()
        self.assertEqual(deck.sort_hand(hand, 'h'), 'jh jd ah 9h ks tc'.split())
        self.assertEqual(deck.sort_hand(['js', 'as', 'jc'], None), ['as', 'js', 'jc'])


class ViewTests(unittest.TestCase):
    def test_other_hands_are_never_in_a_view(self):
        """Checks every card in every view through whole rounds, including the special bids."""
        for bids in [['3', 'pass', 'pass', 'pass'], ['4l', 'pass', 'pass', 'pass'], ['12', 'pass', 'pass', 'pass']]:
            game = start(make_game(), bids)
            while game.waiting_on():
                played = {card for trick in game.tricks for card in trick if card}
                for player in range(4):
                    view = json.dumps(game.view_for(player))
                    shown = {card for card in deck.deck if '"{}"'.format(card) in view}
                    self.assertLessEqual(shown, played | set(game.hands[player]) | {game.exchange[player]})
                    self.assertLessEqual(set(game.hands[player]), shown)
                self.play_one(game)
            for player in range(4):
                game.view_for(player)

    def play_one(self, game):
        player = game.waiting_on()[0]
        for card in list(game.hands[player]):
            try:
                return game.apply_action(player, game.phase, card)
            except IllegalAction:
                pass

    def test_choices_are_hidden_until_both_are_made(self):
        game = make_game()
        for b in ['12', 'pass', 'pass', 'pass']:
            game.apply_action(game.waiting_on()[0], BIDDING, b)
        game.apply_action(1, TRUMP, 'h')
        game.apply_action(2, GOING_ALONG, 'y')
        self.assertEqual(game.view_for(0)['going_along'], [None] * 4)
        self.assertEqual(game.view_for(2)['going_along'], [None, None, 'y', None])
        game.apply_action(0, GOING_ALONG, 'n')
        self.assertEqual(game.view_for(1)['going_along'], ['n', None, 'y', None])
        card = game.hands[1][0]
        game.apply_action(1, EXCHANGE, card)
        self.assertEqual([game.view_for(p)['exchanged'] for p in range(4)], [None, card, None, None])


class FakeDatabase:
    """Stands in for the database module, so that these tests don't need Django."""

    def create_game(self):
        self.json = Game(id=0).to_json()
        return self.get_game(0)

    def get_game(self, id):
        return Game(json_string=self.json)

    def apply_action(self, id, *action):
        game = self.get_game(id)
        game.apply_action(*action)
        self.json = game.to_json()
        return game

    def start_next_round(self, id):
        game = self.get_game(id)
        game.start_next_round()
        self.json = game.to_json()
        return game


class ConsoleTests(unittest.TestCase):
    def test_full_games(self):
        def fake_input(prompt):
            if "bid" in prompt:
                return rng.choice(['pass'] * 6 + ['3'] * 3 + ['4', '4h', '12', 'junk'])
            if "trump" in prompt:
                return rng.choice('dhcsx')
            if "goes along" in prompt:
                return rng.choice('yn')
            return rng.choice(['0', '1', '2', '3', '4', '5', '9', '-1', 'x'])

        for seed in range(10):
            rng = random.Random(seed)
            random.seed(seed)
            output = io.StringIO()
            with self.subTest(seed=seed), mock.patch('builtins.input', fake_input), \
                    contextlib.redirect_stdout(output):
                main.main(FakeDatabase())
            self.assertRegex(output.getvalue().splitlines()[-1], r'^\d and \d win -?\d+ to -?\d+!$')


if __name__ == '__main__':
    unittest.main()
