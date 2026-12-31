export interface LiveVessel {
  mmsi: number;
  vessel_name: string;
  vessel_type: string;
  vessel_class: string;
  latitude: number;
  longitude: number;
  sog: number | null;
  cog: number | null;
  heading: number | null;
  nav_status_string: string;
  icon: string;
  first_seen: string;
  last_seen: string;
  spotted_time: string;
  duration_seconds: number;
  idle_seconds: number;
  max_sog_knots: number;
  min_distance_km: number;
  current_distance_km: number;
  was_moored: boolean;
  moored_seconds: number;
  ping_count: number;
  destination?: string | null;
  eta?: string | null;
  call_sign?: string | null;
  imo_number?: string | null;
  ship_length?: number | null;
  ship_width?: number | null;
  draught?: number | null;
  avg_sog_knots?: number | null;
  min_underway_sog_knots?: number | null;
  distance_travelled_km?: number | null;
  cpa_time?: string | null;
  cpa_lat?: number | null;
  cpa_lon?: number | null;
  cpa_sog?: number | null;
  entry_cog?: number | null;
  exit_cog?: number | null;
  tide_height_m?: number | null;
  tide_state?: string | null;
  total_transits?: number;
  photo_urls?: string[];
  track?: [number, number][];
  is_live?: boolean;
  in_story?: boolean;
  awards?: ShipAward[];
}

export interface LastPassingShip {
  name: string;
  ship_name: string;
  mmsi: number;
  spotted_time: string;
  latitude: number;
  longitude: number;
  sog: number | null;
  speed_knots: number | null;
  cog: number | null;
  course: number | null;
  heading: number | null;
  nav_status_string: string;
  navigational_status: string;
  vessel_class: string;
  icon: string;
  min_distance_km: number;
  max_sog_knots: number;
  moored_seconds: number;
  destination?: string;
  eta?: string;
  ship_length?: number;
  imo_number?: string;
  call_sign?: string;
  vessel_type?: string;
}

export interface GeofenceInfo {
  mode: string;
  effective_mode?: string;
  has_home_location?: boolean;
  label: string;
  home_address?: string | null;
  home_lat: number;
  home_lon: number;
  radius_km: number;
  lat_min?: number | null;
  lat_max?: number | null;
  lon_min?: number | null;
  lon_max?: number | null;
  bbox?: [number, number, number, number];
  exit_hysteresis_factor?: number;
}

export interface GeocodeResult {
  display_name: string;
  name: string;
  lat: number;
  lon: number;
  type?: string;
  category?: string;
  importance?: number;
}

export interface IngestionStatus {
  mode: string;
  source_preset?: string;
  stale_feed_minutes?: number;
  status: string;
  details: string;
  total_messages_received: number;
  position_messages_processed: number;
  outside_geofence_dropped: number;
  completed_transits_flushed: number;
  last_message_time: string | null;
}

export interface LiveSnapshot {
  count: number;
  peak_concurrent_session: number;
  vessels: LiveVessel[];
  last_passing_ship: LastPassingShip | null;
  geofence: GeofenceInfo;
  ingestion: IngestionStatus;
}

export interface CountPeriodBreakdown {
  transits: number;
  unique_vessels: number;
}

export interface StoryPreview {
  count: number;
  preview_mmsi: number | null;
  latest_time: string | null;
  has_live?: boolean;
  preview_photo_url?: string | null;
}

export interface WrappedPreview {
  available: boolean;
  enabled: boolean;
  year: number;
  start_month: number;
  start_day: number;
  duration_days: number;
  window_start: string;
  window_end: string;
}

export interface StatsCounts {
  today: number;
  this_week: number;
  this_month: number;
  all_time: number;
  past_24h: number;
  currently_in_view?: number;
  story_preview: StoryPreview;
  story_preview_photo?: string | null;
  wrapped_preview?: WrappedPreview;
  watchlist_mmsis?: number[];
  breakdown: {
    today: CountPeriodBreakdown;
    this_week: CountPeriodBreakdown;
    this_month: CountPeriodBreakdown;
    all_time: CountPeriodBreakdown;
    past_24h: CountPeriodBreakdown;
  };
}

