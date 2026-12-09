import assert from "node:assert/strict"
import { it } from "node:test"
import fc from "fast-check"
import type { TransitGeometryBundle } from "@/lib/tfl/geography-types"
import { boundsAround, cropBundleToBounds, pointInBounds } from "@/lib/tfl/geometry/crop-track-window"

const options = { numRuns: 200 }
const coordinate = fc.tuple(fc.integer({ min: -20, max: 20 }), fc.integer({ min: -20, max: 20 }))
const points = fc.array(coordinate, { minLength: 2, maxLength: 30 })
const insidePoints = fc.array(fc.tuple(fc.integer({ min: -5, max: 5 }), fc.integer({ min: -5, max: 5 })), { minLength: 3, maxLength: 20 })
const bounds = { minLng: -5, maxLng: 5, minLat: -5, maxLat: 5 }

const bundle = (coordinates: [number, number][]): TransitGeometryBundle => ({
  lines: {
    type: "FeatureCollection",
    features: [{
      type: "Feature",
      id: "line",
      properties: { featureId: "line", lineId: "test", lineName: "Test", color: "#000000" },
      geometry: { type: "LineString", coordinates },
    }],
  },
  stations: { type: "FeatureCollection", features: [] },
})

// Cropping an already cropped bundle preserves the result.
it("cropping a bundle twice is idempotent", () => {
  fc.assert(fc.property(points, (coordinates) => {
    const once = cropBundleToBounds(bundle(coordinates), bounds)
    assert.deepEqual(cropBundleToBounds(once, bounds), once)
  }), options)
})

// Every cropped line is a contiguous range of the original line.
it("cropped lines are contiguous input ranges", () => {
  fc.assert(fc.property(fc.oneof(points, insidePoints), (coordinates) => {
    const cropped = cropBundleToBounds(bundle(coordinates), bounds)
    for (const feature of cropped.lines.features) {
      const output = feature.geometry.coordinates
      assert.ok(output.length <= coordinates.length)
      assert.ok(coordinates.some((_, index) =>
        JSON.stringify(coordinates.slice(index, index + output.length)) === JSON.stringify(output)
      ))
    }
  }), options)
})

// Bounds around points contain each original point.
it("bounds contain every input point", () => {
  fc.assert(fc.property(points, fc.integer({ min: 0, max: 1000 }), (coordinates, radius) => {
    const result = boundsAround(coordinates, radius)
    assert.ok(result)
    for (const point of coordinates) assert.ok(pointInBounds(point, result))
  }), options)
})
