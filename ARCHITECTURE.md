# Shipsy Architecture & Technical Design

This document details the architecture, design principles, data models, and component interactions of **Shipsy** — an edge-ready, lightweight AIS (Automatic Identification System) vessel transit tracking and analytics engine.

---

## 1. High-Level Architecture

Shipsy is structured as an asynchronous event-driven pipeline that ingests continuous high-frequency AIS radio telemetry, applies spatial filters, maintains stateful transit sessions in memory to protect storage from write wear, and persists completed transits to an embedded SQLite database.

```mermaid
flowchart TD
    subgraph IngestionSources["AIS Telemetry Sources"]
        AIS_MQTT["AIS-catcher / Mosquitto\n(MQTT: ais/#, aiscatcher/#)"]
        AIS_UDP["AIS-catcher UDP Stream\n(:5001)"]
        AIS_TCP["AIS-catcher TCP Stream\n(:5001)"]
        AIS_HTTP["Webhook Ingest\n(POST /api/ingest)"]
    end

    subgraph ShipsyCore["Shipsy Core Engine (FastAPI / Python 3.12)"]
        IngestMgr["Ingestion Manager\n(app/ingestor.py)"]
        GeofenceEng["Geofence Filter\n(Radial / Bounding Box)\n(app/geofence.py)"]
        Tracker["In-Memory Transit Tracker\n(app/tracker.py)\n- Active Transit Sessions\n- CPA & SOG Calculator\n- Mooring Accumulator\n- Static Metadata Correlator"]
        Sweeper["Session Sweeper Loop\n(Async background task)"]
        PhotoMgr["Photo Manager\n(app/photos.py)\nMulti-source fallback & moderation"]
        TideEng["Tide & Marine Engine\n(app/tides.py)\nMulti-tier prediction fallback"]
        DB["Persistence Layer (SQLite WAL)\n(app/database.py)\n/data/ais_records.db"]
        API["FastAPI App, Ingress & WebSockets\n(app/main.py)"]
    end

    subgraph ExternalServices["External Maritime Data Feeds"]
        TideAPIs["UKHO ADMIRALTY / Open-Meteo\n(Tides & Sea Level)"]
        PhotoCDNs["Shipspotting / Wikimedia / MT\n(Vessel Imagery)"]
    end

    subgraph Clients["Presentation & Integration"]
        ViteUI["React 19 + Vite + Tailwind + shadcn/ui Dashboard\n(Modern SPA w/ Leaflet Live Map)"]
        JinjaUI["Jinja2 Fallback Templates\n(SSR Dashboard)"]
        HomeAssistant["Home Assistant\n(Ingress & ais_ship_tracker Integration)"]
    end

    %% Ingestion flow
    AIS_MQTT -->|MQTT JSON| IngestMgr
    AIS_UDP -->|Raw UDP Line| IngestMgr
    AIS_TCP -->|Raw TCP Stream| IngestMgr
    AIS_HTTP -->|JSON Payload| IngestMgr

    %% Processing flow
    IngestMgr -->|Parsed AIS Dict| GeofenceEng
    GeofenceEng -->|Passed Pings| Tracker
    Tracker <-->|Static Metadata Cache| Tracker
    Sweeper -->|Poll Expired (30s)| Tracker
    Tracker -->|Flush Completed Transits| DB
    Tracker -.->|Trigger Photo Fetch| PhotoMgr
    PhotoMgr -->|Save Images & Blacklist| DB
    PhotoMgr <-->|Fetch Image Assets| PhotoCDNs
    TideEng <-->|Fetch Tide Forecasts| TideAPIs

    %% Serving flow
    DB <-->|Historical Stats & Leaderboards| API
    Tracker <-->|Active Sessions & Concurrency| API
    PhotoMgr <-->|Serve Vessel Images| API
    TideEng <-->|Serve Tide Curves & Extremes| API
    API -->|WebSocket /ws/live| ViteUI
    API -->|REST API /api/*| ViteUI
    API -->|HTML Rendering| JinjaUI
    API -->|State /api/ha/state & Ingress| HomeAssistant
```

---

## 2. Core Subsystems

