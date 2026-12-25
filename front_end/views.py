import os

import database
from django.http import Http404, HttpResponse

def get_html(filename):
    file = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "html", "{}".format(filename)))
    return file.read()

def home(request):
    return HttpResponse("Hello, Django!")

def lobby(request):
    return HttpResponse("Lobby not implemented yet!")

def game(request, id):
    try:
        json = database.get_game(id).to_json(pretty=True)
    except database.GameNotFound:
        raise Http404("No such game")
    html = get_html("game.html")
    return HttpResponse(html.format(id=id, json=json))
