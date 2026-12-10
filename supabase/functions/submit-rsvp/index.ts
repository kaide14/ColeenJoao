import { createClient } from "npm:@supabase/supabase-js@2";

type RsvpInput = {
  guest_name: string;
  attendance_status: "attending" | "declined";
  number_of_guests: number;
  guest_message: string | null;
  submission_id: string;
  website: string;
};

type SavedRsvp = Omit<RsvpInput, "website" | "submission_id"> & {
  id: string;
  notification_sent: boolean;
};

const allowedOrigins = (Deno.env.get("ALLOWED_ORIGINS") || "")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

function jsonResponse(body: Record<string, unknown>, status: number, origin: string | null) {
  const headers = new Headers({ "Content-Type": "application/json; charset=utf-8" });
  if (origin && allowedOrigins.includes(origin)) {
    headers.set("Access-Control-Allow-Origin", origin);
    headers.set("Vary", "Origin");
  }
  return new Response(JSON.stringify(body), { status, headers });
}

function validInput(value: unknown): value is RsvpInput {
  if (!value || typeof value !== "object") return false;
  const input = value as Record<string, unknown>;
  const name = typeof input.guest_name === "string" ? input.guest_name.trim() : "";
  const status = input.attendance_status;
  const count = input.number_of_guests;
  const message = input.guest_message;

  if (name.length < 2 || name.length > 120 || /[\u0000-\u001f\u007f]/.test(name)) return false;
  if (status !== "attending" && status !== "declined") return false;
  if (!Number.isInteger(count)) return false;
  if (status === "attending" && ((count as number) < 1 || (count as number) > 50)) return false;
  if (status === "declined" && count !== 0) return false;
  if (message !== null && (typeof message !== "string" || message.trim().length > 1000)) return false;
  if (typeof input.submission_id !== "string" ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(input.submission_id)) return false;
  if (typeof input.website !== "string" || input.website.length > 0) return false;

  return true;
}

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (character) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  })[character] || character);
}

async function sendNotification(rsvp: SavedRsvp) {
  const apiKey = Deno.env.get("RESEND_API_KEY");
  const recipient = Deno.env.get("RSVP_NOTIFICATION_TO");
  const sender = Deno.env.get("RESEND_FROM_EMAIL");
  if (!apiKey || !recipient || !sender) {
    console.error("RSVP notification is not configured; verify the Resend secrets.");
    return false;
  }

  const guestName = escapeHtml(rsvp.guest_name);
  const guestMessage = escapeHtml(rsvp.guest_message || "No message included.");
  const attendance = rsvp.attendance_status === "attending" ? "Attending" : "Declined";
  const countLabel = rsvp.number_of_guests === 1 ? "1 person" : `${rsvp.number_of_guests} people`;
  const statusColor = rsvp.attendance_status === "attending" ? "#56758f" : "#7b8289";
  const html = `<!doctype html><html><body style="margin:0;padding:32px;background:#f7fafc;font-family:Arial,sans-serif;color:#354b5b"><table role="presentation" style="max-width:600px;margin:auto;background:#fffdf7;border:1px solid #dcebf5"><tr><td style="padding:34px"><p style="margin:0 0 12px;color:#56758f;font-size:11px;letter-spacing:2px;text-transform:uppercase">Coleen &amp; Joao</p><h1 style="margin:0 0 20px;color:#56758f;font-family:Georgia,serif;font-size:30px;font-weight:400">A new guest has responded!</h1><p>Dear Coleen &amp; Joao,</p><p>Someone has submitted a response to your wedding invitation.</p><div style="margin:24px 0;padding:20px;background:#f7fafc;border-left:3px solid #91c9e8"><p style="margin:0 0 10px"><strong>Guest name:</strong> ${guestName}</p><p style="margin:0 0 10px"><strong>Attendance:</strong> <span style="color:${statusColor}">${attendance}</span></p><p style="margin:0 0 10px"><strong>Number of guests:</strong> ${countLabel}</p><p style="margin:0"><strong>Message:</strong> ${guestMessage}</p></div><p>Your wedding celebration is getting closer!</p><p>You can view and manage all guest responses through your Wedding Admin Dashboard.</p><p style="margin-top:28px;color:#56758f">Coleen &amp; Joao Wedding Invitation</p><p style="color:#75899a;font-size:12px">Thank you for being part of our special day.</p></td></tr></table></body></html>`;

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        from: sender,
        to: [recipient],
        subject: `New Wedding RSVP – ${rsvp.guest_name}`,
        html,
        text: [
          "A New Guest Has Responded!",
          "",
          "Dear Coleen & Joao,",
          "",
          `Guest Name: ${rsvp.guest_name}`,
          `Attendance Status: ${attendance}`,
          `Number of Guests: ${rsvp.number_of_guests}`,
          `Message: ${rsvp.guest_message || "No message included."}`,
          "",
          "Your wedding celebration is getting closer!",
          "You can view and manage all guest responses through your Wedding Admin Dashboard.",
          "",
          "Coleen & Joao Wedding Invitation"
        ].join("\n")
      })
    });

    if (!response.ok) {
      console.error(`Resend returned HTTP ${response.status}.`);
      return false;
    }
    return true;
  } catch (error) {
    console.error("Resend request failed.", error);
    return false;
  }
}

