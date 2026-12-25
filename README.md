# FarmShare

FarmShare is a responsive agricultural equipment sharing and rental platform. The FastAPI application serves the web frontend and JSON REST API from one origin; PostgreSQL stores accounts, categories, equipment, bookings, payment records, reviews, and contact messages.

## Project layout

```text
backend/app/       FastAPI API, SQLAlchemy models, database and authentication
frontend/          Responsive HTML application and uploaded listing photos
tests/             Focused project tests
requirements.txt   Python dependencies
docker-compose.yml Local PostgreSQL service
```

## Run in VS Code

1. Install Python 3.11+ and PostgreSQL 14+ for Windows. The PostgreSQL installer includes the database server and pgAdmin. Download it from the [PostgreSQL Windows installers page](https://www.postgresql.org/download/windows/).
2. Open this folder in VS Code and open a terminal at the project root.
3. During PostgreSQL setup, keep port `5432` and remember the password you set for the `postgres` user. In pgAdmin, create a database named `farmshare` (Databases → Create → Database). Alternatively, in the SQL query tool, run `CREATE DATABASE farmshare;`.
4. Create and activate a virtual environment in PowerShell:

   ```powershell
   python -m venv .venv
   .\.venv\Scripts\Activate.ps1
   python -m pip install -r requirements.txt
   ```

5. Copy `.env.example` to `.env`. Set `DATABASE_URL` to `postgresql+psycopg://postgres:YOUR_POSTGRES_PASSWORD@localhost:5432/farmshare`, replacing `YOUR_POSTGRES_PASSWORD` with the password from setup. Set `JWT_SECRET_KEY` to a long, unique random value. If your password contains URL-reserved characters, URL-encode it.
6. Start the app from the project root:

   ```powershell
   python -m uvicorn backend.app.main:app --reload --env-file .env
   ```

7. Open <http://127.0.0.1:8000>. Interactive API documentation is at <http://127.0.0.1:8000/docs>.

The database tables and the eight equipment categories are created on the first application start. Equipment photos are stored in `frontend/uploads/`; back up that folder alongside the database. Configure a persistent upload volume and a strong secret key before deploying. For production, terminate TLS at a trusted reverse proxy and use managed secrets and database credentials.

## Deploy and get a public link

These steps deploy FarmShare on Render. You will need a GitHub account and a Render account. Do not upload or commit your `.env` file; `.gitignore` already excludes it.

1. Create a GitHub repository and push this project to it. From the project folder, run these commands, replacing the URL with your repository URL:

   ```powershell
   git init
   git add .
   git commit -m "Prepare FarmShare deployment"
   git branch -M main
   git remote add origin https://github.com/YOUR-USERNAME/farmshare.git
   git push -u origin main
   ```

2. In Render, create a PostgreSQL database and copy its **Internal Database URL**. Keep this URL private.
3. Create a **Web Service** linked to the GitHub repository. Set the runtime to Python 3, the build command to `pip install -r requirements.txt`, and the start command to:

   ```text
   python -m uvicorn backend.app.main:app --host 0.0.0.0 --port $PORT
   ```

4. In the web service's Environment settings, add `DATABASE_URL` and `JWT_SECRET_KEY`. For `DATABASE_URL`, use the Render database URL but change its prefix to `postgresql+psycopg://` so the app uses the installed psycopg driver. Set `JWT_SECRET_KEY` to a long, unique secret. Render applies environment variables to the service during deploy. [Render environment variable guide](https://render.com/docs/configure-environment-variables)
5. To keep farmer-uploaded photos after restarts and redeploys, attach a persistent disk to the web service at `/opt/render/project/src/frontend/uploads`. Render's filesystem is otherwise ephemeral, and persistent disks are available on paid web services. [Render persistent disk guide](https://render.com/docs/disks)
6. Deploy the service. When Render reports **Live**, open the public `https://<service-name>.onrender.com` link shown on the service page. Add `/docs` to that link for the API documentation.

Render's FastAPI instructions use a Python web service, `pip install -r requirements.txt`, and a Uvicorn command bound to `0.0.0.0` and the assigned port. [Render FastAPI deployment guide](https://render.com/docs/deploy-fastapi)

Run the focused price-calculation tests with `python -m unittest discover -s tests -v`.

## API overview

- `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me`
- `GET /api/categories`
- `GET /api/equipment` (search via `q`, `category_id`, `location`, `max_price`), `GET /api/equipment/{id}`
- `POST /api/equipment` (authenticated multipart form), `GET /api/equipment/mine`, `PATCH` and `DELETE /api/equipment/{id}`
- `POST /api/bookings/price`, `POST /api/bookings`, `GET /api/bookings/mine`, `GET /api/bookings/requests`
- `POST /api/bookings/{id}/decision?decision=accept|reject`, `POST /api/bookings/{id}/cancel`
- `POST /api/bookings/{id}/review`, `GET /api/reviews`, `GET /api/dashboard`, `POST /api/contact`

Passwords are hashed with Argon2. API access tokens are signed JWTs. Booking requests remain pending until the owner acts; accepting a request locks its equipment row and checks all accepted bookings for time overlap before confirming it. Rental amounts round up to the next whole hour or 24-hour day at the equipment's listed rate.
