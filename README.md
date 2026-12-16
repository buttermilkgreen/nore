# Note: This is in early preview. V1 to be released before the end of 2026. 

# 🚢 Shipsy — Lightweight AIS Vessel Transit Tracker

**Shipsy** is a self-contained Python 3.12 application that ingests real-time AIS streams from **AIS-catcher** (via MQTT, raw UDP/TCP JSON streams, or HTTP POST), filters vessels against a configurable geographic geofence (radial distance or bounding box), manages active vessel transit sessions in memory to eliminate database thrashing, and flushes completed transits to a persistent SQLite database (`/data/ais_records.db`).

It includes a responsive dark-mode web dashboard, REST/WebSocket APIs, and built-in compatibility with the Home Assistant `ais_ship_tracker` custom integration.

For detailed technical design, data flows, and subsystem specifications, see [ARCHITECTURE.md](ARCHITECTURE.md).

---

## ✨ Features

- **Zero-Friction Multi-Transport Ingestion (`INGEST_MODE=AUTO`)**:
  - **MQTT**: Subscribes to AIS-catcher JSON topics (`ais/#, aiscatcher/#`). When `MQTT_HOST=auto`, Shipsy automatically probes your local network for Home Assistant's Mosquitto broker (`homeassistant.local`, `homeassistant`, `mosquitto`).
  - **Standalone UDP / TCP / HTTP (No Home Assistant or MQTT Broker Required)**: Listens simultaneously on UDP `:5001`, TCP `:5001`, and `POST /api/ingest` (`:8050`) so standalone AIS-catcher users can point AIS-catcher directly at Shipsy.
- **Geofencing & Closest Point of Approach (CPA)**:
  - Filter incoming pings using either a **Centre-Coordinate Radius** (`HOME_LAT`, `HOME_LON`, `RADIUS_KM`) or a **Bounding Box** (`LAT_MIN`, `LAT_MAX`, `LON_MIN`, `LON_MAX`).
  - Automatically calculates Haversine distance (`min_distance_km`) to your home coordinates on every ping.
- **In-Memory Stateful Transit Tracker**:
  - Tracks `first_seen`, `last_seen`, `max_sog` (knots), `min_distance_km` (CPA), `moored_seconds` (accumulated whenever `sog < 0.5` knots), and peak simultaneous vessels in the zone.
  - Correlates asynchronous AIS Type 5 / Type 24 static broadcasts (`shipname`, `shiptype`, `destination`, `callsign`, `imo`, `length`) with position reports in memory.
  - Flushes a single completed transit row to SQLite (`/data/ais_records.db` in WAL mode) once a vessel exits the geofence or goes silent for `SESSION_TIMEOUT_MINUTES` (default: 15 minutes).
- **Dark-Mode Dashboard & FastAPI Backend**:
  - `GET /` — Real-time dark-mode web UI (Currently in View, Today/Week/Month/All-Time counters, and Leaderboards).
  - `GET /api/live` — Active vessels currently inside the geofence.
  - `GET /api/stats/counts` — Transit and unique vessel totals for Today, This Week, This Month, and All-Time.
  - `GET /api/stats/leaderboards` — Most Frequent Vessels, Fastest Transits, Longest Moored Vessels, Longest Ships, Closest CPA, and Peak Simultaneous Concurrency.
  - `GET /api/ha/state` & `WS /ws/live` — Companion endpoints for Home Assistant integration.

---

## 📦 1. Building & Pushing the Image (GHCR or Docker Hub)

### Option A: GitHub Container Registry (`ghcr.io`)

1. **Authenticate with GitHub Packages:**
   ```bash
   echo $CR_PAT | docker login ghcr.io -u buttermilkgreen --password-stdin
   ```

2. **Build and push (single-arch or multi-arch for Raspberry Pi / x86_64):**
   ```bash
   # Standard local architecture build & push
   docker build -t ghcr.io/buttermilkgreen/shipsy:latest .
   docker push ghcr.io/buttermilkgreen/shipsy:latest

   # Or multi-arch (linux/amd64 + linux/arm64 for Raspberry Pi / Home Server)
   docker buildx create --use --name shipsy-builder || true
   docker buildx build \
     --platform linux/amd64,linux/arm64 \
     -t ghcr.io/buttermilkgreen/shipsy:latest \
     --push .
   ```

### Option B: Docker Hub

```bash
docker login
docker build -t YOUR_DOCKERHUB_USER/shipsy:latest .
docker push YOUR_DOCKERHUB_USER/shipsy:latest
```

---

## 🐳 2. Deploying via Portainer (Compose Stack)

