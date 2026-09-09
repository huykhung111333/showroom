import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { Button } from "../components/ui/Button";
import { LanguageSwitcher } from "../i18n/LanguageSwitcher.jsx";
import { useDocumentTitle } from "../metadata/documentTitle.js";
import { AccountAuthPage } from "./AccountAuthPages.jsx";
import { ForgotPasswordPage, ResetPasswordPage, VerifyEmailPage } from "./AccountRecoveryPages.jsx";
import { ProfilePage } from "./ProfilePage.jsx";
import { SecurityPage } from "./SecurityPage.jsx";
import { PersonalLibraryPage } from "./PersonalLibraryPage.jsx";
import { CommunityActivityPage } from "./CommunityActivityPage.jsx";
import { PrivacyPage } from "./PrivacyPage.jsx";
import { accountApi } from "./accountApi.js";
import { navigateAccount, parseAccountRoute } from "./accountRoutes.js";
import { normalizeReturnTo, withReturnTo } from "./returnPath.js";
import { consumeAccountIntentOfKind, readAccountIntent } from "./accountIntent.js";
import { accountLibraryApi } from "./accountLibraryApi.js";
import { applyProfilePreferences } from "./profilePreferences.js";
import "./account.css";

export default function AccountApp({ pathname }) {
  const { t, i18n } = useTranslation("account");
  const route = parseAccountRoute(pathname) ?? { kind: "not-found" };
  const returnTo = normalizeReturnTo(new URLSearchParams(window.location.search).get("returnTo"));
  const protectedReturnTo = normalizeReturnTo(window.location.pathname);
  useDocumentTitle({ pageTitle: t(`documentTitles.${route.kind}`) });
  const [boot, setBoot] = useState({ status: "loading", capabilities: null, me: null, error: null });
  const [loggingOut, setLoggingOut] = useState(false);

  useEffect(() => {
    let active = true;
    const needsSessionProbe = route.kind === "home" || accountApi.hasCustomerSessionHint() || !["login", "register", "verify-email", "forgot-password", "reset-password", "not-found"].includes(route.kind);
    accountApi.boot({ includeSession: needsSessionProbe })
      .then(async ({ capabilities, me }) => {
        if (me?.profile) await applyProfilePreferences(me.profile, { i18n });
        if (active) setBoot({ status: "ready", capabilities, me, error: null });
      })
      .catch((error) => {
        if (active) setBoot({ status: "error", capabilities: null, me: null, error });
      });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- route changes are handled by authenticated navigation.
  }, [i18n]);

  async function handleAuthenticated(me) {
    setBoot((current) => ({ ...current, status: "ready", me, error: null }));
    const intent = readAccountIntent();
    if (intent?.kind === "favorite") {
      try {
        await accountLibraryApi.setFavorite(intent.targetType, intent.targetId, true);
        consumeAccountIntentOfKind("favorite");
      } catch {
        // A failed write must never be represented as a completed favorite.
      }
    }
    navigateAccount(intent?.returnTo || returnTo, { replace: true });
  }

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await accountApi.logout();
    } finally {
      setBoot((current) => ({ ...current, me: null }));
      setLoggingOut(false);
      navigateAccount("/account/login", { replace: true });
    }
  }

  const handleSessionExpired = useCallback(function handleSessionExpired() {
    setBoot((current) => ({ ...current, me: null }));
    navigateAccount(withReturnTo("/account/login", protectedReturnTo), { replace: true });
  }, [protectedReturnTo]);

  const handleProfileUpdated = useCallback(function handleProfileUpdated(payload) {
    setBoot((current) => ({ ...current, me: payload }));
  }, []);

  let content;
  if (boot.status === "loading") {
    content = <AccountStatus>{t("shell.loading")}</AccountStatus>;
  } else if (boot.status === "error") {
    content = <AccountStatus error>{t(boot.error?.status === 403 ? "shell.staffSession" : "shell.loadError")}</AccountStatus>;
  } else if (route.kind === "register" && !boot.me) {
    content = boot.capabilities?.customerRegistrationEnabled
      ? <AccountAuthPage api={accountApi} googleAuthEnabled={Boolean(boot.capabilities?.customerGoogleAuthEnabled)} mode="register" onAuthenticated={handleAuthenticated} returnTo={returnTo} />
      : <AccountUnavailable title={t("register.unavailableTitle")} description={t("register.unavailableDescription")} />;
  } else if (route.kind === "login" && !boot.me) {
    content = <AccountAuthPage api={accountApi} googleAuthEnabled={Boolean(boot.capabilities?.customerGoogleAuthEnabled)} mode="login" onAuthenticated={handleAuthenticated} returnTo={returnTo} />;
  } else if (route.kind === "verify-email") {
    content = boot.capabilities?.customerRegistrationEnabled
      ? <VerifyEmailPage api={accountApi} returnTo={returnTo} />
      : <AccountUnavailable title={t("register.unavailableTitle")} description={t("register.unavailableDescription")} />;
  } else if (route.kind === "forgot-password") {
    content = boot.capabilities?.customerRegistrationEnabled
      ? <ForgotPasswordPage api={accountApi} returnTo={returnTo} />
      : <AccountUnavailable title={t("register.unavailableTitle")} description={t("register.unavailableDescription")} />;
  } else if (route.kind === "reset-password") {
    content = boot.capabilities?.customerRegistrationEnabled
      ? <ResetPasswordPage api={accountApi} returnTo={returnTo} />
      : <AccountUnavailable title={t("register.unavailableTitle")} description={t("register.unavailableDescription")} />;
  } else if (route.kind === "profile" && boot.me && boot.capabilities?.accountProfileEnabled) {
    content = <ProfilePage initialMe={boot.me} onProfileUpdated={handleProfileUpdated} onSessionExpired={handleSessionExpired} />;
  } else if (route.kind === "profile" && !boot.me) {
    content = <AccountUnavailable returnTo={protectedReturnTo} title={t("profile.sessionRequiredTitle")} description={t("profile.sessionRequiredDescription")} />;
  } else if (route.kind === "security" && boot.me && boot.capabilities?.accountProfileEnabled) {
    content = <SecurityPage authentication={boot.me?.authentication} csrfTokenProvider={accountApi.getCsrfToken} email={boot.me?.user?.email} googleAuthEnabled={Boolean(boot.capabilities?.customerGoogleAuthEnabled)} onProfileUpdated={handleProfileUpdated} onSignedOut={handleSessionExpired} />;
  } else if (route.kind === "security" && !boot.me) {
    content = <AccountUnavailable returnTo={protectedReturnTo} title={t("security.sessionRequiredTitle")} description={t("security.sessionRequiredDescription")} />;
  } else if (boot.me && ((route.kind === "favorites" && boot.capabilities?.accountLibraryEnabled) || (route.kind === "recently-viewed" && boot.capabilities?.accountHistoryEnabled))) {
    content = <PersonalLibraryPage mode={route.kind} onSessionExpired={handleSessionExpired} />;
  } else if (["favorites", "recently-viewed"].includes(route.kind) && !boot.me) {
    content = <AccountUnavailable returnTo={protectedReturnTo} title={t("library.sessionRequiredTitle")} description={t("library.sessionRequiredDescription")} />;
  } else if (route.kind === "community" && boot.me && boot.capabilities?.customerCommunityEnabled) {
    content = <CommunityActivityPage onSessionExpired={handleSessionExpired} />;
  } else if (route.kind === "community" && !boot.me) {
    content = <AccountUnavailable returnTo={protectedReturnTo} title={t("community.sessionRequiredTitle")} description={t("community.sessionRequiredDescription")} />;
  } else if (route.kind === "privacy" && boot.me && boot.capabilities?.accountProfileEnabled && boot.capabilities?.accountHistoryEnabled) {
    content = <PrivacyPage csrfTokenProvider={accountApi.getCsrfToken} googleAuthEnabled={Boolean(boot.capabilities?.customerGoogleAuthEnabled)} initialMe={boot.me} onProfileUpdated={handleProfileUpdated} onSessionExpired={handleSessionExpired} />;
  } else if (route.kind === "privacy" && !boot.me) {
    content = <AccountUnavailable returnTo={protectedReturnTo} title={t("privacy.sessionRequiredTitle")} description={t("privacy.sessionRequiredDescription")} />;
  } else if (boot.me) {
    content = <SignedInHome capabilities={boot.capabilities} loggingOut={loggingOut} me={boot.me} onLogout={handleLogout} route={route} t={t} />;
  } else if (route.kind === "not-found") {
    content = <AccountUnavailable title={t("notFound.title")} description={t("notFound.description")} />;
  } else {
    content = <SignedOutHome canRegister={Boolean(boot.capabilities?.customerRegistrationEnabled)} t={t} />;
  }

  return (
    <div className="account-page">
      <header className="account-header">
        <AccountLink className="account-brand" href="/">SHOWROOM / 3D</AccountLink>
        <LanguageSwitcher className="account-language" />
      </header>
      <main className="account-main" id="account-main">{content}</main>
      <footer className="account-footer">{t("shell.footer")}</footer>
    </div>
  );
}