### 2.1 Ingestion Layer (`app/ingestor.py`)
Shipsy supports multiple concurrent ingestion transports configured via `INGEST_MODE` (`AUTO`, `AISCATCHER_HTTP`, `MQTT`, `UDP`, `TCP_LISTEN`, `TCP_CONNECT`) and managed either via environment variables or dynamically in the **AIS Data Source** section of the Settings UI:
- **AIS-catcher Direct & LAN Auto-Scan**: Supports polling AIS-catcher's built-in Web UI JSON feed (`AISCATCHER_URL/api/ships.json` on port `8100`), connecting outbound to an AIS-catcher TCP server (`TCP_CONNECT`), or listening on UDP/TCP sockets. `POST /api/settings/discover-aiscatcher` scans local hostnames and the `/24` LAN subnet for active AIS-catcher instances.
- **MQTT Ingest (Home Assistant Mosquitto & Standalone Brokers)**: Uses `aiomqtt` (with optional TLS/SSL) to subscribe to AIS topics (`ais/#`, `aiscatcher/#`, or custom comma-separated topics). Supports automatic broker discovery (`MQTT_HOST=auto` or on-demand via `POST /api/settings/discover-mqtt`) probing common local Home Assistant Mosquitto addresses (`homeassistant.local`, `homeassistant`, `mosquitto`, `core-mosquitto`, `127.0.0.1`, `localhost`), as well as live non-destructive connection testing via `POST /api/settings/test-mqtt`.
- **UDP Socket Server**: Asynchronous DatagramProtocol listening on `UDP_PORT` / `STREAM_PORT` (default `:5001`) parsing newline-delimited JSON messages emitted by AIS-catcher with anchored task tracking and bounded backpressure (`MAX_PENDING_PAYLOAD_TASKS = 500`).
- **TCP Socket Server & Client**: Asynchronous socket server and outbound client on `TCP_PORT` / `STREAM_PORT`, tracking active client streams and writers for deterministic shutdown and reconnect cleanup.
- **Hot-Reloading (`IngestionManager.reload()`)**: When data source settings are saved or reset in the UI, `IngestionManager` gracefully stops active socket/MQTT workers and restarts with the updated configuration without requiring a container or server restart.
- **HTTP Endpoint**: `POST /api/ingest` allowing push ingestion from webhooks or HTTP relays.
- **Payload Normalization**: Translates raw AIS-catcher JSON variants into normalized internal dictionaries (handling both camelCase and snake_case keys for lat, lon, sog, cog, mmsi, heading, shipname, imo, dimensions, etc.).

### 2.2 Geofence & Spatial Engine (`app/geofence.py`, `app/geocoding.py`)
Filters high-volume marine traffic down to the user's localized zone of interest:
- **Home Reference Point**: Central reference coordinates used for live map centering, Closest Point of Approach (CPA) calculations, and tide station discovery. Managed directly via the UI with database-first persistence in SQLite (`app_settings`).
- **Address & Place Lookup (`app/geocoding.py`)**: Proxy endpoint `GET /api/geofence/lookup?q=...` resolves addresses, towns, harbours, and postcodes into geographic coordinates via OpenStreetMap Nominatim with in-memory caching and browser GPS fallback.
- **Radial Mode (`GEOFENCE_MODE=RADIUS`)**: Computes great-circle distance between incoming pings and `(HOME_LAT, HOME_LON)` using the **Haversine formula**. Vessels within `RADIUS_KM` enter tracking.
- **Bounding Box Mode (`GEOFENCE_MODE=BOUNDING_BOX`)**: Evaluates coordinate containment against `LAT_MIN`, `LAT_MAX`, `LON_MIN`, `LON_MAX`.
- **Class B Filtering**: Optional exclusion of Class B AIS transponders via `INCLUDE_CLASS_B=false`.

