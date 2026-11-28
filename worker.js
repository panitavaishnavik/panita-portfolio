
export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    const json = (data, status = 200) =>
      new Response(JSON.stringify(data), {
        status,
        headers: {
          "Content-Type": "application/json",
          "Cache-Control": "no-store"
        }
      });

    // Serve the existing portfolio website
    if (url.pathname !== "/api/contact") {
      return env.ASSETS.fetch(request);
    }

    if (request.method !== "POST") {
      return json({ error: "Method not allowed" }, 405);
    }

    // Reject cross-origin submissions
    if (request.headers.get("Origin") !== url.origin) {
      return json({ error: "Unauthorized origin" }, 403);
    }

    try {
      if (!env.RESEND_API_KEY) {
        return json({
          error: "Email service is not configured."
        }, 503);
      }

      // Keep public submissions disabled until spam
      // protection has been configured.
      if (!env.TURNSTILE_SECRET_KEY) {
        return json({
          error: "Contact service is being configured."
        }, 503);
      }

      const raw = await request.text();

      if (raw.length > 16000) {
        return json({ error: "Message too large." }, 413);
      }

      const data = JSON.parse(raw);

      const name = String(data.name || "").trim();
      const email = String(data.email || "").trim();
      const purpose = String(data.purpose || "General enquiry").trim();
      const message = String(data.message || "").trim();
      const token = String(data.turnstileToken || "");

      if (!name || !email || !message) {
        return json({
          error: "Please complete all required fields."
        }, 400);
      }

      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return json({
          error: "Please enter a valid email address."
        }, 400);
      }

      if (
        name.length > 100 ||
        email.length > 254 ||
        purpose.length > 100 ||
        message.length > 5000
      ) {
        return json({
          error: "One or more fields are too long."
        }, 400);
      }

      // Cloudflare Turnstile verification
      const verification = await fetch(
        "https://challenges.cloudflare.com/turnstile/v0/siteverify",
        {
          method: "POST",
          body: new URLSearchParams({
            secret: env.TURNSTILE_SECRET_KEY,
            response: token
          })
        }
      );

      const check = await verification.json();

      if (!check.success || check.hostname !== url.hostname) {
        return json({
          error: "Security verification failed. Please try again."
        }, 403);
      }

      // Send email securely through Resend
      const response = await fetch(
        "https://api.resend.com/emails",
        {
          method: "POST",
          headers: {
            "Authorization": `Bearer ${env.RESEND_API_KEY}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            from: "Portfolio <onboarding@resend.dev>",
            to: ["panitavaishnavik@gmail.com"],
            reply_to: email,
            subject: `New Portfolio Enquiry - ${purpose.replace(/[\r\n]/g, " ")}`,
            text: [
              "New message from your portfolio",
              "",
              `Name: ${name}`,
              `Email: ${email}`,
              `Purpose: ${purpose}`,
              "",
              "Message:",
              message
            ].join("\n")
          })
        }
      );

      if (!response.ok) {
        console.error("Resend request failed:", response.status);

        return json({
          error: "Unable to send your message. Please try again."
        }, 502);
      }

      return json({
        success: true,
        message: "Thank you! Your message has been submitted successfully."
      });

    } catch (error) {
      console.error("Contact form request failed");

      return json({
        error: "Something went wrong. Please try again."
      }, 500);
    }
  }
};
