from errors import IllegalAction


BIDS = ['pass', '3', '4', '5', '6', '12', '24', '48']
MODIFIERS = ['l', 'h'] # low and high, which have no trump suit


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
    # At the same count, a high bid beats a low bid, and a trump bid beats both
    order = MODIFIERS + [None]
    return BIDS.index(bid.value) * len(order) + order.index(bid.modifier)

def can_fold(bid):
    # The other team must go along with a 3 bid, and with any high or low bid
    return modifier(bid) is None and value(bid) >= 4

def validate_going_along(answer):
    if answer in ['y', 'yes']:
        return 'y'
    elif answer in ['n', 'no']:
        return 'n'
    raise IllegalAction("Please answer y or n!")

def made_bid(game):
    return game.folded or game.taken[game.highest_bidder % 2] >= min(value(game.winning_bid()), 6)

def update_scores(game):
    """Scores the round, and records what each team gained or lost in round_points."""
    bid_value = value(game.winning_bid())
    bidding = game.highest_bidder % 2
    non_bidding = (bidding + 1) % 2
    points = [0, 0]
    points[bidding] = bid_value if made_bid(game) else -max(bid_value, 6)
    if not game.folded:
        points[non_bidding] = game.taken[non_bidding] if game.taken[non_bidding] > 0 else -max(bid_value, 6)
    game.round_points = points
    game.scores = [score + gained for score, gained in zip(game.scores, points)]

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