export interface FrequentVesselRow {
  mmsi: number;
  vessel_name: string;
  vessel_type: string;
  ship_length?: number | null;
  destination?: string | null;
  transit_count: number;
  total_transits?: number;
  total_duration_seconds: number;
  top_speed_knots: number;
  closest_approach_km: number;
  start_time?: string;
  last_seen: string;
}

export interface FastestTransitRow {
  id: number;
  mmsi: number;
  vessel_name: string;
  vessel_type: string;
  ship_length?: number | null;
  destination?: string | null;
  max_sog_knots: number;
  min_distance_km: number | null;
  duration_seconds: number;
  start_time: string;
  end_time: string;
  total_transits?: number;
}

export interface MooredVesselRow {
  id: number;
  mmsi: number;
  vessel_name: string;
  vessel_type: string;
  ship_length?: number | null;
  destination?: string | null;
  max_sog_knots?: number | null;
  moored_duration_seconds: number;
  duration_seconds: number;
  min_distance_km: number | null;
  start_time: string;
  end_time: string;
  total_transits?: number;
}

export interface LongestShipRow {
  id: number;
  mmsi: number;
  vessel_name: string;
  vessel_type: string;
  ship_length: number;
  ship_width?: number | null;
  draught?: number | null;
  destination?: string | null;
  max_sog_knots: number | null;
  min_distance_km: number | null;
  duration_seconds: number;
  start_time: string;
  end_time: string;
  total_transits?: number;
}

export interface WidestShipRow {
  id: number;
  mmsi: number;
  vessel_name: string;
  vessel_type: string;
  ship_width: number;
  ship_length?: number | null;
  draught?: number | null;
  destination?: string | null;
  max_sog_knots: number | null;
  min_distance_km: number | null;
  duration_seconds: number;
  start_time: string;
  end_time: string;
  total_transits?: number;
}

export interface DeepestDraughtShipRow {
  id: number;
  mmsi: number;
  vessel_name: string;
  vessel_type: string;
  draught: number;
  ship_length?: number | null;
  ship_width?: number | null;
  destination?: string | null;
  max_sog_knots: number | null;
  min_distance_km: number | null;
  duration_seconds: number;
  start_time: string;
  end_time: string;
  total_transits?: number;
}

export interface ClosestCpaRow {
  id: number;
  mmsi: number;
  vessel_name: string;
  vessel_type: string;
  ship_length: number | null;
  destination?: string | null;
  max_sog_knots: number | null;
  min_distance_km: number;
  duration_seconds: number;
  start_time: string;
  end_time: string;
  total_transits?: number;
}

export interface TimeInZoneRow {
  id?: number;
  mmsi: number;
  vessel_name: string;
  vessel_type: string;
  ship_length?: number | null;
  destination?: string | null;
  transit_count: number;
  total_transits?: number;
  duration_seconds: number;
  total_duration_seconds?: number;
  max_duration_seconds?: number;
  top_speed_knots?: number | null;
  closest_approach_km?: number | null;
  start_time?: string;
  last_seen?: string;
}

export interface HourlyPeakRow {
  hour_start: string;
  max_concurrent: number;
  peak_timestamp: string;
}

export interface FlagLeaderboardRow {
  country_name: string;
  flag_emoji: string;
  iso_code: string;
  transit_count: number;
  unique_vessels: number;
  top_vessel_mmsi: number | null;
  top_vessel_name: string | null;
  top_vessel_type?: string | null;
  top_vessel_transits: number;
}

export interface CategoryLeaderboardRow {
  category: string;
  transit_count: number;
  unique_vessels: number;
  top_vessel_mmsi: number | null;
  top_vessel_name: string | null;
  top_vessel_transits: number;
}

export interface DayOfWeekLeaderboardRow {
  day_num: number;
  day_name: string;
  transit_count: number;
  unique_vessels: number;
  top_vessel_mmsi: number | null;
  top_vessel_name: string | null;
  top_vessel_type?: string | null;
  top_vessel_transits: number;
}

