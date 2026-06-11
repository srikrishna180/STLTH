import { type ActionFunctionArgs } from "react-router";
import { useActionData, useNavigation, Form } from "react-router";
import { parseFormData, MaxFileSizeExceededError } from "@mjackson/form-data-parser";
import { Resend } from "resend";
import { useRef } from "react";

// ── Email config — swap these via .env ───────────────────────
const EMAIL_FROM = process.env.EMAIL_FROM!;
const EMAIL_TO   = process.env.EMAIL_TO!;

// ── Server action ────────────────────────────────────────────
export async function action({ request }: ActionFunctionArgs) {

    console.log("FROM:", process.env.EMAIL_FROM);
    console.log("TO:", process.env.EMAIL_TO);
    console.log("KEY:", process.env.RESEND_API_KEY?.slice(0, 8));
    const ONE_MB = 1024 * 1024;
    const fileBuffers: Record<string, { buffer: Buffer; filename: string }> = {};

    let formData: FormData;

    try {
        formData = await parseFormData(
            request,
            async (fileUpload) => {
                if (!fileUpload.name) return undefined;
                const chunks: Uint8Array[] = [];
                for await (const chunk of fileUpload.stream()) chunks.push(chunk);
                fileBuffers[fileUpload.fieldName] = {
                    buffer: Buffer.concat(chunks),
                    filename: fileUpload.name,
                };
                return undefined;
            },
            { maxFileSize: 20 * ONE_MB }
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

    // Build attachments from collected buffers
    const attachments: { filename: string; content: Buffer }[] = [];

    if (fileBuffers["headshot_photo"]) {
        attachments.push({
            filename: fileBuffers["headshot_photo"].filename,
            content:  fileBuffers["headshot_photo"].buffer,
        });
    }

    if (fileBuffers["voice_memo"]) {
        attachments.push({
            filename: fileBuffers["voice_memo"].filename,
            content:  fileBuffers["voice_memo"].buffer,
        });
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
                  <td style="padding:10px 0;border-bottom:1px solid #eee;font-weight:500">${fullName}</td></tr>
              <tr><td style="padding:10px 0;border-bottom:1px solid #eee;color:#666">Date of Birth</td>
                  <td style="padding:10px 0;border-bottom:1px solid #eee">${dob}</td></tr>
              <tr><td style="padding:10px 0;border-bottom:1px solid #eee;color:#666">Email</td>
                  <td style="padding:10px 0;border-bottom:1px solid #eee">${email}</td></tr>
              <tr><td style="padding:10px 0;border-bottom:1px solid #eee;color:#666">Height</td>
                  <td style="padding:10px 0;border-bottom:1px solid #eee">${height}</td></tr>
              <tr><td style="padding:10px 0;color:#666">Weight</td>
                  <td style="padding:10px 0">${weight}</td></tr>
            </table>
            <p style="margin:24px 0 0;font-size:13px;color:#888">
              ${attachments.length} file(s) attached: ${attachments.map((a) => a.filename).join(", ") || "none"}
            </p>
          </div>
          <div style="padding:20px 32px;text-align:center;font-size:12px;color:#aaa">
            Scan Technology Leading to Health · Robert Tapping
          </div>
        </div>
      `,
            attachments,
        });

        console.log("Resend data:", data);
        console.log("Resend error:", error);

        return { ok: true };
    } catch (err) {
        console.error("Resend error:", err);
        return { ok: false, error: "Your details were received but we couldn't send the confirmation email. Please contact Robert directly at tappo@mail.com or call 0416 273 699." };
    }
}

// ── Frequency ring (signature visual) ───────────────────────
function FrequencyRing() {
    return (
        <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", pointerEvents: "none", userSelect: "none" }}>
            <svg viewBox="0 0 600 600" style={{ width: 600, height: 600, opacity: 0.2 }} xmlns="http://www.w3.org/2000/svg">
                <defs>
                    <style>{`
            @keyframes pulse1 { 0%,100%{opacity:.3;transform:scale(1)} 50%{opacity:.7;transform:scale(1.04)} }
            @keyframes pulse2 { 0%,100%{opacity:.2;transform:scale(1)} 50%{opacity:.5;transform:scale(1.07)} }
            @keyframes pulse3 { 0%,100%{opacity:.15;transform:scale(1)} 50%{opacity:.35;transform:scale(1.1)} }
            @media (prefers-reduced-motion:reduce) { .ring1,.ring2,.ring3{animation:none!important} }
            .ring1{transform-origin:300px 300px;animation:pulse1 4s ease-in-out infinite}
            .ring2{transform-origin:300px 300px;animation:pulse2 4s ease-in-out infinite .8s}
            .ring3{transform-origin:300px 300px;animation:pulse3 4s ease-in-out infinite 1.6s}
          `}</style>
                </defs>
                <circle className="ring3" cx="300" cy="300" r="280" fill="none" stroke="#4DD9C0" strokeWidth="1"/>
                <circle className="ring2" cx="300" cy="300" r="230" fill="none" stroke="#4DD9C0" strokeWidth="1.5"/>
                <circle className="ring1" cx="300" cy="300" r="175" fill="none" stroke="#4DD9C0" strokeWidth="2"/>
                <path d="M 125 300 Q 150 270 175 300 Q 200 330 225 300 Q 250 270 275 300 Q 300 330 325 300 Q 350 270 375 300 Q 400 330 425 300 Q 450 270 475 300"
                      fill="none" stroke="#4DD9C0" strokeWidth="1.5" opacity="0.4" className="ring1"/>
            </svg>
        </div>
    );
}

const steps = [
    { num: "01", label: "Your Voice, Captured",   body: "Record a 10–15 second voice memo — speak your name and talk naturally. Your voice carries a unique biological signature that the scanner reads as a living map of your body." },
    { num: "02", label: "The Scan Analyses",       body: "Bio Resonance technology identifies what your body is reacting to — known allergies, hidden inflammation, and underlying stressors that may not yet have surfaced as symptoms." },
    { num: "03", label: "Your Personal Frequency", body: "Receive a personalised 3-minute daily audio tune embedded with targeted frequencies designed to support the exact areas your body flagged as needing assistance." },
];

// ── Page component ───────────────────────────────────────────
export default function STLTHLanding() {
    const actionData   = useActionData<typeof action>();
    const navigation   = useNavigation();
    const isSubmitting = navigation.state === "submitting";

    const photoRef = useRef<HTMLInputElement>(null);
    const voiceRef = useRef<HTMLInputElement>(null);

    const submitted  = actionData?.ok === true;
    const serverError = actionData?.ok === false ? actionData.error : null;

    return (
        <div style={{ background: "#0B1220", color: "#F0EDE6", fontFamily: "'Inter', sans-serif", minHeight: "100vh" }}>
            <link href="https://fonts.googleapis.com/css2?family=Cormorant+Garant:ital,wght@0,300;0,400;0,600;1,300;1,400&family=Inter:wght@300;400;500;600&display=swap" rel="stylesheet"/>

            {/* ── HERO ── */}
            <section style={{ position: "relative", minHeight: "100vh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", textAlign: "center", padding: "80px 24px 60px", overflow: "hidden" }}>
                <FrequencyRing />
                <div style={{ position: "relative", zIndex: 1, marginBottom: 48 }}>
                    <div style={{ display: "inline-block", border: "1px solid #4DD9C0", borderRadius: 2, padding: "6px 14px", letterSpacing: "0.3em", fontSize: 11, color: "#4DD9C0", textTransform: "uppercase", marginBottom: 28, fontWeight: 500 }}>
                        STLTH
                    </div>
                    <h1 style={{ fontFamily: "'Cormorant Garant', serif", fontSize: "clamp(42px, 8vw, 86px)", fontWeight: 300, lineHeight: 1.05, letterSpacing: "-0.01em", color: "#F0EDE6", margin: "0 0 20px" }}>
                        Scan Technology<br />
                        <em style={{ color: "#4DD9C0", fontStyle: "italic" }}>Leading to Health</em>
                    </h1>
                    <p style={{ maxWidth: 480, margin: "0 auto 40px", fontSize: 16, lineHeight: 1.7, color: "#8A97A8", fontWeight: 300 }}>
                        A Bio Resonance scan that listens to your body's own frequency — finding what conventional tests miss, and giving you a daily audio remedy tuned to you alone.
                    </p>
                    <a href="#intake" style={{ display: "inline-block", background: "#4DD9C0", color: "#0B1220", padding: "14px 36px", borderRadius: 2, fontWeight: 600, fontSize: 14, letterSpacing: "0.08em", textTransform: "uppercase", textDecoration: "none" }}>
                        Book Your Scan
                    </a>
                </div>
                <div style={{ position: "absolute", bottom: 32, left: "50%", transform: "translateX(-50%)", color: "#8A97A8", fontSize: 11, letterSpacing: "0.2em", textTransform: "uppercase" }}>scroll</div>
            </section>

            <div style={{ borderTop: "1px solid #1E2D40", margin: "0 40px" }} />

            {/* ── HOW IT WORKS ── */}
            <section style={{ padding: "100px 24px", maxWidth: 960, margin: "0 auto" }}>
                <p style={{ color: "#4DD9C0", fontSize: 11, letterSpacing: "0.3em", textTransform: "uppercase", marginBottom: 16, fontWeight: 500 }}>The Process</p>
                <h2 style={{ fontFamily: "'Cormorant Garant', serif", fontSize: "clamp(30px, 5vw, 52px)", fontWeight: 300, color: "#F0EDE6", margin: "0 0 64px" }}>How it works</h2>
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 40 }}>
                    {steps.map((s) => (
                        <div key={s.num}>
                            <div style={{ fontFamily: "'Cormorant Garant', serif", fontSize: 72, fontWeight: 300, color: "#1E2D40", lineHeight: 1, marginBottom: 8, userSelect: "none" }}>{s.num}</div>
                            <div style={{ width: 32, height: 1, background: "#4DD9C0", marginBottom: 20 }} />
                            <h3 style={{ fontFamily: "'Cormorant Garant', serif", fontSize: 22, fontWeight: 400, color: "#F0EDE6", marginBottom: 12 }}>{s.label}</h3>
                            <p style={{ fontSize: 15, lineHeight: 1.75, color: "#8A97A8", fontWeight: 300, margin: 0 }}>{s.body}</p>
                        </div>
                    ))}
                </div>
            </section>

            <div style={{ borderTop: "1px solid #1E2D40", margin: "0 40px" }} />

            {/* ── INTAKE FORM ── */}
            <section id="intake" style={{ padding: "100px 24px", maxWidth: 700, margin: "0 auto" }}>
                <p style={{ color: "#4DD9C0", fontSize: 11, letterSpacing: "0.3em", textTransform: "uppercase", marginBottom: 16, fontWeight: 500 }}>Before Your Session</p>
                <h2 style={{ fontFamily: "'Cormorant Garant', serif", fontSize: "clamp(28px, 5vw, 48px)", fontWeight: 300, color: "#F0EDE6", margin: "0 0 12px" }}>Prepare your intake</h2>
                <p style={{ fontSize: 15, color: "#8A97A8", lineHeight: 1.7, marginBottom: 48, fontWeight: 300 }}>
                    Thank you for booking your Bio Resonance scan. Please complete the information below at your earliest convenience so Robert can prepare your personalised session.
                </p>

                {submitted ? (
                    <div style={{ padding: "48px 32px", border: "1px solid #4DD9C0", borderRadius: 4, textAlign: "center" }}>
                        <div style={{ width: 48, height: 48, borderRadius: "50%", border: "1.5px solid #4DD9C0", display: "flex", alignItems: "center", justifyContent: "center", margin: "0 auto 20px", fontSize: 22, color: "#4DD9C0" }}>✓</div>
                        <p style={{ fontFamily: "'Cormorant Garant', serif", fontSize: 26, fontWeight: 300, color: "#F0EDE6", marginBottom: 8 }}>Details received</p>
                        <p style={{ color: "#8A97A8", fontSize: 14 }}>Robert will be in touch shortly to confirm your scan.</p>
                    </div>
                ) : (
                    <Form method="post" encType="multipart/form-data" style={{ display: "flex", flexDirection: "column", gap: 28 }}>

                        {/* Text fields */}
                        {[
                            { label: "Full Name",     name: "full_name",      type: "text",  placeholder: "Jane Smith" },
                            { label: "Date of Birth", name: "date_of_birth",  type: "date",  placeholder: "" },
                            { label: "Email Address", name: "email_address",  type: "email", placeholder: "jane@example.com" },
                            { label: "Height",        name: "height",         type: "text",  placeholder: "170 cm" },
                            { label: "Weight",        name: "weight",         type: "text",  placeholder: "65 kg" },
                        ].map((f) => (
                            <label key={f.name} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                                <span style={{ fontSize: 11, letterSpacing: "0.2em", textTransform: "uppercase", color: "#8A97A8", fontWeight: 500 }}>{f.label}</span>
                                <input
                                    type={f.type}
                                    name={f.name}
                                    placeholder={f.placeholder}
                                    required
                                    style={{ background: "#111B2B", border: "1px solid #1E2D40", borderRadius: 2, padding: "14px 16px", color: "#F0EDE6", fontSize: 15, outline: "none", fontFamily: "'Inter', sans-serif" }}
                                    onFocus={(e) => (e.target.style.borderColor = "#4DD9C0")}
                                    onBlur={(e)  => (e.target.style.borderColor = "#1E2D40")}
                                />
                            </label>
                        ))}

                        {/* Headshot upload */}
                        <label style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                            <span style={{ fontSize: 11, letterSpacing: "0.2em", textTransform: "uppercase", color: "#8A97A8", fontWeight: 500 }}>Headshot Photo <span style={{ fontWeight: 300, letterSpacing: 0, textTransform: "none", fontSize: 11 }}>(optional)</span></span>
                            <p style={{ fontSize: 13, color: "#8A97A8", margin: 0, fontWeight: 300 }}>Against a plain, blank background.</p>
                            <div
                                onClick={() => photoRef.current?.click()}
                                style={{ border: "1px dashed #1E2D40", borderRadius: 2, padding: "28px 20px", textAlign: "center", cursor: "pointer", color: "#8A97A8", fontSize: 14 }}
                                onMouseEnter={(e) => ((e.currentTarget as HTMLDivElement).style.borderColor = "#4DD9C0")}
                                onMouseLeave={(e) => ((e.currentTarget as HTMLDivElement).style.borderColor = "#1E2D40")}
                            >
                                Click to upload photo
                            </div>
                            <input
                                ref={photoRef}
                                type="file"
                                name="headshot_photo"
                                accept="image/*"
                                style={{ display: "none" }}
                                onChange={(e) => {
                                    const el = photoRef.current?.previousElementSibling as HTMLDivElement;
                                    if (el && e.target.files?.[0]) {
                                        el.style.color = "#4DD9C0";
                                        el.textContent = `✓  ${e.target.files[0].name}`;
                                    }
                                }}
                            />
                        </label>

                        {/* Voice memo upload */}
                        <label style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                            <span style={{ fontSize: 11, letterSpacing: "0.2em", textTransform: "uppercase", color: "#8A97A8", fontWeight: 500 }}>Voice Memo <span style={{ fontWeight: 300, letterSpacing: 0, textTransform: "none", fontSize: 11 }}>(optional)</span></span>
                            <p style={{ fontSize: 13, color: "#8A97A8", margin: 0, fontWeight: 300 }}>10–15 seconds. State your name and speak naturally — this captures your unique voice signature.</p>
                            <div
                                onClick={() => voiceRef.current?.click()}
                                style={{ border: "1px dashed #1E2D40", borderRadius: 2, padding: "28px 20px", textAlign: "center", cursor: "pointer", color: "#8A97A8", fontSize: 14 }}
                                onMouseEnter={(e) => ((e.currentTarget as HTMLDivElement).style.borderColor = "#4DD9C0")}
                                onMouseLeave={(e) => ((e.currentTarget as HTMLDivElement).style.borderColor = "#1E2D40")}
                            >
                                Click to upload voice memo
                            </div>
                            <input
                                ref={voiceRef}
                                type="file"
                                name="voice_memo"
                                accept="audio/*"
                                style={{ display: "none" }}
                                onChange={(e) => {
                                    const el = voiceRef.current?.previousElementSibling as HTMLDivElement;
                                    if (el && e.target.files?.[0]) {
                                        el.style.color = "#4DD9C0";
                                        el.textContent = `✓  ${e.target.files[0].name}`;
                                    }
                                }}
                            />
                        </label>

                        {serverError && (
                            <p style={{ color: "#FF6B6B", fontSize: 14, margin: 0 }}>{serverError}</p>
                        )}

                        <button
                            type="submit"
                            disabled={isSubmitting}
                            style={{ marginTop: 8, background: isSubmitting ? "#2BB8A0" : "#4DD9C0", color: "#0B1220", border: "none", padding: "16px", fontSize: 13, fontWeight: 600, letterSpacing: "0.1em", textTransform: "uppercase", cursor: isSubmitting ? "not-allowed" : "pointer", borderRadius: 2, fontFamily: "'Inter', sans-serif", opacity: isSubmitting ? 0.8 : 1 }}
                        >
                            {isSubmitting ? "Sending…" : "Submit my details"}
                        </button>
                    </Form>
                )}
            </section>

            <div style={{ borderTop: "1px solid #1E2D40", margin: "0 40px" }} />

            {/* ── PRICING ── */}
            <section style={{ padding: "80px 24px", maxWidth: 700, margin: "0 auto", textAlign: "center" }}>
                <p style={{ color: "#4DD9C0", fontSize: 11, letterSpacing: "0.3em", textTransform: "uppercase", marginBottom: 24, fontWeight: 500 }}>Investment</p>
                <div style={{ fontFamily: "'Cormorant Garant', serif", fontSize: "clamp(52px, 10vw, 96px)", fontWeight: 300, color: "#F0EDE6", lineHeight: 1, marginBottom: 12 }}>$187</div>
                <p style={{ color: "#8A97A8", fontSize: 14, marginBottom: 32, letterSpacing: "0.05em" }}>Full Bio Resonance scan · Personalised daily audio tune</p>
                <div style={{ display: "inline-flex", alignItems: "center", gap: 10, padding: "10px 20px", border: "1px solid #1E2D40", borderRadius: 2, color: "#8A97A8", fontSize: 13, letterSpacing: "0.05em" }}>
                    <span style={{ color: "#4DD9C0", fontSize: 16 }}>✦</span>
                    Money Back Guarantee
                </div>
            </section>

            <div style={{ borderTop: "1px solid #1E2D40", margin: "0 40px" }} />

            {/* ── FOOTER ── */}
            <footer style={{ padding: "48px 40px", display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 24 }}>
                <div>
                    <div style={{ fontFamily: "'Cormorant Garant', serif", fontSize: 18, fontWeight: 400, color: "#F0EDE6", marginBottom: 4 }}>Robert Tapping</div>
                    <div style={{ fontSize: 12, color: "#8A97A8", letterSpacing: "0.05em" }}>Scan Technology Leading to Health</div>
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 6, fontSize: 13, color: "#8A97A8", textAlign: "right" }}>
                    <a href="tel:0416273699" style={{ color: "#8A97A8", textDecoration: "none" }} onMouseEnter={(e) => ((e.target as HTMLAnchorElement).style.color = "#4DD9C0")} onMouseLeave={(e) => ((e.target as HTMLAnchorElement).style.color = "#8A97A8")}>0416 273 699</a>
                    <a href="mailto:tappo@mail.com" style={{ color: "#8A97A8", textDecoration: "none" }} onMouseEnter={(e) => ((e.target as HTMLAnchorElement).style.color = "#4DD9C0")} onMouseLeave={(e) => ((e.target as HTMLAnchorElement).style.color = "#8A97A8")}>tappo@mail.com</a>
                </div>
            </footer>

            {/* ── DEVELOPER CREDIT ── */}
            <div style={{ borderTop: "1px solid #1E2D40", padding: "16px 40px", textAlign: "center" }}>
                <p style={{ margin: 0, fontSize: 12, color: "#8A97A8" }}>
                    Designed &amp; built by{" "}
                    <a href="https://irs.dev" target="_blank" rel="noopener noreferrer" style={{ color: "#4DD9C0", textDecoration: "none" }} onMouseEnter={(e) => ((e.target as HTMLAnchorElement).style.textDecoration = "underline")} onMouseLeave={(e) => ((e.target as HTMLAnchorElement).style.textDecoration = "none")}>
                        Sr!
                    </a>
                </p>
            </div>
        </div>
    );
}