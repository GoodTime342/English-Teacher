// Backend location. Empty means "not configured yet" (the app runs in demo mode).
export const config = {
  /** Pipecat bot: SmallWebRTC offer endpoint, e.g. http://localhost:7860/api/offer */
  botUrl: import.meta.env.VITE_BOT_URL as string | undefined,
}
