import { NextRequest, NextResponse } from "next/server"
import { isConfigured, searchVerifiedPlaces } from "@/lib/travel-apis/google-places"
import {
  enforceRateLimit,
  rateLimitResponse,
  RATE_LIMIT_TIERS,
} from "@/lib/rate-limit"
import {
  captureUnexpectedApiError,
  isExpectedRequestInterruption,
} from "@/lib/sentry-server"

export const maxDuration = 15

function clampedDimension(value: string | null, fallback: number, maximum: number) {
  const parsed = Number.parseInt(value ?? "", 10)
  if (!Number.isFinite(parsed)) return fallback
  return Math.min(Math.max(parsed, 64), maximum)
}

export async function GET(req: NextRequest) {
  const destination = (req.nextUrl.searchParams.get("destination") ?? "")
    .trim()
    .slice(0, 160)

  if (!destination) {
    return new Response("Destination required", { status: 400 })
  }

  const width = clampedDimension(req.nextUrl.searchParams.get("width"), 1200, 1600)
  const height = clampedDimension(req.nextUrl.searchParams.get("height"), 800, 2000)

  // Destination imagery is part of the public discovery experience. Guests are
  // protected by the same IP bucket used by the other paid provider searches;
  // authenticated callers also inherit that IP limit without exposing user data.
  const rateLimit = await enforceRateLimit(req, RATE_LIMIT_TIERS.PROVIDER_SEARCH)
  if (!rateLimit.allowed) return rateLimitResponse(rateLimit)

  if (!isConfigured()) {
    return new Response("Photo service unavailable", { status: 503 })
  }

  const candidates = await searchVerifiedPlaces(
    "iconic skyline landmark scenic viewpoint",
    destination,
    6
  ).catch((error) => {
    if (!req.signal.aborted && !isExpectedRequestInterruption(error)) {
      captureUnexpectedApiError(error, {
        route: "/api/destination-photo",
        operation: "find_destination_photo",
      })
    }
    return []
  })
  const place = candidates.find((candidate) => Boolean(candidate.photoUrl))
  if (!place?.photoUrl) {
    return new Response("Photo unavailable", { status: 404 })
  }

  const photoUrl = new URL(place.photoUrl, req.nextUrl.origin)
  if (photoUrl.origin === req.nextUrl.origin && photoUrl.pathname === "/api/place-photo") {
    photoUrl.searchParams.set("width", String(width))
    photoUrl.searchParams.set("height", String(height))
  }
  const response = NextResponse.redirect(photoUrl, 307)
  response.headers.set(
    "Cache-Control",
    "public, max-age=86400, stale-while-revalidate=604800"
  )
  for (const [name, value] of Object.entries(rateLimit.headers)) {
    response.headers.set(name, value)
  }
  return response
}
