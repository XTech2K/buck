from django.db import models


class SavedGame(models.Model):
    """A game between turns. Use the functions in database.py to change one safely."""
    state = models.JSONField(default=dict)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)
