import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "./supabase-config.js";

const byId = (id) => document.getElementById(id);
const configured = /^https:\/\/[a-z0-9-]+\.supabase\.co$/i.test(SUPABASE_URL) && SUPABASE_ANON_KEY.length > 20;
const loginPanel = byId("login-panel");
const dashboardPanel = byId("dashboard-panel");
const loginMessage = byId("login-message");
const dashboardMessage = byId("dashboard-message");
const editDialog = byId("edit-dialog");
const editForm = byId("edit-form");
const statusNames = { attending: "Attending", declined: "Declined" };
let supabase = null;
let rsvps = [];
let currentEditId = null;
let totalInvited = null;
let activeAdminUserId = null;

if (configured) {
  supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
    auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: true }
  });
  initializeAuth();
} else {
  loginMessage.textContent = "Admin access is not available until the Supabase URL and public anon key are configured.";
  byId("login-button").disabled = true;
}

function setDashboardMessage(message, type = "error") {
  dashboardMessage.textContent = message;
  dashboardMessage.className = "dashboard-alert is-visible";
  if (type === "success") dashboardMessage.classList.add("is-success");
}

function clearDashboardMessage() {
  dashboardMessage.textContent = "";
  dashboardMessage.className = "dashboard-alert";
}

function setLoggedOut(message = "") {
  dashboardPanel.hidden = true;
  loginPanel.hidden = false;
  loginMessage.textContent = message;
  activeAdminUserId = null;
  rsvps = [];
  totalInvited = null;
  byId("guest-table-body").replaceChildren();
  byId("total-invited").value = "";
  byId("stat-invited").textContent = "—";
  byId("stat-confirmed").textContent = "0";
  byId("stat-declined").textContent = "0";
  byId("stat-pending").textContent = "—";
  byId("stat-attendees").textContent = "0";
}

async function initializeAuth() {
  byId("login-form").addEventListener("submit", handleLogin);
  byId("sign-out").addEventListener("click", handleSignOut);
  byId("guest-search").addEventListener("input", renderTable);
  byId("status-filter").addEventListener("change", renderTable);
  byId("refresh-rsvps").addEventListener("click", loadDashboard);
  byId("export-csv").addEventListener("click", exportCsv);
  byId("invitation-count-form").addEventListener("submit", saveInvitationCount);
  byId("guest-table-body").addEventListener("click", handleTableAction);
  byId("edit-status").addEventListener("change", syncEditCount);
  byId("edit-cancel").addEventListener("click", () => editDialog.close());
  byId("edit-cancel-x").addEventListener("click", () => editDialog.close());
  editForm.addEventListener("submit", saveEdit);

  supabase.auth.onAuthStateChange((_event, session) => {
    window.setTimeout(() => { void handleSessionChange(session); }, 0);
  });

  const { data, error } = await supabase.auth.getSession();
  if (error) {
    setLoggedOut(`Could not check the current sign-in: ${error.message}`);
    return;
  }
  await handleSessionChange(data.session);
}

async function handleSessionChange(session) {
  if (!session) {
    setLoggedOut();
    return;
  }
  if (session.user.app_metadata?.role !== "wedding_admin") {
    setLoggedOut("This account does not have permission to access the wedding dashboard.");
    await supabase.auth.signOut();
    return;
  }
  loginPanel.hidden = true;
  dashboardPanel.hidden = false;
  if (activeAdminUserId === session.user.id) return;
  activeAdminUserId = session.user.id;
  await loadDashboard();
}

async function handleLogin(event) {
  event.preventDefault();
  loginMessage.textContent = "";
  const button = byId("login-button");
  button.disabled = true;
  button.textContent = "Signing in…";

  try {
    const formData = new FormData(event.currentTarget);
    const { error } = await supabase.auth.signInWithPassword({
      email: String(formData.get("email") || "").trim(),
      password: String(formData.get("password") || "")
    });
    if (error) throw error;
  } catch (error) {
    loginMessage.textContent = error instanceof Error ? error.message : "Sign-in failed. Please try again.";
  } finally {
    button.disabled = false;
    button.textContent = "Sign in";
  }
}

async function handleSignOut() {
  const { error } = await supabase.auth.signOut();
  if (error) {
    setDashboardMessage(`Could not sign out: ${error.message}`);
    return;
  }
  setLoggedOut();
}

