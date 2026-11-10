import { useEffect, useRef, useState, useCallback } from "react";
import { wsUrl as getWsUrl } from "@/lib/api";
import type {
  LiveSnapshot,
  LiveVessel,
  WsConnectionStatus,
  WsEventPayload,
} from "@/types/shipsy";

interface UseLiveWsOptions {
  onSnapshot?: (snapshot: LiveSnapshot) => void;
  onVesselUpsert?: (vessel: LiveVessel, isNew: boolean) => void;
  onTransitCompleted?: () => void;
  onPurged?: () => void;
  onPhotosReady?: (payload: { mmsi: number; photo_urls: string[] }) => void;
}

export function useLiveWebSocket(options: UseLiveWsOptions = {}) {
  const [wsStatus, setWsStatus] = useState<WsConnectionStatus>("connecting");
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const attemptRef = useRef(0);
  const optionsRef = useRef(options);
  optionsRef.current = options;

  const connect = useCallback(() => {
    if (reconnectTimerRef.current) {
      window.clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }

    // Teardown any pre-existing socket to avoid orphaned handlers and duplicate reconnect cycles
    if (wsRef.current) {
      wsRef.current.onopen = null;
      wsRef.current.onmessage = null;
      wsRef.current.onerror = null;
      wsRef.current.onclose = null;
      try {
        wsRef.current.close();
      } catch {
        // Ignore close errors
      }
      wsRef.current = null;
    }

    try {
      const socketUrl = getWsUrl("/ws/live");
      setWsStatus(attemptRef.current > 0 ? "reconnecting" : "connecting");

      const ws = new WebSocket(socketUrl);
      wsRef.current = ws;

      ws.onopen = () => {
        attemptRef.current = 0;
        setWsStatus("connected");
      };

      ws.onmessage = (evt) => {
        try {
          const payload = JSON.parse(evt.data) as WsEventPayload;
          if (payload.event === "snapshot" && payload.data) {
            optionsRef.current.onSnapshot?.(payload.data as LiveSnapshot);
          } else if (payload.event === "vessel_entered" && payload.data) {
            optionsRef.current.onVesselUpsert?.(payload.data as LiveVessel, true);
          } else if (payload.event === "vessel_updated" && payload.data) {
            optionsRef.current.onVesselUpsert?.(
              payload.data as LiveVessel,
              false
            );
          } else if (payload.event === "transit_completed") {
            optionsRef.current.onTransitCompleted?.();
          } else if (payload.event === "photos_ready" && payload.data) {
            optionsRef.current.onPhotosReady?.(
              payload.data as { mmsi: number; photo_urls: string[] }
            );
          } else if (payload.event === "purged") {
            optionsRef.current.onPurged?.();
          }
        } catch {
          // Ignore malformed WS frames
        }
      };

      ws.onclose = () => {
        setWsStatus("reconnecting");
        const delay = Math.min(15000, 1000 * Math.pow(1.8, attemptRef.current));
        attemptRef.current += 1;
        reconnectTimerRef.current = window.setTimeout(() => {
          connect();
        }, delay);
      };

      ws.onerror = () => {
        ws.close();
      };
    } catch {
      setWsStatus("disconnected");
    }
  }, []);

  useEffect(() => {
    connect();
    return () => {
      if (reconnectTimerRef.current) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      if (wsRef.current) {
        wsRef.current.onopen = null;
        wsRef.current.onmessage = null;
        wsRef.current.onerror = null;
        wsRef.current.onclose = null;
        try {
          wsRef.current.close();
        } catch {
          // Ignore
        }
        wsRef.current = null;
      }
    };
  }, [connect]);

  return { wsStatus, reconnect: connect };
}
