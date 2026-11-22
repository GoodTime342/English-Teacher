// Backend location. Empty means "not configured yet" (the app runs in demo mode).
export const config = {
  /** Pipecat bot: SmallWebRTC offer endpoint, e.g. http://localhost:7860/api/offer */
  botUrl: import.meta.env.VITE_BOT_URL as string | undefined,
  /** TURN/STUN for the browser, a JSON array like [{"urls":"turns:host:443?transport=tcp","username":"u","credential":"c"}].
   *  Needed when the bot sits behind HTTP-only hosting (Modal, Render). Public by nature; use short-lived TURN credentials. */
  iceServers: parseIce(import.meta.env.VITE_ICE_SERVERS as string | undefined),
}

function parseIce(raw?: string): RTCIceServer[] | undefined {
  if (!raw) return undefined
  try {
    const v = JSON.parse(raw)
    return Array.isArray(v) && v.length ? v : undefined
  } catch {
    return undefined
  }
}
