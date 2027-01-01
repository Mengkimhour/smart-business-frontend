import { useI18n } from "../i18n/index.jsx";
import { PageHeader } from "../components/layout/PageHeader.jsx";
import { USE_MOCK } from "../services/api.js";
import { GoogleAccountCard } from "../components/auth/GoogleAccountCard.jsx";
import { PreferencesTab, ProfileTab, SecurityTab } from "./SettingsPage.jsx";

/** Own profile, password and display options. Every signed-in user may open this page. */
export default function ProfilePage() {
  const { t } = useI18n();
  return (
    <>
      <PageHeader title={t("auth.profile")} description={t("settings.profileHint")} />
      <div className="space-y-4">
        <ProfileTab />
        <SecurityTab />
        {!USE_MOCK && <GoogleAccountCard />}
        <PreferencesTab />
      </div>
    </>
  );
}
