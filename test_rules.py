import contextlib
import io
import unittest
from unittest import mock

import bid
import deck
import main
from game import Game


class FakeDatabase:
    def update_game(self, game):
        game.to_json()


def make_game(hands=None, dealer=0):
    game = Game(id=0)
    game.dealer = dealer
    if hands:
        game.hands = [hand.split() for hand in hands]
    return game


def play_round(game, bids, trump='h', along=('y', 'y'), passes=('0', '0')):
    """Plays a round with scripted decisions, playing the first legal card each time."""
    bids, along, passes = iter(bids), iter(along), iter(passes)
    prompts = []
    last = {'prompt': None, 'index': 0}

    def fake_input(prompt):
        prompts.append(prompt)
        if "bid" in prompt:
            return next(bids)
        if "trump" in prompt:
            return trump
        if "goes along" in prompt:
            return next(along)
        if "passes" in prompt:
            return next(passes)
        last['index'] = last['index'] + 1 if last['prompt'] == prompt and last['retry'] else 0
        last['prompt'] = prompt
        last['retry'] = True
        return str(last['index'])

    real_validate = deck.validate_play

    def validate(*args):
        result = real_validate(*args)
        last['retry'] = result is None
        return result

    with mock.patch('builtins.input', fake_input), mock.patch('deck.validate_play', validate), \
            contextlib.redirect_stdout(io.StringIO()):
        main.play_round(FakeDatabase(), game)
    return prompts


def players(prompts):
    return [int(p[0]) for p in prompts if p.endswith(" plays: ")]


class QuietTestCase(unittest.TestCase):
    def setUp(self):
        redirect = contextlib.redirect_stdout(io.StringIO())
        redirect.__enter__()
        self.addCleanup(redirect.__exit__, None, None, None)


class BidTests(QuietTestCase):
    def check(self, new, prev, allowed, dealer=False):
        with self.subTest(new=new, prev=prev, dealer=dealer):
            self.assertEqual(bid.validate_bid(new, prev, dealer), new if allowed else None)

    def test_first_bid(self):
        self.check('pass', None, False)
        self.check('3', None, True)

    def test_no_trump_and_low_are_only_4_to_6(self):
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
        self.check('4h', '4l', False)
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

    def first_trick(self, cards, bids, trump='h'):
        """Plays a single trick with one card per hand and returns its winner."""
        game = make_game(cards)
        game.tricks = [[None] * 4]
        play_round(game, bids, trump)
        return game.leader

    def test_trump_beats_led_suit(self):
        self.assertEqual(self.first_trick(['kd', 'ad', '9h', 'qd'], ['3', 'pass', 'pass', 'pass']), 2)

    def test_bowers(self):
        self.assertEqual(self.first_trick(['jd', 'ah', 'jh', 'kh'], ['3', 'pass', 'pass', 'pass']), 2)
        self.assertEqual(self.first_trick(['jd', 'ah', 'qh', 'kh'], ['3', 'pass', 'pass', 'pass']), 0)

    def test_leading_left_bower_calls_for_trump(self):
        game = make_game(['9s', 'jd', 'ad 9h', '9c'])
        game.tricks = [[None] * 4]
        play_round(game, ['3', 'pass', 'pass', 'pass'])
        self.assertEqual(game.tricks[0], ['9s', 'jd', '9h', '9c'])
        self.assertEqual(game.leader, 1)

    def test_no_trump_and_low(self):
        # Player 1 bids, so player 2 leads diamonds
        cards = ['ah', 'kd', 'td', 'jd']
        self.assertEqual(self.first_trick(cards, ['4h', 'pass', 'pass', 'pass']), 1)
        self.assertEqual(self.first_trick(cards, ['4l', 'pass', 'pass', 'pass']), 2)

    def test_leader(self):
        self.assertEqual(players(play_round(make_game(), ['3', 'pass', 'pass', 'pass']))[0], 1)
        self.assertEqual(players(play_round(make_game(), ['4h', 'pass', 'pass', 'pass']))[0], 2)
        self.assertEqual(players(play_round(make_game(), ['4h', 'pass', 'pass', '5l']))[0], 1)

    def test_fold_when_both_opponents_fold(self):
        game = make_game()
        prompts = play_round(game, ['3', '4', 'pass', 'pass'], along=('n', 'n'))
        self.assertEqual(game.scores, [4, 0])
        self.assertEqual(players(prompts), [])
        self.assertEqual([p for p in prompts if "goes along" in p], ["3 goes along (y/n): ", "1 goes along (y/n): "])

    def test_round_is_played_if_either_opponent_goes_along(self):
        for along in [('y', 'n'), ('n', 'y'), ('y', 'y')]:
            with self.subTest(along=along):
                game = make_game()
                prompts = play_round(game, ['3', '4', 'pass', 'pass'], along=along)
                self.assertFalse(game.folded)
                self.assertEqual(set(players(prompts)), {0, 1, 2, 3})
                self.assertEqual(sum(game.taken), 6)

    def test_no_fold_option(self):
        for b in ['3', '4h', '6l']:
            with self.subTest(bid=b):
                prompts = play_round(make_game(), [b, 'pass', 'pass', 'pass'])
                self.assertFalse([p for p in prompts if "goes along" in p])

    def test_partner_sits_out(self):
        for bids, partner in [(['12', 'pass', 'pass', 'pass'], 3), (['24', 'pass', 'pass', 'pass'], 3), (['24', 'pass', 'pass', '48'], 2)]:
            with self.subTest(bids=bids):
                game = make_game()
                played = players(play_round(game, bids))
                self.assertEqual(set(played), {0, 1, 2, 3} - {partner})
                self.assertEqual(sum(game.taken), 6)

    def test_exchange_on_12_only(self):
        game = make_game(['9s', '9h th', '9c', 'ad kd'])
        game.tricks = []
        play_round(game, ['12', 'pass', 'pass', 'pass'], passes=('0', '1'))
        self.assertEqual(game.hands, [['9s'], ['th', 'kd'], ['9c'], ['ad', '9h']])
        prompts = play_round(make_game(), ['24', 'pass', 'pass', 'pass'])
        self.assertFalse([p for p in prompts if "passes to partner" in p])


if __name__ == '__main__':
    unittest.main()
