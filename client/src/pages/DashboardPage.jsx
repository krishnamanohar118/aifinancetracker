import { useEffect, useState } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  PiggyBank,
  Plus,
  Sparkles,
  TrendingUp,
  Wallet,
} from "lucide-react";
import { Link } from "react-router-dom";
import api from "../services/api";
import PageHeader from "../components/PageHeader";
import Money from "../components/Money";
import { ErrorState, Loading, EmptyState } from "../components/States";
import { formatDate } from "../utils/finance";

export default function DashboardPage() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let mounted = true;

    const loadDashboard = async () => {
      try {
        setError("");
       const response = await api.get("/dashboard");

        if (mounted) {
          setData(response.data?.data || null);
        }
      } catch (err) {
        if (mounted) {
          setError(
            err?.response?.data?.message ||
              err?.message ||
              "Failed to load dashboard.",
          );
        }
      }
    };

    loadDashboard();

    return () => {
      mounted = false;
    };
  }, []);

  if (!data) {
    return error ? <ErrorState message={error} /> : <Loading />;
  }

  const recent = Array.isArray(data.recent) ? data.recent : [];
  const savingsRate = data.income > 0 ? data.savingsPercentage : null;
  const savingsPct = Math.max(0, Math.min(100, savingsRate || 0));

  const stats = [
    {
      label: "Net cash flow this month",
      value: data.balance,
      icon: Wallet,
      color: "var(--brand)",
      subtext: "Recorded income minus expenses",
    },
    {
      label: "Income this month",
      value: data.income,
      icon: ArrowDownLeft,
      color: "var(--income)",
    },
    {
      label: "Expenses this month",
      value: data.expenses,
      icon: ArrowUpRight,
      color: "var(--expense)",
    },
    {
      label: "Savings goal contributions",
      value: data.totalSavings,
      icon: PiggyBank,
      color: "#6366f1",
    },
  ];

  return (
    <>
      <PageHeader
        title="Dashboard"
      >
        <Link to="/transactions" className="button button-primary">
          <Plus size={16} />
          <span>View transactions</span>
        </Link>
      </PageHeader>

      <section className="dashboard-grid">
        {stats.map(({ label, value, icon: Icon, color, subtext }) => (
          <article className="stat-card" key={label}>
            <div className="stat-card-header">
              <span className="stat-card-label">{label}</span>
              <div
                className="stat-icon-wrapper"
                style={{
                  color: color,
                  backgroundColor: `color-mix(in srgb, ${color} 10%, transparent)`,
                  borderColor: `color-mix(in srgb, ${color} 25%, transparent)`,
                }}
              >
                <Icon size={18} />
              </div>
            </div>

            <strong className="stat-card-value">
              <Money value={Number(value) || 0} />
            </strong>

            {subtext && <div className="stat-card-footer"><span className="stat-trend-label">{subtext}</span></div>}
          </article>
        ))}
      </section>

      <section className="two-col">
        {/* Left Column: Intelligence & Savings Rate */}
        <article className="card panel">
          <div className="panel-header">
            <div className="panel-title-group">
              <h2>Spending and savings</h2>
            </div>
          </div>

          <div className="insight-card">
            <div className="insight-icon">
              <Sparkles size={20} />
            </div>
            <div className="insight-body">
              <p>
                {data.topCategory
                  ? <>Largest spending category this month: {data.topCategory.category} at <Money value={data.topCategory.amount} />.</>
                  : "No expenses recorded this month."}
              </p>
            </div>
          </div>

          <div className="savings-pace-container">
            <div className="savings-pace-header">
              <div>
                <span className="savings-pace-title">Savings rate this month</span>
                <p className="savings-pace-sub">{savingsRate === null ? "No income recorded" : "Share of income left after expenses"}</p>
              </div>
              <span
                className={`savings-pace-percentage ${
                  savingsPct >= 20 ? "optimal" : savingsPct > 0 ? "moderate" : "zero"
                }`}
              >
                {savingsRate === null ? "Unavailable" : `${savingsRate}%`}
              </span>
            </div>

            <div className="progress progress-large">
              <i
                style={{
                  width: `${savingsPct}%`,
                  background:
                    savingsPct >= 20
                      ? "linear-gradient(90deg, var(--brand), var(--income))"
                      : "linear-gradient(90deg, var(--brand), var(--brand-light))",
                }}
              />
            </div>

          </div>

          {/* Quick Shortcuts */}
          <div className="quick-actions-bar">
            <Link
              to="/analytics"
              className="button button-secondary"
            >
              <TrendingUp size={15} />
              <span>View analytics</span>
            </Link>
            <Link
              to="/budgets"
              className="button button-secondary"
            >
              <Wallet size={15} />
              <span>View budgets</span>
            </Link>
          </div>
        </article>

        {/* Right Column: Recent Activity */}
        <article className="card panel">
          <div className="panel-header">
            <div className="panel-title-group">
              <h2>Recent transactions</h2>
            </div>
            <Link
              to="/transactions"
              className="panel-link"
            >
              <span>View all</span>
              <ArrowUpRight size={14} />
            </Link>
          </div>

          {recent.length > 0 ? (
            <div className="recent-activity-list">
              {recent.map((x) => (
                <div className="recent-activity-row" key={x._id}>
                  <div className="activity-main">
                    <div
                      className={`activity-icon-badge ${
                        x.type === "Income" ? "income" : "expense"
                      }`}
                    >
                      {x.type === "Income" ? (
                        <ArrowDownLeft size={16} />
                      ) : (
                        <ArrowUpRight size={16} />
                      )}
                    </div>

                    <div className="activity-info">
                      <b className="activity-desc">{x.description}</b>
                      <div className="activity-meta">
                        <span className="activity-date">{formatDate(x.date)}</span>
                        {x.category && (
                          <span className="activity-category-tag">{x.category}</span>
                        )}
                        {x.paymentMethod && (
                          <span className="activity-method-tag">{x.paymentMethod}</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <b className={`activity-amount ${x.type === "Income" ? "income" : "expense"}`}>
                    {x.type === "Income" ? "+" : "−"}
                    <Money value={Number(x.amount) || 0} />
                  </b>
                </div>
              ))}
            </div>
          ) : (
            <EmptyState message="No transactions recorded yet." />
          )}
        </article>
      </section>
    </>
  );
}
