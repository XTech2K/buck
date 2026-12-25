"""Stores games between turns. Django must be set up before importing this."""
import json

from django.db import transaction
from django.utils import timezone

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


def _change(id, change):
    with transaction.atomic():
        # Writing first locks the game until the transaction ends, so simultaneous moves wait for
        # each other. select_for_update would do the same in Postgres, but SQLite ignores it.
        SavedGame.objects.filter(pk=id).update(updated_at=timezone.now())
        saved = SavedGame.objects.get(pk=id)
        game = _load(saved)
        change(game)
        _save(saved, game)
    return game


def _load(saved):
    return Game(json_string=json.dumps(saved.state))


def _save(saved, game):
    saved.state = json.loads(game.to_json())
    saved.save()
