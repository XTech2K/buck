# Buck Online Card Game
This is the code to run a Django web server running buck.

Install the requirements with `pip install -r requirements.txt`, then create or update the database with `python manage.py migrate`

Run the web server with `python manage.py runserver`, or play in the console with `python main.py`

Run the tests with `python manage.py test front_end test_rules`

Games are stored in `db.sqlite3` by default. To use Postgres, set `POSTGRES_HOST`, and if needed `POSTGRES_PORT`, `POSTGRES_DB`, `POSTGRES_USER` and `POSTGRES_PASSWORD`.

Run in Docker with `docker exec -d buck-dev python3 /debugpy/launcher host.docker.internal:57948 -- django/manage.py runserver 0.0.0.0:8000 --nothreading --noreload`

# Setup
For Django and Docker setup, you can follow https://code.visualstudio.com/docs/python/tutorial-django and https://code.visualstudio.com/docs/containers/quickstart-python respectively