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
