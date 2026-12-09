import { useState } from "react";
import { CheckCircle2, Lock, LogOut, Moon, Save, Shield, Sun, User } from "lucide-react";
import api from "../services/api";
import PageHeader from "../components/PageHeader";
import { useAuth } from "../hooks/useAuth";
import { useTheme } from "../hooks/useTheme";

export default function SettingsPage() {
  const { user, setUser, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();

  const [name, setName] = useState(user?.name || "");
  const [currency, setCurrency] = useState(user?.currency || "INR");
  const [feedback, setFeedback] = useState(null);
  const [saving, setSaving] = useState(false);

  const save = async (e) => {
    e.preventDefault();
    setSaving(true);
    setFeedback(null);

    try {
      const r = await api.put("/profile", {
        name,
        currency,
        theme,
      });

      setUser(r.data.user);
      setFeedback({ message: "Changes saved." });
    } catch (err) {
      setFeedback({ message: err.message || "Failed to update profile.", error: true });
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <PageHeader
        title="Settings"
        description="Manage your profile, display currency, and theme."
      />

      <form className="card settings-container-card" onSubmit={save}>
        {feedback?.error && <div className="form-error" role="alert">{feedback.message}</div>}
        {feedback && !feedback.error && (
          <div className="settings-alert-banner success" role="status">
            <CheckCircle2 size={16} />
            <span>{feedback.message}</span>
          </div>
        )}

        {/* Profile Section */}
        <div className="settings-section">
          <div className="settings-section-head">
            <User size={18} className="settings-icon" />
            <div>
              <h3>Profile</h3>
            </div>
          </div>

          <div className="settings-fields-group">
            <label>
              <span className="form-label-text">Full Name</span>
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </label>

            <label>
              <span className="form-label-text">Email address</span>
              <input
                value={user?.email || ""}
                disabled
                title="Account email address cannot be changed"
              />
            </label>
          </div>
        </div>

        {/* Currency Section */}
        <div className="settings-section">
          <div className="settings-section-head">
            <Shield size={18} className="settings-icon" />
            <div>
              <h3>Display currency</h3>
              <p className="settings-sub">
                Changes how recorded amounts are displayed. No currency conversion is applied.
              </p>
            </div>
          </div>

          <div className="settings-fields-group">
            <label>
              <span className="form-label-text">Currency</span>
              <select
                value={currency}
                onChange={(e) => setCurrency(e.target.value)}
              >
                <option value="INR">Indian Rupee (₹ INR)</option>
                <option value="USD">United States Dollar ($ USD)</option>
                <option value="EUR">Euro (€ EUR)</option>
              </select>
            </label>
          </div>
        </div>

        {/* Appearance Section */}
        <div className="settings-section">
          <div className="settings-section-head">
            <Sun size={18} className="settings-icon" />
            <div>
              <h3>Appearance</h3>
            </div>
          </div>

          <div className="theme-options-grid">
            <button
              type="button"
              onClick={() => {
                if (theme !== "light") toggleTheme();
              }}
              className={`theme-card-option ${theme === "light" ? "active" : ""}`}
            >
              <div className="theme-card-top">
                <Sun size={18} />
                <span className="theme-card-title">Light mode</span>
              </div>
            </button>

            <button
              type="button"
              onClick={() => {
                if (theme !== "dark") toggleTheme();
              }}
              className={`theme-card-option ${theme === "dark" ? "active" : ""}`}
            >
              <div className="theme-card-top">
                <Moon size={18} />
                <span className="theme-card-title">Dark mode</span>
              </div>
            </button>
          </div>
        </div>

        {/* Security Section */}
        <div className="settings-section">
          <div className="settings-section-head">
            <Lock size={18} className="settings-icon" />
            <div>
              <h3>Session</h3>
            </div>
          </div>

          <div className="security-notice-box">
            <Shield size={20} className="security-shield-icon" />
            <div className="security-text-group">
              <strong>Signed in</strong>
              <p>
                <b>{user?.email}</b>
              </p>
            </div>
          </div>
        </div>

        {/* Actions */}
        <div className="settings-footer-actions">
          <button
            type="button"
            className="button button-secondary"
            onClick={logout}
          >
            <LogOut size={16} />
            <span>Sign out</span>
          </button>

          <button
            className="button button-primary"
            type="submit"
            disabled={saving}
          >
            <Save size={16} />
            <span>{saving ? "Saving Changes…" : "Save changes"}</span>
          </button>
        </div>
      </form>
    </>
  );
}
