import { type ActionFunctionArgs } from "react-router";
import { useActionData, useNavigate, useNavigation, Form } from "react-router";
import { parseFormData, MaxFileSizeExceededError } from "@mjackson/form-data-parser";
import { Resend } from "resend";
import { useEffect, useRef, useState } from "react";

// ── Marketing site ───────────────────────────────────────────
const SHOP_URL   = "https://shop.solexnation.com/STLTH";
const SHOP_LABEL = "shop.solexnation.com/STLTH";

// ── Email config — swap these via .env ───────────────────────
const EMAIL_FROM = process.env.EMAIL_FROM!;
const EMAIL_TO   = process.env.EMAIL_TO!;

// ── Helpers ──────────────────────────────────────────────────
function esc(value: unknown) {
    return String(value ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

// ── Server action ────────────────────────────────────────────
export async function action({ request }: ActionFunctionArgs) {

    const ONE_MB = 1024 * 1024;
    const MAX_FILE_SIZE = 20 * ONE_MB;
    const fileBuffers: Record<string, { buffer: Buffer; filename: string; contentType: string }> = {};

    let formData: FormData;

    try {
        // parseFormData's signature is (request, options, uploadHandler) — passing the
        // handler second makes it the handler and silently discards the options object.
        formData = await parseFormData(
            request,
            { maxFileSize: MAX_FILE_SIZE },
            async (fileUpload) => {
                if (!fileUpload.name) return undefined;
                const bytes = new Uint8Array(await fileUpload.arrayBuffer());
                if (bytes.byteLength === 0) return undefined;
                fileBuffers[fileUpload.fieldName] = {
                    buffer: Buffer.from(bytes),
                    filename: fileUpload.name,
                    contentType: fileUpload.type || "application/octet-stream",
                };
                return undefined;
            }
        );
    } catch (err) {
        if (err instanceof MaxFileSizeExceededError) {
            return { ok: false, error: "One of your files exceeds the 20MB limit. Please compress it and try again." };
        }
        return { ok: false, error: "Could not read your submission. Please try again." };
    }

    // Text fields
    const fullName = formData.get("full_name")      as string;
    const dob      = formData.get("date_of_birth")  as string;
    const email    = formData.get("email_address")  as string;
    const height   = formData.get("height")         as string;
    const weight   = formData.get("weight")         as string;

    // Build attachments from collected buffers.
    // Resend JSON-stringifies the request body and passes `content` straight through,
    // so a raw Buffer serialises to {"type":"Buffer","data":[...]} and the API drops the
    // attachment. It has to be base64.
    const attachments: { filename: string; content: string; contentType: string }[] = [];
    const receiptFiles: { filename: string; size: number }[] = [];

    for (const field of ["headshot_photo", "voice_memo"] as const) {
        const upload = fileBuffers[field];
        if (!upload) continue;
        attachments.push({
            filename: upload.filename,
            content: upload.buffer.toString("base64"),
            contentType: upload.contentType,
        });
        receiptFiles.push({ filename: upload.filename, size: upload.buffer.length });
    }

    try {
        const resend = new Resend(process.env.RESEND_API_KEY);
        const { data, error } =  await resend.emails.send({
            from: EMAIL_FROM,
            to:   EMAIL_TO,
            subject: `New STLTH Booking — ${fullName}`,
            html: `
        <div style="font-family:sans-serif;max-width:600px;margin:0 auto;color:#1a1a1a">
          <div style="background:#0B1220;padding:32px;text-align:center">
            <p style="color:#4DD9C0;letter-spacing:0.3em;font-size:11px;text-transform:uppercase;margin:0 0 8px">STLTH</p>
            <h1 style="color:#F0EDE6;font-weight:300;margin:0;font-size:28px">New Booking Received</h1>
          </div>
          <div style="padding:32px;background:#f9f9f9;border:1px solid #e5e5e5">
            <table style="width:100%;border-collapse:collapse">
              <tr><td style="padding:10px 0;border-bottom:1px solid #eee;color:#666;width:140px">Full Name</td>
                  <td style="padding:10px 0;border-bottom:1px solid #eee;font-weight:500">${esc(fullName)}</td></tr>
              <tr><td style="padding:10px 0;border-bottom:1px solid #eee;color:#666">Date of Birth</td>
                  <td style="padding:10px 0;border-bottom:1px solid #eee">${esc(dob)}</td></tr>
              <tr><td style="padding:10px 0;border-bottom:1px solid #eee;color:#666">Email</td>
                  <td style="padding:10px 0;border-bottom:1px solid #eee">${esc(email)}</td></tr>
              <tr><td style="padding:10px 0;border-bottom:1px solid #eee;color:#666">Height</td>
                  <td style="padding:10px 0;border-bottom:1px solid #eee">${esc(height)}</td></tr>
              <tr><td style="padding:10px 0;color:#666">Weight</td>
                  <td style="padding:10px 0">${esc(weight)}</td></tr>
            </table>
            <p style="margin:24px 0 0;font-size:13px;color:#888">
              ${attachments.length} file(s) attached: ${attachments.map((a) => esc(a.filename)).join(", ") || "none"}
            </p>
          </div>
          <div style="padding:20px 32px;text-align:center;font-size:12px;color:#aaa">
            Scan Technology Leading to Health · Robert Tapping
          </div>
        </div>
      `,
            attachments,
        });

        if (error) {
            console.error("Resend error:", error);
            return { ok: false, error: "We couldn't send your details. Please try again, or contact Robert directly at tappo@mail.com or call 0416 273 699." };
        }

        console.log("Resend accepted:", data?.id);

        return {
            ok: true as const,
            submission: {
                name: fullName ?? "",
                email: email ?? "",
                files: receiptFiles,
            },
        };
    } catch (err) {
        console.error("Resend error:", err);
        return { ok: false, error: "Your details were received but we couldn't send the confirmation email. Please contact Robert directly at tappo@mail.com or call 0416 273 699." };
    }
}

/* ════════════════════════════════════════════════════════════
   Shared bits
   ════════════════════════════════════════════════════════════ */

type IconProps = { size?: number };

const Icon = {
    check: ({ size = 16 }: IconProps) => (
        <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5" /></svg>
    ),
    arrow: ({ size = 15 }: IconProps) => (
        <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6" /></svg>
    ),
    shield: ({ size = 15 }: IconProps) => (
        <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 3l7.5 3v5.5c0 4.4-3.1 8.4-7.5 9.5-4.4-1.1-7.5-5.1-7.5-9.5V6z" /></svg>
    ),
    wave: ({ size = 15 }: IconProps) => (
        <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" aria-hidden="true"><path d="M3 12h2l2-5 3 10 3-13 3 16 2.5-8H21" /></svg>
    ),
    clock: ({ size = 15 }: IconProps) => (
        <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9" /><path d="M12 7v5.2l3.2 1.9" /></svg>
    ),
    image: ({ size = 26 }: IconProps) => (
        <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="8.5" cy="9.5" r="1.6" /><path d="M21 16l-5-5-5 5-2-2-6 6" /></svg>
    ),
    mic: ({ size = 26 }: IconProps) => (
        <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="2.5" width="6" height="11" rx="3" /><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0" /><path d="M12 18v3.5M8.5 21.5h7" /></svg>
    ),
    camera: ({ size = 26 }: IconProps) => (
        <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 8h3l1.5-2h7L17 8h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" /><circle cx="12" cy="13" r="3.4" /></svg>
    ),
    spinner: ({ size = 15 }: IconProps) => (
        <svg className="spinner" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true"><path d="M12 3a9 9 0 1 0 9 9" /></svg>
    ),
};

function reveal(root: ParentNode = document) {
    root.querySelectorAll("[data-reveal]").forEach((el) => el.classList.add("is-visible"));
}

/**
 * Fades elements in as they scroll into view, and owns in-page anchor scrolling.
 *
 * Anchor jumps are handled here rather than by the browser: <ScrollRestoration />
 * also reacts to them, and the two together would land you mid-section — on content
 * this observer had not revealed yet, i.e. on a blank screen. Jumping to a section
 * therefore reveals everything inside it up front.
 */
function useReveal(key?: unknown) {
    useEffect(() => {
        const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        if (reduced) reveal();

        const observer = reduced
            ? null
            : new IntersectionObserver(
                  (entries) => {
                      for (const entry of entries) {
                          if (!entry.isIntersecting) continue;
                          entry.target.classList.add("is-visible");
                          observer?.unobserve(entry.target);
                      }
                  },
                  // threshold 0 so sections taller than the viewport still qualify
                  { rootMargin: "0px 0px -8% 0px", threshold: 0 }
              );
        function track() {
            document.querySelectorAll("[data-reveal]").forEach((el) => {
                if (el.classList.contains("is-visible")) return;
                if (observer) observer.observe(el);
                else el.classList.add("is-visible");
            });
        }
        track();

        // The form and the confirmation replace each other, so nodes appear after
        // mount; without this they would stay at opacity 0 — a blank section.
        const mutations = new MutationObserver(track);
        mutations.observe(document.body, { childList: true, subtree: true });

        function goTo(hash: string, smooth: boolean) {
            const target = hash.length > 1 ? document.getElementById(hash.slice(1)) : null;
            if (!target) return false;
            reveal(target);
            target.scrollIntoView({ behavior: smooth && !reduced ? "smooth" : "auto", block: "start" });
            return true;
        }

        function onClick(event: MouseEvent) {
            if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey) return;
            const link = (event.target as HTMLElement).closest?.("a");
            const hash = link?.getAttribute("href");
            if (!link || !hash?.startsWith("#")) return;
            if (hash === "#top") {
                event.preventDefault();
                window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
                history.replaceState(null, "", window.location.pathname);
                return;
            }
            if (goTo(hash, true)) {
                event.preventDefault();
                // Keep the address bar in step without handing scrolling back to the router.
                history.replaceState(null, "", hash);
            }
        }

        document.addEventListener("click", onClick);
        // A page opened directly on /#intake needs the same treatment.
        if (window.location.hash) requestAnimationFrame(() => goTo(window.location.hash, false));

        return () => {
            document.removeEventListener("click", onClick);
            mutations.disconnect();
            observer?.disconnect();
        };
    }, [key]);
}

const SECTIONS = [
    { id: "process", label: "The Process" },
    { id: "intake", label: "Intake" },
    { id: "pricing", label: "Pricing" },
    { id: "shop", label: "Shop" },
];

function Header() {
    const [stuck, setStuck] = useState(false);
    const [active, setActive] = useState("");
    const progressRef = useRef<HTMLDivElement>(null);

    useEffect(() => {
        let frame = 0;
        function onScroll() {
            if (frame) return;
            frame = requestAnimationFrame(() => {
                frame = 0;
                const max = document.documentElement.scrollHeight - window.innerHeight;
                const ratio = max > 0 ? window.scrollY / max : 0;
                progressRef.current?.style.setProperty("--p", String(ratio));
                setStuck(window.scrollY > 40);
            });
        }
        onScroll();
        window.addEventListener("scroll", onScroll, { passive: true });
        return () => {
            window.removeEventListener("scroll", onScroll);
            if (frame) cancelAnimationFrame(frame);
        };
    }, []);

    useEffect(() => {
        const observer = new IntersectionObserver(
            (entries) => {
                const visible = entries.filter((e) => e.isIntersecting).sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
                if (visible) setActive(visible.target.id);
            },
            { rootMargin: "-45% 0px -45% 0px" }
        );
        SECTIONS.forEach(({ id }) => {
            const el = document.getElementById(id);
            if (el) observer.observe(el);
        });
        return () => observer.disconnect();
    }, []);

    return (
        <>
            <div className="progress" ref={progressRef} aria-hidden="true" />
            <header className="header" data-stuck={stuck}>
                <div className="shell header__bar">
                    <a className="wordmark" href="#top" aria-label="STLTH — back to top">STLTH</a>
                    <nav className="nav" aria-label="Sections">
                        {SECTIONS.map((section) => (
                            <a key={section.id} className="nav__link" href={`#${section.id}`} aria-current={active === section.id ? "true" : undefined}>
                                {section.label}
                            </a>
                        ))}
                    </nav>
                    <a className="btn btn--primary btn--sm" href="#intake">Book your scan</a>
                </div>
            </header>
        </>
    );
}

function FrequencyRings() {
    return (
        <div className="hero__rings" aria-hidden="true">
            <svg viewBox="0 0 600 600" xmlns="http://www.w3.org/2000/svg">
                <circle className="ring ring--3" cx="300" cy="300" r="280" fill="none" stroke="#4DD9C0" strokeWidth="1" />
                <circle className="ring ring--2" cx="300" cy="300" r="230" fill="none" stroke="#4DD9C0" strokeWidth="1.5" />
                <circle className="ring ring--1" cx="300" cy="300" r="175" fill="none" stroke="#4DD9C0" strokeWidth="2" />
                <path className="ring ring--1" d="M 125 300 Q 150 270 175 300 Q 200 330 225 300 Q 250 270 275 300 Q 300 330 325 300 Q 350 270 375 300 Q 400 330 425 300 Q 450 270 475 300"
                      fill="none" stroke="#4DD9C0" strokeWidth="1.5" opacity="0.4" />
            </svg>
        </div>
    );
}

/* ════════════════════════════════════════════════════════════
   Text field — floating label, live validity, blur-time errors
   ════════════════════════════════════════════════════════════ */

type TextFieldProps = {
    name: string;
    label: string;
    type?: string;
    autoComplete?: string;
    inputMode?: "text" | "numeric" | "decimal" | "email";
    help?: string;
    value: string;
    onValueChange: (value: string) => void;
};

function validate(name: string, value: string) {
    const trimmed = value.trim();
    if (!trimmed) return "This field is required.";
    if (name === "email_address" && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(trimmed)) return "Please enter a valid email address.";
    if (name === "full_name" && trimmed.length < 2) return "Please enter your full name.";
    return null;
}

function TextField({ name, label, type = "text", autoComplete, inputMode, help, value, onValueChange }: TextFieldProps) {
    const [touched, setTouched] = useState(false);
    const error = touched ? validate(name, value) : null;
    const valid = !validate(name, value);
    const errorId = `${name}-error`;
    const helpId = `${name}-help`;

    return (
        <div>
            <div className={`field${valid ? " field--valid" : ""}${error ? " field--invalid" : ""}${type === "date" ? " field--filled" : ""}`}>
                <input
                    id={name}
                    className="field__input"
                    type={type}
                    name={name}
                    value={value}
                    placeholder=" "
                    required
                    autoComplete={autoComplete}
                    inputMode={inputMode}
                    aria-invalid={error ? true : undefined}
                    aria-describedby={error ? errorId : help ? helpId : undefined}
                    onChange={(event) => onValueChange(event.target.value)}
                    onBlur={() => setTouched(true)}
                />
                <label className="field__label" htmlFor={name}>{label}</label>
                <span className="field__tick" aria-hidden="true"><Icon.check size={17} /></span>
            </div>
            {error ? (
                <span className="field__error" id={errorId} role="alert">{error}</span>
            ) : help ? (
                <span className="upload__hint" id={helpId} style={{ display: "block", marginTop: 6 }}>{help}</span>
            ) : null}
        </div>
    );
}

/* ════════════════════════════════════════════════════════════
   Upload field — drag & drop, preview, replace, remove
   ════════════════════════════════════════════════════════════ */

const MAX_UPLOAD_MB = 20;

const EXTENSION_FALLBACK: Record<"image" | "audio", string[]> = {
    image: ["jpg", "jpeg", "png", "webp", "heic", "heif", "gif"],
    audio: ["mp3", "m4a", "mp4", "wav", "aac", "ogg", "oga", "caf", "amr", "webm"],
};

function formatBytes(bytes: number) {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}


/** Safari records mp4; Chrome/Firefox webm. Pick whatever this browser supports. */
function pickRecordingType() {
    const candidates = [
        { mime: "audio/mp4", ext: "m4a" },
        { mime: "audio/webm;codecs=opus", ext: "webm" },
        { mime: "audio/webm", ext: "webm" },
        { mime: "audio/ogg;codecs=opus", ext: "ogg" },
    ];
    if (typeof MediaRecorder === "undefined") return null;
    return candidates.find((candidate) => MediaRecorder.isTypeSupported(candidate.mime)) ?? null;
}

function canRecord() {
    return (
        typeof window !== "undefined" &&
        typeof MediaRecorder !== "undefined" &&
        !!navigator.mediaDevices?.getUserMedia &&
        window.isSecureContext
    );
}

const MAX_RECORDING_SECONDS = 60;


/* ════════════════════════════════════════════════════════════
   Capture helpers — phone camera, desktop webcam, microphone
   ════════════════════════════════════════════════════════════ */

/** A phone can open its camera straight from a file input, no permissions dance
 *  and no secure context needed. Desktops ignore `capture`, so they get the
 *  webcam path instead. */
function prefersNativeCamera() {
    if (typeof window === "undefined") return false;
    // Touch devices only. Browsers that ignore `capture` still open a picker that
    // offers the camera, so this stays the better path on a phone either way —
    // and unlike getUserMedia it needs no https and no permission prompt.
    return window.matchMedia("(pointer: coarse)").matches;
}

function canUseMediaDevices() {
    return (
        typeof window !== "undefined" &&
        !!navigator.mediaDevices?.getUserMedia &&
        window.isSecureContext
    );
}

function mediaErrorMessage(error: unknown, device: "camera" | "microphone") {
    const name = error instanceof Error ? error.name : "";
    if (name === "NotAllowedError")
        return `Access to your ${device} was blocked. Allow it in your browser's address bar, then try again.`;
    if (name === "NotFoundError" || name === "OverconstrainedError")
        return `No ${device} was found on this device. You can upload a file instead.`;
    if (!window.isSecureContext)
        return `Using your ${device} needs a secure (https) connection. On this address you can still upload a file.`;
    return `We couldn't reach your ${device}. You can upload a file instead.`;
}

/** Live webcam preview with a shutter — used on desktops. */
function CameraDialog({
    facingMode,
    onCapture,
    onClose,
}: {
    facingMode: "user" | "environment";
    onCapture: (file: File) => void;
    onClose: () => void;
}) {
    const videoRef = useRef<HTMLVideoElement>(null);
    const streamRef = useRef<MediaStream | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [ready, setReady] = useState(false);

    useEffect(() => {
        let cancelled = false;

        (async () => {
            try {
                const stream = await navigator.mediaDevices.getUserMedia({
                    video: { facingMode, width: { ideal: 1280 }, height: { ideal: 960 } },
                    audio: false,
                });
                if (cancelled) {
                    stream.getTracks().forEach((track) => track.stop());
                    return;
                }
                streamRef.current = stream;
                if (videoRef.current) {
                    videoRef.current.srcObject = stream;
                    await videoRef.current.play().catch(() => undefined);
                }
                setReady(true);
            } catch (err) {
                if (!cancelled) setError(mediaErrorMessage(err, "camera"));
            }
        })();

        return () => {
            cancelled = true;
            streamRef.current?.getTracks().forEach((track) => track.stop());
            streamRef.current = null;
        };
    }, [facingMode]);

    // Escape closes, and focus stays inside while it is open.
    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.key === "Escape") onClose();
        };
        document.addEventListener("keydown", onKey);
        const previous = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        return () => {
            document.removeEventListener("keydown", onKey);
            document.body.style.overflow = previous;
        };
    }, [onClose]);

    function shoot() {
        const video = videoRef.current;
        if (!video || !video.videoWidth) return;
        const canvas = document.createElement("canvas");
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        canvas.getContext("2d")?.drawImage(video, 0, 0);
        canvas.toBlob(
            (blob) => {
                if (!blob) return;
                onCapture(new File([blob], `photo-${Date.now()}.jpg`, { type: "image/jpeg" }));
            },
            "image/jpeg",
            0.92,
        );
    }

    return (
        <div className="shot" role="dialog" aria-modal="true" aria-label="Take a photo">
            <div className="shot__panel">
                <div className="shot__stage">
                    {error ? (
                        <p className="shot__error" role="alert">{error}</p>
                    ) : (
                        <video
                            ref={videoRef}
                            playsInline
                            muted
                            className="shot__video"
                            style={facingMode === "user" ? { transform: "scaleX(-1)" } : undefined}
                        />
                    )}
                </div>
                <div className="shot__actions">
                    <button type="button" className="btn btn--ghost btn--sm" onClick={onClose}>Cancel</button>
                    {!error && (
                        <button type="button" className="btn btn--primary" onClick={shoot} disabled={!ready}>
                            <Icon.camera size={16} /> Take photo
                        </button>
                    )}
                </div>
            </div>
        </div>
    );
}

