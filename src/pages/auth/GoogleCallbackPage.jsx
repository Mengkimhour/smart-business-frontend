import { useEffect, useState } from "react";
import { Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth, normalizeUser } from "../../context/AuthContext.jsx";
import { hydratePreferences } from "../../services/preferences.js";
import { api, tokenStore } from "../../services/api.js";
import { Button, Field, Input, Alert } from "../../components/ui/index.js";
import { BrandMark } from "../../components/layout/Brand.jsx";

const exchangedCodes = new Set();
const inFlightCodes = new Set();

function parseParams() {
  const out = {};
  const sources = [window.location.search, window.location.hash.replace(/^#/, "")];
  for (const src of sources) {
    if (!src) continue;
    const q = src.startsWith("?") ? src.slice(1) : src;
    const p = new URLSearchParams(q);
    for (const [k, v] of p.entries()) {
      if (out[k] === undefined) out[k] = v;
    }
  }
  try {
    const hash = window.location.hash.replace(/^#/, "");
    if (hash) {
      const json = JSON.parse(decodeURIComponent(hash));
      if (json && typeof json === "object") Object.assign(out, json);
    }
  } catch {}
  return out;
}

export default function GoogleCallbackPage() {
  const { setUser } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const [params] = useState(() => ({ ...Object.fromEntries(searchParams.entries()), ...parseParams() }));
  const [code, setCode] = useState("");
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(false);

  const registrationRequired = params.registration_required === "1" || params.registration_required === "true" || params.registration_required === true || params.registrationRequired === "1" || params.registrationRequired === "true" || params.registrationRequired === true;
  const googleProof = params.google_proof || params.googleProof;
  const authCode = params.code;
  const callbackToken = params.token;

  useEffect(() => {
    if (callbackToken) {
      tokenStore.set(callbackToken);
      (async () => {
        setLoading(true);
        setError(null);
        try {
          const me = await api.me();
          setUser(normalizeUser(me));
          await hydratePreferences();
          navigate("/", { replace: true });
        } catch (err) {
          tokenStore.clear();
          setError(err?.message || "Google authentication failed.");
        } finally {
          setLoading(false);
        }
      })();
      return;
    }
    if (!authCode) return;
    if (exchangedCodes.has(authCode) || inFlightCodes.has(authCode)) return;
    inFlightCodes.add(authCode);

    // Scrub the code from the address bar before exchanging it.
    window.history.replaceState(null, "", window.location.pathname + "#/auth/google/callback");

    (async () => {
      setLoading(true);
      setError(null);
      try {
        const data = await api.googleExchange({ code: authCode });
        exchangedCodes.add(authCode);
        if (data?.token) tokenStore.set(data.token);
        const me = await api.me();
        setUser(normalizeUser(me));
        await hydratePreferences();
        navigate("/", { replace: true });
      } catch (err) {
        exchangedCodes.add(authCode);
        tokenStore.clear();
        setError(err?.message || "Google authentication failed.");
      } finally {
        inFlightCodes.delete(authCode);
        setLoading(false);
      }
    })();
  }, [authCode, callbackToken, setUser, navigate]);


  if (registrationRequired && googleProof) {
    const submit = async (e) => {
      e.preventDefault();
      if (loading) return;
      setLoading(true);
      setError(null);
      try {
        const data = await api.completeGoogleRegistration({ google_proof: googleProof, invitation_code: code });
        if (data?.token) tokenStore.set(data.token);
        const me = await api.me();
        setUser(normalizeUser(me));
        await hydratePreferences();
        navigate("/", { replace: true });
      } catch (err) {
        setError(err?.message || "Invalid, expired, or used invitation code.");
      } finally {
        setLoading(false);
      }
    };

    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-4">
        <div className="w-full max-w-md rounded-xl border border-border bg-surface p-6 shadow-sm">
          <div className="flex flex-col items-center text-center">
            <BrandMark size="lg" />
            <h1 className="mt-4 text-xl font-semibold">Complete registration</h1>
            <p className="mt-1 text-sm text-fg-secondary">Enter your invitation code to finish signing in with Google.</p>
          </div>
          {error && <Alert variant="danger" className="mt-4">{error}</Alert>}
          <form onSubmit={submit} className="mt-6 space-y-4">
            <Field label="Invitation code" htmlFor="invitation_code">
              <Input id="invitation_code" value={code} onChange={(e) => setCode(e.target.value)} size="lg" autoFocus />
            </Field>
            <Button type="submit" size="lg" fullWidth loading={loading} disabled={loading}>
              {loading ? "Processing..." : "Complete registration"}
            </Button>
          </form>
        </div>
      </div>
    );
  }

  if (callbackToken && error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-4">
        <div className="w-full max-w-md rounded-xl border border-border bg-surface p-6 shadow-sm">
          <BrandMark size="lg" className="mx-auto" />
          <Alert variant="danger" className="mt-4">{error}</Alert>
          <Button type="button" size="lg" fullWidth className="mt-4" onClick={() => navigate("/login", { replace: true })}>
            Back to sign in
          </Button>
        </div>
      </div>
    );
  }
  if (authCode && error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-background p-4">
        <div className="w-full max-w-md rounded-xl border border-border bg-surface p-6 shadow-sm">
          <BrandMark size="lg" className="mx-auto" />
          <Alert variant="danger" className="mt-4">{error}</Alert>
          <Button type="button" size="lg" fullWidth className="mt-4" onClick={() => navigate("/login", { replace: true })}>
            Back to sign in
          </Button>
        </div>
      </div>
    );
  }
  if (!authCode && !callbackToken && !(registrationRequired && googleProof)) return <Navigate to="/login" replace />;
  return null;
}
