# Shared broadcast

The Docker service forks one copy of the portable CLI. Its private IPC channel
sends the same frame to the browser (`/events`, server-sent events) and the ANSI
terminal (`/cli`). No viewer can submit commands. A new seed starts automatically
after 500 pieces or a top-out. The browser's pause button only holds its own view.

For the deployed service, run `sh web/deploy.sh` from the project root after
`npm ci`. It tests and rebuilds the portable CLI, ships only runtime files and
recreates the dedicated Compose service on the blog's existing Docker network.
The build downloads and verifies the Argos model. The server keeps all weights
private. The server needs no model API keys or inference network access.

The one-time proxy route in web/Caddyfile is already in /opt/blog/Caddyfile
and the local blog repo. Validate and reload Caddy when changing the route.
Compare the live file before replacing it because the server has extra routes.
The service is in /opt/sonnets-for-tetris on the deployment host.
Use `docker compose -p sonnets -f web/compose.yaml ps` there to check health.
The /health endpoint expects a fresh translated frame within 30 seconds.

Watch with `curl -NsS https://sonnetsfortetris.bobbby.online/cli` or open the
site in a browser. Ctrl-C closes the terminal stream.
