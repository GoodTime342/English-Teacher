import os
from collections.abc import Mapping
from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


def on_host(environ: Mapping[str, str] | None = None) -> bool:
    """Whether the app runs on a hosting service (Render sets RENDER, Railway sets RAILWAY_*), as opposed to a developer's computer.
    The testing-only switches and the "log" email provider are refused there."""
    env = os.environ if environ is None else environ
    return bool(env.get("RENDER")) or any(k.startswith("RAILWAY_") for k in env)


def host_url(environ: Mapping[str, str] | None = None) -> str:
    """The address the host gives the service (RENDER_EXTERNAL_URL, or https:// plus RAILWAY_PUBLIC_DOMAIN), or "" off a host."""
    env = os.environ if environ is None else environ
    if env.get("RENDER_EXTERNAL_URL", "").strip():
        return env["RENDER_EXTERNAL_URL"].strip()
    domain = env.get("RAILWAY_PUBLIC_DOMAIN", "").strip()
    return f"https://{domain}" if domain else ""


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    # Postgres (Neon) connection string. Local dev falls back to SQLite.
    database_url: str = "sqlite:///./talkwise.db"
    cors_origins: str = "http://localhost:5173,http://localhost:5174"
    # Optional: without a key, session analysis falls back to simple heuristics.
    openrouter_api_key: str | None = None
    # Google AI Studio key: used only to translate the news (services/news.py), straight to Gemini, not through OpenRouter.
    gemini_api_key: str | None = None
    # Off: the big papers (BBC, The Guardian, NPR) give only a headline and summary. On: opening one reads the whole article from its page.
    news_fulltext: bool = False
    # The AI models, as OpenRouter ids. ANALYSIS_MODEL: the feedback after a chat, the pronunciation coach (so it must take audio), CEFR levels and
    # topics. TEXT_MODEL: the assistant, the legacy teacher, the learning path, the Vietnamese meanings and the example sentences.
    analysis_model: str = "google/gemini-3.1-flash-lite"
    text_model: str = "anthropic/claude-haiku-5.5"
    # translating news (with GEMINI_API_KEY, Gemini model names): the models to try, best first (comma separated). Each is used while it
    # answers; one that fails (busy, out of quota, too slow) is left alone for ten minutes and the next is used. "" means analysis_model only.
    # NEWS_MODELS is for the articles translated ahead of time, NEWS_FAST_MODELS for one a reader has just opened and is waiting for:
    # measured on four paragraphs, 3.1 Flash-Lite took about 6 s, 3.5 Flash 11 s and 3.5 Flash-Lite 27 s, so the Lite of 3.1 is the one to wait for.
    news_models: str = "gemini-3.8-flash,gemini-3.6-flash,gemini-3.5-flash,gemini-3.1-flash-lite"
    news_fast_models: str = "gemini-3.1-flash-lite"

    # Word pictures. "auto" uses Cloudflare R2 when all four R2 values below are set and has no pictures otherwise;
    # "memory" keeps them in the API process (for trying it locally, lost on restart); "off" turns them off.
    image_storage: str = "auto"
    r2_account_id: str | None = None
    r2_access_key_id: str | None = None
    r2_secret_access_key: str | None = None
    r2_bucket: str | None = None
    # Optional: the public address of the bucket (an r2.dev or custom domain). Pictures are then plain cacheable links;
    # without it each picture gets a signed link that expires after a few hours.
    r2_public_url: str | None = None
    # Signing in with Google (services/auth.py). The client id is the public id of an OAuth client made in the Google Cloud
    # console (not a secret). Without it the sign-in screen offers only the guest and demo options.
    google_client_id: str | None = None
    # The keys page (/env, admins only) keeps keys in the database, encrypted with this Fernet key (python -c "from cryptography.fernet import Fernet;
    # print(Fernet.generate_key().decode())"). Without it the page is read-only. Never editable from the page, and losing it loses the stored keys.
    secrets_master_key: str | None = None
    # A Render deploy hook (service -> Settings -> Deploy Hook): saving keys calls it so the service redeploys. It can only start a deploy.
    render_deploy_hook_url: str | None = None
    # Who may open the admin pages: Google-verified email addresses, comma separated (ADMIN_EMAILS). Nobody when empty. An account made with
    # an email and password never counts, since that email is not verified.
    admin_emails: str = ""
    google_fake_tokens: bool = False  # testing only: accept "fake:{json}" as a Google credential (refused on Render and Railway)
    # Sending email (services/mailer.py): a link to confirm an address, and one to reset a password. Render's free plan blocks the usual mail ports,
    # so the default way is an HTTP service: Brevo (free, 300 a day, only needs a verified sender address) or Resend (needs a verified domain). EMAIL_PROVIDER
    # picks one (brevo, resend, smtp, log); empty picks the first whose key is set. EMAIL_FROM is the sender address (verified at the service).
    email_provider: str = ""
    email_from: str = ""
    email_from_name: str = "Parlavo"
    brevo_api_key: str | None = None
    resend_api_key: str | None = None
    smtp_host: str = ""
    smtp_port: int = 587
    smtp_user: str = ""
    smtp_password: str | None = None
    # The public address of the site, for the links in those emails (never taken from the request, which a visitor could forge). On Render and
    # Railway it defaults to the service's own address; set it to your own domain once the site has one.
    public_url: str = ""
    email_signup: bool = True  # accounts with an email and password (off: the old demo login form shows when Google is not set up)
    session_days: int = 30  # how long a sign-in lasts
    # Where the app's day begins and ends (services/clock.py): streaks, the daily goal, XP caps, the leaderboard's week. An IANA name. Also on /env.
    app_timezone: str = "Asia/Ho_Chi_Minh"
    cookie_secure: str = "auto"  # the session cookie's Secure flag: auto (when the request came over https), true or false
    # How many proxies in front of the app each add the address they received to X-Forwarded-For. The sign-in limits count attempts per address:
    # with 0 the first address is used, which a caller can write himself, so a new fake one per request escapes the limit. With 1 (one proxy,
    # like Railway) the last address is used, with 2 the one before it, and so on: the proxies write those, not the caller. Set it only after
    # checking what your host sends, since a number that is too small makes everybody share one address. Render (behind Cloudflare) needs 3:
    # the caller, Cloudflare and Render's own balancer each add one (checked on parlavo.onrender.com, December 2026). If many people are
    # suddenly refused at sign-in together, check this first. It can be changed on the keys page (/env) without a redeploy.
    forwarded_hops: int = 0
    # Finding a picture for a word on the web (services/image_search.py). "auto": every search that is set up (Google, Pexels,
    # Pixabay) and Openverse last. "off" turns it off. It also needs the picture storage above.
    image_search: str = "auto"
    google_cse_api_key: str | None = None
    google_cse_id: str | None = None
    pixabay_api_key: str | None = None  # free stock photos with a wide set of tags (pixabay.com/api/docs); used by "auto" when set
    pexels_api_key: str | None = None  # free stock photos (pexels.com/api); used by "auto" when set
    # A hosted voice (cartesia.ai) that reads the assistant's answers aloud, so the browser can cancel its echo. Needs both; without them
    # the browser's own voice is used (services/speech.py).
    cartesia_api_key: str | None = None
    cartesia_voice_id: str | None = None
    cartesia_model: str = "sonic-3.6"
    # The four voices a learner can pick to hear words (services/speech.py): a woman or a man, American or British. A slot without its own
    # voice uses CARTESIA_VOICE_ID.
    # Chosen from Cartesia's public English voices: native speakers of that accent, clear and crisp (fit for single words). They are
    # public ids, not secrets; set the variable to use another voice.
    cartesia_voice_female_us: str | None = "25d7abcb-4d6d-4aca-adce-8a1c85620c8b"  # Jessica, Clear Communicator
    cartesia_voice_female_uk: str | None = "dc30854e-e398-4579-9dc8-16f6cb2c19b9"  # Victoria, Refined Coordinator
    cartesia_voice_male_us: str | None = "47c38ca4-5f35-497b-b1a3-415245fb35e1"  # Daniel, Modern Assistant
    cartesia_voice_male_uk: str | None = "df89f42f-f285-4613-adbf-14eedcec4c9e"  # Harrison, Diligent Detailer
    # The teachers' voice: the voice-cloning service of Multilingual-TTS on Modal (POST /clone), the same settings as VoiceAgent-Engine's
    # (there VA_TTS_*). TTS_URL is the base URL of the endpoint; TTS_MODAL_KEY / TTS_MODAL_SECRET its workspace's proxy token (set both
    # or neither), TTS_API_KEY the server's own key if it checks one (X-API-Key). Every request carries a reference clip of the voice:
    # a teacher's own clip, uploaded on the admin page (Teacher voices: stored in R2, recorded on the teacher), else TTS_REF_AUDIO with TTS_REF_TEXT.
    tts_url: str = ""
    tts_modal_key: str | None = None
    tts_modal_secret: str | None = None
    tts_api_key: str | None = None
    tts_ref_audio: str | None = None
    tts_ref_text: str | None = None
    model_connect_timeout_s: float = 5.0
    model_request_timeout_s: float = 15.0
    # The voice bot (VoiceAgent-Engine) speaks a practice chat in the teacher's own voice: it fetches the clip from
    # GET /api/teachers/{id}/clip with this key (X-API-Key), the same value as its VA_VOICE_API_KEY. Empty = that route is off and
    # the bot uses its default voice. The clip goes from here to the bot only, never through a browser.
    voice_bot_api_key: str | None = None
    openverse_client_id: str | None = None  # optional: a registered Openverse application, for a higher search allowance
    openverse_client_secret: str | None = None
    image_search_fake_urls: str = ""  # with IMAGE_SEARCH=fake: comma separated picture links to offer (testing only)
    image_fetch_allow_private: bool = False  # testing only: lets the server download from addresses on its own network
    # Which open picture sets give the shared words a picture (see scripts/import_images.py for the licences). Empty = none.
    word_image_sets: str = ""
    # The AI teacher service (English Tutor, services/english_tutor.py). TEACHER_ENGINE=english_tutor opens new practice chats there: the browser then streams
    # the teacher's replies straight from it, with a short-lived token signed here. legacy (the default) keeps the Gemini teacher in
    # services/chatbot.py. english_tutor also needs the three values below; without them it behaves as legacy.
    teacher_engine: str = "legacy"
    english_tutor_url: str = ""  # e.g. https://english-tutor-dev.up.railway.app
    english_tutor_api_key: str | None = None  # English Tutor's ENGLISH_TUTOR_BACKEND_API_KEY
    english_tutor_token_secret: str | None = None  # English Tutor's ENGLISH_TUTOR_TOKEN_SECRET: signs the learner tokens
    english_tutor_default_persona: str = "lan"  # the teacher of a learner who has not chosen one
    # Paying with PayOS (payos.vn, services/payos.py): the three values of a payment channel (my.payos.vn -> the channel -> API keys). Without all three
    # the billing page shows the prices but cannot start a payment. The webhook to register at PayOS is {PUBLIC_URL}/api/billing/webhook.
    payos_client_id: str | None = None
    payos_api_key: str | None = None
    payos_checksum_key: str | None = None  # signs what we send and checks what PayOS sends back: a payment is believed only if this matches

    @property
    def english_tutor_on(self) -> bool:
        return self.teacher_engine == "english_tutor" and bool(self.english_tutor_url and self.english_tutor_api_key and self.english_tutor_token_secret)

    @property
    def origins(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def sqlalchemy_url(self) -> str:
        url = self.database_url
        # Neon hands out postgres:// or postgresql://; SQLAlchemy needs the psycopg3 driver name.
        for prefix in ("postgres://", "postgresql://"):
            if url.startswith(prefix):
                return "postgresql+psycopg://" + url[len(prefix):]
        return url


@lru_cache
def get_settings() -> Settings:
    return Settings()