### 2.3 Stateful In-Memory Transit Tracker (`app/tracker.py`)
To prevent flash storage degradation and database lock contention caused by high-rate position reports, Shipsy buffers active transits entirely in RAM.
- **`TransitSession`**:
  - `first_seen`, `last_seen`: Start and latest timestamps.
  - `max_sog`, `avg_sog`, `min_underway_sog`: Speed Over Ground profile (peak speed, running average, minimum underway speed above moored threshold in knots).
  - `min_distance_km`, `cpa_time`, `cpa_lat`, `cpa_lon`, `cpa_sog`: Closest Point of Approach telemetry bundle (distance, timestamp, coordinates, and speed at CPA).
  - `distance_travelled_km`: Cumulative track distance traversed through the geofence.
  - `entry_cog`, `exit_cog`: Initial entry bearing and final exit course over ground.
  - `ship_width`, `draught`, `eta`, `nav_status_string`: Preserved static dimensions and voyage properties.
  - `moored_seconds`: Cumulative seconds spent below `MOORED_SOG_THRESHOLD_KNOTS` (default: 0.5 kn).
  - `ping_count`: Running total of AIS pings received during this session.
- **Metadata Correlation**: Position reports (Types 1, 2, 3, 18, 19) are merged with asynchronous static voyage data (Types 5, 24) containing `shipname`, `imo`, `callsign`, `destination`, `shiptype`, and dimensions (`to_bow`, `to_stern`, `to_port`, `to_starboard`). Shipsy retains an LRU cache (`MAX_STATIC_CACHE_SIZE = 5000`) of static vessel profiles so name and dimensions are immediately populated even if a static broadcast occurs prior to zone entry.
- **Concurrency Tracking**: Measures the number of active vessels concurrently in the geofence, recording all-time peaks and hourly peaks.
- **Lifecycle & Sweeping**:
  - A background loop sweeps active sessions every 30 seconds.
  - When a vessel exits the geofence or goes silent for longer than `SESSION_TIMEOUT_MINUTES` (default: 15 min), the session is finalized and marked completed in SQLite.
- **Restart Resilience & Resumption Stitching**:
  - **Startup Hydration**: On application boot (prior to starting AIS ingest), active in-flight transit sessions from SQLite (`is_active = 1`) are restored back into memory with full continuity (preserving `first_seen`, CPA distance, max speed, moored time, and map breadcrumbs).
  - **Anti-Split Resumption Guard**: When an incoming AIS position packet arrives for an untracked MMSI, Shipsy checks for any recently ended or open transit in SQLite within `SESSION_TIMEOUT_MINUTES`. If found, it re-adopts and resumes the existing transit row rather than inserting a duplicate.
  - **Self-Healing Auto-Deduplication**: On boot and on-demand via the Web UI Settings, Shipsy detects and merges split transit fragments caused by past restarts or temporary signal loss, healing all-time and daily counts.
  - **Throttled Persistence & Mutex Decoupling**: Position updates during active vessel tracking are throttled to at most once every 10–15 seconds per vessel, and database disk commits are executed outside the tracker's primary mutex (`_lock`) to preserve ultra-low latency for WebSocket broadcasts and live API queries.
- **Simulator & Telemetry Synthesis**: When running in simulator or debug mode (`action=spawn` or `action=seed_history`), Shipsy generates architecturally accurate beam-to-length ratios, water drafts, call signs, ETAs, navigational status strings, CPA approach coordinates, and polyline tracks passing smoothly through the geofence to ensure full realism across all Tier 1–3 telemetry columns.

```mermaid
stateDiagram-v2
    [*] --> Detected: AIS Ping Received
    Detected --> FilteredOut: Outside Geofence
    FilteredOut --> [*]
    
    Detected --> ActiveTracking: Inside Geofence (New MMSI)
    
    state ActiveTracking {
        [*] --> Underway: SOG >= Moored Threshold
        [*] --> Moored: SOG < Moored Threshold
        Underway --> Moored: SOG drops below threshold
        Moored --> Underway: SOG rises above threshold
        --
        Note: Update CPA (min_dist), max_sog, last_seen, coords
    }
    
    ActiveTracking --> ActiveTracking: Ping Inside Geofence
    ActiveTracking --> SweeperWait: Signal lost / Outside geofence
    
    state SweeperWait {
        Waiting: Idle for < SESSION_TIMEOUT_MINUTES
    }
    
    SweeperWait --> ActiveTracking: New Ping received within timeout
    SweeperWait --> Finalized: Inactivity >= SESSION_TIMEOUT_MINUTES
    
    Finalized --> DB_Flush: Write to transits table in SQLite
    DB_Flush --> [*]
```