async function loadDashboard() {
  clearDashboardMessage();
  byId("refresh-rsvps").disabled = true;
  byId("refresh-rsvps").textContent = "Loading…";
  try {
    const [rsvpResult, settingsResult] = await Promise.all([
      supabase.from("rsvps")
        .select("id, guest_name, attendance_status, number_of_guests, guest_message, created_at")
        .order("created_at", { ascending: false })
        .limit(2000),
      supabase.from("wedding_settings")
        .select("total_invited_guests")
        .eq("id", "main")
        .maybeSingle()
    ]);

    if (rsvpResult.error) throw new Error(`Could not load RSVPs: ${rsvpResult.error.message}`);
    if (settingsResult.error) throw new Error(`Could not load invitation settings: ${settingsResult.error.message}`);
    rsvps = rsvpResult.data || [];
    totalInvited = settingsResult.data?.total_invited_guests ?? null;
    byId("total-invited").value = totalInvited ?? "";
    updateStats();
    renderTable();
  } catch (error) {
    setDashboardMessage(error instanceof Error ? error.message : "Could not load the dashboard.");
  } finally {
    byId("refresh-rsvps").disabled = false;
    byId("refresh-rsvps").textContent = "Refresh";
  }
}

function updateStats() {
  const attending = rsvps.filter((rsvp) => rsvp.attendance_status === "attending");
  const declined = rsvps.filter((rsvp) => rsvp.attendance_status === "declined");
  const responses = attending.length + declined.length;
  const expectedAttendees = attending.reduce((sum, rsvp) => sum + rsvp.number_of_guests, 0);

  byId("stat-invited").textContent = totalInvited === null ? "—" : String(totalInvited);
  byId("invited-note").textContent = totalInvited === null ? "Set your expected invitation count below" : "Separate invitations expected";
  byId("stat-confirmed").textContent = String(attending.length);
  byId("stat-declined").textContent = String(declined.length);
  byId("stat-pending").textContent = totalInvited === null ? "—" : String(Math.max(totalInvited - responses, 0));
  byId("stat-attendees").textContent = String(expectedAttendees);
}

function makeCell(value, className = "") {
  const cell = document.createElement("td");
  cell.textContent = value;
  if (className) cell.className = className;
  return cell;
}

function renderTable() {
  const body = byId("guest-table-body");
  const search = byId("guest-search").value.trim().toLocaleLowerCase();
  const filter = byId("status-filter").value;
  const visible = rsvps.filter((rsvp) => {
    const matchesStatus = filter === "all" || rsvp.attendance_status === filter;
    const searchText = `${rsvp.guest_name} ${rsvp.guest_message || ""}`.toLocaleLowerCase();
    return matchesStatus && searchText.includes(search);
  });

  body.replaceChildren();
  visible.forEach((rsvp) => {
    const row = document.createElement("tr");
    row.append(makeCell(rsvp.guest_name));

    const statusCell = document.createElement("td");
    const statusPill = document.createElement("span");
    statusPill.className = `status-pill${rsvp.attendance_status === "declined" ? " status-pill--declined" : ""}`;
    statusPill.textContent = statusNames[rsvp.attendance_status] || "Unknown";
    statusCell.append(statusPill);
    row.append(statusCell);

    row.append(makeCell(String(rsvp.number_of_guests)));
    row.append(makeCell(rsvp.guest_message || "—"));
    row.append(makeCell(formatDate(rsvp.created_at)));

    const actionCell = document.createElement("td");
    const actions = document.createElement("div");
    actions.className = "row-actions";
    const editButton = document.createElement("button");
    editButton.type = "button";
    editButton.className = "row-action";
    editButton.dataset.action = "edit";
    editButton.dataset.id = rsvp.id;
    editButton.textContent = "Edit";
    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.className = "row-action row-action--delete";
    deleteButton.dataset.action = "delete";
    deleteButton.dataset.id = rsvp.id;
    deleteButton.textContent = "Delete";
    actions.append(editButton, deleteButton);
    actionCell.append(actions);
    row.append(actionCell);
    body.append(row);
  });

  byId("table-empty").hidden = visible.length > 0;
  body.closest(".table-scroll").classList.toggle("has-rows", visible.length > 0);
}

function formatDate(value) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Unknown";
  return new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(date);
}

async function saveInvitationCount(event) {
  event.preventDefault();
  const input = byId("total-invited");
  const count = input.value === "" ? null : Number(input.value);
  if (count !== null && (!Number.isInteger(count) || count < 0 || count > 10000)) {
    setDashboardMessage("Enter a whole number between 0 and 10,000.");
    return;
  }

  const button = byId("save-invitation-count");
  button.disabled = true;
  try {
    const { error } = await supabase.from("wedding_settings").upsert({
      id: "main",
      total_invited_guests: count
    }, { onConflict: "id" });
    if (error) throw error;
    totalInvited = count;
    updateStats();
    setDashboardMessage("Invitation count saved.", "success");
  } catch (error) {
    setDashboardMessage(error instanceof Error ? `Could not save invitation count: ${error.message}` : "Could not save the invitation count.");
  } finally {
    button.disabled = false;
  }
}