function FileField({
    name, label, hint, footnote, kind, accept, cta, formats, onPicked, missing,
}: {
    name: string;
    label: string;
    hint: string;
    footnote?: string;
    kind: "image" | "audio";
    accept: string;
    cta: string;
    formats: string;
    onPicked: (hasFile: boolean) => void;
    missing?: boolean;
}) {
    const inputRef = useRef<HTMLInputElement>(null);
    const [file, setFile] = useState<File | null>(null);
    const [previewUrl, setPreviewUrl] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const [dragging, setDragging] = useState(false);
    const [recording, setRecording] = useState(false);
    const [seconds, setSeconds] = useState(0);
    const [recordable, setRecordable] = useState(false);
    const [nativeCamera, setNativeCamera] = useState(false);
    const [webcam, setWebcam] = useState(false);
    const [cameraOpen, setCameraOpen] = useState(false);
    const recorderRef = useRef<MediaRecorder | null>(null);
    const captureInputRef = useRef<HTMLInputElement>(null);

    // Decided after mount: these depend on the device and a secure context.
    useEffect(() => {
        if (kind === "audio") setRecordable(canRecord());
        if (kind === "image") {
            setNativeCamera(prefersNativeCamera());
            setWebcam(canUseMediaDevices());
        }
    }, [kind]);

    useEffect(() => {
        if (!recording) return;
        const id = window.setInterval(() => setSeconds((value) => value + 1), 1000);
        return () => window.clearInterval(id);
    }, [recording]);

    useEffect(() => {
        if (recording && seconds >= MAX_RECORDING_SECONDS) stopRecording();
    }, [recording, seconds]);

    /** Hands a File to the real <input> so the form submits it like any other pick. */
    function adopt(picked: File) {
        try {
            const transfer = new DataTransfer();
            transfer.items.add(picked);
            if (inputRef.current) inputRef.current.files = transfer.files;
        } catch {
            setError("This browser can't attach the recording automatically — please upload the file instead.");
            return;
        }
        commit(picked);
    }

    async function startRecording() {
        const type = pickRecordingType();
        if (!type) {
            setError("Recording isn't supported in this browser — please upload a file instead.");
            return;
        }
        try {
            const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
            const recorder = new MediaRecorder(stream, { mimeType: type.mime });
            const chunks: BlobPart[] = [];
            recorder.ondataavailable = (event) => { if (event.data.size) chunks.push(event.data); };
            recorder.onstop = () => {
                stream.getTracks().forEach((track) => track.stop());
                const blob = new Blob(chunks, { type: type.mime });
                adopt(new File([blob], `voice-memo.${type.ext}`, { type: type.mime }));
            };
            recorderRef.current = recorder;
            setError(null);
            setSeconds(0);
            setRecording(true);
            recorder.start();
        } catch {
            setError("We couldn't reach your microphone. Allow microphone access, or upload a recording instead.");
        }
    }

    function stopRecording() {
        recorderRef.current?.stop();
        recorderRef.current = null;
        setRecording(false);
    }

    // Release the previous object URL whenever it is swapped out or the form unmounts.
    useEffect(() => {
        if (!previewUrl) return;
        return () => URL.revokeObjectURL(previewUrl);
    }, [previewUrl]);

    function reset(message: string | null) {
        if (inputRef.current) inputRef.current.value = "";
        setFile(null);
        setPreviewUrl(null);
        setError(message);
        onPicked(false);
    }

    function isRightKind(picked: File) {
        if (picked.type.startsWith(`${kind}/`)) return true;
        // Phone recordings and some browsers report an empty or unexpected MIME type.
        const extension = picked.name.split(".").pop()?.toLowerCase() ?? "";
        return EXTENSION_FALLBACK[kind].includes(extension);
    }

    function commit(picked: File | undefined) {
        if (!picked) return;
        if (!isRightKind(picked)) {
            reset(kind === "image" ? "That file isn't an image — please choose a photo." : "That file isn't audio — please choose a voice recording.");
            return;
        }
        if (picked.size > MAX_UPLOAD_MB * 1024 * 1024) {
            reset(`${picked.name} is ${formatBytes(picked.size)}. The limit is ${MAX_UPLOAD_MB} MB — please compress it and try again.`);
            return;
        }
        setError(null);
        setFile(picked);
        setPreviewUrl(URL.createObjectURL(picked));
        onPicked(true);
    }

    function onDrop(event: React.DragEvent<HTMLDivElement>) {
        event.preventDefault();
        setDragging(false);
        const dropped = event.dataTransfer.files?.[0];
        if (!dropped) return;
        // Mirror the dropped file onto the real input so the form still submits it.
        if (inputRef.current) {
            const transfer = new DataTransfer();
            transfer.items.add(dropped);
            inputRef.current.files = transfer.files;
        }
        commit(dropped);
    }

    const hintId = `${name}-hint`;
    const Glyph = kind === "image" ? Icon.image : Icon.mic;

    return (
        <div className="upload">
            <span className="upload__label">{label}</span>
            <p className="upload__hint" id={hintId}>{hint}</p>

            <input
                ref={inputRef}
                type="file"
                name={name}
                accept={accept}
                aria-label={label}
                aria-describedby={hintId}
                style={{ position: "absolute", width: 1, height: 1, opacity: 0, pointerEvents: "none" }}
                onChange={(event) => commit(event.target.files?.[0])}
            />

            {kind === "image" && !file && (nativeCamera || webcam) && (
                <>
                    <button
                        type="button"
                        className="btn btn--ghost"
                        onClick={() => (nativeCamera ? captureInputRef.current?.click() : setCameraOpen(true))}
                    >
                        <Icon.camera size={16} /> {nativeCamera ? "Take a photo" : "Use your webcam"}
                    </button>
                    <p className="recorder__or">or upload a file</p>
                </>
            )}

            {/* A phone opens its camera straight from this input — no permission
                prompt and no https required. */}
            {kind === "image" && nativeCamera && (
                <input
                    ref={captureInputRef}
                    type="file"
                    accept="image/*"
                    capture="user"
                    className="sr-only-input"
                    aria-hidden="true"
                    tabIndex={-1}
                    onChange={(event) => {
                        const picked = event.target.files?.[0];
                        if (!picked) return;
                        adopt(picked);
                        event.target.value = "";
                    }}
                />
            )}

            {cameraOpen && (
                <CameraDialog
                    facingMode="user"
                    onClose={() => setCameraOpen(false)}
                    onCapture={(picked) => {
                        setCameraOpen(false);
                        adopt(picked);
                    }}
                />
            )}

            {kind === "audio" && !file && (
                <>
                    {!recordable ? (
                        <button
                            type="button"
                            className="btn btn--ghost"
                            onClick={() =>
                                setError(
                                    window.isSecureContext
                                        ? "Recording isn't supported in this browser — please upload a file instead."
                                        : "Recording needs a secure (https) connection, so it's unavailable on this address. You can still upload a recording below.",
                                )
                            }
                        >
                            <Icon.mic size={16} /> Record here on your phone
                        </button>
                    ) : recording ? (
                        <div className="recorder">
                            <span className="recorder__status">
                                <span className="recorder__dot" />
                                Recording… <span className="recorder__time">
                                    {String(Math.floor(seconds / 60)).padStart(2, "0")}:{String(seconds % 60).padStart(2, "0")}
                                </span>
                            </span>
                            <button type="button" className="btn btn--primary btn--sm" onClick={stopRecording} style={{ marginLeft: "auto" }}>
                                Stop &amp; use
                            </button>
                        </div>
                    ) : (
                        <button type="button" className="btn btn--ghost" onClick={startRecording}>
                            <Icon.mic size={16} /> Record here on your phone
                        </button>
                    )}
                    <p className="recorder__or">or upload a file</p>
                </>
            )}

            {file ? (
                <div className="filecard">
                    <div className="filecard__row">
                        {kind === "image" && previewUrl ? (
                            <img className="filecard__thumb" src={previewUrl} alt={`Preview of ${file.name}`} />
                        ) : (
                            <span className="filecard__thumb"><Glyph size={24} /></span>
                        )}
                        <div style={{ minWidth: 0, flex: 1 }}>
                            <p className="filecard__name">{file.name}</p>
                            <p className="filecard__meta">✓ Ready · {formatBytes(file.size)}</p>
                        </div>
                    </div>

                    {kind === "audio" && previewUrl && <audio controls src={previewUrl} />}

                    <div className="filecard__actions">
                        <button type="button" className="btn btn--ghost btn--sm" onClick={() => inputRef.current?.click()}>Replace</button>
                        <button type="button" className="btn btn--ghost btn--sm" onClick={() => reset(null)}>Remove</button>
                    </div>
                </div>
            ) : (
                <div
                    className={`dropzone${missing ? " dropzone--missing" : ""}`}
                    data-drag={dragging}
                    role="button"
                    tabIndex={0}
                    aria-label={`${cta}. ${formats}, maximum ${MAX_UPLOAD_MB} megabytes`}
                    onClick={() => inputRef.current?.click()}
                    onKeyDown={(event) => {
                        if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            inputRef.current?.click();
                        }
                    }}
                    onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
                    onDragLeave={() => setDragging(false)}
                    onDrop={onDrop}
                >
                    <span className="dropzone__icon"><Glyph /></span>
                    <span className="dropzone__cta">{cta}</span>
                    <span className="dropzone__meta">{formats} · max {MAX_UPLOAD_MB} MB</span>
                </div>
            )}

            {footnote && !file && <p className="upload__foot">{footnote}</p>}

            {(error || missing) && (
                <span className="field__error" role="alert">
                    {error ?? `Please add your ${label.toLowerCase()} before submitting.`}
                </span>
            )}
        </div>
    );
}

