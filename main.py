import os

import game as rules

from errors import IllegalAction

PROMPTS = {
    rules.BIDDING: "'s bid: ",
    rules.TRUMP: " chooses trump: ",
    rules.GOING_ALONG: " goes along (y/n): ",
    rules.EXCHANGE: " passes to partner: ",
    rules.PLAYING: " plays: ",
}


def card_at(hand, index):
    # Cards are picked by index in the console, but by name in the game
    if not index.isdecimal():
        raise IllegalAction("Please pick a card index to play!")
    if int(index) >= len(hand):
        raise IllegalAction("You don't have a card at index {}!".format(index))
    return hand[int(index)]


def take_turn(db, game):
    """Asks one player for their move and returns the updated game."""
    player = game.waiting_on()[0]
    phase = game.phase
    hand = game.hands[player]
    if phase in (rules.EXCHANGE, rules.PLAYING):
        print("{}'s hand: {}".format(game.names[player], hand))
    if phase == rules.PLAYING:
        print("Currently played cards: {}".format(game.current_trick()))

    tricks_taken = sum(game.taken)
    value = input(game.names[player] + PROMPTS[phase])
    try:
        if phase in (rules.EXCHANGE, rules.PLAYING):
            value = card_at(hand, value)
        game = db.apply_action(game.game_id, player, phase, value)
    except IllegalAction as error:
        print(error)

    if sum(game.taken) > tricks_taken:
        card = game.tricks[tricks_taken][game.leader]
        print("This trick is won by {} with {}!".format(game.names[game.leader], card))
    return game


def play_round(db, game):
    for i in range(4):
        print("{}'s hand: {}".format(game.names[i], game.hands[i]))
    while game.waiting_on():
        game = take_turn(db, game)
    print("Scores updated to {}".format(game.scores))
    return game


def main(db):
    game = db.create_game()
    print("Game ID: {}".format(game.game_id))

    game = play_round(db, game)
    while game.phase != rules.GAME_OVER:
        game = play_round(db, db.start_next_round(game.game_id))

    team = game.winning_team()
    print("{} and {} win {} to {}!".format(game.names[team], game.names[team + 2], game.scores[team], game.scores[1 - team]))


if __name__ == "__main__":
    import django
    os.environ.setdefault('DJANGO_SETTINGS_MODULE', 'web_project.settings')
    django.setup()

    import database
    main(database)