function handleTableAction(event) {
  const button = event.target.closest("button[data-action]");
  if (!button) return;
  const rsvp = rsvps.find((item) => item.id === button.dataset.id);
  if (!rsvp) {
    setDashboardMessage("That RSVP is no longer available. Refresh the list and try again.");
    return;
  }
  if (button.dataset.action === "edit") openEdit(rsvp);
  if (button.dataset.action === "delete") void deleteRsvp(rsvp);
}

function openEdit(rsvp) {
  currentEditId = rsvp.id;
  byId("edit-name").value = rsvp.guest_name;
  byId("edit-status").value = rsvp.attendance_status;
  byId("edit-guests").value = String(rsvp.number_of_guests);
  byId("edit-message").value = rsvp.guest_message || "";
  byId("edit-message-status").textContent = "";
  syncEditCount();
  editDialog.showModal();
  byId("edit-name").focus();
}

function syncEditCount() {
  const declined = byId("edit-status").value === "declined";
  const count = byId("edit-guests");
  count.disabled = declined;
  count.required = !declined;
  count.value = declined ? "0" : (count.value === "0" ? "1" : count.value);
}

async function saveEdit(event) {
  event.preventDefault();
  const message = byId("edit-message-status");
  message.textContent = "";
  const formData = new FormData(editForm);
  const attendanceStatus = String(formData.get("attendance_status"));
  const numberOfGuests = Number(formData.get("number_of_guests"));
  const guestName = String(formData.get("guest_name") || "").trim();
  const guestMessage = String(formData.get("guest_message") || "").trim();

  if (guestName.length < 2 || guestName.length > 120 || guestMessage.length > 1000) {
    message.textContent = "Check that the name is 2–120 characters and the message is no longer than 1,000 characters.";
    return;
  }
  if ((attendanceStatus === "attending" && (!Number.isInteger(numberOfGuests) || numberOfGuests < 1 || numberOfGuests > 50)) ||
      (attendanceStatus === "declined" && numberOfGuests !== 0)) {
    message.textContent = "Attending responses need 1–50 people; declined responses must have zero.";
    return;
  }

  const saveButton = byId("edit-save");
  saveButton.disabled = true;
  try {
    const { error } = await supabase.from("rsvps").update({
      guest_name: guestName,
      attendance_status: attendanceStatus,
      number_of_guests: numberOfGuests,
      guest_message: guestMessage || null
    }).eq("id", currentEditId);
    if (error) throw error;
    editDialog.close();
    await loadDashboard();
    setDashboardMessage("RSVP updated.", "success");
  } catch (error) {
    message.textContent = error instanceof Error ? `Could not update RSVP: ${error.message}` : "Could not update RSVP.";
  } finally {
    saveButton.disabled = false;
  }
}

async function deleteRsvp(rsvp) {
  const confirmed = window.confirm(`Delete the RSVP from ${rsvp.guest_name}? This cannot be undone.`);
  if (!confirmed) return;

  try {
    const { error } = await supabase.from("rsvps").delete().eq("id", rsvp.id);
    if (error) throw error;
    await loadDashboard();
    setDashboardMessage(`RSVP from ${rsvp.guest_name} deleted.`, "success");
  } catch (error) {
    setDashboardMessage(error instanceof Error ? `Could not delete RSVP: ${error.message}` : "Could not delete RSVP.");
  }
}

function exportCsv() {
  const rows = [...rsvps].sort((a, b) => new Date(a.created_at) - new Date(b.created_at));
  if (!rows.length) {
    setDashboardMessage("There are no RSVP records to export.");
    return;
  }

  const columns = ["Guest Name", "Attendance Status", "Number of Guests", "Guest Message", "Submitted At"];
  const quoteCsv = (value) => `"${String(value ?? "").replaceAll('"', '""')}"`;
  const lines = [
    columns.map(quoteCsv).join(","),
    ...rows.map((rsvp) => [
      rsvp.guest_name,
      statusNames[rsvp.attendance_status] || rsvp.attendance_status,
      rsvp.number_of_guests,
      rsvp.guest_message || "",
      rsvp.created_at
    ].map(quoteCsv).join(","))
  ];
  const blob = new Blob(["\uFEFF", lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "coleen-and-joao-rsvps.csv";
  link.click();
  URL.revokeObjectURL(url);
}
