"""Creating, joining and starting games. Raises IllegalAction for anything that isn't allowed."""
import secrets
from contextlib import contextmanager

from django.db import transaction

import database
from errors import IllegalAction
from front_end.models import SavedGame

# Leaves out characters that are easily confused when read aloud or typed
CODE_CHARACTERS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'
CODE_LENGTH = 6
MAX_NAME_LENGTH = 20


def new_player_key():
    return secrets.token_urlsafe(32)


def create(key, name):
    """Creates a game with its creator in the first seat, and returns its code."""
    with transaction.atomic():
        saved = SavedGame.objects.create(code=_new_code())
        sit(saved.code, key, name, 0)
    return saved.code


def find(code):
    """Raises database.GameNotFound if there is no such game."""
    return SavedGame.objects.get(code=code.strip().upper())


def sit(code, key, name, seat):
    """Takes a seat, or moves a player who already has one."""
    name = ' '.join(name.split())
    if not name or len(name) > MAX_NAME_LENGTH or not name.isprintable():
        raise IllegalAction("Please enter a name of up to {} characters!".format(MAX_NAME_LENGTH))
    if seat not in range(4):
        raise IllegalAction("Please choose a seat!")
    with _open_game(code) as saved:
        others = saved.players.exclude(key=key)
        if others.filter(seat=seat).exists():
            raise IllegalAction("That seat is taken!")
        if name.casefold() in [other.name.casefold() for other in others]:
            raise IllegalAction("Someone in this game is already called {}!".format(name))
        saved.players.update_or_create(key=key, defaults={'name': name, 'seat': seat})


def leave(code, key):
    with _open_game(code) as saved:
        saved.players.filter(key=key).delete()


def start(code, key):
    with _open_game(code) as saved:
        players = list(saved.players.order_by('seat'))
        if key not in [player.key for player in players]:
            raise IllegalAction("Only seated players can start the game!")
        if len(players) < 4:
            raise IllegalAction("All four seats must be taken first!")
        database.start_game(saved, [player.name for player in players])


@contextmanager
def _open_game(code):
    """Locks a game that hasn't started yet, so that seats can't change underneath a request."""
    with database.locked(find(code).pk) as saved:
        if saved.started:
            raise IllegalAction("The game has already started!")
        yield saved


def _new_code():
    while True:
        code = ''.join(secrets.choice(CODE_CHARACTERS) for _ in range(CODE_LENGTH))
        if not SavedGame.objects.filter(code=code).exists():
            return code