/* ════════════════════════════════════════════════════════════
   Confirmation
   ════════════════════════════════════════════════════════════ */

type Submission = {
    name: string;
    email: string;
    files: { filename: string; size: number }[];
};

const NEXT_STEPS = [
    { title: "Intake received", body: "Your details are with Robert now — nothing else is needed from you today.", done: true },
    { title: "Robert reviews your intake", body: "Usually within 24 hours. He'll confirm your scan time by phone or email.", done: false },
    { title: "Your scan & personal frequency", body: "After the session you'll receive your personalised 3-minute daily audio tune.", done: false },
];

function SubmissionReceipt({ submission, onReset }: { submission?: Submission; onReset: () => void }) {
    const firstName = submission?.name?.trim().split(/\s+/)[0] ?? "";
    const files = submission?.files ?? [];

    return (
        <div className="receipt">
            <div className="receipt__banner">
                <svg viewBox="0 0 80 80" width="84" height="84" fill="none" aria-hidden="true" style={{ display: "block", margin: "0 auto 22px" }}>
                    <circle className="check__halo" cx="40" cy="40" r="26" stroke="#4DD9C0" strokeWidth="1" />
                    <circle className="check__halo check__halo--2" cx="40" cy="40" r="26" stroke="#4DD9C0" strokeWidth="1" />
                    <circle cx="40" cy="40" r="26" stroke="#4DD9C0" strokeWidth="1.5" opacity="0.9" />
                    <path className="check__path" d="M29 40.5 L36.5 48 L52 32" stroke="#4DD9C0" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>

                <h2 className="display receipt__title">
                    {firstName ? <>Thank you, <em>{firstName}</em>.</> : <>Details received.</>}
                </h2>
                <p className="lede receipt__lede">
                    Your intake is complete. Robert has everything he needs to prepare your Bio Resonance session.
                </p>
            </div>

            <div className="receipt__block receipt__block--alt">
                <p className="receipt__h" style={{ color: "var(--teal)" }}>What you sent</p>
                <dl style={{ margin: 0 }}>
                    <div className="receipt__row">
                        <dt>Name</dt>
                        <dd>{submission?.name || "—"}</dd>
                    </div>
                    <div className="receipt__row" style={{ borderBottom: files.length ? undefined : "none" }}>
                        <dt>Email</dt>
                        <dd>{submission?.email || "—"}</dd>
                    </div>
                    {files.map((file) => (
                        <div className="receipt__row" key={file.filename}>
                            <dt className="receipt__file">
                                <Icon.check size={15} />
                                <span>{file.filename}</span>
                            </dt>
                            <dd style={{ color: "var(--muted)", fontSize: 12 }}>{formatBytes(file.size)}</dd>
                        </div>
                    ))}
                </dl>

                {files.length === 0 && (
                    <p className="upload__hint" style={{ marginTop: 14 }}>
                        No files came through with this submission. Please email your photo and voice memo to{" "}
                        <a className="textlink" href="mailto:tappo@mail.com">tappo@mail.com</a> so Robert can complete your scan.
                    </p>
                )}
            </div>

            <div className="receipt__block">
                <p className="receipt__h" style={{ color: "var(--muted)" }}>What happens next</p>
                <div className="timeline">
                    {NEXT_STEPS.map((step, index) => (
                        <div className="timeline__item" key={step.title} data-done={step.done}>
                            <span className="timeline__rail">
                                <span className="timeline__dot" />
                                {index < NEXT_STEPS.length - 1 && <span className="timeline__line" />}
                            </span>
                            <div className="timeline__text">
                                <p className="timeline__title">{step.title}</p>
                                <p className="timeline__body">{step.body}</p>
                            </div>
                        </div>
                    ))}
                </div>
            </div>

            <div className="receipt__block split">
                <div>
                    <p style={{ margin: 0, fontSize: 14, color: "var(--cream)", fontWeight: 500 }}>While you wait</p>
                    <p className="upload__hint" style={{ marginTop: 4 }}>Browse the Solex range Robert works with.</p>
                </div>
                <a className="btn btn--ghost btn--sm" href={SHOP_URL} target="_blank" rel="noopener" style={{ borderColor: "var(--teal)", color: "var(--teal)" }}>
                    Visit the shop <Icon.arrow size={13} />
                </a>
            </div>

            <div className="receipt__block receipt__block--alt split">
                <span className="upload__hint">Questions before your scan?</span>
                <span style={{ display: "flex", gap: 18, fontSize: 13 }}>
                    <a className="textlink" href="tel:0416273699">0416 273 699</a>
                    <a className="textlink" href="mailto:tappo@mail.com">tappo@mail.com</a>
                </span>
            </div>

            <div className="receipt__block split">
                <span className="upload__hint">Booking someone else in?</span>
                <button type="button" className="btn btn--ghost btn--sm" onClick={onReset}>
                    Start a new form <Icon.arrow size={13} />
                </button>
            </div>
        </div>
    );
}