export interface LeaderboardsData {
  most_frequent_vessels: FrequentVesselRow[];
  fastest_transits: FastestTransitRow[];
  longest_moored_vessels: MooredVesselRow[];
  longest_ships: LongestShipRow[];
  widest_ships?: WidestShipRow[];
  deepest_draught_ships?: DeepestDraughtShipRow[];
  closest_cpa: ClosestCpaRow[];
  cpa_leaderboard?: ClosestCpaRow[];
  time_in_zone?: TimeInZoneRow[];
  time_in_zone_leaderboard?: TimeInZoneRow[];
  peak_concurrency: {
    all_time_peak: number;
    all_time_peak_timestamp: string | null;
    hourly_peaks: HourlyPeakRow[];
  };
  top_flags?: FlagLeaderboardRow[];
  flag_leaderboard?: FlagLeaderboardRow[];
  top_categories?: CategoryLeaderboardRow[];
  category_leaderboard?: CategoryLeaderboardRow[];
  busiest_days_of_week?: DayOfWeekLeaderboardRow[];
  day_of_week_leaderboard?: DayOfWeekLeaderboardRow[];
}

export interface CompletedTransit {
  id: number;
  mmsi: number;
  vessel_name: string;
  vessel_type: string;
  vessel_class: string;
  call_sign?: string | null;
  imo_number?: string | null;
  ship_length?: number | null;
  ship_width?: number | null;
  draught?: number | null;
  destination?: string | null;
  eta?: string | null;
  nav_status_string?: string | null;
  start_time: string;
  end_time: string;
  duration_seconds: number;
  max_sog_knots: number | null;
  avg_sog_knots?: number | null;
  min_underway_sog_knots?: number | null;
  min_distance_km: number | null;
  distance_travelled_km?: number | null;
  cpa_time?: string | null;
  cpa_lat?: number | null;
  cpa_lon?: number | null;
  cpa_sog?: number | null;
  entry_cog?: number | null;
  exit_cog?: number | null;
  ping_count?: number;
  was_moored: number | boolean;
  moored_duration_seconds: number;
  total_transits?: number;
  photo_urls?: string[];
  is_live?: boolean;
  heading?: number | null;
  cog?: number | null;
  tide_height_m?: number | null;
  tide_state?: string | null;
}

export interface RecentTransitsResponse {
  count: number;
  transits: CompletedTransit[];
}

export interface ShipAward {
  id: string;
  emoji: string;
  label: string;
  detail?: string;
}

export interface DailyReportShip {
  mmsi: number;
  vessel_name: string;
  vessel_type: string;
  vessel_class: string;
  call_sign?: string | null;
  imo_number?: string | null;
  ship_length: number;
  ship_width?: number | null;
  draught?: number | null;
  destination?: string | null;
  first_start_time?: string;
  start_time: string;
  end_time: string;
  duration_seconds: number;
  max_sog_knots: number;
  sog?: number | null;
  heading?: number | null;
  cog?: number | null;
  min_distance_km: number | null;
  was_moored: boolean;
  moored_duration_seconds: number;
  is_live: boolean;
  transit_count_today?: number;
  total_transits?: number;
  in_story?: boolean;
  story_slide_idx?: number | null;
  photo_urls?: string[];
  awards?: ShipAward[];
}

export interface DailyReportResponse {
  date: string;
  period: string;
  is_rolling_24h: boolean;
  ship_count_setting: number;
  largest_pool_setting: number;
  awards_enabled?: boolean;
  total_unique_vessels_day: number;
  total_transits_day: number;
  ships: DailyReportShip[];
  all_unique_ships: DailyReportShip[];
  all_transits: DailyReportShip[];
  summary: {
    featured_count: number;
    total_unique_vessels: number;
    total_transits: number;
    all_unique_ships: DailyReportShip[];
    all_transits: DailyReportShip[];
    largest_ship: {
      vessel_name: string;
      mmsi: number;
      ship_length: number;
      vessel_type: string;
    } | null;
    fastest_ship: {
      vessel_name: string;
      mmsi: number;
      max_sog_knots: number;
      vessel_type: string;
    } | null;
    closest_ship: {
      vessel_name: string;
      mmsi: number;
      min_distance_km: number;
      vessel_type: string;
    } | null;
  };
}

