import os
from datetime import datetime, timezone
from secrets import compare_digest
from threading import BoundedSemaphore
from typing import Annotated

import numpy as np
import pandas as pd
from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from pydantic import BaseModel, Field
from sklearn.ensemble import IsolationForest

MIN_EXPENSES = 5
MAX_EXPENSES = 5000
MIN_CATEGORY_PEERS = 5
MIN_OTHER_ACTIVE_DAYS = 4
analysis_slots = BoundedSemaphore(2)
app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)


class Expense(BaseModel):
    amount: Annotated[float, Field(gt=0, allow_inf_nan=False)]
    category: Annotated[str, Field(min_length=1, max_length=200)]
    date: datetime


class AnalysisRequest(BaseModel):
    transactions: Annotated[list[Expense], Field(max_length=MAX_EXPENSES)]


def authorize(authorization: Annotated[str | None, Header()] = None):
    token = os.environ.get("ML_SERVICE_TOKEN")
    if not token:
        raise HTTPException(503, "Analysis service is not configured.")
    if not compare_digest((authorization or "").encode(), f"Bearer {token}".encode()):
        raise HTTPException(401, "Invalid service credentials.")


@app.exception_handler(RequestValidationError)
async def invalid_request(_request: Request, _error: RequestValidationError):
    return JSONResponse(status_code=422, content={"detail": "Invalid expense data."})


@app.get("/health")
def health():
    return {"ready": True}


def peer_quantile(values: np.ndarray, quantile: float) -> np.ndarray:
    """Compute a quantile for each row using every value except that row."""
    order = np.argsort(values, kind="stable")
    ordered = values[order]
    position = quantile * (len(values) - 2)
    lower = int(position)
    upper = min(lower + 1, len(values) - 2)
    ranks = np.arange(len(values))
    low = ordered[lower + (ranks <= lower)]
    high = ordered[upper + (ranks <= upper)]
    result = np.empty(len(values))
    result[order] = low + (high - low) * (position - lower)
    return result


def timing_features(frame):
    count = len(frame)
    daily_count = np.zeros(count, dtype=int)
    typical_daily = np.ones(count)
    supported = np.zeros(count, dtype=bool)
    if (frame["day"].max() - frame["day"].min()).days >= 14 and frame["day"].nunique() >= 7:
        for _, category in frame.groupby("category"):
            daily = category.groupby("day").size()
            if len(daily) <= MIN_OTHER_ACTIVE_DAYS:
                continue
            rows = category.index
            supported[rows] = True
            daily_count[rows] = category["day"].map(daily).to_numpy()
            other_days = pd.Series(peer_quantile(daily.to_numpy(), 0.5), index=daily.index)
            typical_daily[rows] = category["day"].map(other_days).to_numpy()
    ratio = np.where(supported, daily_count / typical_daily, 1)
    burst = supported & (daily_count >= 3) & (ratio >= 2.5)
    return daily_count, typical_daily, ratio, burst


def detect(expenses: list[Expense]):
    count = len(expenses)
    if count < MIN_EXPENSES:
        return {"analyzed": 0, "items": []}

    frame = pd.DataFrame({
        "amount": [expense.amount for expense in expenses],
        "category": [expense.category for expense in expenses],
        "day": [expense.date.astimezone(timezone.utc).date() if expense.date.tzinfo else expense.date.date()
                for expense in expenses],
    })
    amounts = frame["amount"].to_numpy()
    typical = peer_quantile(amounts, 0.5)
    upper = peer_quantile(amounts, 0.75)
    average = (amounts.sum() - amounts) / (count - 1)
    category_peers = np.zeros(count, dtype=int)
    sparse_upper = np.zeros(count)
    for _, category in frame.groupby("category")["amount"]:
        rows = category.index
        values = category.to_numpy()
        peers = len(values) - 1
        category_peers[rows] = peers
        if peers >= MIN_CATEGORY_PEERS:
            typical[rows] = peer_quantile(values, 0.5)
            upper[rows] = peer_quantile(values, 0.75)
            average[rows] = (values.sum() - values) / peers
        elif peers:
            sparse_upper[rows] = peer_quantile(values, 0.75)

    category_history = category_peers >= MIN_CATEGORY_PEERS
    amount_ratio = amounts / typical
    upper_ratio = amounts / upper
    daily_count, typical_daily, daily_ratio, burst = timing_features(frame)
    features = {
        "log_amount": np.log1p(amounts),
        "amount_vs_median": np.log(np.clip(amount_ratio, 0.001, 1000)),
        "amount_vs_upper_quartile": np.log(np.clip(upper_ratio, 0.001, 1000)),
        "category_frequency": np.log1p(category_peers),
        "daily_frequency": np.log(daily_ratio),
    }

    inputs = pd.DataFrame(features)
    model = IsolationForest(n_estimators=64, max_samples=min(256, count),
                            contamination="auto", random_state=42, n_jobs=1)
    decisions = model.fit(inputs).decision_function(inputs)
    large = np.where(category_history, (amount_ratio >= 2) & (upper_ratio >= 1.5),
                     (amount_ratio >= 4) & (upper_ratio >= 2) & (amounts >= 2 * sparse_upper))

    findings = []
    for row in np.flatnonzero((decisions < 0) & (large | burst)):
        scope = "category" if category_history[row] else "all expenses"
        reasons = []
        if large[row]:
            reference = "the median for this category" if category_history[row] else "your overall expense median"
            reasons.append(f"Amount is {amount_ratio[row]:.1f} times {reference}.")
        if burst[row]:
            reasons.append(f"{daily_count[row]} expenses in this category on the same day, compared with a median of {typical_daily[row]:g} on other days with spending in the category.")
        score = round(float(np.clip(50 - 200 * decisions[row], 0, 100)), 1)
        findings.append({
            "row": int(row), "score": score, "severity": "high" if score >= 75 else "moderate",
            "explanation": " ".join(reasons), "comparison": scope,
            "typicalAmount": round(float(typical[row]), 2),
            "averageAmount": round(float(average[row]), 2),
        })

    findings.sort(key=lambda item: item["score"], reverse=True)
    return {"analyzed": count, "items": findings}


@app.post("/analyze", dependencies=[Depends(authorize)])
def analyze(request: AnalysisRequest):
    if not analysis_slots.acquire(blocking=False):
        raise HTTPException(503, "Analysis service is busy.")
    try:
        return detect(request.transactions)
    finally:
        analysis_slots.release()
