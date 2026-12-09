# Tadele Aschale Portfolio

A Node.js/Express and MySQL portfolio with a public website, a protected admin dashboard, project management, editable site settings and skills, and a contact inbox.

## Requirements

- Node.js 20 or newer
- MySQL 8.0 or newer (or a compatible MariaDB server)

## Run locally

1. Create a MySQL database and user, or start the included database container:

   ```sh
   docker compose up --build
   ```

   Set `MYSQL_ROOT_PASSWORD`, `ADMIN_PASSWORD`, `SESSION_SECRET`, and `PUBLIC_URL` in your shell or a local `.env` file before running Compose. Use unique passwords, a random secret of at least 32 characters, and the site's public origin. To enable password recovery, also set the email variables.

2. For a local Node.js run, copy `.env.example` to `.env` and set `DATABASE_URL`, `ADMIN_PASSWORD`, and `SESSION_SECRET`. Use a MySQL URL such as `mysql://portfolio:password@localhost:3306/portflow`.

3. Install dependencies and initialize the schema and example portfolio records:

   ```sh
   npm install
   npm run db:init
   npm start
   ```

   Starting the app builds the React full-screen Home background slideshow automatically. Its three optimized portrait images are served from `public/images`.

4. Open `http://localhost:3000`. The admin sign-in is at `http://localhost:3000/login`; the protected dashboard is at `http://localhost:3000/admin`.

Sign in to the admin area using the username configured in `ADMIN_USERNAME` (defaults to `admin`) and the configured admin password. The email address in `MY_RECEIVER_EMAIL` is used for password recovery, not sign-in. There is no public registration route.

## Open from another device

The web server listens on all network interfaces. While the server is running, devices on the same local network can visit `http://<server-lan-ip>:3000` (for example, `http://192.168.1.25:3000`). On Windows, find the server's IPv4 address with `ipconfig`. Do not use `localhost` on the second device; that points back to the second device itself. Allow inbound TCP port 3000 in the server computer's private-network firewall if prompted. The browser connects to Express, and Express connects to MySQL; do not expose MySQL's port to client devices.

For access from outside the local network, deploy the app and MySQL to a hosting provider and use its public HTTPS URL. Set `PUBLIC_URL` to that reachable URL (or to the LAN URL for local-network password reset links). A private LAN address is not publicly reachable.

## Admin password recovery

The sign-in page links to `/forgot-password`. Enter the admin email address to receive a one-time reset link at `MY_RECEIVER_EMAIL`; the link expires after 30 minutes and changes the password only for the configured admin account. Set `EMAIL_USER` and `EMAIL_PASS` to a Gmail account and app password, `MY_RECEIVER_EMAIL` to the admin recovery inbox, and `PUBLIC_URL` to the public site origin (for example, `https://your-domain.example`). For local development, `PUBLIC_URL=http://localhost:3000` is sufficient. Passwords must be at least 12 characters. Reset credentials are stored as scrypt hashes in MySQL, and a reset invalidates existing admin sessions.

## Admin dashboard

- **Projects:** add, edit, publish/unpublish, reorder, and delete project cards.
- **Site settings:** edit profile/contact details, biography, and skill categories (valid JSON).
- **Messages:** review, mark read/unread, and delete contact form submissions.

The initial admin password and signing secret are environment variables. After a password reset, the new password is stored as a scrypt hash in MySQL; the signing secret remains in the environment. Admin cookies are HTTP-only, SameSite strict, and secure in production. Login and contact submission are rate limited. Admin mutation requests must be same-origin.

## Database

`db/schema.sql` creates the `projects`, `contacts`, `site_settings`, `admin_credentials`, and `admin_password_resets` tables, stores project lists and skills as JSON, creates indexes and update timestamps, and inserts the initial profile and two projects. Initialization is safe to rerun; it does not overwrite existing settings or project data.

The public API reads only published projects. Contact form messages are validated and saved to the `contacts` table; they are not sent by email.

The default MySQL database is named `portflow`. The included Compose setup creates it automatically. Switching an existing PostgreSQL installation to MySQL does not migrate the existing database; export and migrate that data separately before changing production over.

## Deployment

Deploy the app alongside a managed MySQL or MariaDB database. Configure these environment variables in the hosting dashboard:

- `NODE_ENV=production`
- `DATABASE_URL` — a `mysql://` or `mariadb://` connection string from the provider
- `DATABASE_SSL=true` when the provider requires TLS and its certificate is trusted by Node.js
- `ADMIN_USERNAME`
- `ADMIN_PASSWORD` — at least 12 characters
- `SESSION_SECRET` — a random secret of at least 32 characters
- `PUBLIC_URL` — the public origin used to construct password-reset links
- `EMAIL_USER`, `EMAIL_PASS`, `MY_RECEIVER_EMAIL` — required for password recovery
- `PORT` — supplied by many hosting providers

Build with `npm install` and start with `npm run db:init && npm start`. The initializer is idempotent and can also be run as a one-off release command. Alternatively, the included Dockerfile and `docker-compose.yml` run the app with MySQL.

Place `ipes-screenshot.png` and `enesse-screenshot.png` beside `index.html` to use the provided screenshot paths. Both project cards have visual fallbacks if their images are not present.

## Render static-site deployment

This repository also includes a static build for the portfolio frontend:

```sh
npm install
npm run build
```

Publish the generated `dist` directory as a Render Static Site. `render.yaml` configures the
publish directory and rewrites `/*` to `/index.html`, preserving direct requests to `/login`,
`/admin`, and the portfolio section routes.

Login, logout, contact storage, project editing, and site settings require the existing Express
API and MySQL database. Deploy `server.js` as a separate Render Web Service, then set these
frontend and backend environment variables:

- Static Site: `PUBLIC_API_URL=https://<your-deployed-api-host>` (do not include `/api`)
- Web Service: `PUBLIC_URL=https://<your-static-site-host>`
- Web Service: `ALLOWED_ORIGIN=https://<your-static-site-host>`

Do not set `PUBLIC_API_URL` to `localhost` in production. If the static site and API use the
same origin, leave `PUBLIC_API_URL` empty and the frontend uses relative `/api` URLs.
