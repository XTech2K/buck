from datetime import timedelta

from django.db import models
from django.utils import timezone

# Browsers check in every few seconds, but may slow to once a minute in a background tab
AWAY_AFTER = timedelta(seconds=90)


class SavedGame(models.Model):
    """A game in the lobby or between turns. Use database.py and lobby.py to change one safely."""
    # Players join with the code. Console games don't have one, so they can't be joined.
    code = models.CharField(max_length=6, unique=True, null=True)
    # Empty until the game starts
    state = models.JSONField(default=dict)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    @property
    def started(self):
        return bool(self.state)


class Player(models.Model):
    """A seat taken in a game. Seats 0 and 2 are partners, and so are 1 and 3."""
    game = models.ForeignKey(SavedGame, on_delete=models.CASCADE, related_name='players')
    # Secret, and kept in the browser's session. Whoever holds it is this player.
    key = models.CharField(max_length=64)
    seat = models.PositiveSmallIntegerField()
    name = models.CharField(max_length=20)
    # Empty if the player chose to leave a game that had started
    last_seen = models.DateTimeField(null=True, default=timezone.now)

    @property
    def away(self):
        """Whether someone else may take this seat. Until they do, the player can just come back."""
        return self.last_seen is None or timezone.now() - self.last_seen > AWAY_AFTER

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=['game', 'seat'], name='one_player_per_seat'),
            models.UniqueConstraint(fields=['game', 'key'], name='one_seat_per_player'),
        ]
