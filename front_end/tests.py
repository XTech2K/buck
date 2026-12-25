import threading
from unittest import mock

from django.db import connection
from django.test import TestCase, TransactionTestCase

import database
from errors import IllegalAction
from game import BIDDING, GOING_ALONG, ROUND_OVER, TRUMP


def game_waiting_on_opponents():
    """Player 1 has bid 4, so players 2 and 0 can both answer."""
    id = database.create_game().game_id
    for player, b in [(1, '4'), (2, 'pass'), (3, 'pass'), (0, 'pass')]:
        database.apply_action(id, player, BIDDING, b)
    database.apply_action(id, 1, TRUMP, 'h')
    return id


class StorageTests(TestCase):
    def test_games_are_independent(self):
        ids = [database.create_game().game_id for _ in range(12)]
        self.assertEqual(len(set(ids)), 12)
        before = database.get_game(ids[0]).to_json()
        database.apply_action(ids[-1], 1, BIDDING, '3')
        self.assertEqual(database.get_game(ids[-1]).bids, [None, '3', None, None])
        self.assertEqual(database.get_game(ids[0]).to_json(), before)

    def test_returned_game_matches_saved_game(self):
        game = database.create_game()
        self.assertEqual(database.get_game(game.game_id).to_json(), game.to_json())
        game = database.apply_action(game.game_id, 1, BIDDING, '3')
        self.assertEqual(database.get_game(game.game_id).to_json(), game.to_json())

    def test_illegal_action_is_not_saved(self):
        game = database.create_game()
        self.assertRaises(IllegalAction, database.apply_action, game.game_id, 2, BIDDING, '3')
        self.assertEqual(database.get_game(game.game_id).to_json(), game.to_json())

    def test_missing_game(self):
        self.assertRaises(database.GameNotFound, database.get_game, 999)
        self.assertRaises(database.GameNotFound, database.apply_action, 999, 1, BIDDING, '3')

    def test_next_round(self):
        id = game_waiting_on_opponents()
        self.assertRaises(IllegalAction, database.start_next_round, id)
        for player in (0, 2):
            game = database.apply_action(id, player, GOING_ALONG, 'n')
        self.assertEqual((game.phase, game.scores), (ROUND_OVER, [0, 4]))
        database.start_next_round(id)
        self.assertEqual(database.get_game(id).phase, BIDDING)

    def test_game_page(self):
        id = database.create_game().game_id
        self.assertContains(self.client.get('/buck/{}/'.format(id)), 'Game ID: {}'.format(id))
        self.assertEqual(self.client.get('/buck/999/').status_code, 404)


class SimultaneousMoveTests(TransactionTestCase):
    def run_together(self, id, actions):
        """Runs moves in separate threads, each loading the game before any has saved it if
        nothing stops them. Returns the number of illegal moves."""
        ready = threading.Barrier(len(actions))
        loaded = threading.Barrier(len(actions))
        illegal, errors = [], []
        load = database._load

        def slow_load(saved):
            # Without locking, every thread gets here together. With it, only one can, so time out.
            try:
                loaded.wait(timeout=0.2)
            except threading.BrokenBarrierError:
                pass
            return load(saved)

        def act(action):
            try:
                ready.wait()
                database.apply_action(id, *action)
            except IllegalAction as error:
                illegal.append(error)
            except Exception as error:
                errors.append(error)
            finally:
                connection.close()

        with mock.patch('database._load', slow_load):
            threads = [threading.Thread(target=act, args=(action,)) for action in actions]
            for thread in threads:
                thread.start()
            for thread in threads:
                thread.join()
        self.assertEqual(errors, [])
        return len(illegal)

    def test_both_answers_are_kept(self):
        id = game_waiting_on_opponents()
        self.assertEqual(self.run_together(id, [(0, GOING_ALONG, 'n'), (2, GOING_ALONG, 'n')]), 0)
        game = database.get_game(id)
        self.assertEqual((game.phase, game.scores), (ROUND_OVER, [0, 4]))

    def test_double_submit_counts_once(self):
        id = database.create_game().game_id
        self.assertEqual(self.run_together(id, [(1, BIDDING, '3')] * 3), 2)
        self.assertEqual(database.get_game(id).bids, [None, '3', None, None])