Deno.serve(async (request: Request) => {
  const origin = request.headers.get("Origin");
  if (!origin || !allowedOrigins.includes(origin)) {
    return jsonResponse({ ok: false, error: "This website is not allowed to submit RSVPs." }, 403, null);
  }

  const corsHeaders = new Headers({
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin"
  });
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return jsonResponse({ ok: false, error: "Only POST requests are supported." }, 405, origin);
  }

  const contentLength = Number(request.headers.get("Content-Length") || 0);
  if (contentLength > 8192) {
    return jsonResponse({ ok: false, error: "The RSVP submission is too large." }, 413, origin);
  }

  let input: unknown;
  try {
    input = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: "The RSVP request must contain valid JSON." }, 400, origin);
  }
  if (!validInput(input)) {
    return jsonResponse({ ok: false, error: "Please check the RSVP details and try again." }, 400, origin);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    console.error("RSVP database function is not configured.");
    return jsonResponse({ ok: false, error: "RSVP service is not configured. Please try again later." }, 503, origin);
  }

  const admin = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
  const record = {
    submission_id: input.submission_id,
    guest_name: input.guest_name.trim(),
    attendance_status: input.attendance_status,
    number_of_guests: input.number_of_guests,
    guest_message: input.guest_message?.trim() || null
  };

  let saved: SavedRsvp | null = null;
  const { data: inserted, error: insertError } = await admin.from("rsvps")
    .insert(record)
    .select("id, submission_id, guest_name, attendance_status, number_of_guests, guest_message, notification_sent")
    .single();

  if (insertError?.code === "23505") {
    const { data: existing, error: lookupError } = await admin.from("rsvps")
      .select("id, submission_id, guest_name, attendance_status, number_of_guests, guest_message, notification_sent")
      .eq("submission_id", input.submission_id)
      .maybeSingle();
    if (lookupError || !existing) {
      console.error("Could not verify an idempotent RSVP submission.");
      return jsonResponse({ ok: false, error: "Could not verify the RSVP. Please try again." }, 500, origin);
    }
    saved = existing as SavedRsvp;
  } else if (insertError || !inserted) {
    console.error("Could not save an RSVP.", insertError?.code || "unknown");
    return jsonResponse({ ok: false, error: "Your RSVP could not be saved. Please try again." }, 500, origin);
  } else {
    saved = inserted as SavedRsvp;
  }

  if (saved.notification_sent) {
    return jsonResponse({ ok: true, notificationSent: true }, 200, origin);
  }

  const notificationSent = await sendNotification(saved);
  if (notificationSent) {
    const { error: updateError } = await admin.from("rsvps")
      .update({ notification_sent: true })
      .eq("id", saved.id);
    if (updateError) {
      console.error("The email was sent, but its delivery status could not be recorded.");
    }
  }

  return jsonResponse({ ok: true, notificationSent }, 200, origin);
});
