from django.urls import path
from front_end import views

urlpatterns = [
    path("", views.home, name="home"),
    path("buck/", views.lobby, name="lobby"),
    path("buck/<str:code>/", views.game, name="game"),
    path("buck/<str:code>/sit/", views.sit, name="sit"),
    path("buck/<str:code>/leave/", views.leave, name="leave"),
    path("buck/<str:code>/start/", views.start, name="start"),
]