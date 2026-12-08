import * as maplibregl from "maplibre-gl";
import type { StyleSpecification } from "maplibre-gl";
import { PMTiles, Protocol, TileType } from "pmtiles";

const TILE_CACHE_NAME = "springatlas-tiles-v1";
let protocolsRegistered = false;

export function registerMapProtocols() {
  if (protocolsRegistered) return;
  protocolsRegistered = true;

  // 1. Протокол pmtiles:// для локальных офлайн-карт (.pmtiles)
  const pmtilesProtocol = new Protocol();
  maplibregl.addProtocol("pmtiles", pmtilesProtocol.tile);

  // 2. Протокол cached:// для автоматического локального кэширования растровых тайлов (OSM / Топо / Спутник)
  maplibregl.addProtocol("cached", async (params, abortController) => {
    const realUrl = params.url.replace(/^cached:\/\//, "");

    if (typeof caches !== "undefined") {
      try {
        const cache = await caches.open(TILE_CACHE_NAME);
        const cachedResp = await cache.match(realUrl);
        if (cachedResp) {
          const data = await cachedResp.arrayBuffer();
          return { data };
        }

        const resp = await fetch(realUrl, { signal: abortController.signal });
        if (!resp.ok) {
          throw new Error(`HTTP ${resp.status}`);
        }
        await cache.put(realUrl, resp.clone());
        const data = await resp.arrayBuffer();
        return { data };
      } catch (err) {
        if (abortController.signal.aborted) {
          throw err;
        }
      }
    }

    const resp = await fetch(realUrl, { signal: abortController.signal });
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status}`);
    }
    const data = await resp.arrayBuffer();
    return { data };
  });
}

export async function getTileCacheCount(): Promise<number> {
  if (typeof caches === "undefined") return 0;
  try {
    const cache = await caches.open(TILE_CACHE_NAME);
    const keys = await cache.keys();
    return keys.length;
  } catch {
    return 0;
  }
}

export async function clearTileCache(): Promise<void> {
  if (typeof caches === "undefined") return;
  await caches.delete(TILE_CACHE_NAME);
}

/**
 * Автоматически строит стиль MapLibre для локального .pmtiles (поддерживает растровые и векторные PMTiles).
 */
export async function buildPmtilesStyle(assetUrl: string): Promise<StyleSpecification> {
  const archive = new PMTiles(assetUrl);
  const header = await archive.getHeader();

  if (header.tileType !== TileType.Mvt) {
    return {
      version: 8,
      sources: {
        offline_raster: {
          type: "raster",
          url: `pmtiles://${assetUrl}`,
          tileSize: 256,
          attribution: "Офлайн-карта (PMTiles)",
        },
      },
      layers: [
        {
          id: "offline-raster-layer",
          type: "raster",
          source: "offline_raster",
          minzoom: header.minZoom ?? 0,
          maxzoom: header.maxZoom ?? 18,
        },
      ],
    };
  }

  // Универсальный базовый векторный стиль для OpenMapTiles / Protomaps MVT
  const metadata = (await archive.getMetadata().catch(() => null)) as
    | { vector_layers?: Array<{ id: string }> }
    | null;
  const layerIds = new Set((metadata?.vector_layers ?? []).map((l) => l.id));

  const layers: StyleSpecification["layers"] = [
    {
      id: "bg",
      type: "background",
      paint: { "background-color": "#eef2e6" },
    },
  ];

  if (layerIds.has("landuse")) {
    layers.push({
      id: "landuse",
      type: "fill",
      source: "offline_vec",
      "source-layer": "landuse",
      paint: { "fill-color": "#d8e8c8", "fill-opacity": 0.65 },
    });
  }
  if (layerIds.has("landcover")) {
    layers.push({
      id: "landcover",
      type: "fill",
      source: "offline_vec",
      "source-layer": "landcover",
      paint: { "fill-color": "#cde2ba", "fill-opacity": 0.6 },
    });
  }
  if (layerIds.has("water")) {
    layers.push({
      id: "water",
      type: "fill",
      source: "offline_vec",
      "source-layer": "water",
      paint: { "fill-color": "#90c8e8" },
    });
  }
  if (layerIds.has("waterway")) {
    layers.push({
      id: "waterway",
      type: "line",
      source: "offline_vec",
      "source-layer": "waterway",
      paint: { "line-color": "#6fb6df", "line-width": 1.6 },
    });
  }
  if (layerIds.has("roads") || layerIds.has("transportation")) {
    const roadLayer = layerIds.has("roads") ? "roads" : "transportation";
    layers.push({
      id: "roads",
      type: "line",
      source: "offline_vec",
      "source-layer": roadLayer,
      paint: { "line-color": "#ffffff", "line-width": 1.8 },
    });
  }
  if (layerIds.has("buildings") || layerIds.has("building")) {
    const bLayer = layerIds.has("buildings") ? "buildings" : "building";
    layers.push({
      id: "buildings",
      type: "fill",
      source: "offline_vec",
      "source-layer": bLayer,
      paint: { "fill-color": "#d4d0c8", "fill-opacity": 0.85 },
    });
  }

  return {
    version: 8,
    sources: {
      offline_vec: {
        type: "vector",
        url: `pmtiles://${assetUrl}`,
        attribution: "Офлайн-карта (PMTiles)",
      },
    },
    layers,
  };
}
