# Changelog

## [1.0.3] - 2026-10-26

### Frontend & UI
- Upgraded the interface to Shadcn, a modern React and Tailwind CSS framework for overall smoother UX.
- Added a light/dark mode toggle button to the top toolbar.
- SImplfied status dot in the header that displays live AIS reception status and message counts.
- Eliminated horizontal scrolling on mobile devices so tables and metrics display cleanly on all screen sizes.
- Cleaned up vessel type names across tables and stories to use concise, friendly labels (e.g., "Cargo Ship", "Tanker").

### Dashboard & Leaderboards
- Ships in view now appear immediately in recent transits and leaderboard tables without waiting until they leave the zone.
- Updated the "Currently in View" table to order ships by when they were first seen with new arrivals at the top.
- Leaderboard tables now display the top 3 entries with a "Show more" toggle to view the top 10.
- Reorganised leaderboard columns for readability.
- Renamed "CPA" to "Distance" across all dashboards which is the distance from your home location.
- Paginated Recent Passings to display up to 50 ships at 10 per page.

### 24-Hour Stories & Vessel Photos
- 24-hour ship stories now only shows vessels seen in the last 24 hours.
- Switched to a single verified photo per vessel to prevent unrelated images from appearing.
- Increased the photo banner height in vessel stories so ship photos are no longer cropped.

### Fixes & System Runtime
- Fixed an issue where the restart button in Settings shut down the server instead of restarting it, ensuring seamless in-place reboots and automatic page reconnection.
