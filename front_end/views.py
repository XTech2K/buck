from django.http import Http404, JsonResponse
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
    response = _change_lobby(request, code, lobbies.leave)
    # Going back to the game page would count as returning
    return redirect('lobby') if response.status_code == 302 else response


@require_POST
def start(request, code):
    return _change_lobby(request, code, lobbies.start)


@never_cache
@require_GET
def state(request, code):
    """What this player can see now, as JSON. Browsers ask for this every few seconds."""
    return _state(request, code)


@require_POST
def move(request, code):
    return _change_game(request, code, lobbies.move, request.POST.get('action'), request.POST.get('value'))


@require_POST
def next_round(request, code):
    return _change_game(request, code, lobbies.next_round)


def _change_lobby(request, code, change, *args):
    try:
        change(code, _get_or_create_key(request), *args)
    except database.GameNotFound:
        raise Http404("No such game")
    except IllegalAction as error:
        return _game_page(request, code, str(error))
    return redirect('game', code)


def _change_game(request, code, change, *args):
    try:
        change(code, request.session.get(PLAYER_KEY), *args)
    except database.GameNotFound:
        raise Http404("No such game")
    except IllegalAction as error:
        return JsonResponse({'error': str(error)}, status=400)
    return _state(request, code)


def _get_or_create_key(request):
    if PLAYER_KEY not in request.session:
        request.session[PLAYER_KEY] = lobbies.new_player_key()
    return request.session[PLAYER_KEY]


def _find(request, code, returning):
    """Returns the game, its players in seat order and the one asking, if they are playing."""
    try:
        saved = lobbies.find(code)
    except database.GameNotFound:
        raise Http404("No such game")
    key = request.session.get(PLAYER_KEY)
    lobbies.check_in(saved, key, returning)
    players = list(saved.players.order_by('seat'))
    return saved, players, next((player for player in players if player.key == key), None)


def _state(request, code):
    saved, players, you = _find(request, code, returning=False)
    if not saved.started:
        return JsonResponse({'started': False, 'players': [[p.seat, p.name, p.away] for p in players]})
    if you is None:
        return JsonResponse({'error': "You don't have a seat in this game!"}, status=403)
    return JsonResponse({
        'started': True,
        'away': [player.away for player in players],
        **database.get_game(saved.pk).view_for(you.seat),
    })


def _game_page(request, code, error=None):
    saved, players, you = _find(request, code, returning=True)
    context = {'code': saved.code, 'error': error, 'you': you}
    status = 400 if error else 200
    if saved.started and you is not None:
        return render(request, 'front_end/game.html', context, status=status)

    by_seat = {player.seat: player for player in players}
    context['seats'] = [{'number': seat, 'player': by_seat.get(seat)} for seat in range(4)]
    if saved.started:
        context['open'] = any(player.away for player in players)
        return render(request, 'front_end/not_playing.html', context, status=status if error else 403)
    context['full'] = len(players) == 4
    context['players'] = [[p.seat, p.name, p.away] for p in players]
    return render(request, 'front_end/waiting.html', context, status=status)
