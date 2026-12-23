import type { RoutePoint } from './store.js';

const EARTH_RADIUS_M = 6_371_000;
const toRad = (deg: number) => (deg * Math.PI) / 180;

/** Great-circle distance between two coordinates, in metres. */
export function haversineM(
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.sqrt(h));
}

export interface RouteAnalysis {
  pointCount: number;
  /** Distance actually ridden, following every recorded point. */
  riddenDistanceM: number;
  /** Straight-line distance from first to last point. */
  straightDistanceM: number;
  /**
   * ridden / straight. 1.0 = perfectly direct route; higher means more
   * detouring. Null for a closed loop (start == end) where the ratio is
   * meaningless.
   */
  detourRatio: number | null;
  classification: 'direct' | 'scenic' | 'detour-heavy' | 'loop';
  elevationGainM: number;
  elevationLossM: number;
  maxElevationM: number;
  durationSec: number;
  avgSpeedKmh: number;
}

/**
 * Straight-vs-detour trip analysis.
 *
 * Riders rarely take the mathematically shortest line — the interesting
 * question is *how much* longer the ridden route was than the direct one.
 * We sum haversine segments for the ridden distance, compare against the
 * start→end straight line, and classify the result.
 */
export function analyseRoute(points: RoutePoint[]): RouteAnalysis {
  if (points.length < 2) {
    return {
      pointCount: points.length,
      riddenDistanceM: 0,
      straightDistanceM: 0,
      detourRatio: null,
      classification: 'loop',
      elevationGainM: 0,
      elevationLossM: 0,
      maxElevationM: points[0]?.elevationM ?? 0,
      durationSec: 0,
      avgSpeedKmh: 0,
    };
  }

  let ridden = 0;
  let gain = 0;
  let loss = 0;
  for (let i = 1; i < points.length; i++) {
    ridden += haversineM(points[i - 1], points[i]);
    const dEle = points[i].elevationM - points[i - 1].elevationM;
    if (dEle > 0) gain += dEle;
    else loss += -dEle;
  }

  const straight = haversineM(points[0], points[points.length - 1]);
  const isLoop = straight < 50; // ended within 50 m of the start
  const ratio = isLoop ? null : ridden / straight;
  const classification: RouteAnalysis['classification'] = isLoop
    ? 'loop'
    : ratio! < 1.15
      ? 'direct'
      : ratio! < 1.5
        ? 'scenic'
        : 'detour-heavy';

  const durationSec =
    (points[points.length - 1].recordedAt.getTime() - points[0].recordedAt.getTime()) / 1000;

  return {
    pointCount: points.length,
    riddenDistanceM: Math.round(ridden),
    straightDistanceM: Math.round(straight),
    detourRatio: ratio === null ? null : Math.round(ratio * 100) / 100,
    classification,
    elevationGainM: Math.round(gain),
    elevationLossM: Math.round(loss),
    maxElevationM: Math.max(...points.map((p) => p.elevationM)),
    durationSec: Math.round(durationSec),
    avgSpeedKmh:
      durationSec > 0 ? Math.round(((ridden / durationSec) * 3.6) * 10) / 10 : 0,
  };
}