1. Open **Portainer** and navigate to **Stacks** → **+ Add stack**.
2. Name the stack `shipsy`.
3. Under **Build method**, select **Web editor** (or **Repository** if pulling directly from GitHub) and paste the following Compose configuration:

```yaml
services:
  shipsy:
    image: ghcr.io/buttermilkgreen/shipsy:latest
    container_name: shipsy
    restart: unless-stopped
    ports:
      - "${PORT:-8050}:8000"
      - "5001:5001/udp"
      - "5001:5001/tcp"
    volumes:
      - shipsy_data:/data
    environment:
      INGEST_MODE: ${INGEST_MODE:-AUTO}
      MQTT_HOST: ${MQTT_HOST:-auto}
      MQTT_PORT: ${MQTT_PORT:-1883}
      MQTT_USERNAME: ${MQTT_USERNAME:-}
      MQTT_PASSWORD: ${MQTT_PASSWORD:-}
      MQTT_TOPIC: ${MQTT_TOPIC:-ais/#, aiscatcher/#}
      STREAM_PORT: ${STREAM_PORT:-5001}
      GEOFENCE_MODE: ${GEOFENCE_MODE:-RADIUS}
      HOME_LAT: ${HOME_LAT:-51.0500}
      HOME_LON: ${HOME_LON:-1.5000}
      RADIUS_KM: ${RADIUS_KM:-15.0}
      LAT_MIN: ${LAT_MIN:-}
      LAT_MAX: ${LAT_MAX:-}
      LON_MIN: ${LON_MIN:-}
      LON_MAX: ${LON_MAX:-}
      SESSION_TIMEOUT_MINUTES: ${SESSION_TIMEOUT_MINUTES:-15}
      MOORED_SOG_THRESHOLD_KNOTS: ${MOORED_SOG_THRESHOLD_KNOTS:-0.5}
      INCLUDE_CLASS_B: ${INCLUDE_CLASS_B:-true}
      DB_PATH: /data/ais_records.db

volumes:
  shipsy_data:
```

4. Scroll down to **Environment variables** in Portainer (or click **Load variables from .env file** using `.env.example`) and set your coordinates:
   - **For Radial Geofence:** Set `GEOFENCE_MODE=RADIUS`, `HOME_LAT`, `HOME_LON`, and `RADIUS_KM`.
   - **For Bounding Box Geofence:** Set `GEOFENCE_MODE=BBOX`, `LAT_MIN`, `LAT_MAX`, `LON_MIN`, `LON_MAX` (plus optional `HOME_LAT`/`HOME_LON` for closest-approach distance calculation).
5. Click **Deploy the stack**.
6. Open `http://<YOUR_SERVER_IP>:8050` to view the live Shipsy dashboard!

> **Running with Docker Compose CLI:** End-users can download `docker-compose.yml` and run `docker compose up -d` to pull the prebuilt image without cloning the repo. To build locally from source instead, run `docker compose -f docker-compose.yml -f docker-compose.dev.yml up -d --build`.

> **Note on Configuration Precedence**: Environment variables provide initial seed defaults when you first deploy Shipsy. Once you adjust and save settings in the Web UI, those settings are stored persistently in SQLite and take precedence across container restarts. You can revert back to your environment variable defaults at any time using the **Reset to Defaults** button in the Settings view.

---

## 📡 3. Configuring AIS-catcher to Feed Shipsy

Shipsy works both **with Home Assistant (Mosquitto MQTT)** and **completely standalone (direct UDP, TCP, or HTTP from AIS-catcher)**.

### Method A: Standalone AIS-catcher via UDP (Simplest — No MQTT Broker Needed)
Point AIS-catcher directly at your Shipsy server IP on UDP port `5001` with JSON output enabled:

