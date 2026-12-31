# Nore

Nore is a self-hosted AIS vessel transit tracker. It connects to [AIS-catcher](https://github.com/jvde-github/AIS-catcher), tracks ships passing through your local area, and logs completed transits to a local SQLite database.

It includes a live map and dashboard, vessel statistics and leaderboards, daily summaries, tide data, vessel photos, Home Assistant support, and an optional read-only MCP endpoint.

## What it does

- **Automatic AIS-catcher setup**: Finds AIS-catcher or Home Assistant's MQTT broker on your local network during setup. Manual connection options are also available in Settings if you need them.
- **Geofencing and transit tracking**: Track ships within a set radius or bounding box. Active vessels are kept in memory and written to SQLite once they leave or go quiet, keeping disk writes low on Raspberry Pi and SD card setups.
- **Live map and dashboard**: See ships currently in your area alongside daily, weekly, monthly, and all-time counts, customisable leaderboards, recent passings, and daily summaries. Works in both light and dark themes.
- **Vessel photos and tides**: Fetches vessel photos automatically where available and displays local tide times and water levels.
- **Home Assistant support**: Exposes `/api/ha/state` and `/ws/live` for the `ais_ship_tracker` integration, and the dashboard can be embedded as a webpage card.
- **Optional read-only MCP and agent API**: Lets AI tools or scripts query your transit history over a read-only connection, disabled by default.

## Quick start

Nore is published as a multi-architecture Docker image (`linux/amd64` and `linux/arm64`) on GitHub Container Registry. You do not need to set any environment variables to get started.

### Docker Compose

Download [docker-compose.yml](docker-compose.yml) (or use the minimal version below) and start the container:

```yaml
services:
  nore:
    image: ghcr.io/buttermilkgreen/nore:latest
    container_name: nore
    restart: unless-stopped
    ports:
      - "8050:8000"
      - "5001:5001/udp"
      - "5001:5001/tcp"
    volumes:
      - nore_data:/data

volumes:
  nore_data:
    name: nore_data
```

```bash
docker compose up -d
```

Open `http://<YOUR_SERVER_IP>:8050` in your browser and follow the setup wizard to connect your AIS source, pick your location, and set your timezone.

If you use **Portainer**, create a new stack, paste the compose file into the web editor, and deploy.

For most setups, Nore will discover AIS-catcher or Home Assistant's MQTT broker automatically. If your receiver is on another network or you prefer to push data directly (over UDP, TCP, HTTP, or MQTT), all connection options and addresses are shown in **Settings → AIS Data Source**.

Environment variables (see [.env.example](.env.example)) are entirely optional and only act as initial defaults. Once you save settings in the web UI, those values are stored in SQLite and persist across restarts.

## Settings

Everything can be configured from the web interface at `/settings` and applies straight away without restarting.

### Connection & Area

- **AIS Data Source**: Choose how Nore receives ship data (Home Assistant Mosquitto, another MQTT broker, or a direct AIS-catcher connection), scan your local network to detect it automatically, test the connection, and set a stale-feed alert interval.
- **Location & Geofence**: Search for a place or enter your home coordinates, then choose the area you want to track (radial distance, bounding box, automatic, or no filter).
- **MCP**: Generate or manage an API key to turn on the read-only MCP server and agent summary endpoint, copy ready-to-use client config snippets, and view live MCP request activity since startup.
- **Gemini Vessel Insights**: Add an optional Gemini API key to unlock an on-demand **More Info** button on ship cards with concise background details beyond AIS data, test your key without using credits, pick a Gemini model, and view lookup, cache-hit, and token usage stats.

### Display

- **Dashboard Layout**: Reorder, show, or hide leaderboard cards and tables on the main dashboard.
- **Ship Cards**: Show whether ships are passing to your left or right based on the compass direction your window or viewpoint faces.
- **Daily Summary**: Set how many ships appear in daily recaps, how slots are ranked, and whether to include story awards, the fastest ship, or watchlisted ships.

### Tracking & Tides

- **Tracking Rules**: Set how long to wait before finishing a transit after a ship goes silent, the speed below which a ship counts as moored, and how long it must stay slow before being marked moored.
- **Ship Filters**: Toggle smaller Class B vessels on or off, add favourite MMSIs to your watchlist (highlighted with a star and featured in summaries), or add MMSIs to an ignore list so they are never logged.
- **Tides**: Turn the dashboard tide card on or off, choose a tide provider (auto-detect, UKHO, NOAA, Open-Meteo, or WorldTides) and nearest station, and pick your preferred datum and units (metres or feet).

### System

- **System**: View the current version, release notes, database size, and cached photo library stats; merge split visits caused by restarts or signal drops; set your timezone; back up or restore your database; restart Nore; or reset settings to defaults.
- **Simulator** *(optional)*: Only shown when `ENABLE_DEBUG=true` is set, for testing the dashboard with simulated vessels.

## Home Assistant

Nore provides `/api/ha/state` and `/ws/live` with attribute parity for the `ais_ship_tracker` custom integration, along with live counts and leaderboards. You can also embed the dashboard in a Home Assistant view using a Webpage (`iframe`) card pointing to `http://<NORE_HOST_IP>:8050`.

## Read-only MCP and agent API

Nore includes a read-only Streamable HTTP MCP server at `/mcp` and a JSON summary endpoint at `/api/v1/agent/summary`. Both use a read-only SQLite connection and stay disabled until you set an API key in **Settings → MCP** (or via `NORE_MCP_API_KEY`).

Example MCP client configuration:

```json
{
  "mcpServers": {
    "nore": {
      "url": "https://your-nore-domain.example/mcp",
      "headers": {
        "Authorization": "Bearer nore_your_long_random_secret_here"
      }
    }
  }
}
```

Available MCP tools:

- `get_transits(start_date, end_date, limit=100)` — Transits within an ISO 8601 date or datetime window.
- `get_period_summary(start_date, end_date, top_n=3)` — Totals and top fastest, longest, widest, and closest vessels for a period.
- `search_vessel(query, limit=20)` — Search vessel history by name, MMSI, or call sign.
- `get_recent_activity(hours=24)` — Short summary of recent sightings and vessel types.

For non-MCP scripts, you can query the summary endpoint directly:

```bash
curl -H "Authorization: Bearer nore_your_long_random_secret_here" \
  "https://your-nore-domain.example/api/v1/agent/summary?hours=24&top_n=3"
```

## Building from source

To build and run locally from a clone of this repository:

```bash
docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d --build
```

## Further reading

- [ARCHITECTURE.md](ARCHITECTURE.md) — System design, data flow, and API details
- [SECURITY_GUIDE.md](SECURITY_GUIDE.md) — Notes on exposing Nore and setting access tokens
- [CHANGELOG.md](CHANGELOG.md) — Release history
