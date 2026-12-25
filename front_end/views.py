from django.http import Http404
from django.shortcuts import redirect, render
from django.views.decorators.cache import never_cache
from django.views.decorators.http import require_GET, require_POST

import database
from errors import IllegalAction
from front_end import lobby as lobbies

PLAYER_KEY = 'player_key'


def home(request):
    return redirect('lobby')


@never_cache
def lobby(request):
    """Creates a game on POST, and finds one by its code on GET."""
    error = None
    if request.method == 'POST':
        try:
            code = lobbies.create(_get_or_create_key(request), request.POST.get('name', ''))
            return redirect('game', code)
        except IllegalAction as e:
            error = str(e)
    elif 'code' in request.GET:
        try:
            return redirect('game', lobbies.find(request.GET['code']).code)
        except database.GameNotFound:
            error = "There is no game with that code!"
    return render(request, 'front_end/lobby.html', {'error': error}, status=400 if error else 200)


@never_cache
@require_GET
def game(request, code):
    return _game_page(request, code)


@require_POST
def sit(request, code):
    seat = request.POST.get('seat', '')
    seat = int(seat) if seat in ('0', '1', '2', '3') else None
    return _change_lobby(request, code, lobbies.sit, request.POST.get('name', ''), seat)


@require_POST
def leave(request, code):
    return _change_lobby(request, code, lobbies.leave)


@require_POST
def start(request, code):
    return _change_lobby(request, code, lobbies.start)


def _change_lobby(request, code, change, *args):
    try:
        change(code, _get_or_create_key(request), *args)
    except database.GameNotFound:
        raise Http404("No such game")
    except IllegalAction as error:
        return _game_page(request, code, str(error))
    return redirect('game', code)


def _get_or_create_key(request):
    if PLAYER_KEY not in request.session:
        request.session[PLAYER_KEY] = lobbies.new_player_key()
    return request.session[PLAYER_KEY]


def _game_page(request, code, error=None):
    try:
        saved = lobbies.find(code)
    except database.GameNotFound:
        raise Http404("No such game")
    players = {player.seat: player for player in saved.players.all()}
    key = request.session.get(PLAYER_KEY)
    you = next((player for player in players.values() if player.key == key), None)
    context = {'code': saved.code, 'error': error, 'you': you}
    status = 400 if error else 200

    if not saved.started:
        context['seats'] = [{'number': seat, 'player': players.get(seat)} for seat in range(4)]
        context['full'] = len(players) == 4
        return render(request, 'front_end/waiting.html', context, status=status)
    if you is None:
        return render(request, 'front_end/not_playing.html', context, status=403)

    view = database.get_game(saved.pk).view_for(you.seat)
    context['view'] = view
    context['seats'] = [{
        'name': view['names'][seat],
        'team': seat % 2 + 1,
        'bid': view['bids'][seat],
        'played': view['trick'][seat] if view['trick'] else None,
        'dealer': seat == view['dealer'],
        'waiting': seat in view['waiting_on'],
    } for seat in range(4)]
    return render(request, 'front_end/game.html', context, status=status)
