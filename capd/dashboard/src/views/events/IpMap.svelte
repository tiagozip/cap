<script>
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";

let { lat, lon, label = "", onfail } = $props();

let node = $state();
let near = $state(false);
let map = $state.raw(null);
let marker = null;
let places = $state.raw([]);
let ready = $state(false);

const styleUrl = () =>
  window.CAP_PAGE?.eventMap ||
  `https://tiles.openfreemap.org/styles/${document.documentElement.classList.contains("dark") ? "dark" : "positron"}`;

$effect(() => {
  const observer = new IntersectionObserver(
    ([entry]) => {
      if (!entry.isIntersecting) return;
      near = true;
      observer.disconnect();
    },
    { scrollMargin: "300px" },
  );
  observer.observe(node);
  return () => observer.disconnect();
});

$effect(() => {
  if (!near) return;
  let made;
  let observer;
  let gone = false;
  Promise.all([
    import("maplibre-gl"),
    import("maplibre-gl/dist/maplibre-gl.css"),
  ])
    .then(([{ Map: MapLibre, Marker, setWorkerUrl }]) => {
      if (gone) return;
      setWorkerUrl(workerUrl);
      made = new MapLibre({
        container: node,
        style: styleUrl(),
        center: [lon, lat],
        zoom: 8,
        attributionControl: { compact: true },
        dragRotate: false,
        pitchWithRotate: false,
        touchZoomRotate: true,
        cooperativeGestures: false,
      });
      made.touchZoomRotate.disableRotation();
      const tuck = () =>
        node
          ?.querySelector(".maplibregl-ctrl-attrib")
          ?.classList.remove("maplibregl-compact-show");
      tuck();
      made.once("load", tuck);
      made.on("style.load", () => {
        ready = true;
        places = made
          .getStyle()
          .layers.filter((layer) => layer["source-layer"] === "place");
      });
      made.on("error", (ev) => {
        if (ev?.error?.status || /style/i.test(ev?.error?.message ?? ""))
          onfail();
      });
      const pin = document.createElement("span");
      pin.className = "ip-pin";
      const dot = document.createElement("span");
      dot.className = "ip-pin-dot";
      const text = document.createElement("span");
      text.className = "ip-pin-label";
      pin.append(dot, text);
      marker = new Marker({ element: pin, anchor: "left", offset: [-6, 0] })
        .setLngLat([lon, lat])
        .addTo(made);
      let last = styleUrl();
      observer = new MutationObserver(() => {
        const next = styleUrl();
        if (next === last) return;
        last = next;
        places = [];
        made.setStyle(next);
      });
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["class"],
      });
      map = made;
    })
    .catch(() => gone || onfail());
  return () => {
    gone = true;
    observer?.disconnect();
    made?.remove();
  };
});

$effect(() => {
  if (!map) return;
  map.jumpTo({ center: [lon, lat], zoom: 8 });
  marker.setLngLat([lon, lat]);
});

$effect(() => {
  if (!map) return;
  const text = marker.getElement().lastChild;
  text.textContent = label;
  text.hidden = !label;
  for (const { id, filter } of places)
    map.setFilter(
      id,
      label
        ? [
            "all",
            filter ?? true,
            ...["name", "name_en", "name:en", "name:latin"].map((key) => [
              "!=",
              ["coalesce", ["get", key], ""],
              label,
            ]),
          ]
        : filter,
    );
});
</script>

<div bind:this={node} class="ip-map size-full" class:ready role="img" aria-label="Map around {label || 'the IP location'}"></div>

<style>
  .ip-map :global(.maplibregl-canvas) {
    opacity: 0;
  }

  .ip-map.ready :global(.maplibregl-canvas) {
    opacity: 1;
  }

  .ip-map :global(.maplibregl-ctrl-attrib) {
    font-size: 10px;
  }

  .ip-map :global(.maplibregl-ctrl-bottom-right .maplibregl-ctrl) {
    margin: 0 4px 4px 0;
  }

  .ip-map :global(.maplibregl-ctrl-attrib.maplibregl-compact) {
    min-height: 16px;
    padding: 0 16px 0 0;
  }

  .ip-map :global(.maplibregl-ctrl-attrib-button) {
    width: 16px;
    height: 16px;
    background-size: 12px;
    background-position: center;
  }

  .ip-map :global(.maplibregl-ctrl-attrib.maplibregl-compact:not(.maplibregl-compact-show)) {
    padding: 0;
  }

  .ip-map :global(.ip-pin) {
    display: flex;
    align-items: center;
    gap: 6px;
    pointer-events: none;
  }

  .ip-map :global(.ip-pin-dot) {
    width: 12px;
    height: 12px;
    border-radius: 9999px;
    corner-shape: round;
    background: var(--foreground);
    box-shadow:
      0 0 0 3px var(--background),
      0 1px 3px rgb(0 0 0 / 0.3);
  }

  .ip-map :global(.ip-pin-label) {
    border-radius: 6px;
    padding: 1px 6px;
    font-size: 12px;
    font-weight: 500;
    white-space: nowrap;
    color: var(--popover-foreground);
    background: color-mix(in oklab, var(--popover) 90%, transparent);
    box-shadow:
      0 0 0 1px var(--border),
      0 2px 6px -2px rgb(0 0 0 / 0.25);
  }
</style>
