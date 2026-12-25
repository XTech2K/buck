import re
import threading
from unittest import mock

from django.db import connection
from django.test import Client, TestCase, TransactionTestCase

import database
from errors import IllegalAction
from front_end import lobby
from front_end.models import Player, SavedGame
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

    def test_two_players_cannot_take_one_seat(self):
        code = lobby.create('host', 'Host')
        results = []
        ready = threading.Barrier(2)

        def sit(name):
            try:
                ready.wait()
                lobby.sit(code, name, name, 1)
                results.append('seated')
            except IllegalAction:
                results.append('refused')
            finally:
                connection.close()

        threads = [threading.Thread(target=sit, args=(name,)) for name in ('a', 'b')]
        for thread in threads:
            thread.start()
        for thread in threads:
            thread.join()
        self.assertEqual(sorted(results), ['refused', 'seated'])


def cards_on_page(response):
    text = re.sub(r'<[^>]*>', ' ', response.content.decode())
    return set(re.findall(r'\b[9tjqka][dhcs]\b', text))


class LobbyTests(TestCase):
    def setUp(self):
        self.browsers = [Client() for _ in range(4)]

    def create(self, name='Ann'):
        response = self.browsers[0].post('/buck/', {'name': name})
        self.assertEqual(response.status_code, 302)
        return response.url

    def full_game(self):
        url = self.create()
        for seat, name in [(1, 'Bob'), (2, 'Cy'), (3, 'Di')]:
            self.assertRedirects(self.browsers[seat].post(url + 'sit/', {'name': name, 'seat': seat}), url)
        return url

    def started_game(self):
        url = self.full_game()
        self.assertRedirects(self.browsers[2].post(url + 'start/'), url)
        return url, SavedGame.objects.get()

    def test_create_and_find(self):
        url = self.create()
        code = url.split('/')[2]
        self.assertRegex(code, '^[2-9A-Z]{6}$')
        self.assertRedirects(self.browsers[1].get('/buck/', {'code': ' {} '.format(code.lower())}), url)
        self.assertContains(self.browsers[1].get('/buck/', {'code': 'nope'}), 'no game', status_code=400)
        self.assertEqual(self.browsers[1].get('/buck/nope/').status_code, 404)
        self.assertEqual(self.browsers[1].post('/buck/nope/sit/', {'name': 'Bob', 'seat': 1}).status_code, 404)
        self.assertRedirects(self.browsers[1].get('/'), '/buck/')

    def test_bad_names_and_seats(self):
        self.assertEqual(self.browsers[0].post('/buck/', {'name': '  '}).status_code, 400)
        self.assertEqual(SavedGame.objects.count(), 0)
        url = self.create()
        for name, seat in [('', 1), ('x' * 21, 1), ('ann', 1), ('Bob', 0), ('Bob', 4), ('Bob', -1), ('Bob', '')]:
            with self.subTest(name=name, seat=seat):
                self.assertEqual(self.browsers[1].post(url + 'sit/', {'name': name, 'seat': seat}).status_code, 400)
        self.assertEqual(Player.objects.count(), 1)

    def test_move_and_leave(self):
        url = self.create()
        self.browsers[0].post(url + 'sit/', {'name': 'Ann', 'seat': 3})
        self.assertEqual([(p.name, p.seat) for p in Player.objects.all()], [('Ann', 3)])
        self.browsers[1].post(url + 'leave/')
        self.assertEqual(Player.objects.count(), 1)
        self.browsers[0].post(url + 'leave/')
        self.assertEqual(Player.objects.count(), 0)

    def test_start_needs_four_seated_players(self):
        url = self.create()
        self.assertEqual(self.browsers[0].post(url + 'start/').status_code, 400)
        url = self.full_game()
        self.assertEqual(Client().post(url + 'start/').status_code, 400)
        self.assertFalse(SavedGame.objects.exclude(state={}).exists())
        self.browsers[3].post(url + 'start/')
        started = SavedGame.objects.exclude(state={}).get()
        self.assertEqual(database.get_game(started.pk).names, ['Ann', 'Bob', 'Cy', 'Di'])

    def test_lobby_is_closed_once_started(self):
        url, saved = self.started_game()
        state = saved.state
        for action in ['start/', 'leave/', 'sit/']:
            self.assertEqual(self.browsers[1].post(url + action, {'name': 'Bob', 'seat': 1}).status_code, 400)
        saved.refresh_from_db()
        self.assertEqual((saved.state, saved.players.count()), (state, 4))

    def test_moves_are_refused_before_the_start(self):
        self.create()
        self.assertRaises(IllegalAction, database.apply_action, SavedGame.objects.get().pk, 1, BIDDING, '3')

    def test_each_player_only_gets_their_own_hand(self):
        url, saved = self.started_game()
        for seat, browser in enumerate(self.browsers):
            response = browser.get(url)
            self.assertEqual(cards_on_page(response), set(saved.state['hands'][seat]))
            self.assertIn('no-store', response['Cache-Control'])
            for player in saved.players.all():
                self.assertNotContains(response, player.key)

    def test_strangers_see_nothing(self):
        url, saved = self.started_game()
        response = Client().get(url)
        self.assertEqual(response.status_code, 403)
        self.assertEqual(cards_on_page(response), set())

    def test_names_are_escaped(self):
        response = self.browsers[0].get(self.create('<b>Ann</b>'))
        self.assertNotContains(response, '<b>Ann')
        self.assertContains(response, '&lt;b&gt;Ann')

    def test_forms_need_a_csrf_token(self):
        self.assertEqual(Client(enforce_csrf_checks=True).post('/buck/', {'name': 'Ann'}).status_code, 403)