export interface WrappedShipCard {
  mmsi: number;
  vessel_name: string;
  vessel_type: string;
  vessel_class: string;
  imo_number?: string | null;
  call_sign?: string | null;
  ship_length: number;
  ship_width?: number | null;
  draught?: number | null;
  destination?: string | null;
  transit_count: number;
  night_transits: number;
  duration_seconds: number;
  moored_duration_seconds: number;
  max_sog_knots: number;
  min_underway_sog_knots: number;
  min_distance_km: number | null;
  start_time: string;
  end_time: string;
  photo_url: string;
  flag_country: string;
  flag_emoji: string;
  heading?: number | null;
  cog?: number | null;
  flag_iso: string;
}

export interface WrappedSingleAward {
  id: string;
  emoji: string;
  title: string;
  subtitle: string;
  stat_label: string;
  substat_label: string;
  ship: WrappedShipCard;
}

export interface WrappedComparisonAward {
  id: string;
  emoji: string;
  title: string;
  subtitle: string;
  ratio: number;
  shortest_ship: WrappedShipCard;
  largest_ship: WrappedShipCard;
}

export interface WrappedQuizOption {
  id: string;
  label: string;
  sublabel?: string;
  photo_url?: string;
  flag_emoji?: string;
}

export interface WrappedQuizQuestion {
  id: string;
  type: "ship_options" | "text_options";
  emoji: string;
  question: string;
  hero_ship?: WrappedShipCard;
  options: WrappedQuizOption[];
  correct_id: string;
  reveal_fact: string;
}

export interface WrappedFlagEntry {
  country_name: string;
  flag_emoji: string;
  iso_code: string;
  transit_count: number;
  unique_vessels: number;
  sample_ship: WrappedShipCard;
}

export interface WrappedReportResponse {
  year: number;
  month: number | null;
  period_type: "year" | "month";
  period_label: string;
  is_simulated: boolean;
  waters_personality?: {
    id: string;
    emoji: string;
    title: string;
    tagline: string;
  } | null;
  watchlist_mmsis?: number[];
  vip_sightings?: {
    total_vip_ships_spotted: number;
    ships: WrappedShipCard[];
  } | null;
  availability?: WrappedPreview;
  timeframe: {
    tracked_days: number;
    first_date_label: string;
    last_date_label: string;
    subtitle: string;
  };
  totals: {
    total_transits: number;
    unique_vessels: number;
    avg_transits_per_day: number;
  };
  facts: {
    non_stop_watch: {
      tracked_days: number;
      covered_seconds: number;
      total_watch_seconds: number;
      total_ship_hours: number;
      total_ship_days: number;
      coverage_pct: number;
    };
    rush_hour: {
      peak_concurrent: number;
      peak_concurrent_timestamp: string | null;
      busiest_day_date: string;
      busiest_day_count: number;
      busiest_day_of_week: string;
      busiest_hour_label: string;
      busiest_hour_count: number;
    };
    bow_to_stern: {
      total_length_m: number;
      total_length_km: number;
      football_pitches: number;
      eiffel_towers: number;
      blue_whales: number;
      london_buses: number;
    };
    passport_control: {
      total_countries: number;
      top_flags: WrappedFlagEntry[];
      rarest_flag: WrappedFlagEntry | null;
    };
    destination_roulette: {
      top_destination: string;
      top_destination_count: number;
      unique_destinations: number;
      top_list: { destination: string; count: number }[];
    };
  };
  awards: {
    hardest_worker: WrappedSingleAward | null;
    couch_potato: WrappedSingleAward | null;
    slowpoke: WrappedSingleAward | null;
    call_me_colin: WrappedSingleAward | null;
    nosey_bird: WrappedSingleAward | null;
    three_am_creep: WrappedSingleAward | null;
    wide_load: WrappedSingleAward | null;
    deepest_draught: WrappedSingleAward | null;
    snail_vs_whale: WrappedComparisonAward | null;
  };
  quiz_pool: WrappedQuizQuestion[];
}