### 2.4 Persistence Layer (`app/database.py`)
Shipsy utilizes SQLite with Write-Ahead Logging (`PRAGMA journal_mode=WAL`), `PRAGMA synchronous=NORMAL`, `PRAGMA busy_timeout = 5000`, `PRAGMA cache_size = -16000` (16MB), `PRAGMA temp_store = MEMORY`, and an internal `asyncio.Lock` (`_write_lock`) to serialize write transactions while allowing non-blocking concurrent reads. Composite indexes (`idx_transits_mmsi_end_time`, `idx_transits_active`) optimize frequent recent transit lookups and active vessel queries. Startup duplicate culling is window-scoped to a 7-day rolling window and lazily loads `track_json` only for candidate merging pairs, acquiring `_write_lock` solely during final write operations.
- **`transits` table**: Historical transits record with calculated duration, peak, average, and minimum underway speeds, closest approach telemetry bundle (distance, timestamp, coordinates, speed), cumulative track distance, entry/exit bearings, moored durations, static dimensions (length, beam, draft), voyage ETA, navigational status, ping volume, and breadcrumb tracks.
- **`hourly_concurrency` table**: Tracks peak concurrent vessel loads by hour.
- **`app_settings` table**: Dynamic runtime configuration overrides (geofence coordinates, radius, thresholds, dashboard layouts, and ship card relative passage direction with prioritisation and observer facing bearing) applied via the UI without requiring container restarts.
- **`vessel_photos` table**: Metadata index of locally cached vessel photography (`/data/photos/<mmsi>/*`) with SHA256 image hashes and source URLs.
- **`blacklisted_photos` table**: Stores rejected photo image hashes and source URLs per MMSI to permanently prevent discarded images from being re-fetched or re-cached.

### 2.5 Vessel Photo Subsystem (`app/photos.py`)
Enriches vessel entries with up to 3 persistent images stored on `/data/photos`:
1. **Multi-Source Resolution**:
   - Direct MMSI/IMO lookup against Shipspotting or MarineTraffic thumbnail CDNs.
   - Wikimedia Commons Search by vessel name (`"<vessel_name>" ship`).
   - Category Fallback to generic stock photography matching `vessel_type` (Tanker, Tug, Cargo, Passenger, etc.).
2. **Local Caching & In-Flight Synchronization**: Images are SHA256 hashed and stored under `/data/photos/{mmsi}/` with thumbnail references in SQLite. Online photo scraping is decoupled into non-blocking background tasks bounded by 12s timeouts, ensuring report endpoints (`/api/report/daily`) never block on external image downloads. Concurrent requests for in-flight image downloads are non-blockingly awaited by `/api/photos/{mmsi}/{index}` to prevent initial 404 race conditions, and real-time `photos_ready` WebSocket events immediately hydrate frontend live thumbnails.
3. **Interactive Moderation & Actions**:
   - Thumbs-down button on vessel photos opens a 3-way action menu:
     - **Refresh**: Re-queries alternative photo sources while blacklisting the current image hash.
     - **Upload**: Accepts a user-uploaded image file (`multipart/form-data`) to replace the current photo.
     - **Delete (Bin)**: Deletes cached photos for the vessel, blacklists their hashes, and reverts to the category placeholder.
4. **Maintenance & Deduplication Endpoints**:
   - `GET /api/transits/deduplicate/preview`: Scans and previews split or duplicate transit fragments in SQLite without modifying records.
   - `POST /api/transits/deduplicate`: Atomically merges split transit pairs and purges duplicate records.
   - `POST /api/photos/backfill`: Asynchronously backfills missing photos for historical transits.
   - `POST /api/photos/blacklist/clear`: Clears image hash blacklists to allow fresh downloads.
   - `DELETE /api/photos/custom`: Deletes all user-uploaded custom photos and reverts those ships to standard photos or placeholders.
   - `POST /api/photos/purge`: Wipes all cached photo files and database records.

