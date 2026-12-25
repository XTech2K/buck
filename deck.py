from random import sample

from errors import IllegalAction


SUITS = ['d', 'h', 'c', 's']
EXTENDED_SUITS = ['diamonds', 'hearts', 'clubs', 'spades']
REDS = ['d', 'h']
VALUES = ['9', 't', 'j', 'q', 'k', 'a']

deck = [v + s for s in SUITS for v in VALUES]


def deal():
    cards = sample(deck, len(deck))
    hands = [[], [], [], []]
    for i in range(8):
        hands[i % 4].extend(cards[i * 3: i * 3 + 3])
    return hands

def eval_card(card, trump, led, modifier):
    value, suit = VALUES.index(card[0]) + 1, card[1]
    if modifier is None and value == 3 and (suit in REDS) == (trump in REDS):
        return 14 if suit == trump else 13
    elif modifier is None and suit == trump:
        return value + 6
    elif suit == led:
        return value if modifier != 'l' else -value + 7
    else:
        return 0

def validate_trump(trump):
    if trump in SUITS:
        return trump
    elif trump in EXTENDED_SUITS:
        return SUITS[EXTENDED_SUITS.index(trump)]
    else:
        raise IllegalAction("{} is an invalid trump!".format(trump))

def true_suit(card, trump):
    suit = card[-1]
    if trump is None:
        return suit
    if card[0] == 'j' and (suit in REDS) == (trump in REDS):
        return trump
    return suit


def sort_hand(hand, trump):
    """Groups cards by suit with trump first, and the best cards first in each suit."""
    suits = sorted(['s', 'h', 'c', 'd'], key=lambda suit: suit != trump)
    # Without a trump suit there are no bowers, which any modifier tells eval_card
    modifier = 'h' if trump is None else None

    def order(card):
        suit = true_suit(card, trump)
        return suits.index(suit), -eval_card(card, trump, suit, modifier)
    return sorted(hand, key=order)


def validate_play(card, hand, trump, led):
    if card not in hand:
        raise IllegalAction("You don't have the card {}!".format(card))
    if led is not None and true_suit(card, trump) != led and any(true_suit(c, trump) == led for c in hand):
        raise IllegalAction("You could have played along with the led suit!")
    return card
