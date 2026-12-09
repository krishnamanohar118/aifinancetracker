import { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import Button from "../components/Button";
import Money from "../components/Money";
import PageHeader from "../components/PageHeader";
import { EmptyState, ErrorState, Loading } from "../components/States";
import api from "../services/api";
import "./financeInsights.css";

const dateFormat = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "UTC" });

export default function AnomaliesPage() {
  const [refresh, setRefresh] = useState(0);
  const [result, setResult] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let request;
    async function load() {
      request?.abort();
      const controller = new AbortController();
      request = controller;
      setLoading(true);
      setError("");
      try {
        const { data } = await api.get("/anomalies", { signal: controller.signal });
        if (!controller.signal.aborted) setResult(data);
      } catch (error) {
        if (!controller.signal.aborted) setError(error.message);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }

    function refreshWhenVisible() {
      if (document.visibilityState === "visible") load();
    }

    load();
    document.addEventListener("visibilitychange", refreshWhenVisible);
    const interval = setInterval(refreshWhenVisible, 60000);
    return () => {
      request?.abort();
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      clearInterval(interval);
    };
  }, [refresh]);

  const high = result?.items.filter(({ severity }) => severity === "high").length;

  return (
    <div className="finance-insights">
      <PageHeader title="Spending Anomalies" description="Review unusually large expenses and bursts of spending in a category.">
        <Button type="button" onClick={() => setRefresh((count) => count + 1)} disabled={loading}>
          <RefreshCw aria-hidden="true" size={16} /> Refresh analysis
        </Button>
      </PageHeader>
      {loading && !result && <Loading label="Analyzing your spending history…" />}
      {error && <ErrorState message={error} showIcon={false} />}
      {result && !error && (
        <>
          {result.status === "empty" && <EmptyState message={`No expenses recorded. Spending analysis needs at least ${result.minimum} expenses.`} />}
          {result.status === "insufficient" && (
            <EmptyState message={`Spending analysis needs at least ${result.minimum} expenses. You have recorded ${result.available}.`} />
          )}
          {result.status === "ready" && (
            <>
              <div className="insight-metrics" aria-busy={loading}>
                <div><span>Expenses analyzed</span><strong>{result.analyzed}</strong></div>
                <div><span>Flagged expenses</span><strong>{result.items.length}</strong></div>
                <div><span>High priority</span><strong>{high}</strong></div>
              </div>
              <section className="insight-panel" aria-labelledby="anomaly-findings">
                <h2 id="anomaly-findings">Unusual transactions</h2>
                {result.historyLimited && <p className="insight-muted">Analysis covers your latest 5,000 expenses.</p>}
                {result.items.length === 0 ? (
                  <EmptyState message="No unusual spending was detected in the expenses analyzed." />
                ) : (
                  <>
                    <p className="insight-muted">Review the highest-scoring expenses first.</p>
                    <div className="insight-list">
                      {result.items.map((item) => (
                        <article className="insight-finding" key={item._id}>
                          <div className="insight-row">
                            <div>
                              <h3>{item.description}</h3>
                              <span className="insight-muted">{item.category}, {dateFormat.format(new Date(item.date))}</span>
                            </div>
                            <strong><Money value={item.amount} /></strong>
                          </div>
                          <p>{item.explanation}</p>
                          <div className="insight-row insight-wrap">
                            <span className="insight-muted">Median amount ({item.comparison}): <Money value={item.typicalAmount} /></span>
                            <span className={`insight-severity ${item.severity}`}>{item.severity} priority, {item.score.toFixed(1)}/100</span>
                          </div>
                        </article>
                      ))}
                    </div>
                  </>
                )}
              </section>
            </>
          )}
        </>
      )}
    </div>
  );
}