### 2.6 Tide & Sea Level Prediction Subsystem (`app/tides.py`)
Provides real-time local tidal curves and water level predictions with global provider support and configurable settings:
1. **Tiered Fallback Chain & Providers**:
   - **Auto-Detection (`AUTO`)**: Automatically detects whether coordinates are closest to UK/Europe waters (probes UKHO) or North America (probes NOAA CO-OPS), falling back to global Open-Meteo or harmonic synthesis.
   - **UKHO ADMIRALTY Official API & EasyTide**: Free public feed covering 700+ UK tidal stations without requiring an API key. Uses nearest-station candidate probing to select primary reference ports with complete High and Low water predictions (skipping drying secondary stations with no low water data). Supports optional `UKHO_API_KEY`.
   - **NOAA CO-OPS REST API**: Official zero-key tidal predictions and harmonics for United States coastlines (`api.tidesandcurrents.noaa.gov`), supporting `MLLW` and `MSL` datums.
   - **WorldTides API**: Optional commercial API support when `worldtides_api_key` is supplied.
   - **Open-Meteo Marine API**: Zero-key global maritime service providing hourly `sea_level_height_msl` forecasts.
   - **Astronomical Lunar Semidiurnal Harmonic Model**: Pure offline astronomical fallback calculating principal lunar ($M_2$) and solar ($S_2$) tidal harmonics from lunar phase cycles and solar noon offsets.
2. **Curve Interpolation, Units & Time Offsets**:
   - Generates a full continuous 24-hour sinusoidal wave curve (00:00 to 24:00) sampled at 15-minute intervals.
   - Resamples directly from UKHO 30-minute occurrence predictions when available.
   - Supports configurable vertical datums: Chart Datum (`CHART_DATUM`), Mean Lower Low Water (`MLLW`), and Mean Sea Level (`MSL`).
   - Supports metric (`METRES` / `m`) and imperial (`FEET` / `ft`) height units.
   - Configurable manual or automatic time offset (`tide_time_offset_min`, -120 to +120 minutes) to adjust predictions for upstream river channels or private moorings that lead or lag the reference port.
   - Intelligent auto-calculation (`GET /api/tides/auto-offset`) that determines tidal wave propagation lead/lag between the user's home location and the reference port (e.g., -15 min for Portishead relative to Avonmouth in the Severn Estuary).
   - Computes current water height, min/max range, and next upcoming High (`H: HH:MM`) and Low (`L: HH:MM`) tide times in 24-hour format (with midnight as `00:MM`).
   - Exposes direct `verification_url` linking to the official UKHO or NOAA station tables.
   - Caches live API data in-memory for 6 hours (15 minutes for offline harmonic model), using stale-while-revalidate to retain and extend valid multi-day forecasts for 30 minutes if an upstream refresh fails.
3. **API Serving & Presentation**:
   - Exposed via `GET /api/tides`, localized to configured coordinates and timezones.
   - Candidate station discovery via `GET /api/tides/stations?lat={lat}&lon={lon}&provider={provider}`.
   - Automatic offset calculation via `GET /api/tides/auto-offset?lat={lat}&lon={lon}&station_id={station_id}`.
   - Configured via a dedicated "🌊 Tides & Water Level" accordion in Settings (`SettingsView.tsx`) with an "⚡ Auto-Calculate Offset" action.
   - Rendered in `TideCard.tsx` as a standard 24h tide tracker card with a full continuous wave stroke, ambient water fill, live "Now" marker, and hover scrubbing. Dynamically hidden when `tides_enabled` is false.

### 2.7 Interactive Live Map Subsystem (`LiveVesselsMap.tsx`)
Provides edge-rendered real-time spatial visualization using Leaflet and OpenStreetMap:
1. **Layer Group Separation**: Isolates static spatial geometry (geofence perimeter, home base marker, radial range circles) in an immutable static layer group rendered once upon initialization, separate from real-time vessel entities.
2. **Non-Destructive Marker & Polyline Diffing**:
   - Eliminates layer teardowns (`clearLayers()`) on incoming telemetry by caching marker and polyline references by MMSI in a ref map.
   - Positions are updated smoothly in-place via `marker.setLatLng()` and movement trails via `polyline.setLatLngs()`.
   - DivIcon DOM elements are preserved across standard position updates, preventing CSS pulse animation resets and DOM churn.
   - Renders rotational heading/course-over-ground (`cog`) arrows, reconstructing icons only when heading bucket, moored state, or theme changes.
   - Departed vessels are cleanly culled and removed from the dynamic layer group.
