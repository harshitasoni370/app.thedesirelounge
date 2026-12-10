import { useEffect, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

interface MapLocationPickerProps {
  latitude: number | null;
  longitude: number | null;
  onChange: (latitude: number, longitude: number) => void;
  onAddressResolved?: (address: Record<string, string>) => void;
}

interface GeocodeResult {
  lat: string;
  lon: string;
  display_name: string;
}

interface ReverseGeocodeResult {
  display_name?: string;
  name?: string;
  address?: Record<string, string>;
}

const DEFAULT_LOCATION: [number, number] = [25.2048, 55.2708];
const EMIRATES = ["Abu Dhabi", "Ajman", "Dubai", "Fujairah", "Ras Al Khaimah", "Sharjah", "Umm Al Quwain"];

function normalizeEmirate(value: string): string {
  const normalized = value.toLowerCase().replace(/^emirate of\s+/, "").replace(/\s+emirate$/, "").trim();
  return EMIRATES.find((emirate) => normalized.includes(emirate.toLowerCase())) || "";
}

export function MapLocationPicker({ latitude, longitude, onChange, onAddressResolved }: MapLocationPickerProps) {
  const mapElementRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const onChangeRef = useRef(onChange);
  const onAddressResolvedRef = useRef(onAddressResolved);
  const reverseGeocodeRef = useRef<(latitude: number, longitude: number) => void>(() => {});
  const reverseTimerRef = useRef<number | null>(null);
  const reverseControllerRef = useRef<AbortController | null>(null);
  const lastReverseRequestAtRef = useRef(0);
  const locationWatchIdRef = useRef<number | null>(null);
  const locationTimeoutRef = useRef<number | null>(null);
  const locationRequestIdRef = useRef(0);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<GeocodeResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [locating, setLocating] = useState(false);
  const [resolvingAddress, setResolvingAddress] = useState(false);
  const [locationAccuracy, setLocationAccuracy] = useState<number | null>(null);
  const [error, setError] = useState("");

  const clearLocationWatch = () => {
    locationRequestIdRef.current += 1;
    if (locationWatchIdRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(locationWatchIdRef.current);
      locationWatchIdRef.current = null;
    }
    if (locationTimeoutRef.current !== null) {
      window.clearTimeout(locationTimeoutRef.current);
      locationTimeoutRef.current = null;
    }
  };

  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    onAddressResolvedRef.current = onAddressResolved;
  }, [onAddressResolved]);

  const reverseGeocode = (nextLatitude: number, nextLongitude: number) => {
    if (reverseTimerRef.current !== null) window.clearTimeout(reverseTimerRef.current);
    reverseControllerRef.current?.abort();
    const controller = new AbortController();
    reverseControllerRef.current = controller;
    setError("");
    setResolvingAddress(true);

    const wait = Math.max(0, 1000 - (Date.now() - lastReverseRequestAtRef.current));
    reverseTimerRef.current = window.setTimeout(async () => {
      lastReverseRequestAtRef.current = Date.now();
      try {
        const params = new URLSearchParams({
          lat: String(nextLatitude),
          lon: String(nextLongitude),
          format: "jsonv2",
          addressdetails: "1",
          zoom: "18",
          "accept-language": "en",
        });
        const response = await fetch(`https://nominatim.openstreetmap.org/reverse?${params}`, {
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Address lookup is temporarily unavailable.");
        const result = await response.json() as ReverseGeocodeResult;
        if (controller.signal.aborted) return;
        setResolvingAddress(false);
        const address = result.address || {};
        setQuery(result.display_name || "");
        onAddressResolvedRef.current?.({
          building: address.house_name || address.building || address.house_number || "",
          unit: address.unit || address.flat || address.apartment || address.level || "",
          street: address.road || address.street || address.pedestrian || address.residential || "",
          area: address.neighbourhood || address.suburb || address.city_district ||
            address.quarter || address.borough || address.city || address.town || address.village || "",
          emirate: normalizeEmirate(address.state || address.state_district || address.region || ""),
          landmark: address.attraction || address.tourism || address.historic ||
            address.amenity || address.shop || result.name || "",
        });
      } catch (lookupError) {
        if (controller.signal.aborted) return;
        setResolvingAddress(false);
        setError(lookupError instanceof Error
          ? `${lookupError.message} Fill in any missing address details manually.`
          : "Could not look up address details. Fill them in manually.");
      }
    }, wait);
  };
  reverseGeocodeRef.current = reverseGeocode;

  useEffect(() => () => {
    if (reverseTimerRef.current !== null) window.clearTimeout(reverseTimerRef.current);
    reverseControllerRef.current?.abort();
    if (locationWatchIdRef.current !== null && navigator.geolocation) {
      navigator.geolocation.clearWatch(locationWatchIdRef.current);
    }
    if (locationTimeoutRef.current !== null) window.clearTimeout(locationTimeoutRef.current);
  }, []);

  useEffect(() => {
    if (!mapElementRef.current || mapRef.current) return;
    const initial: [number, number] =
      latitude != null && longitude != null ? [latitude, longitude] : DEFAULT_LOCATION;
    const map = L.map(mapElementRef.current, { scrollWheelZoom: false }).setView(initial, latitude == null ? 11 : 16);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
    }).addTo(map);
    const marker = L.marker(initial, {
      draggable: true,
      icon: L.divIcon({ className: "delivery-map-pin", html: "<span></span>", iconSize: [24, 32], iconAnchor: [12, 30] }),
    }).addTo(map);
    const updateLocation = (point: L.LatLng) => {
      clearLocationWatch();
      setLocating(false);
      marker.setLatLng(point);
      setLocationAccuracy(null);
      onChangeRef.current(point.lat, point.lng);
      reverseGeocodeRef.current(point.lat, point.lng);
    };
    map.on("click", (event: L.LeafletMouseEvent) => updateLocation(event.latlng));
    marker.on("dragend", () => updateLocation(marker.getLatLng()));
    mapRef.current = map;
    markerRef.current = marker;
    const resizeFrame = window.requestAnimationFrame(() => map.invalidateSize());

    return () => {
      window.cancelAnimationFrame(resizeFrame);
      map.remove();
      mapRef.current = null;
      markerRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (latitude == null || longitude == null || !mapRef.current || !markerRef.current) return;
    const next = L.latLng(latitude, longitude);
    markerRef.current.setLatLng(next);
    mapRef.current.setView(next, Math.max(mapRef.current.getZoom(), 15));
  }, [latitude, longitude]);

  const searchLocation = async () => {
    const trimmed = query.trim();
    if (!trimmed) return;
    clearLocationWatch();
    setLocating(false);
    setSearching(true);
    setError("");
    try {
      const params = new URLSearchParams({ q: trimmed, format: "jsonv2", countrycodes: "ae", limit: "5" });
      const response = await fetch(`https://nominatim.openstreetmap.org/search?${params}`);
      if (!response.ok) throw new Error("Location search is temporarily unavailable.");
      const found = await response.json() as GeocodeResult[];
      setResults(found);
      if (found.length === 0) setError("No matching UAE locations found.");
    } catch (searchError) {
      setError(searchError instanceof Error ? searchError.message : "Could not search this location.");
    } finally {
      setSearching(false);
    }
  };

  const selectResult = (result: GeocodeResult) => {
    const nextLatitude = Number(result.lat);
    const nextLongitude = Number(result.lon);
    if (!Number.isFinite(nextLatitude) || !Number.isFinite(nextLongitude)) return;
    clearLocationWatch();
    setLocating(false);
    setResults([]);
    setLocationAccuracy(null);
    setQuery(result.display_name);
    mapRef.current?.setView([nextLatitude, nextLongitude], 16);
    onChangeRef.current(nextLatitude, nextLongitude);
    reverseGeocodeRef.current(nextLatitude, nextLongitude);
  };

  const useCurrentLocation = () => {
    clearLocationWatch();
    setError("");
    setQuery("");
    setResults([]);
    if (!navigator.geolocation) {
      setError("Location access is not available in this browser.");
      return;
    }
    setLocating(true);
    setLocationAccuracy(null);
    const requestId = ++locationRequestIdRef.current;
    let bestPosition: GeolocationPosition | null = null;

    const applyPosition = (position: GeolocationPosition) => {
      setLocationAccuracy(position.coords.accuracy);
      mapRef.current?.setView([position.coords.latitude, position.coords.longitude], 18);
      onChangeRef.current(position.coords.latitude, position.coords.longitude);
      reverseGeocodeRef.current(position.coords.latitude, position.coords.longitude);
    };

    const finish = (position?: GeolocationPosition) => {
      if (requestId !== locationRequestIdRef.current) return;
      clearLocationWatch();
      setLocating(false);
      if (position) {
        applyPosition(position);
      } else {
        setError("Could not determine your location. Check your device settings or place the pin on the map.");
      }
    };

    try {
      locationWatchIdRef.current = navigator.geolocation.watchPosition(
        (position) => {
          if (!bestPosition || position.coords.accuracy < bestPosition.coords.accuracy) {
            bestPosition = position;
            setLocationAccuracy(position.coords.accuracy);
          }
          if (position.coords.accuracy <= 25) finish(position);
        },
        () => finish(bestPosition || undefined),
        { enableHighAccuracy: true, timeout: 30000, maximumAge: 0 },
      );
      locationTimeoutRef.current = window.setTimeout(() => finish(bestPosition || undefined), 25000);
    } catch {
      finish();
    }
  };

  return (
    <div className="delivery-map-picker">
      <div className="delivery-map-picker__search">
        <input
          className="form-input"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault();
              void searchLocation();
            }
          }}
          placeholder="Search building, street or area"
          aria-label="Search a delivery location"
        />
        <button type="button" className="btn btn-outline" onClick={() => void searchLocation()} disabled={searching}>
          {searching ? "Searching…" : "Search"}
        </button>
        <button type="button" className="btn btn-outline" onClick={useCurrentLocation} disabled={locating}>
          {locating ? "Finding location…" : "Use my location"}
        </button>
      </div>
      {results.length > 0 && (
        <ul className="delivery-map-picker__results" aria-label="Location search results">
          {results.map((result) => (
            <li key={`${result.lat}:${result.lon}`}>
              <button type="button" onClick={() => selectResult(result)}>{result.display_name}</button>
            </li>
          ))}
        </ul>
      )}
      {error && <p className="checkout-inline-error" role="alert">{error}</p>}
      <div ref={mapElementRef} className="delivery-map-picker__map" aria-label="Delivery location map" />
      {locationAccuracy != null && (
        <p className="form-help" role="status">
          {locationAccuracy > 30
            ? `Your device reports location accuracy of about ${Math.round(locationAccuracy)} m. Move the pin to your exact address before saving.`
            : `GPS accuracy: about ${Math.round(locationAccuracy)} m.`}
        </p>
      )}
      <p className="form-help">
        {locating
          ? "Waiting for a precise GPS location…"
          : resolvingAddress
          ? "Looking up address details…"
          : latitude != null && longitude != null
          ? `Pin set at ${latitude.toFixed(5)}, ${longitude.toFixed(5)}. Map details are filled when available; enter flat/office and delivery instructions manually.`
          : "Search for your address, use your location, or tap the map to place a pin."}
      </p>
    </div>
  );
}