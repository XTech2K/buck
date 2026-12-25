# Buck Online Card Game
This is the code to run a Django web server running buck.

## Running locally
Set up a virtual environment and the database. Run `migrate` again whenever you update the code. On Ubuntu, including under WSL, you may need to run `sudo apt install python3-venv` first.

```
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
.venv/bin/python manage.py migrate
```

Start the web server, then open http://127.0.0.1:8000/buck/. Press Ctrl+C to stop it.

```
.venv/bin/python manage.py runserver
```

Each player needs a separate browser or browser profile, since a browser can only hold one seat in a game.

To play in the console instead, run `.venv/bin/python main.py`. To run the tests, run `.venv/bin/python manage.py test front_end test_rules`.

Games are stored in `db.sqlite3` by default. To use Postgres, set `POSTGRES_HOST`, and if needed `POSTGRES_PORT`, `POSTGRES_DB`, `POSTGRES_USER` and `POSTGRES_PASSWORD`.

## Playing on a home network
The server runs in development mode, so only do this on a network you trust, and don't forward the port on your router.

In these steps, replace `<your-ip>` with this computer's address on the network. On Windows, including with WSL, run `ipconfig` in Windows and use the IPv4 address of your Wi-Fi or Ethernet adapter. Don't use the address WSL shows.

### 1. Start the server
`BUCK_HOSTS` lists the addresses the server accepts besides this computer's own, separated by commas.

```
BUCK_HOSTS=<your-ip> .venv/bin/python manage.py runserver 0.0.0.0:8000
```

### 2. Open the port (WSL on Windows)
This is only needed once. In PowerShell as administrator, forward the port to WSL and allow connections from your own network:

```
netsh interface portproxy add v4tov4 listenaddress=<your-ip> listenport=8000 connectaddress=127.0.0.1 connectport=8000
New-NetFirewallRule -DisplayName "Buck game" -Direction Inbound -Protocol TCP -LocalPort 8000 -RemoteAddress LocalSubnet -Action Allow
```

On other systems, there is nothing to forward, but a firewall may need to allow incoming connections on TCP port 8000.

### 3. Play
On each device, open `http://<your-ip>:8000/buck/`. One player creates a game and shares its code or link.

If a device can't connect:
- Check that it is on the same network, not a guest network or mobile data, and that the address starts with `http://`, not `https://`.
- Check whether this computer's address has changed. If it has, remove the old forwarding as shown below, then repeat steps 1 and 2 with the new address, leaving out the firewall rule.
- Keep this computer awake and the server running.

### Closing the port
Nobody can reach the game while the server is stopped. The forwarding and firewall rule stay in place until you remove them, even after a reboot, and the rule applies to anything using port 8000 on any network you join.

To turn the firewall rule off between games and on again, in PowerShell as administrator:

```
Disable-NetFirewallRule -DisplayName "Buck game"
Enable-NetFirewallRule -DisplayName "Buck game"
```

To remove everything:

```
netsh interface portproxy delete v4tov4 listenaddress=<your-ip> listenport=8000
Remove-NetFirewallRule -DisplayName "Buck game"
```

To see what is set up:

```
netsh interface portproxy show v4tov4
Get-NetFirewallRule -DisplayName "Buck game"
```

## Docker
Run in Docker with `docker exec -d buck-dev python3 /debugpy/launcher host.docker.internal:57948 -- django/manage.py runserver 0.0.0.0:8000 --nothreading --noreload`

# Setup
For Django and Docker setup, you can follow https://code.visualstudio.com/docs/python/tutorial-django and https://code.visualstudio.com/docs/containers/quickstart-python respectively