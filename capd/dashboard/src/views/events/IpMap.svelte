<script>
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";

let { lat, lon, label = "", class: klass = "", onfail } = $props();

let node = $state();
let failed = $state(false);

const styleUrl = () =>
  `https://tiles.openfreemap.org/styles/${document.documentElement.classList.contains("dark") ? "dark" : "positron"}`;

$effect(() => {
  if (!node || lat == null || lon == null) return;
  let map;
  let observer;
  let gone = false;
  import("maplibre-gl")
    .then(({ Map: MapLibre, Marker, setWorkerUrl }) => {
      if (gone) return;
      setWorkerUrl(workerUrl);
      map = new MapLibre({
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
      map.touchZoomRotate.disableRotation();
      const tuck = () =>
        node
          ?.querySelector(".maplibregl-ctrl-attrib")
          ?.classList.remove("maplibregl-compact-show");
      tuck();
      map.once("load", tuck);
      map.on("style.load", () => {
        if (!label) return;
        for (const layer of map.getStyle().layers) {
          if (layer["source-layer"] !== "place") continue;
          map.setFilter(layer.id, [
            "all",
            layer.filter ?? true,
            ...["name", "name_en", "name:en", "name:latin"].map((key) => [
              "!=",
              ["coalesce", ["get", key], ""],
              label,
            ]),
          ]);
        }
      });
      map.on("error", (ev) => {
        if (ev?.error?.status || /style/i.test(ev?.error?.message ?? "")) {
          failed = true;
          onfail?.();
        }
      });
      const pin = document.createElement("span");
      pin.className = "ip-pin";
      const dot = document.createElement("span");
      dot.className = "ip-pin-dot";
      pin.append(dot);
      if (label) {
        const text = document.createElement("span");
        text.className = "ip-pin-label";
        text.textContent = label;
        pin.append(text);
      }
      new Marker({ element: pin, anchor: "left", offset: [-6, 0] })
        .setLngLat([lon, lat])
        .addTo(map);
      let last = styleUrl();
      observer = new MutationObserver(() => {
        const next = styleUrl();
        if (next === last) return;
        last = next;
        map.setStyle(next);
      });
      observer.observe(document.documentElement, {
        attributes: true,
        attributeFilter: ["class"],
      });
    })
    .catch(() => {
      failed = true;
      onfail?.();
    });
  return () => {
    gone = true;
    observer?.disconnect();
    map?.remove();
  };
});
</script>

{#if failed}
  <div class="flex size-full items-center justify-center p-3 text-center text-xs text-muted-foreground {klass}">Couldn't load the map</div>
{:else}
  <div bind:this={node} class="ip-map size-full {klass}" role="img" aria-label="Map around {label || 'the IP location'}"></div>
{/if}

<style>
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