3. **Interactivity & Integration**:
   - Tapping or clicking any ship marker or trail opens the `VesselInspectorDialog` for immediate vessel details and photo gallery.
   - Map selection handlers are memoized to avoid triggering unnecessary layer group reinitializations.
4. **Adaptive UI**:
   - Displays in a 50/50 responsive split alongside the "Currently in View" table on desktop with synchronized equal card heights and `ResizeObserver` canvas invalidation.
   - Stacks below the table on mobile devices with compact height.
   - Features a collapse/expand toggle button that reduces the map to an accordion strip to preserve screen real estate.

### 2.8 Home Assistant Ingress & Reverse Proxy Integration
Shipsy is engineered to run seamlessly as a standalone container, behind reverse proxies, or within Home Assistant as an Ingress Add-on (`hass_ingress`):
- **Ingress Header Detection**: Automatically detects `X-Ingress-Path` headers passed by Home Assistant or reverse proxies.
- **Relative Base Asset Resolution**: Vite builds with relative asset paths (`base: './'`), preventing 404 errors when loaded under subpath prefixes (e.g. `/api/hassio_ingress/<token>/`).
- **Dynamic API & WebSocket Routing**:
  - `resolveApiUrl()` dynamically prefixes all REST calls with the active Ingress path.
  - `resolvePhotoUrl()` ensures thumbnail and vessel photo URLs correctly route through Ingress rather than failing against Home Assistant root.
  - WebSocket connection auto-detects `ws://` / `wss://` protocols and appends `/ws/live` to the resolved Ingress base.
- **Single-Page Navigation**: Preserves Ingress subpath parameters when switching between Dashboard and Settings views.

### 2.9 Frontend & API Layer (`app/main.py`, `frontend/`)
- **FastAPI Backend**:
  - **Core Telemetry & Transits**: `/api/live`, `/api/recent`, `/api/vessels/{mmsi}`, `/api/stats/counts`, `/api/stats/leaderboards`, `/api/report/daily`, `/api/report/wrapped` (`app/wrapped.py`).
  - **Tides**: `/api/tides`, `/api/tides/stations`, `/api/tides/auto-offset`.
  - **Photo Subsystem**: `/api/photos/{mmsi}`, `/api/photos/{mmsi}/{index}`, `/api/photos/{mmsi}/blacklist`, `/api/photos/{mmsi}/refresh`, `/api/photos/{mmsi}/upload`, `DELETE /api/photos/{mmsi}`, `/api/photos/blacklist/clear`, `DELETE /api/photos/custom`, `/api/photos/backfill`, `/api/photos/purge`.
  - **System & Integrations**: `/api/settings` (GET/POST), `/api/settings/reset` (POST), `/api/settings/factory-reset` (POST), `/api/system/purge` (POST), `/api/system/restart` (POST), `/api/changelog`, `/api/ha/state` (Home Assistant `ais_ship_tracker` endpoint).
  - **WebSocket Channel**: Real-time broadcast channel at `/ws/live` streaming live vessel coordinate changes, transit entries/exits, and statistics updates with concurrent receive-disconnect monitoring and bounded send timeouts.
  - **URL Deep-Linking**: Client-side hash routing supporting `#<mmsi>` (e.g. `#235055512`, `#ship/<mmsi>`) to inspect any active or historical vessel, `#story` (`#daily`) to open the 24-Hour Maritime Story modal, and `#wrapped` to open the Shipsy Wrapped Year-in-Review modal.
