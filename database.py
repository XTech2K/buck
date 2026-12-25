"""Stores games between turns. Django must be set up before importing this."""
import json
from contextlib import contextmanager

from django.db import transaction
from django.utils import timezone

from errors import IllegalAction
from front_end.models import SavedGame
from game import Game

GameNotFound = SavedGame.DoesNotExist


def create_game():
    with transaction.atomic():
        saved = SavedGame.objects.create()
        game = Game(id=saved.pk)
        _save(saved, game)
    return game


def get_game(id):
    """Raises GameNotFound if there is no such game."""
    return _load(SavedGame.objects.get(pk=id))


def apply_action(id, player, action, value):
    """Applies one player's move and returns the updated game. Raises GameNotFound, or
    IllegalAction if the move isn't allowed, in which case nothing is saved."""
    return _change(id, lambda game: game.apply_action(player, action, value))


def start_next_round(id):
    return _change(id, lambda game: game.start_next_round())


@contextmanager
def locked(id):
    """Gives the saved game, which nothing else can change until the block ends."""
    with transaction.atomic():
        # Writing first locks the game until the transaction ends, so simultaneous moves wait for
        # each other. select_for_update would do the same in Postgres, but SQLite ignores it.
        SavedGame.objects.filter(pk=id).update(updated_at=timezone.now())
        yield SavedGame.objects.get(pk=id)


def start_game(saved, names):
    """Deals the first round of a game from the lobby, which must be locked."""
    game = Game(id=saved.pk)
    game.names = names
    _save(saved, game)


def rename_player(saved, seat, name):
    """Changes a name in a game that has started, which must be locked."""
    game = _load(saved)
    game.names[seat] = name
    _save(saved, game)


def _change(id, change):
    with locked(id) as saved:
        game = _load(saved)
        change(game)
        _save(saved, game)
    return game


def _load(saved):
    if not saved.started:
        raise IllegalAction("The game hasn't started yet!")
    return Game(json_string=json.dumps(saved.state))


def _save(saved, game):
    saved.state = json.loads(game.to_json())
    saved.save()
