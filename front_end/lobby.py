"""Creating, joining and starting games. Raises IllegalAction for anything that isn't allowed."""
import secrets
from datetime import timedelta

from django.db import transaction
from django.db.models import Q
from django.utils import timezone

import database
from errors import IllegalAction
from front_end.models import SavedGame

# Leaves out characters that are easily confused when read aloud or typed
CODE_CHARACTERS = '23456789ABCDEFGHJKMNPQRSTUVWXYZ'
CODE_LENGTH = 6
MAX_NAME_LENGTH = 20
# Saves writing to the database every time a browser asks for news
CHECK_IN_EVERY = timedelta(seconds=10)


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
    """Takes a seat that is empty or whose player is away. Before the game starts, this also moves
    a player who already has a seat."""
    name = ' '.join(name.split())
    if not name or len(name) > MAX_NAME_LENGTH or not name.isprintable():
        raise IllegalAction("Please enter a name of up to {} characters!".format(MAX_NAME_LENGTH))
    if seat not in range(4):
        raise IllegalAction("Please choose a seat!")
    with database.locked(find(code).pk) as saved:
        others = list(saved.players.exclude(key=key))
        holder = next((other for other in others if other.seat == seat), None)
        if saved.started and saved.players.filter(key=key).exists():
            raise IllegalAction("You already have a seat in this game!")
        if holder is not None and not holder.away:
            raise IllegalAction("That seat is taken!")
        if name.casefold() in [other.name.casefold() for other in others if other != holder]:
            raise IllegalAction("Someone in this game is already called {}!".format(name))
        if saved.started:
            # The new player takes over the hand, and the old one's key stops working
            holder.key, holder.name, holder.last_seen = key, name, timezone.now()
            holder.save()
            database.rename_player(saved, seat, name)
            return
        if holder is not None:
            holder.delete()
        saved.players.update_or_create(key=key, defaults={'name': name, 'seat': seat, 'last_seen': timezone.now()})


def leave(code, key):
    """Gives up a seat. Once the game has started, the player can return until someone takes it."""
    with database.locked(find(code).pk) as saved:
        if saved.started:
            saved.players.filter(key=key).update(last_seen=None)
        else:
            saved.players.filter(key=key).delete()


def start(code, key):
    with database.locked(find(code).pk) as saved:
        if saved.started:
            raise IllegalAction("The game has already started!")
        players = list(saved.players.order_by('seat'))
        if key not in [player.key for player in players]:
            raise IllegalAction("Only seated players can start the game!")
        if len(players) < 4:
            raise IllegalAction("All four seats must be taken first!")
        database.start_game(saved, [player.name for player in players])


def move(code, key, action, value):
    # The seat is looked up while the game is locked, in case it is being taken over
    with database.locked(find(code).pk) as saved:
        database.apply_action(saved.pk, _seat_of(saved, key), action, value)


def next_round(code, key):
    with database.locked(find(code).pk) as saved:
        _seat_of(saved, key)
        database.start_next_round(saved.pk)


def check_in(saved, key, returning=False):
    """Notes that a player is still here. One who left only counts as back if they are returning."""
    stale = Q(last_seen__lt=timezone.now() - CHECK_IN_EVERY)
    if returning:
        stale |= Q(last_seen=None)
    saved.players.filter(stale, key=key).update(last_seen=timezone.now())


def _seat_of(saved, key):
    player = saved.players.filter(key=key).first()
    if player is None:
        raise IllegalAction("You don't have a seat in this game!")
    return player.seat


def _new_code():
    while True:
        code = ''.join(secrets.choice(CODE_CHARACTERS) for _ in range(CODE_LENGTH))
        if not SavedGame.objects.filter(code=code).exists():
            return code
