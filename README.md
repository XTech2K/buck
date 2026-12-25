# Buck Online Card Game
This is the code to run a Django web server running buck.

Install the requirements with `pip install -r requirements.txt`, then create or update the database with `python manage.py migrate`

Run the web server with `python manage.py runserver`, or play in the console with `python main.py`

Run the tests with `python manage.py test front_end test_rules`

To play with other devices on a home network, set `BUCK_HOSTS` to this computer's network address, for example `BUCK_HOSTS=192.168.1.20 python manage.py runserver 0.0.0.0:8000`. Under WSL, Windows also has to forward the port. In PowerShell as administrator, with this computer's Windows network address:

```
netsh interface portproxy add v4tov4 listenaddress=192.168.1.20 listenport=8000 connectaddress=127.0.0.1 connectport=8000
New-NetFirewallRule -DisplayName "Buck game" -Direction Inbound -Protocol TCP -LocalPort 8000 -RemoteAddress LocalSubnet -Action Allow
```

To undo that:

```
netsh interface portproxy delete v4tov4 listenaddress=192.168.1.20 listenport=8000
Remove-NetFirewallRule -DisplayName "Buck game"
```

Games are stored in `db.sqlite3` by default. To use Postgres, set `POSTGRES_HOST`, and if needed `POSTGRES_PORT`, `POSTGRES_DB`, `POSTGRES_USER` and `POSTGRES_PASSWORD`.

Run in Docker with `docker exec -d buck-dev python3 /debugpy/launcher host.docker.internal:57948 -- django/manage.py runserver 0.0.0.0:8000 --nothreading --noreload`

# Setup
For Django and Docker setup, you can follow https://code.visualstudio.com/docs/python/tutorial-django and https://code.visualstudio.com/docs/containers/quickstart-python respectively