import { API_URL } from "../services/apiCore.js";

/** Codes that the server sends back after Google sign-in. The text of a link is never shown. */
const ERRORS = {
  invitation_required: "auth.invitationRequired",
  invitation_invalid: "auth.invitationInvalid",
  invitation_used: "auth.invitationUsed",
  invitation_expired: "auth.invitationExpired",
  invitation_other_email: "auth.invitationOtherEmail",
  account_inactive: "auth.accountInactive",
  google_cancelled: "auth.googleCancelled",
  google_link_required: "auth.googleLinkRequired",
  google_busy: "errors.rateLimited",
  google_expired: "auth.googleExpired",
  google_unavailable: "auth.googleUnavailable",
  google_not_configured: "auth.googleNotConfigured",
  google_email_not_verified: "auth.googleEmailNotVerified",
  google_already_linked: "auth.googleAlreadyLinked",
};

export const googleErrorKey = (code) => (Object.hasOwn(ERRORS, code) ? ERRORS[code] : "auth.googleFailed");

/**
 * Leaves the page for Google. An invitation or a ticket is sent as a form, so it is not
 * saved in the address, the browser history or the server log.
 */
export function openGoogle(fields) {
  const url = `${API_URL}/auth/google/redirect`;
  if (!fields) {
    window.location.href = url;
    return;
  }
  const form = document.createElement("form");
  form.method = "POST";
  form.action = url;
  Object.entries(fields).forEach(([name, value]) => {
    const input = document.createElement("input");
    input.type = "hidden";
    input.name = name;
    input.value = value;
    form.appendChild(input);
  });
  document.body.appendChild(form);
  form.submit();
}
