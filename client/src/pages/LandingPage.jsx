import {
  Activity,
  ArrowRight,
  Bot,
  Moon,
  PiggyBank,
  ReceiptText,
  Sun,
  Target,
  TrendingUp,
} from "lucide-react";
import { Link } from "react-router-dom";
import Brand from "../components/Brand";
import { useTheme } from "../hooks/useTheme";

const features = [
  { icon: ReceiptText, title: "Transactions", copy: "Record income and expenses, then find entries by category or description." },
  { icon: Target, title: "Budgets", copy: "Set monthly spending limits and see how much is left in each category." },
  { icon: PiggyBank, title: "Savings goals", copy: "Track contributions and the monthly amount needed to reach a target." },
  { icon: TrendingUp, title: "Analytics", copy: "See where your money goes and how spending changes over time." },
  { icon: Activity, title: "Spending anomalies", copy: "Review unusual amounts and bursts of activity in your recorded expenses." },
  { icon: Bot, title: "Finance assistant", copy: "Ask about your spending, budgets, and savings goals." },
];

const workflow = [
  { title: "Record a transaction", copy: "Enter the amount, date, and category for each income or expense." },
  { title: "Set a limit or goal", copy: "Pick a monthly budget or a savings target to track." },
  { title: "Review your records", copy: "Use analytics to see spending by category, or export a yearly report." },
];

const exampleQuestions = [
  "How much did I spend on groceries last month?",
  "How much is left in my Food budget?",
  "Were any expenses unusual?",
];

export default function LandingPage() {
  const { theme, toggleTheme } = useTheme();
  const nextTheme = theme === "light" ? "dark" : "light";

  return (
    <div className="landing">
      <header className="marketing-nav">
        <Brand />
        <div className="marketing-nav-right">
          <button
            className="theme-toggle-btn"
            onClick={toggleTheme}
            aria-label={`Switch to ${nextTheme} mode`}
            type="button"
          >
            {theme === "light" ? <Moon size={16} /> : <Sun size={16} />}
            <span className="theme-toggle-label">{theme === "light" ? "Dark" : "Light"}</span>
          </button>
          <Link className="text-link" to="/login">Sign in</Link>
          <Link className="button button-primary nav-cta-btn" to="/register">
            Create account <ArrowRight size={15} />
          </Link>
        </div>
      </header>

      <main>
        <section className="hero">
          <div className="hero-copy">
            <h1 className="hero-heading">Track your spending and plan what to save.</h1>
            <p className="hero-lead">Record income and expenses, set monthly budgets, and follow your savings goals in FinSight AI.</p>
            <div className="hero-actions">
              <Link className="button button-primary hero-btn-main" to="/register">
                Create account <ArrowRight size={16} />
              </Link>
              <Link className="button button-secondary hero-btn-sub" to="/login">Sign in</Link>
            </div>
          </div>

          <div className="hero-preview-wrapper">
            <div className="card live-command-center">
              <div className="command-header">
                <div className="command-title-group">
                  <span className="terminal-title">Getting started</span>
                </div>
              </div>
              <div className="workflow-cards-stack">
                {workflow.map(({ title, copy }) => (
                  <div className="workflow-step-card" key={title}>
                    <div>
                      <h2 className="step-title">{title}</h2>
                      <p className="step-desc">{copy}</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section className="section platform-pillars-section">
          <div className="section-head-centered"><h2>Tools for everyday finances</h2></div>
          <div className="pillars-grid">
            {features.map(({ icon: Icon, title, copy }) => (
              <article className="card pillar-card" key={title}>
                <div className="pillar-card-top">
                  <div className="pillar-icon-box"><Icon size={20} /></div>
                </div>
                <h3 className="pillar-title">{title}</h3>
                <p className="pillar-desc">{copy}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="section assistant-spotlight-section">
          <div className="card assistant-spotlight-card">
            <div className="assistant-spotlight-left">
              <div className="assistant-emblem-capsule"><Bot size={32} /></div>
              <h2>Ask about the money you've recorded.</h2>
              <p>Open the finance assistant from any page after signing in.</p>
            </div>
            <div className="assistant-dialog-preview">
              {exampleQuestions.map((question) => (
                <div className="sample-query-pill" key={question}>{question}</div>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer>
        <Brand />
        <span className="footer-copyright">© {new Date().getFullYear()} FinSight AI</span>
        <div className="footer-actions">
          <Link to="/login">Sign in</Link>
          <Link to="/register">Create account</Link>
          <Link to="/dashboard">Dashboard</Link>
        </div>
      </footer>
    </div>
  );
}
