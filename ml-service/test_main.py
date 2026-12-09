import unittest
from datetime import datetime, timedelta, timezone

import numpy as np

from main import Expense, detect, peer_quantile


def fixture():
    start = datetime(2026, 1, 1, tzinfo=timezone.utc)
    expenses = [
        Expense(amount=20 + index % 5, category="Food", date=start + timedelta(days=index))
        for index in range(40)
    ]
    expenses += [
        Expense(amount=1500, category="Rent", date=start + timedelta(days=index * 7))
        for index in range(8)
    ]
    expenses.append(Expense(amount=700, category="Food", date=start + timedelta(days=43)))
    return expenses


class SpendingAnalysisTest(unittest.TestCase):
    def test_insufficient_history(self):
        self.assertEqual(detect([]), {"analyzed": 0, "items": []})
        self.assertEqual(detect(fixture()[:4]), {"analyzed": 0, "items": []})

    def test_small_histories_are_analyzed(self):
        for count in (5, 6):
            with self.subTest(count=count):
                result = detect(fixture()[:count - 1] + fixture()[-1:])
                self.assertEqual(result["analyzed"], count)
                self.assertEqual([item["row"] for item in result["items"]], [count - 1])

    def test_peer_quantiles_exclude_the_item_even_with_duplicate_values(self):
        values = np.array([10, 90, 18, 10, 22, 13])
        for quantile in (0.5, 0.75):
            expected = [np.quantile(np.delete(values, i), quantile) for i in range(len(values))]
            np.testing.assert_allclose(peer_quantile(values, quantile), expected)

    def test_outlier_uses_category_context_and_reproducible_scores(self):
        expenses = fixture()
        result = detect(expenses)
        self.assertEqual(result, detect(expenses))
        self.assertEqual(result["analyzed"], len(expenses))
        self.assertEqual([finding["row"] for finding in result["items"]], [48])
        finding = result["items"][0]
        self.assertEqual(finding["comparison"], "category")
        self.assertEqual(finding["typicalAmount"], 22)
        self.assertEqual(finding["averageAmount"], 22)
        self.assertGreater(finding["score"], 50)

    def test_flags_large_amounts_even_with_multiple_high_values_in_one_category(self):
        expenses = fixture()
        expenses.append(Expense(amount=180, category="Food", date=expenses[-1].date + timedelta(days=1)))
        self.assertEqual({item["row"] for item in detect(expenses)["items"]}, {48, 49})

    def test_sparse_recurring_rent_is_normal_but_a_large_new_category_can_be_flagged(self):
        expenses = fixture()[:42]
        expenses.append(Expense(amount=1800, category="Travel", date=expenses[28].date))
        findings = detect(expenses)["items"]
        self.assertEqual([item["row"] for item in findings], [42])
        self.assertEqual(findings[0]["comparison"], "all expenses")
        self.assertIn("overall expense median", findings[0]["explanation"])

    def test_detection_can_flag_a_burst_without_an_unusual_amount(self):
        expenses = fixture()[:40]
        busy_day = expenses[-1].date + timedelta(days=1)
        expenses += [Expense(amount=22, category="Food", date=busy_day) for _ in range(6)]
        findings = detect(expenses)["items"]
        self.assertEqual({item["row"] for item in findings}, set(range(40, 46)))
        self.assertIn("same day", findings[0]["explanation"])

    def test_no_flags_for_routine_expenses_or_regular_same_day_clusters(self):
        normal = fixture()[:-1]
        normal += normal[:40] * 2
        self.assertEqual(detect(normal)["items"], [])

    def test_short_date_history_does_not_create_a_timing_finding(self):
        start = fixture()[0].date
        expenses = [Expense(amount=22, category="Food", date=start + timedelta(days=i % 3))
                    for i in range(20)]
        expenses += [Expense(amount=22, category="Food", date=start) for _ in range(8)]
        self.assertEqual(detect(expenses)["items"], [])


if __name__ == "__main__":
    unittest.main()