```bash
AIS-catcher -u <SHIPSY_HOST_IP> 5001 -o 5
```
*(In `AIS-catcher` config file or Docker arguments, add `-u <SHIPSY_HOST_IP> 5001` — Shipsy's default `INGEST_MODE=AUTO` or `INGEST_MODE=UDP` listens on UDP 5001 out of the box).*

### Method B: Standalone AIS-catcher via TCP
Push newline-delimited JSON over TCP to Shipsy port `5001`:

```bash
AIS-catcher -P <SHIPSY_HOST_IP> 5001
```

### Method C: Standalone AIS-catcher via HTTP POST
Send JSON payloads directly to Shipsy's web port (`8050`):

```bash
AIS-catcher -H http://<SHIPSY_HOST_IP>:8050/api/ingest
```

### Method D: Via MQTT (Home Assistant Mosquitto or Standalone Broker)
If AIS-catcher is already publishing to your Home Assistant Mosquitto broker (or any MQTT broker):

```bash
AIS-catcher -M mqtt://<MOSQUITTO_IP>:1883 -O topic=ais/rx
```
In Shipsy:
- Leave `INGEST_MODE=AUTO` (or set `INGEST_MODE=MQTT`).
- Leave `MQTT_HOST=auto` (to auto-detect `homeassistant.local:1883`) or set `MQTT_HOST=<MOSQUITTO_IP>`.
- Set `MQTT_USERNAME` and `MQTT_PASSWORD` if your Mosquitto broker requires authentication.
- Default subscribed topics are `ais/#, aiscatcher/#`.

---

## 🏠 4. Home Assistant Integration

Shipsy exposes `/api/ha/state` and `/ws/live` with 100% attribute parity (`name`, `mmsi`, `spotted_time`, `latitude`, `longitude`, `sog`, `cog`, `heading`, `nav_status_string`, `vessel_class`, `icon`, `destination`, `eta`, `ship_length`, `imo_number`, `call_sign`, `vessel_type`) for the `ais_ship_tracker` integration, plus live `counts` and `leaderboards`.

You can also embed Shipsy's dark-mode dashboard directly into any Home Assistant Lovelace view using a **Webpage (`iframe`) Card** pointing to `http://<SHIPSY_HOST_IP>:8050`.

---

## ⚙️ 5. Web-Based Settings & Live Configuration

You can configure Shipsy directly from the web interface at **`http://<SHIPSY_HOST_IP>:8050/settings`** without needing to manually edit the `.env` file or recreate containers:

* **Geofence Mode & Boundary Coordinates**:
  * Switch between **Bounding Box (`BBOX`)**, **Radial (`RADIUS`)**, **Automatic (`AUTO`)**, and **None (`NONE`)**.
  * Adjust bounding box coordinates: **Lat Min (South)**, **Lat Max (North)**, **Lon Min (West)**, and **Lon Max (East)** in decimal degrees.
  * Adjust **Home Reference Point** (`HOME_LAT`, `HOME_LON`) and **Radius (km)** for Closest Point of Approach (CPA) calculations.
* **Vessel Filtering & Transit Rules**:
  * **Moored Speed Threshold**: Adjust speed (in knots, default `0.5 kn`) below which vessels accumulate moored duration.
  * **Class B Vessel Ingestion**: Toggle between tracking all vessels (Commercial Class A + Pleasure / Recreational Class B) or filtering out Class B small craft.
  * **Inactivity Session Timeout**: Number of minutes without an AIS ping before concluding and archiving the transit to SQLite (default `15 min`).
  * **Exclusive Watchlist**: Filter down to specific 9-digit MMSIs.
* **Instant Live Application & Persistence**:
  * Clicking **💾 Save Configuration** persists settings to SQLite (`/data/ais_records.db`), syncs values to `.env`, and **applies them live in-memory immediately** without downtime.
  * An explicit **🔄 Restart Server** button is provided if you wish to trigger a full process/container reboot. Active vessel sessions are safely flushed to SQLite before restart, and the web interface automatically reconnects once the server is back online.

---

## 🤖 6. Built-In Read-Only MCP & Agent API

Nore includes a built-in, stateless **Streamable HTTP MCP** server at `/mcp` and a lightweight REST summary endpoint at `/api/v1/agent/summary`. Both use a dedicated read-only SQLite connection (`?mode=ro`) and are **disabled by default** (`503`) until an API key is configured.

### Enable MCP Access
1. Set `NORE_MCP_API_KEY` in `.env` or `docker-compose.yml` (or generate/save one in **Settings → Connection & Area → MCP**):
   ```env
   NORE_MCP_API_KEY=nore_your_long_random_secret_here
   ```
2. Restart or save settings, then connect your MCP client over HTTPS (e.g., behind a reverse proxy or tunnel):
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
3. Non-MCP scripts can fetch the JSON summary directly:
   ```bash
   curl -H "Authorization: Bearer nore_your_long_random_secret_here" \
     "https://your-nore-domain.example/api/v1/agent/summary?hours=24&top_n=3"
   ```

### Available MCP Tools
* `get_transits(start_date, end_date, limit=100)` — Vessel transits overlapping an ISO 8601 date/datetime window.
* `get_period_summary(start_date, end_date, top_n=3)` — Total transits, unique vessels, and top fastest, longest, widest, and closest vessels.
* `search_vessel(query, limit=20)` — Search vessel history and recent transits by name, MMSI, or call sign.
* `get_recent_activity(hours=24)` — Concise digest of recent vessel sightings and type breakdowns.