- **Frontend SPA (`frontend/`)**:
  - Developed with **React 19**, **TypeScript**, **Vite**, **Tailwind CSS**, and **shadcn/ui** (Radix UI primitives + Lucide icons).
  - **Component Structure**:
    - `src/components/ui/`: Atomic design system components (`button`, `card`, `badge`, `dialog`, `table`, `tabs`, `switch`, `slider`, `popover`, `alert-dialog`, etc.).
    - `src/components/dashboard/`:
      - `MetricsGrid`: 24-hour KPI cards (total transits, unique vessels, peak speed, peak concurrency).
      - `TideCard`: Ocean Watch style tidal curve card with live water-level fill, interactive scrub tooltip, and High/Low tide markers.
      - `LiveVesselsPanel`: Condensed active vessels table with fixed proportional column widths, sticky header, internal scrolling, and synchronized desktop height matching the live map.
      - `NavStatusBadge`: Interactive navigational status badge formatting long status titles into concise tags with hover/tap popovers revealing full official ITU-R status names.
      - `LiveVesselsMap`: Interactive Leaflet map displaying active vessels, heading arrows, movement trails, and geofence boundaries.
      - `LeaderboardsGrid`: Ranked leaderboards (frequent, fastest, longest, closest, time in zone, longest moored, flag, category, peak concurrency, day of the week) and recent transits, dynamically rendered based on user-configured ordering and visibility layout settings.
      - `RecentTransitsPanel`: Searchable and filterable history of completed transits, embeddable as a full-width card in the dynamic table layout.
      - `VesselInspectorDialog`: Deep-dive modal with floating over-image flag, live status, and recent 24h entry time badges, celebratory awards, live-only navigational status badges, telemetry grid (ordered as Current Speed when live, Max Speed, Closest Distance, Length, Width, Draught, Compass Heading, wrapping Destination, Transit Duration, Total Transits, Entered Zone, and Exited Zone when completed), and photo carousel with moderation controls.
    - `src/lib/dashboard-layout.ts`:
      - Dashboard layout registry, metadata, and migration manager. New tables are placed above `recent_transits` by default (keeping Recent Passings at the bottom). For users with existing saved configurations, `parseDashboardLayout` inserts new tables directly above `recent_transits` if it remains at the bottom, or appends to the end if moved elsewhere.
    - `src/components/settings/`:
      - `SettingsView`: Geofence coordinate editor, ingestion mode selectors, threshold sliders, telemetry simulator, dashboard customization, and Ship Cards settings (relative passage direction toggle, passage prioritisation toggle, and observer facing bearing).
      - `DashboardLayoutSettings`: Home Assistant-style draggable table reordering interface with parallel-lines drag handles, visible/hidden eye toggles, and zero-flash local/server synchronization.
      - `ReleaseNotesDialog`: Modal changelog viewer fetching release history from `/api/changelog`.
    - `src/components/wrapped/`:
      - `DailyReportModal`: 24-Hour Maritime Story modal with vessel highlight cards, over-image nationality flag and 24h zone entry time badges, unified attribute boxes (Current Speed when live, Max Speed, Closest Distance, Length, Width, Draught, Compass Heading, wrapping Destination, Transit Duration, Total Transits, Entered Zone, and Exited Zone when completed), award badges (all-time records, sighting count milestones, new flags), canvas confetti bursts, category breakdowns, jump-to-card navigation, and layered vessel inspection overlays for non-story ships.
      - `WrappedModal`: Annual Shipsy Wrapped modal deck featuring fireworks and confetti animations, 7 funny awards (*Hardest Worker*, *Couch Potato*, *The Slowpoke Award*, *Call me Colin*, *Nosey Bird*, *The 3AM Creep*, and *Snail vs Whale*), inferred maritime comparisons, randomized multiple-choice quizzes with ship thumbnails and *Below Deck* score ranks, and a spoiler-free simulator preview mode.
    - `src/components/layout/`:
      - `Header`: Responsive application header with status popovers, live story indicator ring, annual Shipsy Wrapped trigger pill during active release windows, theme switcher, and navigation tabs.
  - **Theming & Color System**: Supports persistent Light and Dark themes via `useTheme` and HSL CSS variables in `index.css`. UI components use semantic Tailwind tokens (`bg-card`, `text-foreground`, `border-border`) ensuring consistent contrast across modes without hardcoded colors.
  - **Dynamic Code-Splitting & Lazy Loading**: Heavy views and modals (`SettingsView`, `DailyReportModal`, `WrappedModal`) as well as the Leaflet mapping canvas (`LiveVesselsMap`) are asynchronously chunked via `React.lazy()` and `<Suspense>`, reducing initial uncompressed bundle payload from ~838 KB to 490 KB (144 KB gzip).
  - **Network & WebSocket Hygiene**:
    - WebSocket connections strictly nullify event handlers and invoke `.close()` on preceding instances prior to reconnect attempts, preventing orphaned listeners and duplicate zombie connection cascades.
    - REST polling in `use-dashboard-data` dynamically throttles to relaxed 30-second heartbeats while live WebSocket streaming is healthy, instantly falling back to 5-second polling if disconnected.
  - **Serving & Fallback**: Precompiled assets live in `frontend/dist`. If absent, Shipsy falls back seamlessly to server-rendered Jinja2 templates (`app/templates/index.html`).