/* ════════════════════════════════════════════════════════════
   Intake form
   ════════════════════════════════════════════════════════════ */

const TEXT_FIELDS = [
    { name: "full_name", label: "Full name", type: "text", autoComplete: "name" },
    { name: "date_of_birth", label: "Date of birth", type: "date", autoComplete: "bday" },
    { name: "email_address", label: "Email address", type: "email", autoComplete: "email", inputMode: "email" as const },
    { name: "height", label: "Height", type: "text", help: "However you know it — 170 cm, or 5'7\"." },
    { name: "weight", label: "Weight", type: "text", help: "However you know it — 65 kg, or 143 lb." },
];

const REQUIRED_TOTAL = TEXT_FIELDS.length + 2; // + headshot + voice memo

function IntakeForm({ isSubmitting, serverError }: { isSubmitting: boolean; serverError: string | null }) {
    const [values, setValues] = useState<Record<string, string>>(() =>
        Object.fromEntries(TEXT_FIELDS.map((field) => [field.name, ""]))
    );
    const [files, setFiles] = useState({ headshot_photo: false, voice_memo: false });
    // Only flag a missing upload once they have actually tried to submit.
    const [showMissing, setShowMissing] = useState(false);

    const textFilled = TEXT_FIELDS.filter((field) => !validate(field.name, values[field.name] ?? "")).length;
    const filled = textFilled + Number(files.headshot_photo) + Number(files.voice_memo);
    const remaining = REQUIRED_TOTAL - filled;
    const complete = remaining === 0;

    function onSubmit(event: React.FormEvent<HTMLFormElement>) {
        if (files.headshot_photo && files.voice_memo) return;
        // The real inputs are visually hidden, so the browser cannot validate or focus
        // them itself — block here and point at the first one that is missing.
        event.preventDefault();
        setShowMissing(true);
        const field = files.headshot_photo ? "voice_memo" : "headshot_photo";
        document.querySelector(`[name="${field}"]`)?.closest(".upload")
            ?.scrollIntoView({ behavior: "smooth", block: "center" });
    }

    return (
        <>
            <div className="formbar" aria-hidden="true">
                <span className="formbar__track">
                    <span className="formbar__fill" style={{ ["--p" as string]: filled / REQUIRED_TOTAL }} />
                </span>
                <span className="formbar__count">{filled}/{REQUIRED_TOTAL}</span>
            </div>
            <p className="upload__hint" style={{ marginTop: -22, marginBottom: 26 }} aria-live="polite">
                {complete ? "All set — you're ready to submit." : `${remaining} ${remaining === 1 ? "item" : "items"} left to complete.`}
            </p>

            <Form method="post" encType="multipart/form-data" className="form" onSubmit={onSubmit}>
                {TEXT_FIELDS.map((field) => (
                    <TextField
                        key={field.name}
                        {...field}
                        value={values[field.name] ?? ""}
                        onValueChange={(value) => setValues((previous) => ({ ...previous, [field.name]: value }))}
                    />
                ))}

                <FileField
                    name="headshot_photo"
                    label="Headshot photo"
                    hint="A clear photo of your face against a plain, blank background."
                    kind="image"
                    accept="image/*"
                    cta="Drag a photo here, or click to browse"
                    formats="JPG, PNG or HEIC"
                    onPicked={(has) => setFiles((previous) => ({ ...previous, headshot_photo: has }))}
                    missing={showMissing && !files.headshot_photo}
                />

                <FileField
                    name="voice_memo"
                    label="Voice memo"
                    hint="10–15 seconds. State your name and speak naturally — this captures your unique voice signature."
                    footnote="On an iPhone, tap Record above. To upload a Voice Memos recording instead, open it in Voice Memos, tap Share, then Save to Files — iOS can't reach the app's recordings directly."
                    kind="audio"
                    // explicit extensions as well as audio/*: iOS is stricter about what it will browse
                    accept="audio/*,.m4a,.mp3,.wav,.aac,.caf,.aiff,.amr,.ogg"
                    cta="Drag a recording here, or click to browse"
                    formats="MP3, M4A or WAV"
                    onPicked={(has) => setFiles((previous) => ({ ...previous, voice_memo: has }))}
                    missing={showMissing && !files.voice_memo}
                />

                {serverError && <span className="msg--error" role="alert">{serverError}</span>}

                <button type="submit" className="btn btn--primary btn--block" disabled={isSubmitting} style={{ marginTop: 4 }}>
                    {isSubmitting ? <><Icon.spinner /> Sending…</> : <>Submit my details <Icon.arrow size={14} /></>}
                </button>

                <p className="upload__hint" style={{ textAlign: "center", margin: 0 }}>
                    Your details go straight to Robert — they are never shared with anyone else.
                </p>
            </Form>
        </>
    );
}

