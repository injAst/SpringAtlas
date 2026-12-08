import type { StyleSpecification } from "maplibre-gl";

export type BasemapId = "osm" | "topo" | "satellite" | "vector" | "offline";

export interface BasemapOption {
  id: BasemapId;
  label: string;
  style: string | StyleSpecification;
}

const osmRasterStyle: StyleSpecification = {
  version: 8,
  sources: {
    osm: {
      type: "raster",
      tiles: ["cached://https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
      tileSize: 256,
      attribution: "© OpenStreetMap contributors",
    },
  },
  layers: [
    {
      id: "osm-tiles",
      type: "raster",
      source: "osm",
      minzoom: 0,
      maxzoom: 19,
    },
  ],
};

const topoStyle: StyleSpecification = {
  version: 8,
  sources: {
    opentopo: {
      type: "raster",
      tiles: [
        "cached://https://a.tile.opentopomap.org/{z}/{x}/{y}.png",
        "cached://https://b.tile.opentopomap.org/{z}/{x}/{y}.png",
        "cached://https://c.tile.opentopomap.org/{z}/{x}/{y}.png",
      ],
      tileSize: 256,
      attribution: "© OpenTopoMap (CC-BY-SA) · © OpenStreetMap",
    },
  },
  layers: [
    {
      id: "topo-tiles",
      type: "raster",
      source: "opentopo",
      minzoom: 0,
      maxzoom: 17,
    },
  ],
};

const satelliteStyle: StyleSpecification = {
  version: 8,
  sources: {
    esri: {
      type: "raster",
      tiles: [
        "cached://https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      ],
      tileSize: 256,
      attribution: "Tiles © Esri — Maxar, Earthstar Geographics",
    },
  },
  layers: [
    {
      id: "esri-satellite",
      type: "raster",
      source: "esri",
      minzoom: 0,
      maxzoom: 18,
    },
  ],
};

export const BASEMAPS: BasemapOption[] = [
  {
    id: "osm",
    label: "Схема OSM",
    style: osmRasterStyle,
  },
  {
    id: "topo",
    label: "Топо",
    style: topoStyle,
  },
  {
    id: "satellite",
    label: "Спутник",
    style: satelliteStyle,
  },
  {
    id: "vector",
    label: "Вектор",
    style: "https://tiles.openfreemap.org/styles/liberty",
  },
];

export function getBasemapStyle(id: BasemapId): string | StyleSpecification {
  return BASEMAPS.find((b) => b.id === id)?.style ?? osmRasterStyle;
}