function SignedOutHome({ canRegister, t }) {
  return (
    <section className="account-home">
      <p className="account-eyebrow">{t("home.eyebrow")}</p>
      <h1>{t("home.title")}</h1>
      <p>{t("home.description")}</p>
      <div className="account-actions">
        <AccountLink className="ui-button ui-button--primary ui-button--lg" href="/account/login">{t("home.login")}</AccountLink>
        {canRegister && <AccountLink className="ui-button ui-button--secondary ui-button--lg" href="/account/register">{t("home.register")}</AccountLink>}
      </div>
    </section>
  );
}

function SignedInHome({ capabilities, loggingOut, me, onLogout, route, t }) {
  const displayName = me.user?.displayName || me.profile?.displayName || me.user?.email || t("signedIn.customer");
  const isHome = ["home", "login", "register"].includes(route.kind);
  return (
    <section className="account-home">
      <p className="account-eyebrow">{t("signedIn.eyebrow")}</p>
      <h1>{isHome ? t("signedIn.welcome", { name: displayName }) : t("signedIn.featureTitle")}</h1>
      <p>{isHome ? t("signedIn.description") : t("signedIn.featureDescription")}</p>
      <div className="account-actions">
        {isHome && capabilities?.accountProfileEnabled && <AccountLink className="ui-button ui-button--primary ui-button--lg" href="/account/profile">{t("profile.open")}</AccountLink>}
        {isHome && capabilities?.accountProfileEnabled && <AccountLink className="ui-button ui-button--secondary ui-button--lg" href="/account/security">{t("security.nav")}</AccountLink>}
        {isHome && capabilities?.accountLibraryEnabled && <AccountLink className="ui-button ui-button--secondary ui-button--lg" href="/account/favorites">{t("library.favoritesNav")}</AccountLink>}
        {isHome && capabilities?.accountHistoryEnabled && <AccountLink className="ui-button ui-button--secondary ui-button--lg" href="/account/recently-viewed">{t("library.recentNav")}</AccountLink>}
        {isHome && capabilities?.customerCommunityEnabled && <AccountLink className="ui-button ui-button--secondary ui-button--lg" href="/account/community">{t("community.nav")}</AccountLink>}
        {isHome && capabilities?.accountProfileEnabled && capabilities?.accountHistoryEnabled && <AccountLink className="ui-button ui-button--secondary ui-button--lg" href="/account/privacy">{t("privacy.nav")}</AccountLink>}
        {!isHome && <AccountLink className="ui-button ui-button--secondary ui-button--lg" href="/account">{t("signedIn.back")}</AccountLink>}
        <Button disabled={loggingOut} onClick={onLogout} size="lg" variant="secondary">
          {t(loggingOut ? "signedIn.loggingOut" : "signedIn.logout")}
        </Button>
      </div>
    </section>
  );
}

function AccountUnavailable({ title, description, returnTo = "/account" }) {
  const { t } = useTranslation("account");
  return (
    <section className="account-home">
      <h1>{title}</h1>
      <p>{description}</p>
      <AccountLink className="ui-button ui-button--secondary ui-button--lg" href={withReturnTo("/account/login", returnTo)}>{t("notFound.signIn")}</AccountLink>
    </section>
  );
}

function AccountStatus({ children, error = false }) {
  return <div className={`account-status${error ? " account-status--error" : ""}`} role={error ? "alert" : "status"}>{children}</div>;
}

function AccountLink({ href, onClick, ...props }) {
  function handleClick(event) {
    onClick?.(event);
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (!href.startsWith("/account")) return;
    event.preventDefault();
    navigateAccount(href);
  }
  return <a {...props} href={href} onClick={handleClick} />;
}
