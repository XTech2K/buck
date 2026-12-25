"""Plays random games with the Python rules, and prints every step for replay.js to check.

Takes a random seed and the number of rounds, and doesn't need Django."""
import json
import os
import random
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))

from errors import IllegalAction
from game import GAME_OVER, ROUND_OVER, Game

JUNK = ['', 'pass', '3', '3h', '4', '4l', '4h', ' 5 ', '6L', '12h', '24', '48', 'd', 'Hearts', 'x', 'y', 'NO', 'yes', '9h', 'jd', 'AS', None, 3]
ACTIONS = ['bidding', 'trump', 'going_along', 'exchange', 'playing', 'round_over', 'junk']


def show(kind, game, **extra):
    state = json.loads(game.to_json())
    del state['game_id']
    print(json.dumps({'kind': kind, 'state': state, 'views': [game.view_for(p) for p in range(4)], **extra}))


def new_game():
    game = Game(id=0)
    # Starting near the end makes finished games common
    game.scores = [random.randrange(-20, 52), random.randrange(-20, 52)]
    show('new', game)
    return game


def step(game):
    player, action = random.choice(game.waiting_on() or [0]), game.phase
    moves = game.legal_moves(player)
    if moves and random.random() < .85:
        value = random.choice(moves)
        # Otherwise nearly every round would be a bid of 12 or more
        if action == 'bidding' and random.random() < .8:
            value = 'pass' if 'pass' in moves else random.choice(moves[:7])
    else:
        value = random.choice(JUNK)
        if random.random() < .5:
            player = random.randrange(4)
        if random.random() < .3:
            action = random.choice(ACTIONS)
    error = None
    try:
        game.apply_action(player, action, value)
    except IllegalAction as e:
        error = str(e)
    show('move', game, move=[player, action, value], error=error)


def main(seed=1, rounds=500):
    random.seed(seed)
    game = new_game()
    while rounds:
        step(game)
        if game.phase in (ROUND_OVER, GAME_OVER):
            step(game)
            rounds -= 1
            # Scores drift down with random play, so start afresh now and then
            if game.phase == GAME_OVER or random.random() < .2:
                game = new_game()
            else:
                game.start_next_round()
                show('round', game)


main(*map(int, sys.argv[1:]))