---

## 3. Data Schema

```mermaid
erDiagram
    transits {
        int id PK
        int mmsi
        string vessel_name
        string vessel_type
        string vessel_class
        string call_sign
        string imo_number
        int ship_length
        int ship_width
        real draught
        string destination
        string eta
        string nav_status_string
        string start_time
        string end_time
        int duration_seconds
        real max_sog_knots
        real avg_sog_knots
        real min_underway_sog_knots
        real min_distance_km
        real distance_travelled_km
        string cpa_time
        real cpa_lat
        real cpa_lon
        real cpa_sog
        real entry_cog
        real exit_cog
        int was_moored
        int moored_duration_seconds
        int ping_count
        int is_active
        string track_json
        real heading
        real cog
    }

    hourly_concurrency {
        string hour_start PK
        int max_concurrent
        string peak_timestamp
    }

    app_settings {
        string key PK
        string value
    }

    vessel_photos {
        int mmsi PK
        int photo_index PK
        string file_path
        int file_size_bytes
        string source
        string source_url
        string image_hash
        string created_at
    }

    blacklisted_photos {
        int id PK
        int mmsi
        string image_hash UK
        string source_url
        string created_at
    }

    transits ||--o{ vessel_photos : "enriches"
    transits ||--o{ blacklisted_photos : "moderates"
```

---

## 4. Operational & Deployment Architecture

```
                       [ AIS Receiver / AIS-catcher ]
                                     |
                         (Network: UDP/TCP/MQTT)
                                     v
+--------------------------------------------------------------------------+
| Container: shipsy                                                        |
|                                                                          |
|   Ports:                                                                 |
|     - 8000/TCP   <-- Web Dashboard, REST API, WebSocket (/ws/live)       |
|     - 5001/UDP   <-- Raw AIS-catcher JSON Stream                         |
|     - 5001/TCP   <-- Raw AIS-catcher JSON Stream                         |
|                                                                          |
|   Mounted Volume:                                                        |
|     - /data/                                                             |
|         |-- ais_records.db       (SQLite WAL database)                   |
|         |-- ais_records.db-wal   (Write-ahead log)                       |
|         `-- photos/              (Vessel imagery cache)                  |
|                                                                          |
|   Execution Runtime:                                                     |
|     - Python 3.12 (uvicorn ASGI server)                                  |
|     - Asyncio Event Loop handling Sockets, HTTP, Sweeper, and WebSocket  |
+--------------------------------------------------------------------------+
```

### Configuration Hierarchy & Precedence
1. **Infrastructure Settings (Environment Variables / `.env` only)**: Server ports (`PORT`), bind address (`HOST`), database location (`DB_PATH`), logging verbosity (`LOG_LEVEL`), debugging toggles (`ENABLE_DEBUG`), and Wrapped feature gating (`ENABLE_WRAPPED`) are defined exclusively via environment variables before the ASGI server initializes.
2. **Initial Seed Defaults (Environment Variables / `.env`)**: Operational parameters (geofencing mode, coordinates, radius, vessel watchlists, session timeouts, and tide providers) serve as baseline defaults on fresh installations.
3. **Persistent Database Overrides (`app_settings` table)**: When settings are saved via the Web UI, they are persisted into SQLite (`app_settings`). These overrides take authoritative precedence over environment defaults and persist seamlessly across container restarts without mutating host configuration files.
4. **Environment & Factory Reset Capabilities (`POST /api/settings/reset`, `POST /api/settings/factory-reset`)**: Users can clear database overrides to restore baseline environment defaults, or trigger a full fresh-install reset from the System Danger Zone (clearing connection method, home location, tracking area, tides location, and browser preferences) without affecting vessel transit history.
5. **Database Purge (`POST /api/system/purge`)**: Users can clear all active ship sessions, historical transit records, and cached or blacklisted vessel photos from the System Danger Zone without affecting saved settings.
