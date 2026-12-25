import bid
import deck

from database import Database
from game import Game


def validated_input(db, game, player, prompt, function, *args):
    prompt = game.names[player] + prompt
    game.active_player = player
    db.update_game(game)
    result = None
    while result is None:
        result = function(input(prompt).lower(), *args)
    return result


def take_bids(db, game):
    for i in range(4):
        bidder = (game.dealer + 1 + i) % 4
        new_bid = validated_input(db, game, bidder, "'s bid: ", bid.validate_bid, game.winning_bid(), bidder == game.dealer)
        game.bids[bidder] = new_bid
        if new_bid != "pass":
            game.highest_bidder = bidder


def exchange_cards(db, game, trump):
    # Both cards are chosen before either is passed, since the exchange is simultaneous
    bidder = game.highest_bidder
    partner = (bidder + 2) % 4
    choices = {}
    for player in (bidder, partner):
        print("{}'s hand: {}".format(game.names[player], game.hands[player]))
        choices[player] = validated_input(db, game, player, " passes to partner: ", deck.validate_play, game.hands[player], trump, None)
    from_bidder = game.hands[bidder].pop(choices[bidder])
    from_partner = game.hands[partner].pop(choices[partner])
    game.hands[bidder].append(from_partner)
    game.hands[partner].append(from_bidder)


def play_trick(db, game, trick, trump):
    modifier = bid.modifier(game.winning_bid())
    sitting_out = game.sitting_out()
    led = None
    for i in range(4):
        current_player = (game.leader + i) % 4
        if current_player == sitting_out:
            continue
        print("Player {}'s hand: {}".format(current_player, game.hands[current_player]))
        print("Currently played cards: {}".format(trick))
        play = validated_input(db, game, current_player, " plays: ", deck.validate_play, game.hands[current_player], trump, led)
        card = game.hands[current_player].pop(play)
        if led is None:
            led = deck.true_suit(card, trump)
        trick[current_player] = card
    evals = [-1 if card is None else deck.eval_card(card, trump, led, modifier) for card in trick]
    winner = evals.index(max(evals))
    print("This trick is won by {} with {}!".format(game.names[winner], trick[winner]))
    game.taken[winner % 2] += 1
    game.leader = winner


def play_round(db, game):
    for i in range(4):
        print("{}'s hand: {}".format(game.names[i], game.hands[i]))

    take_bids(db, game)

    left_of_bidder = (game.highest_bidder + 1) % 4
    trump = None
    if bid.modifier(game.winning_bid()) is None:
        game.leader = game.highest_bidder
        trump = validated_input(db, game, game.highest_bidder, " chooses trump: ", deck.validate_trump)
    else:
        game.leader = left_of_bidder

    if bid.can_fold(game.winning_bid()):
        # Both opponents decide, and the round is played if either goes along
        opponents = [left_of_bidder, (left_of_bidder + 2) % 4]
        answers = [validated_input(db, game, player, " goes along (y/n): ", bid.validate_going_along) for player in opponents]
        game.folded = "y" not in answers

    if not game.folded:
        if bid.value(game.winning_bid()) == 12:
            exchange_cards(db, game, trump)
        for trick in game.tricks:
            play_trick(db, game, trick, trump)

    bid.update_scores(game)
    print("Scores updated to {}".format(game.scores))


def main():
    db = Database(reset=True)
    game = db.create_game()
    print("Game ID: {}".format(game.game_id))

    names = ['0', '1', '2', '3'] # TODO: player customizable names
    game.names = names

    play_round(db, game)
    while game.winning_team() is None:
        game.reset_round()
        play_round(db, game)

    db.update_game(game)
    team = game.winning_team()
    print("{} and {} win {} to {}!".format(game.names[team], game.names[team + 2], game.scores[team], game.scores[1 - team]))


if __name__ == "__main__":
    main()