export type DashboardTableId =
  | "recent_transits"
  | "frequent"
  | "fastest"
  | "longest"
  | "widest"
  | "deepest_draught"
  | "closest"
  | "time_in_zone"
  | "longest_moored"
  | "flag"
  | "category"
  | "peak_ships"
  | "day_of_week";

export interface DashboardTableConfig {
  id: DashboardTableId;
  visible: boolean;
}

export interface SettingsResponse {
  ui_settings: {
    daily_report_ship_count: number;
    daily_report_largest_pool: number;
    daily_report_awards_enabled?: boolean;
    daily_report_priority_types?: string[];
    daily_report_include_fastest?: boolean;
    daily_report_include_watchlist?: boolean;
    daily_report_sort_mode?: "largest" | "fastest" | "balanced";
    wrapped_enabled?: boolean;
    wrapped_start_month?: number;
    wrapped_start_day?: number;
    wrapped_duration_days?: number;
    dashboard_layout?: DashboardTableConfig[] | string;
    relative_heading_enabled?: boolean;
    relative_heading_prioritised?: boolean;
    observer_facing_bearing?: number;
    onboarding_completed?: boolean;
    [key: string]: unknown;
  };
  has_custom_overrides?: boolean;
  overridden_keys?: string[];
  photo_library: {
    total_images: number;
    vessels_with_photos: number;
    total_bytes: number;
    total_size_human: string;
    photos_dir: string;
    custom_photos_count?: number;
  };
  database?: {
    total_records: number;
    total_bytes: number;
    total_size_human: string;
    db_path: string;
  };
  config: {
    ingest_source_preset?: string;
    effective_ingest_source_preset?: "NONE" | "AISCATCHER" | "HOME_ASSISTANT" | "MQTT" | "STREAM";
    ingest_mode: string;
    aiscatcher_url?: string | null;
    local_ip?: string | null;
    mqtt_host?: string;
    mqtt_port?: number;
    mqtt_username?: string | null;
    mqtt_password?: string | null;
    has_mqtt_password?: boolean;
    mqtt_topic?: string;
    mqtt_tls?: boolean;
    udp_port?: number | null;
    effective_udp_port?: number;
    tcp_host?: string | null;
    effective_tcp_host?: string;
    tcp_port?: number | null;
    effective_tcp_port?: number;
    ingestor_status?: string;
    ingestor_details?: string;
    total_messages_received?: number;
    geofence_mode: string;
    effective_geofence_mode: string;
    home_address?: string | null;
    home_lat: number | null;
    home_lon: number | null;
    radius_km: number;
    lat_min: number | null;
    lat_max: number | null;
    lon_min: number | null;
    lon_max: number | null;
    exit_hysteresis_factor: number;
    moored_sog_threshold_knots: number;
    moored_time_threshold_minutes?: number;
    include_class_b: boolean;
    session_timeout_minutes: number;
    stale_feed_minutes?: number;
    vessel_watchlist: string;
    vessel_blacklist?: string;
    timezone?: string;
    enable_debug: boolean;
    enable_wrapped?: boolean;
    tides_enabled?: boolean;
    tide_provider?: string;
    tide_station_id?: string | null;
    tide_station_name?: string | null;
    tide_time_offset_min?: number;
    tide_datum?: string;
    tide_unit?: string;
    ukho_api_key?: string | null;
    has_ukho_api_key?: boolean;
    worldtides_api_key?: string | null;
    has_worldtides_api_key?: boolean;
    gemini_insights_enabled?: boolean;
    gemini_api_key?: string | null;
    has_gemini_api_key?: boolean;
    gemini_model?: string;
    gemini_insights_available?: boolean;
    nore_mcp_api_key?: string | null;
    has_nore_mcp_api_key?: boolean;
  };
  gemini_usage?: GeminiUsageStats;
  system: {
    version: string;
    build_channel?: string;
    commit_sha?: string;
    geofence: GeofenceInfo;
    session_timeout_minutes: number;
    stale_feed_minutes?: number;
    moored_sog_threshold_knots: number;
    moored_time_threshold_minutes?: number;
    include_class_b: boolean;
    vessel_watchlist?: string;
    vessel_blacklist?: string;
    timezone?: string;
    ingest_source_preset?: string;
    effective_ingest_source_preset?: "NONE" | "AISCATCHER" | "HOME_ASSISTANT" | "MQTT" | "STREAM";
    ingest_mode: string;
    mqtt_host?: string;
    mqtt_port?: number;
    mqtt_username?: string | null;
    has_mqtt_password?: boolean;
    mqtt_topic?: string;
    mqtt_tls?: boolean;
    udp_port?: number | null;
    effective_udp_port?: number;
    tcp_host?: string | null;
    effective_tcp_host?: string;
    tcp_port?: number | null;
    effective_tcp_port?: number;
    ingestor_status?: string;
    ingestor_details?: string;
    total_messages_received?: number;
    enable_debug: boolean;
    enable_wrapped?: boolean;
    tides_enabled?: boolean;
    tide_provider?: string;
    tide_station_id?: string | null;
    tide_station_name?: string | null;
    tide_time_offset_min?: number;
    tide_datum?: string;
    tide_unit?: string;
    has_ukho_api_key?: boolean;
    has_worldtides_api_key?: boolean;
    gemini_insights_enabled?: boolean;
    has_gemini_api_key?: boolean;
    gemini_model?: string;
    gemini_insights_available?: boolean;
    has_nore_mcp_api_key?: boolean;
    mcp_activity?: {
      request_count: number;
      unauthorized_count: number;
      last_request_at: string | null;
      last_unauthorized_at: string | null;
      last_client: string | null;
      last_tool: string | null;
    };
  };
}

