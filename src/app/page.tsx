"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import "maplibre-gl/dist/maplibre-gl.css";
import type { StyleSpecification } from "maplibre-gl";
import {
  ArrowRight,
  Bike,
  CarFront,
  Check,
  ChevronDown,
  Clock3,
  Footprints,
  Info,
  LoaderCircle,
  LocateFixed,
  MapPin,
  Navigation,
  Route as RouteIcon,
  Search,
  ShieldCheck,
  X,
} from "lucide-react";
import { reverseGeocode, searchPlaces } from "../lib/places";
import type { Coordinates, PlaceResult } from "../lib/places";
import { searchNearbyPlaces } from "../lib/OverPass";
import type { PlaceCategory } from "../lib/OverPass";
import { calculateRoutes, formatDuration } from "../lib/routing";
import type { TravelMode, TravelRoute } from "../lib/routing";
import CityMap from "../components/map/citymap";

type SearchTarget = "origin" | "destination";

interface SelectedPlace extends Coordinates {
  label: string;
  description: string;
  source: "device" | "search";
}

const mapTilerKey = process.env.NEXT_PUBLIC_MAPTILER_KEY?.trim() ?? "";

function createMapStyle(labelStyle?: StyleSpecification): StyleSpecification {
  const labelLayers = labelStyle?.layers.filter((layer) => layer.type === "symbol") ?? [];

  return {
    version: 8,
    ...(labelStyle?.glyphs ? { glyphs: labelStyle.glyphs } : {}),
    ...(labelStyle?.sprite ? { sprite: labelStyle.sprite } : {}),
    sources: {
      ...(labelStyle?.sources ?? {}),
      "esri-imagery": {
        type: "raster",
        tiles: [
          "https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
        ],
        tileSize: 256,
        attribution:
          "Imagery © Esri, Maxar, Earthstar Geographics, and the GIS User Community",
      },
    },
    layers: [
      { id: "esri-world-imagery", type: "raster", source: "esri-imagery" },
      ...labelLayers,
    ],
  };
}

const destinationTypes = [
  { label: "Parks", value: "park" },
  { label: "Shops", value: "shop" },
  { label: "Coffee", value: "cafe" },
  { label: "Work", value: "office" },
] as const satisfies readonly { label: string; value: PlaceCategory }[];

const travelModes = [
  { value: "walk", label: "Walk", Icon: Footprints, routeLabel: "walking" },
  { value: "drive", label: "Car", Icon: CarFront, routeLabel: "driving" },
  { value: "cycle", label: "Cycle", Icon: Bike, routeLabel: "cycling" },
] as const satisfies readonly {
  value: TravelMode;
  label: string;
  Icon: typeof Footprints;
  routeLabel: string;
}[];

const destinationCategoryAliases: Record<PlaceCategory, string[]> = {
  park: ["park", "parks", "garden", "gardens"],
  shop: ["shop", "shops", "store", "stores", "shopping"],
  cafe: ["cafe", "cafes", "coffee", "coffee shop", "coffee shops"],
  office: ["work", "office", "offices", "workplace", "workplaces"],
};

function getDestinationCategory(query: string): PlaceCategory | null {
  const normalizedQuery = query
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^\w\s]/g, " ")
    .replace(/\b(nearby|near me|around me|close to me|closest|nearest)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  return (
    (Object.entries(destinationCategoryAliases) as [PlaceCategory, string[]][])
      .find(([, aliases]) => aliases.includes(normalizedQuery))?.[0] ?? null
  );
}

function getPlaceLabel(place: PlaceResult): string {
  return place.name || place.description.split(",").slice(0, 2).join(", ");
}