/* ════════════════════════════════════════════════════════════
   Page
   ════════════════════════════════════════════════════════════ */

const STEPS = [
    { num: "01", label: "Your voice, captured", body: "Record a 10–15 second voice memo — speak your name and talk naturally. Your voice carries a unique biological signature that the scanner reads as a living map of your body." },
    { num: "02", label: "The scan analyses", body: "Bio Resonance technology identifies what your body is reacting to — known allergies, hidden inflammation, and underlying stressors that may not yet have surfaced as symptoms." },
    { num: "03", label: "Your personal frequency", body: "Receive a personalised 3-minute daily audio tune embedded with targeted frequencies designed to support the exact areas your body flagged as needing assistance." },
];

const INCLUDES = [
    "Full Bio Resonance scan",
    "Personalised 3-minute daily audio tune",
    "A walk-through of what your scan found",
];

export default function STLTHLanding() {
    const actionData = useActionData<typeof action>();
    const navigation = useNavigation();
    const isSubmitting = navigation.state === "submitting";

    const submitted = actionData?.ok === true;
    const submission = actionData?.ok === true ? actionData.submission : undefined;
    const serverError = actionData?.ok === false ? actionData.error : null;

    const intakeRef = useRef<HTMLElement>(null);
    const navigate = useNavigate();
    useReveal(submitted);

    // A fresh navigation drops the action result, so the form re-mounts empty.
    function resetForm() {
        navigate("/", { replace: true });
        requestAnimationFrame(() => intakeRef.current?.scrollIntoView({ block: "start" }));
    }

    // Land the viewer on the confirmation rather than wherever they were scrolled.
    useEffect(() => {
        if (submitted) intakeRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }, [submitted]);

    return (
        <>
            <a className="skip" href="#intake">Skip to the intake form</a>
            <Header />

            <main id="top">
                {/* ── HERO ── */}
                <section className="hero">
                    <FrequencyRings />
                    <div className="hero__inner">
                        <p className="eyebrow" data-reveal>Bio Resonance Scanning</p>
                        <h1 className="display hero__title" data-reveal style={{ ["--delay" as string]: "60ms" }}>
                            Scan Technology<br />
                            <em>Leading to Health</em>
                        </h1>
                        <p className="lede hero__lede" data-reveal style={{ ["--delay" as string]: "140ms" }}>
                            A scan that listens to your body's own frequency — finding what conventional tests miss,
                            and giving you a daily audio remedy tuned to you alone.
                        </p>
                        <div className="hero__actions" data-reveal style={{ ["--delay" as string]: "220ms" }}>
                            <a className="btn btn--primary" href="#intake">Book your scan <Icon.arrow /></a>
                            <a className="btn btn--ghost" href={SHOP_URL} target="_blank" rel="noopener">Visit the shop</a>
                        </div>
                        <div className="chips" data-reveal style={{ ["--delay" as string]: "300ms" }}>
                            <span className="chip"><Icon.shield /> Money-back guarantee</span>
                            <span className="chip"><Icon.wave /> Personalised audio tune</span>
                            <span className="chip"><Icon.clock /> Reply within 24 hours</span>
                        </div>
                    </div>
                    <div className="scrollcue" aria-hidden="true">
                        <span className="scrollcue__track" />
                        scroll
                    </div>
                </section>

                <div className="rule" />

                {/* ── PROCESS ── */}
                <section className="section" id="process">
                    <div className="shell">
                        <div className="section__head" data-reveal>
                            <p className="eyebrow">The Process</p>
                            <h2 className="display section__title">How it works</h2>
                        </div>
                        <div className="steps">
                            {STEPS.map((step, index) => (
                                <article className="step" key={step.num} data-reveal style={{ ["--delay" as string]: `${index * 90}ms` }}>
                                    <p className="step__num">{step.num}</p>
                                    <span className="step__rule" />
                                    <h3 className="step__title">{step.label}</h3>
                                    <p className="step__body">{step.body}</p>
                                </article>
                            ))}
                        </div>
                    </div>
                </section>

                <div className="rule" />

                {/* ── INTAKE ── */}
                <section className="section" id="intake" ref={intakeRef} style={{ scrollMarginTop: 80 }}>
                    <div className="shell shell--narrow">
                        {submitted ? (
                            <SubmissionReceipt submission={submission} onReset={resetForm} />
                        ) : (
                            <>
                                <div className="section__head" data-reveal style={{ marginBottom: 34 }}>
                                    <p className="eyebrow">Before Your Session</p>
                                    <h2 className="display section__title">Prepare your intake</h2>
                                    <p className="lede" style={{ marginTop: 14 }}>
                                        Takes about two minutes. The more Robert has before you arrive, the more
                                        your session can focus on what your scan actually finds.
                                    </p>
                                </div>
                                <div data-reveal>
                                    <IntakeForm isSubmitting={isSubmitting} serverError={serverError} />
                                </div>
                            </>
                        )}
                    </div>
                </section>

                <div className="rule" />

                {/* ── PRICING ── */}
                <section className="section" id="pricing">
                    <div className="shell shell--narrow">
                        <div className="price" data-reveal>
                            <p className="eyebrow">Investment</p>
                            <p className="price__amount"><sup>$</sup>99</p>
                            <ul className="price__list">
                                {INCLUDES.map((item) => (
                                    <li key={item}><Icon.check size={15} />{item}</li>
                                ))}
                            </ul>
                            <span className="badge"><Icon.shield /> Money-back guarantee</span>
                        </div>
                    </div>
                </section>

                <div className="rule" />

                {/* ── SHOP ── */}
                <section className="section" id="shop">
                    <div className="shell shell--narrow">
                        <div className="shop" data-reveal>
                            <p className="eyebrow">The Store</p>
                            <h2 className="display section__title" style={{ marginBottom: 16 }}>
                                Continue your work <em>at home</em>
                            </h2>
                            <p className="lede" style={{ maxWidth: 430, margin: "0 auto 30px" }}>
                                Browse the Solex range Robert works with — the technology behind your scan,
                                available to keep supporting you between sessions.
                            </p>
                            <a className="btn btn--primary" href={SHOP_URL} target="_blank" rel="noopener">
                                Shop the Solex range <Icon.arrow />
                            </a>
                            <p className="shop__url">
                                <a className="textlink textlink--muted" href={SHOP_URL} target="_blank" rel="noopener">{SHOP_LABEL}</a>
                            </p>
                        </div>
                    </div>
                </section>
            </main>

            {/* ── FOOTER ── */}
            <footer className="footer">
                <div className="shell footer__grid">
                    <div>
                        <p className="footer__name">Robert Tapping</p>
                        <p className="footer__tag">Scan Technology Leading to Health</p>
                    </div>
                    <div>
                        <p className="footer__h">Explore</p>
                        <nav className="footer__links">
                            <a href="#process">How it works</a>
                            <a href="#intake">Book your scan</a>
                            <a href="#pricing">Pricing</a>
                            <a href={SHOP_URL} target="_blank" rel="noopener">{SHOP_LABEL}</a>
                        </nav>
                    </div>
                    <div>
                        <p className="footer__h">Get in touch</p>
                        <nav className="footer__links">
                            <a href="tel:0416273699">0416 273 699</a>
                            <a href="mailto:tappo@mail.com">tappo@mail.com</a>
                        </nav>
                    </div>
                </div>
                <div className="footer__credit">
                    Designed &amp; built by <a className="textlink" href="https://irs.dev" target="_blank" rel="noopener noreferrer">Sr!</a>
                </div>
            </footer>
        </>
    );
}
