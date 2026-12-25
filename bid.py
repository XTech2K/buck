from errors import IllegalAction


BIDS = ['pass', '3', '4', '5', '6', '12', '24', '48']
MODIFIERS = ['l', 'h']


class Bid:
    def __init__(self, bid , modifier=None):
        self.value = bid
        self.modifier = modifier


def value(bid):
    return int(bid[:-1] if bid[-1] in MODIFIERS else bid)

def modifier(bid):
    return bid[-1] if bid[-1] in MODIFIERS else None

def parse_bid(bid):
    return Bid(bid[:-1], bid[-1]) if bid[-1] in MODIFIERS else Bid(bid, None)

def rank(bid):
    # A regular bid beats a no trump or low bid of the same count. No trump and low rank equally.
    return BIDS.index(bid.value) * 2 + (1 if bid.modifier is None else 0)

def can_fold(bid):
    # The other team must go along with a 3 bid, and with any no trump or low bid
    return modifier(bid) is None and value(bid) >= 4

def validate_going_along(answer):
    if answer in ['y', 'yes']:
        return 'y'
    elif answer in ['n', 'no']:
        return 'n'
    raise IllegalAction("Please answer y or n!")

def update_scores(game):
    bid_value = value(game.winning_bid())
    bidding = game.highest_bidder % 2
    if game.folded:
        game.scores[bidding] += bid_value
        return
    non_bidding = (bidding + 1) % 2
    game.scores[bidding] += bid_value if game.taken[bidding] >= min(bid_value, 6) else -max(bid_value, 6)
    game.scores[non_bidding] += game.taken[non_bidding] if game.taken[non_bidding] > 0 else -max(bid_value, 6)

def validate_bid(bid_str, prev_str, is_dealer):
    if len(bid_str) == 0:
        raise IllegalAction("Must enter a bid!")

    bid = parse_bid(bid_str)
    prev = parse_bid(prev_str) if prev_str is not None else Bid("pass")

    if bid.value not in BIDS or bid.value == "pass" and bid.modifier is not None:
        raise IllegalAction("Invalid bid of {}!".format(bid_str))
    elif bid.value == "pass":
        if prev.value == "pass":
            raise IllegalAction("Cannot pass the first bid!")
    elif bid.modifier is not None and bid.value not in BIDS[2:5]:
        raise IllegalAction("Bid of {} cannot have a modifier!".format(bid.value))
    elif rank(bid) <= rank(prev):
        raise IllegalAction("Bid of {} is too low to beat existing bid of {}!".format(bid_str, prev_str))
    elif bid.value == "48" and not (prev.value == "24" and is_dealer):
        raise IllegalAction("Cannot Hossenfeffer unless last bid was 24 and you are dealer!")
    return bid_str
