import game as rules

from database import Database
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


def take_turn(game):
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
        game.apply_action(player, phase, value)
    except IllegalAction as error:
        print(error)

    if sum(game.taken) > tricks_taken:
        card = game.tricks[tricks_taken][game.leader]
        print("This trick is won by {} with {}!".format(game.names[game.leader], card))


def play_round(db, game):
    for i in range(4):
        print("{}'s hand: {}".format(game.names[i], game.hands[i]))
    while game.waiting_on():
        take_turn(game)
        db.update_game(game)
    print("Scores updated to {}".format(game.scores))


def main():
    db = Database(reset=True)
    game = db.create_game()
    print("Game ID: {}".format(game.game_id))

    names = ['0', '1', '2', '3'] # TODO: player customizable names
    game.names = names

    play_round(db, game)
    while game.phase != rules.GAME_OVER:
        game.start_next_round()
        db.update_game(game)
        play_round(db, game)

    team = game.winning_team()
    print("{} and {} win {} to {}!".format(game.names[team], game.names[team + 2], game.scores[team], game.scores[1 - team]))


if __name__ == "__main__":
    main()