export interface GeminiUsageStats {
  cached_vessels: number;
  lookups_today: number;
  lookups_30d: number;
  lookups_total: number;
  cache_hits_total: number;
  prompt_tokens_total: number;
  output_tokens_total: number;
  total_tokens_total: number;
  grounded_calls_total: number;
  estimated_cost_usd: number;
}

export interface VesselInsightBullet {
  title: string;
  detail: string;
}

export interface VesselInsightSource {
  title: string;
  url: string;
}

export interface VesselInsight {
  mmsi: number;
  vessel_name?: string | null;
  imo_number?: string | null;
  bullets: VesselInsightBullet[];
  no_info: boolean;
  sources: VesselInsightSource[];
  model: string;
  created_at: string;
  updated_at: string;
}

export interface VesselInsightResponse {
  available: boolean;
  cached: boolean;
  insight: VesselInsight | null;
}

export type WsConnectionStatus = "connecting" | "connected" | "reconnecting" | "disconnected";

export interface WsEventPayload {
  event: "snapshot" | "vessel_entered" | "vessel_updated" | "transit_completed" | "purged" | "photos_ready";
  timestamp?: string;
  data: unknown;
}

export interface TideStationCandidate {
  id: string;
  name: string;
  raw_name?: string;
  distance_km: number;
  lat: number;
  lon: number;
  provider: string;
  reference_datum: string;
  is_primary?: boolean;
}

export interface TidePoint {
  timestamp: string;
  time: string;
  height?: number;
  height_m: number;
  norm: number;
}

export interface TideExtreme {
  type: "H" | "L";
  time: string;
  timestamp: string;
  is_tomorrow?: boolean;
  height?: number;
  height_m: number;
}

export interface TideData {
  enabled?: boolean;
  location_configured?: boolean;
  station_id?: string | null;
  station_name: string | null;
  source: string;
  source_label?: string;
  verification_url?: string | null;
  reference_datum?: string;
  unit?: string;
  time_offset_min?: number;
  current_height?: number;
  current_height_m: number;
  current_norm: number;
  state: "rising" | "falling" | "slack";
  now_progress: number;
  now_time: string;
  min_height?: number;
  max_height?: number;
  min_height_m: number;
  max_height_m: number;
  low_tide: TideExtreme | null;
  high_tide: TideExtreme | null;
  next_low?: TideExtreme | null;
  next_high?: TideExtreme | null;
  today_low?: TideExtreme | null;
  today_high?: TideExtreme | null;
  extrema: TideExtreme[];
  curve: TidePoint[];
}
