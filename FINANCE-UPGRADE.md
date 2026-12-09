# Spending anomalies and the finance assistant

Both features use the existing signed-in React workspace, Express API, JWT authentication, and MongoDB records. No migration is required.

## Spending analysis

Express reads the signed-in user's latest 5,000 expenses dated through the request time. Analysis starts at five usable expenses. The Python service receives only amounts, opaque category codes, and timestamps. Express maps findings back to the user's own descriptions, dates, and categories.

The detector fits a scikit-learn Isolation Forest for each request with 64 trees, up to 256 rows sampled per tree, and a fixed seed. Its inputs include log amount, amount relative to the median and upper quartile, category frequency, and same-day expense counts by category. The median and upper quartile exclude the expense being evaluated. Categories with at least five other expenses use their own amount baseline. Sparser categories use the overall history and a check against any same-category peers. [Isolation Forest reference](https://scikit-learn.org/stable/modules/generated/sklearn.ensemble.IsolationForest.html)

A finding requires a negative forest decision and at least one of these signals:

- **Unusually large amount.** At least twice the category median and 1.5 times its upper quartile. The overall fallback requires at least four times the overall median and twice the overall upper quartile. When sparse category peers exist, it also requires twice their upper quartile.
- **Same-day spending burst.** At least three expenses in a category on a UTC date, and at least 2.5 times the median count on other active days for that category. Timing requires a span of at least 14 days with expenses on at least seven dates overall, and at least four other active dates in the category.

The page displays the reason, date, category, amount, and review score for each finding. The 0–100 score ranks review priority, with high priority starting at 75. The page analyzes the current records when opened, when refreshed, when the tab becomes visible, and once a minute while visible. A service outage returns a recoverable error.

### Evaluation and limitations

Deterministic model tests cover empty and insufficient history, analysis at five and six expenses, leave-one-out quantiles with duplicates, reproducibility, large amounts in established and sparse categories, normal recurring rent, same-day bursts, and routine or short histories. The API tests check authentication, account scoping, the five-expense threshold, real findings through both endpoints, and degraded behavior. Test transactions are generated fixtures that exercise known cases. They give no estimate of real-world precision or recall because the project has no labeled transaction outcomes.

The model fits and scores the same recent history for retrospective review. Changes to the ledger can change scores. Missing records, mislabeled categories, routine large purchases, and consistent changes in spending can lead to missed or unnecessary flags. Timing uses recorded calendar dates and counts only. It has no merchant, seasonality, or intraday baseline. Scores support review of recorded transactions. Fraud determinations and future spending forecasts require evidence outside this model.

## Finance assistant

`POST /api/assistant` requires the existing JWT and accepts `question` and an optional `previousQuestion` for a short follow-up. The floating assistant uses this route. `POST /api/chat` and its history endpoints retain the stored conversation flow.

Express calculates amounts from the authenticated account's records. It can summarize spending and income, list transactions, report budget usage and current savings goal progress, and summarize findings from the same detector used by `GET /api/anomalies`. Spending and cash flow default to the current calendar month. Recent or largest transactions default to all recorded dates, and anomalies default to the analysis window. Date filters use UTC calendar dates. Budgets apply to one calendar month, and goal contributions reflect the latest saved amount. Cash flow reflects recorded income less expenses. Planned monthly goal amounts are derived from the target date and remaining amount.

The server handles common questions directly and optionally uses Gemini to classify other wording into a supported topic. Gemini receives the current question text for classification. Account records and financial calculations stay in Express. Supported data questions work with no Gemini key. The assistant asks for clarification on vague questions and unsupported date ranges. During a spending analysis outage, other financial questions still work.

## Run locally

1. Create a Python 3.12 virtual environment in `ml-service` and install `requirements.txt`.
2. In the project's root `.env`, set `ML_SERVICE_URL=http://127.0.0.1:8000` and a random `ML_SERVICE_TOKEN`. Keep them server-side and use the same token for both services.
3. Start MongoDB, Express, and Vite as described in the main README. Express starts the local Python service when you use `npm run server` from the project root or `npm run dev` from `server`. Restart Express after changing `.env`. To run Python separately on port 8000, use `.\ml-service\start.ps1` from the project root.
4. Optionally set `GEMINI_API_KEY` and `GEMINI_MODEL` in the backend environment. The default model is `gemini-3.8-flash`. [Gemini models](https://ai.google.dev/gemini-api/docs/models)

From `ml-service`, run `python -m unittest -v`. From `server`, run `node --test` for API tests with isolated model doubles. Set `ML_SERVICE_URL` and `ML_SERVICE_TOKEN` in the test process to exercise the real Python service. For the optional MongoDB test, also set `FINSIGHT_TEST_MONGO_URL` to a disposable loopback MongoDB instance. The test creates a unique database and drops it at the end.

## Deploy the ML service on Render

1. Create a Python private service in the same workspace and region as Express. Set its root directory to `ml-service` and `PYTHON_VERSION` to `3.12.10`. Use `pip install -r requirements.txt` for the build and `uvicorn main:app --host 0.0.0.0 --port $PORT --no-access-log` to start the service. Set the health check to `/health`. [Render private services](https://render.com/docs/private-services)
2. Set the same secret `ML_SERVICE_TOKEN` on both services. Set `ML_SERVICE_URL` on Express to the internal origin of the Python service, including its scheme and port. [Render private network](https://render.com/docs/private-network)
