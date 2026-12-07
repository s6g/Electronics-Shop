# Electronics Shop

CECY 311 course project, Part A: a secure web shop.
· HTML5 + CSS3 + JS
· Node.js + Express 5
· PostgreSQL 16 
· Docker Compose · runs at `https://localhost:3443`

## File tree

```
Webapp/
├── public/                 the ONLY folder Express serves
│   ├── index.html          Home (Catalog)
│   ├── pages/
│   │   ├── login.html      Login / Register
│   │   ├── cart.html
│   │   └── dashboard.html  Customer Dashboard
│   ├── css/styles.css      one file, one section per lane
│   ├── js/                 one file per page + api.js
│   └── media/products/     Product images
├── private/                served only to the Admin
│   ├── admin.html
│   └── admin.js
├── server/
│   ├── app.js              Express setup, headers, HTTPS
│   ├── db.js               the only file that talks to PostgreSQL
│   ├── auth.js             sessions, hashing, CSRF, rate limit
│   └── routes/             catalog, accounts, orders, admin
├── db/
│   ├── roles.sql           run once as the postgres superuser
│   ├── schema.sql          tables + permissions
│   └── setup.js            builds the tables, adds Products and the Admin
├── w3schools-tests/        test copies for the screenshots
├── certs/                  mkcert files   (not in git)
├── .env                    secrets        (not in git, copy .env.example)
├── docker-compose.yml
└── package.json
```

## Run it (Windows, Docker)

You only install Docker and mkcert. Node and PostgreSQL run in containers.
Run every command from the project folder. Make sure you use **PowerShell**.

### 1. Install the tools (once)

In PowerShell **as Administrator**:
```powershell
wsl --install                       # restart the PC if it asks
winget install Docker.DockerDesktop
winget install FiloSottile.mkcert
```
Reopen PowerShell (no admin needed from now on) and start Docker Desktop.
Check: `docker compose version` and `mkcert -version` both print a version.

### 2. Make the HTTPS certificate (once)

```powershell
mkcert -install
mkcert -cert-file certs/cert.pem -key-file certs/key.pem localhost 127.0.0.1
```
Click **Yes** on the Windows pop-up.

### 3. Create `.env` (once)

Copy `.env.example` to `.env` and fill in all 5 values.
- `SESSION_SECRET`: generate it with
  `docker run --rm node:22 node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`
- `ADMIN_PASSWORD`: 8 to 64 characters, with a letter, a number and a special character.
- Don't use `$`, `#`, quotes or spaces in any value.

### 4. Install the npm packages (once)

```powershell
docker run --rm -v "${PWD}:/app" -w /app node:22 npm ci
```

### 5. Create the database (once)

```powershell
docker compose up -d db
docker compose exec db psql -U postgres -f /db/roles.sql
```
It asks for the `shop_owner` and `shop_app` passwords (twice each). Type `DB_OWNER_PASSWORD` and `DB_APP_PASSWORD` from `.env`. Nothing shows while you type.

### 6. Add the tables and demo data

```powershell
docker compose run --rm web node db/setup.js
```

### 7. Start the shop

```powershell
docker compose up
```
Open `https://localhost:3443` in Chrome or Edge.

## Daily use

| I want to… | Command |
|---|---|
| Start everything | `docker compose up` |
| Stop | `Ctrl+C`, then `docker compose down` |
| See my code changes | `docker compose restart web` |
| Reset the demo data | `docker compose run --rm web node db/setup.js` |
| Read the server logs | `docker compose logs -f web` |

- **Never run `docker compose down -v`.** It deletes the database, and you'd have to redo step 5.
- **Code changes need a restart.** Docker can't see file edits on a Windows drive.