function formatDistance(meters: number): string {
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

function getLocationError(error: GeolocationPositionError): string {
  if (error.code === error.PERMISSION_DENIED) {
    return "Location access is off. You can enter a city instead.";
  }
  if (error.code === error.POSITION_UNAVAILABLE) {
    return "We couldn't find your location. Try entering a city instead.";
  }
  if (error.code === error.TIMEOUT) {
    return "Finding your location took too long. Try again or enter a city.";
  }
  return "We couldn't access your location. Try again or enter a city.";
}

export default function Home() {
  const placeSearchRequestId = useRef(0);
  const routeRequestId = useRef(0);
  const locationRequestId = useRef(0);
  const [origin, setOrigin] = useState<SelectedPlace | null>(null);
  const [destination, setDestination] = useState<SelectedPlace | null>(null);
  const [destinationQuery, setDestinationQuery] = useState("");
  const [cityQuery, setCityQuery] = useState("");
  const [otherCityOpen, setOtherCityOpen] = useState(false);
  const [searchTarget, setSearchTarget] = useState<SearchTarget | null>(null);
  const [searchResults, setSearchResults] = useState<PlaceResult[]>([]);
  const [selectedRouteId, setSelectedRouteId] = useState("");
  const [routes, setRoutes] = useState<TravelRoute[]>([]);
  const [travelMode, setTravelMode] = useState<TravelMode>("walk");
  const [mapStyle, setMapStyle] = useState<StyleSpecification>(() => createMapStyle());
  const [mapStyleError, setMapStyleError] = useState("");
  const [isLocating, setIsLocating] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [isCalculating, setIsCalculating] = useState(false);
  const [locationError, setLocationError] = useState("");
  const [searchError, setSearchError] = useState("");
  const [routeError, setRouteError] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [isMobilePlannerExpanded, setIsMobilePlannerExpanded] = useState(false);

  const activeRoute =
    routes.find((route) => route.id === selectedRouteId) ?? routes[0] ?? null;
  const activeTravelMode = travelModes.find((mode) => mode.value === travelMode)!;

  useEffect(() => {
    if (!mapTilerKey) return;

    const controller = new AbortController();
    void (async () => {
      try {
        const response = await fetch(
          `https://api.maptiler.com/maps/streets-v2/style.json?key=${encodeURIComponent(mapTilerKey)}`,
          { signal: controller.signal },
        );
        if (!response.ok) {
          throw new Error(`MapTiler returned HTTP ${response.status}.`);
        }

        const labelStyle: StyleSpecification = await response.json();
        if (!labelStyle.sources || !Array.isArray(labelStyle.layers)) {
          throw new Error("MapTiler returned an invalid map style.");
        }
        setMapStyle(createMapStyle(labelStyle));
      } catch (error) {
        if (controller.signal.aborted) return;
        console.error("Could not load MapTiler street labels:", error);
        setMapStyleError("MapTiler labels failed to load. Check your API key.");
      }
    })();

    return () => controller.abort();
  }, []);

  function handleUseLocation() {
    const requestId = ++locationRequestId.current;
    setLocationError("");
    setRouteError("");
    setStatusMessage("");

    if (!navigator.geolocation) {
      setLocationError("Location is not supported by this browser. Choose a starting city instead.");
      return;
    }

    setIsLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        if (requestId !== locationRequestId.current) return;
        const coordinates = {
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
        };
        const nextOrigin: SelectedPlace = {
          ...coordinates,
          label: "Your location",
          description: "Current device location",
          source: "device",
        };

        setOrigin(nextOrigin);
        setRoutes([]);
        setSelectedRouteId("");
        setOtherCityOpen(false);
        setIsLocating(false);
        setStatusMessage("Starting point set. Add a destination to find a route.");

        void reverseGeocode(coordinates)
          .then((label) => {
            if (requestId !== locationRequestId.current) return;
            setOrigin((current) =>
              current?.source === "device" &&
              current.latitude === coordinates.latitude &&
              current.longitude === coordinates.longitude
                ? { ...current, label, description: label }
                : current,
            );
          })
          .catch((error: unknown) => {
            if (requestId !== locationRequestId.current) return;
            console.error("Could not name the detected location:", error);
            setLocationError("Location found, but its place name could not be loaded. You can still plan a walk.");
          });
      },
      (error) => {
        if (requestId !== locationRequestId.current) return;
        setIsLocating(false);
        setLocationError(getLocationError(error));
      },
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
    );
  }

  async function searchForPlace(target: SearchTarget, query: string) {
    const requestId = ++placeSearchRequestId.current;
    if (!query.trim()) {
      setIsSearching(false);
      setSearchResults([]);
      setSearchTarget(target);
      setSearchError(
        target === "origin"
          ? "Add a city or address to find a starting point."
          : "Type a place to search, or choose one of the categories below.",
      );
      return;
    }

    setIsSearching(true);
    setSearchTarget(target);
    setSearchError("");
    setStatusMessage("");

    try {
      const lookupQuery =
        target === "destination" && origin
          ? `${query.trim()}, ${origin.label}`
          : query;
      const results = await searchPlaces(lookupQuery);
      if (requestId !== placeSearchRequestId.current) return;
      setSearchResults(results);
      if (!results.length) {
        setSearchError(
          target === "origin"
            ? "Hmm, we couldn't find that starting point. Try a nearby street, city, or postcode."
            : "Hmm, that place didn't come up. Try a nearby street, landmark, or city.",
        );
      }
    } catch (error) {
      if (requestId !== placeSearchRequestId.current) return;
      console.error("Place search failed:", error);
      setSearchResults([]);
      setSearchError("We're having trouble searching right now. Please try again in a moment.");
    } finally {
      if (requestId === placeSearchRequestId.current) setIsSearching(false);
    }
  }

  async function searchNearbyCategory(category: PlaceCategory) {
    const requestId = ++placeSearchRequestId.current;
    const categoryLabel =
      destinationTypes.find((item) => item.value === category)?.label ?? category;
    setDestinationQuery(categoryLabel);
    setSearchTarget("destination");
    setSearchResults([]);
    setSearchError("");

    if (!origin) {
      setIsSearching(false);
      setStatusMessage("");
      setSearchError(`Set a starting point first to find nearby ${categoryLabel.toLowerCase()}.`);
      return;
    }

    setIsSearching(true);
    setStatusMessage(`Searching for nearby ${categoryLabel.toLowerCase()}…`);
    try {
      const results = await searchNearbyPlaces(category, origin);
      if (requestId !== placeSearchRequestId.current) return;
      setSearchResults(results);
      if (!results.length) {
        setStatusMessage("");
        setSearchError(
          `No nearby ${categoryLabel.toLowerCase()} showed up within 5 km. Try another category or search by name.`,
        );
      } else {
        setStatusMessage(
          `Found ${results.length} nearby ${categoryLabel.toLowerCase()}. Choose one to set your destination.`,
        );
      }
    } catch (error) {
      if (requestId !== placeSearchRequestId.current) return;
      console.error("Nearby place search failed:", error);
      setSearchResults([]);
      setStatusMessage("");
      setSearchError("Nearby places aren't loading right now. Please try again in a moment.");
    } finally {
      if (requestId === placeSearchRequestId.current) setIsSearching(false);
    }
  }

  async function calculateRoute(
    from: SelectedPlace,
    to: SelectedPlace,
    mode: TravelMode = travelMode,
  ) {
    const requestId = ++routeRequestId.current;
    setIsCalculating(true);
    setRouteError("");
    setSearchError("");
    setStatusMessage("");
    setRoutes([]);
    setSelectedRouteId("");

    try {
      const foundRoutes = await calculateRoutes(from, to, mode);
      if (requestId !== routeRequestId.current) return;
      setRoutes(foundRoutes);
      setSelectedRouteId(foundRoutes[0].id);
      setStatusMessage(`${foundRoutes.length} route${foundRoutes.length === 1 ? "" : "s"} found.`);
    } catch (error) {
      if (requestId !== routeRequestId.current) return;
      console.error("Walking route calculation failed:", error);
      setRouteError(
        error instanceof Error && error.message.includes("No routes were found")
          ? "We couldn't find a route between those places. Try moving either point to a nearby street."
          : "We couldn't calculate that route just now. Please try again in a moment.",
      );
    } finally {
      if (requestId === routeRequestId.current) setIsCalculating(false);
    }
  }

  function selectPlace(target: SearchTarget, place: PlaceResult) {
    placeSearchRequestId.current += 1;
    locationRequestId.current += 1;
    routeRequestId.current += 1;
    setIsLocating(false);
    setIsCalculating(false);
    const selected: SelectedPlace = {
      latitude: place.latitude,
      longitude: place.longitude,
      label: getPlaceLabel(place),
      description: place.description,
      source: "search",
    };

    setSearchResults([]);
    setSearchTarget(null);
    setSearchError("");
    setRouteError("");
    setRoutes([]);
    setSelectedRouteId("");

    if (target === "origin") {
      setOrigin(selected);
      setCityQuery(selected.label);
      setOtherCityOpen(false);
      setStatusMessage(
        destination
          ? "Starting point selected. Calculating your route…"
          : "Starting city selected. Now choose a destination.",
      );
      if (destination) void calculateRoute(selected, destination);
      return;
    }

    setDestination(selected);
    setDestinationQuery(selected.label);
    setStatusMessage(
      origin
        ? "Destination selected. Calculating your route…"
        : "Destination selected. Choose your starting point to calculate a route.",
    );
    if (origin) void calculateRoute(origin, selected);
  }

  function handleDestinationSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    searchDestination(destinationQuery);
  }

  function searchDestination(query: string) {
    const category = getDestinationCategory(query);
    if (category) {
      void searchNearbyCategory(category);
      return;
    }
    void searchForPlace("destination", query);
  }

  function handleCitySubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void searchForPlace("origin", cityQuery);
  }

  function handleCategoryClick(value: PlaceCategory) {
    routeRequestId.current += 1;
    setIsCalculating(false);
    setRoutes([]);
    setSelectedRouteId("");
    setDestinationQuery(value);
    setDestination(null);
    setSearchResults([]);
    setSearchError("");
    void searchNearbyCategory(value);
  }

  function handleCalculateClick() {
    if (!origin) {
      setLocationError("Choose your location or a starting city first.");
      return;
    }
    if (destination) {
      void calculateRoute(origin, destination);
      return;
    }
    searchDestination(destinationQuery);
  }

  function handleTravelModeChange(mode: TravelMode) {
    if (mode === travelMode) return;
    setTravelMode(mode);
    setRoutes([]);
    setSelectedRouteId("");
    setRouteError("");
    setSearchError("");
    setStatusMessage("");
    if (origin && destination) void calculateRoute(origin, destination, mode);
  }

  return (
    <main className="waymark-app">
      <header className="app-header">
        <a className="wordmark" href="/" aria-label="Waymark home">
          <span className="wordmark-icon"><RouteIcon size={19} strokeWidth={2.2} /></span>
          <span>waymark</span>
          <span className="wordmark-beta">BETA</span>
        </a>

        <div className={`header-location${origin ? " is-set" : ""}`}>
          <span className="header-location-dot" />
          <span>{origin ? "STARTING NEAR" : "NO START SET"}</span>
          <span className="header-location-divider" />
          <MapPin size={13} />
          <span>{origin ? origin.label : "Choose where to start"}</span>
        </div>

        <span className="travel-mode-badge" aria-label={`${activeTravelMode.label} travel mode`}>
          <activeTravelMode.Icon size={14} /> {activeTravelMode.label.toUpperCase()} MODE
        </span>
      </header>

      <div className="planner-layout">
        <aside className={`planner-sidebar${isMobilePlannerExpanded ? " is-expanded" : " is-collapsed"}`}>
          <button
            className="mobile-planner-toggle"
            type="button"
            aria-expanded={isMobilePlannerExpanded}
            aria-controls="planner-content"
            onClick={() => setIsMobilePlannerExpanded((expanded) => !expanded)}
          >
            <span>{isMobilePlannerExpanded ? "Hide planner" : "Plan a route"}</span>
            <ChevronDown size={18} aria-hidden="true" />
          </button>
          <div className="planner-content" id="planner-content">
          <div className="sidebar-intro">
            <p className="overline"><activeTravelMode.Icon size={13} /> PLAN YOUR ROUTE</p>
            <h1>{travelMode === "walk" ? "A calmer way" : "A better way"}<br />to <em>get there.</em></h1>
            <p className="intro-copy">
              {travelMode === "walk"
                ? "Choose where you're starting and headed. We'll find route options, including one that may prefer mapped living streets."
                : `Choose where you're starting and headed. We'll find ${activeTravelMode.routeLabel} route options for your trip.`}
            </p>
          </div>

          <div className="travel-mode-picker" role="group" aria-label="Choose how to travel">
            <span className="field-label">HOW ARE YOU TRAVELLING?</span>
            <div className="travel-mode-options">
              {travelModes.map(({ value, label, Icon }) => (
                <button
                  className={`travel-mode-option${travelMode === value ? " active" : ""}`}
                  key={value}
                  type="button"
                  aria-pressed={travelMode === value}
                  onClick={() => handleTravelModeChange(value)}
                >
                  <Icon size={15} />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </div>

          <section className="start-section" aria-labelledby="start-title">
            <div className="section-heading">
              <span className="step-number">01</span>
              <div><p className="field-label">YOUR START</p><h2 id="start-title">Where should we start?</h2></div>
            </div>

            {origin ? (
              <div className="selected-origin">
                <span className="selected-origin-icon"><MapPin size={16} /></span>
                <span className="selected-origin-copy">
                  <strong>{origin.label}</strong>
                  <small>{origin.source === "device" ? "Your current location" : "Starting point"}</small>
                </span>
                <button
                  type="button"
                  className="change-origin"
                  onClick={() => {
                    locationRequestId.current += 1;
                    routeRequestId.current += 1;
                    setIsLocating(false);
                    setIsCalculating(false);
                    setOrigin(null);
                    setRoutes([]);
                    setSelectedRouteId("");
                    setStatusMessage("");
                    setRouteError("");
                  }}
                  aria-label="Change starting point"
                >
                  <X size={15} />
                </button>
              </div>
            ) : (
              <>
                <button className="use-location-button" type="button" onClick={handleUseLocation} disabled={isLocating}>
                  {isLocating ? <LoaderCircle size={17} className="spin" /> : <LocateFixed size={17} />}
                  <span>{isLocating ? "Finding your location…" : "Use my location"}</span>
                  {!isLocating && <ArrowRight size={16} className="button-arrow" />}
                </button>
                <p className="permission-note">Your browser will ask first. We use your location to plan the walk; Waymark doesn’t store it.</p>
              </>
            )}

            {locationError && (
              <p className="feedback-message" role="alert">
                <Info size={14} aria-hidden="true" />
                <span>{locationError}</span>
              </p>
            )}

            <button
              type="button"
              className="other-city-toggle"
              onClick={() => {
                locationRequestId.current += 1;
                placeSearchRequestId.current += 1;
                setIsLocating(false);
                setIsSearching(false);
                setOtherCityOpen((open) => !open);
                setLocationError("");
                setSearchError("");
                setSearchTarget(null);
                setSearchResults([]);
              }}
              aria-expanded={otherCityOpen}
            >
              <span>{origin ? "Want to start somewhere else?" : "Starting somewhere else?"}</span>
              <span>{otherCityOpen ? "Hide" : "Enter a city"}</span>
            </button>

            {otherCityOpen && (
              <form className="city-search-form" onSubmit={handleCitySubmit}>
                <label className="input-label" htmlFor="city-search">CITY OR ADDRESS</label>
                <div className="search-input-wrap">
                  <MapPin size={15} />
                  <input
                    id="city-search"
                    value={cityQuery}
                    onChange={(event) => {
                      placeSearchRequestId.current += 1;
                      setIsSearching(false);
                      setSearchResults([]);
                      setSearchTarget(null);
                      setCityQuery(event.target.value);
                      setSearchError("");
                    }}
                    placeholder="Try a city, street, or address"
                    autoComplete="address-level2"
                  />
                  <button type="submit" disabled={isSearching}>
                    {isSearching && searchTarget === "origin" ? <LoaderCircle size={15} className="spin" /> : <Search size={15} />}
                    <span className="sr-only">Search starting city</span>
                  </button>
                </div>
                {searchTarget === "origin" && searchResults.length > 0 && (
                  <ul className="place-results" aria-label="Starting city search results">
                    {searchResults.map((place) => (
                      <li key={place.id}>
                        <button type="button" onClick={() => selectPlace("origin", place)}>
                          <MapPin size={14} />
                          <span><strong>{place.name}</strong><small>{place.description}</small></span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
                {searchTarget === "origin" && searchError && (
                  <p className="feedback-message" role="alert">
                    <Info size={14} aria-hidden="true" />
                    <span>{searchError}</span>
                  </p>
                )}
              </form>
            )}
          </section>

          <section className="destination-section" aria-labelledby="destination-title">
            <div className="section-heading">
              <span className="step-number">02</span>
              <div><p className="field-label">YOUR DESTINATION</p><h2 id="destination-title">Where are you headed?</h2></div>
            </div>

            {destination ? (
              <div className="selected-destination">
                <span className="destination-pin"><MapPin size={15} /></span>
                <span className="selected-destination-copy">
                  <strong>{destination.label}</strong>
                  <small>{destination.description}</small>
                </span>
                <button
                  type="button"
                  className="change-origin"
                  onClick={() => {
                    routeRequestId.current += 1;
                    setIsCalculating(false);
                    setDestination(null);
                    setDestinationQuery("");
                    setRoutes([]);
                    setSelectedRouteId("");
                    setStatusMessage("");
                  }}
                  aria-label="Change destination"
                >
                  <X size={15} />
                </button>
              </div>
            ) : (
              <form className="destination-search-form" onSubmit={handleDestinationSubmit}>
                <div className="destination-input-wrap">
                  <Search size={16} />
                  <input
                    value={destinationQuery}
                    onChange={(event) => {
                      placeSearchRequestId.current += 1;
                      routeRequestId.current += 1;
                      setIsSearching(false);
                      setIsCalculating(false);
                      setDestinationQuery(event.target.value);
                      setDestination(null);
                      setRoutes([]);
                      setSelectedRouteId("");
                      setSearchResults([]);
                      setSearchTarget(null);
                      setSearchError("");
                      setRouteError("");
                      setStatusMessage("");
                    }}
                    placeholder="Search a place, or try parks, shops, coffee, or work"
                    aria-label="Search for a place, address, or landmark"
                    autoComplete="off"
                  />
                  <button type="submit" disabled={isSearching}>
                    {isSearching && searchTarget === "destination" ? <LoaderCircle size={15} className="spin" /> : <ArrowRight size={16} />}
                    <span className="sr-only">Search destination</span>
                  </button>
                </div>
                {searchTarget === "destination" && searchResults.length > 0 && (
                  <ul className="place-results" aria-label="Destination search results">
                    {searchResults.map((place) => (
                      <li key={place.id}>
                        <button type="button" onClick={() => selectPlace("destination", place)}>
                          <MapPin size={14} />
                          <span><strong>{place.name}</strong><small>{place.description}</small></span>
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </form>
            )}

            {!destination && (
              <div className="quick-destinations">
                <span className="quick-label">OR PICK A CATEGORY</span>
                <div className="destination-chips">
                  {destinationTypes.map(({ label, value }) => (
                    <button className="destination-chip" key={label} type="button" onClick={() => handleCategoryClick(value)}>
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {searchTarget === "destination" && searchError && (
              <p className="feedback-message" role="alert">
                <Info size={14} aria-hidden="true" />
                <span>{searchError}</span>
              </p>
            )}
          </section>

          <button
            type="button"
            className="find-route-button"
            onClick={handleCalculateClick}
            disabled={isCalculating || isLocating || isSearching}
          >
            {isCalculating ? <LoaderCircle size={16} className="spin" /> : <RouteIcon size={16} />}
            <span>{isCalculating ? "Looking for routes…" : `Find ${activeTravelMode.routeLabel} routes`}</span>
            {!isCalculating && <ArrowRight size={16} className="button-arrow" />}
          </button>

          {routeError && (
            <p className="feedback-message" role="alert">
              <Info size={14} aria-hidden="true" />
              <span>{routeError}</span>
            </p>
          )}
          {statusMessage && <p className="status-message" role="status">{statusMessage}</p>}

          <section className="route-results" aria-labelledby="route-results-title">
            <div className="route-results-heading">
              <div>
                <p className="overline results-overline">YOUR ROUTE</p>
                <h2 id="route-results-title">{routes.length ? "Choose a route" : "Your route options will appear here"}</h2>
              </div>
              {routes.length > 0 && <span className="route-count">{routes.length} option{routes.length === 1 ? "" : "s"}</span>}
            </div>

            {routes.length > 0 ? (
              <div
                className="route-options"
                role="radiogroup"
                aria-label={`${activeTravelMode.label} route options`}
              >
                {routes.map((route) => {
                  const isSelected = route.id === activeRoute?.id;
                  return (
                    <button
                      className={`route-option${isSelected ? " active" : ""}`}
                      key={route.id}
                      type="button"
                      role="radio"
                      aria-checked={isSelected}
                      onClick={() => setSelectedRouteId(route.id)}
                    >
                      <span className={`route-option-icon${route.isFastest ? " fastest" : ""}`}>
                        {route.isFastest ? <Navigation size={16} /> : <activeTravelMode.Icon size={17} />}
                      </span>
                      <span className="route-option-main">
                        <span className="route-option-title"><strong>{route.name}</strong></span>
                        <span className="route-option-note">{route.note}</span>
                      </span>
                      <span className="route-option-meta">
                        <strong>{formatDuration(route.durationSeconds)}</strong>
                        <span>{formatDistance(route.distanceMeters)}</span>
                      </span>
                      <span className="route-selected-check">{isSelected && <Check size={12} />}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <p className="routes-empty-copy">
                Add a starting point and destination to see available routes.
              </p>
            )}
          </section>

          {travelMode === "walk" && (
            <div className="quietness-note">
              <span className="quietness-icon"><ShieldCheck size={15} /></span>
              <p>
                <strong>Quieter streets are an estimate.</strong><br />
                {routes.some((route) => route.quietEstimateUnavailable)
                  ? "We couldn't check the local-street option; live traffic isn't available."
                  : routes.some((route) => route.id === "walk-quieter")
                    ? "It prefers OpenStreetMap living streets, not live traffic or noise data."
                    : "No distinct living-street route showed up; live traffic isn't available."}
              </p>
            </div>
          )}

          <p className="privacy-note">
            Esri provides imagery; MapTiler provides street labels. Nominatim and Overpass search OpenStreetMap data, and Valhalla calculates routes. Your chosen location is sent to these services for search and routing; Waymark does not save it.
          </p>
          </div>
        </aside>

        <section className={`map-panel${origin ? " has-origin" : ""}`} aria-label="Route map">
          <CityMap
            origin={origin}
            destination={destination}
            route={activeRoute}
            mapStyle={mapStyle}
            travelMode={travelMode}
          />

          {origin && (
            <div className="map-place-badge">
              <span className="map-place-icon"><MapPin size={15} /></span>
              <span><strong>{origin.label}</strong><small>{activeRoute ? `To ${destination?.label ?? "your destination"}` : "Your starting area"}</small></span>
            </div>
          )}
          {activeRoute && (
            <div className="map-route-badge">
              <Clock3 size={15} />
              <strong>{formatDuration(activeRoute.durationSeconds)}</strong>
              <span>·</span>
              <span>{formatDistance(activeRoute.distanceMeters)}</span>
              {activeRoute.isFastest && <span className="map-fastest-tag">FASTEST</span>}
            </div>
          )}
          {isCalculating && (
            <div className="map-loading"><LoaderCircle size={16} className="spin" /> Finding your routes…</div>
          )}
          <div className="map-attribution-note">
            {mapTilerKey
              ? mapStyleError || "Imagery © Esri · Street labels © MapTiler · © OpenStreetMap contributors"
              : "Imagery © Esri · Street names may not be available"}
          </div>
        </section>
      </div>
    </main>
  );
}
